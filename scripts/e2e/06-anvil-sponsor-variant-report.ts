import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { type Address, formatEther } from 'viem';
import {
  sponsorGasVariantCases,
} from './config';
import {
  artifactForMintType,
  getAccount,
  getChainId,
  getNetworkTarget,
  getPublicClient,
  getWalletClient,
  loadArtifact,
  readState,
  waitFor,
} from './lib';

type SponsorCase = (typeof sponsorGasVariantCases)[number];

type GasReserveSnapshot = {
  location: string;
  amount: bigint;
};

type CaseReport = {
  variant: string;
  finalResult:
    | 'SUCCESS'
    | 'DIFFERENT_ROUTE_7702_ONLY'
    | 'DIFFERENT_ROUTE_VAR_B'
    | 'NOT_THIS_ROUTE_NO_SPONSOR'
    | 'FAILED';
  mint_config: {
    minty_type: 'erc721';
    sponsor_gas_type: SponsorCase['sponsor_gas_type'];
    reservation_type: string;
  };
  collection: Address;
  tokenId: string;
  alice: Address;
  bob: Address;
  normalTransferTarget: Address;
  sponsoredTransferTarget: Address;
  aliceToBobTransfer: 'passed';
  ownerAfterAliceToBob: Address;
  bobNativeBeforeTransfer: string;
  normalBobTransferWithZeroNative: boolean;
  normalBobTransferFailure: string;
  ownerBeforeSponsoredAttempt: Address;
  reserveFundedSponsoredTransfer: 'passed' | 'failed' | 'not-applicable';
  sponsoredTransferFailure: string;
  ownerAfterSponsoredAttempt: Address;
  gasReserveLocation: string;
  gasReserveBeforeEth: string;
  gasReserveAfterEth: string;
  gasReimbursedEth: string;
  executor: Address;
  executorBalanceBeforeWei: string;
  executorBalanceAfterWei: string;
  note: string;
};

type RoleAddresses = {
  alice: Address;
  bob: Address;
  executor: Address;
  normalTransferTarget: Address;
  sponsoredTransferTarget: Address;
};

const configPath = fileURLToPath(new URL('./config.ts', import.meta.url));
const markdownReportPath = fileURLToPath(
  new URL('./anvil-basic-sponsor-report.md', import.meta.url),
);
const normalBobTransferRecipient =
  '0x000000000000000000000000000000000000dEaD' as Address;
const sponsoredTransferRecipient =
  '0x000000000000000000000000000000000000bEEF' as Address;

const sponsorCases = sponsorGasVariantCases;

const sponsoredTransferTypes = {
  SponsoredTransfer: [
    { name: 'collection', type: 'address' },
    { name: 'tokenId', type: 'uint256' },
    { name: 'from', type: 'address' },
    { name: 'to', type: 'address' },
    { name: 'executor', type: 'address' },
    { name: 'gasSponsor', type: 'address' },
    { name: 'maxGasReimbursement', type: 'uint256' },
    { name: 'nonce', type: 'uint256' },
    { name: 'deadline', type: 'uint256' },
    { name: 'chainId', type: 'uint256' },
  ],
} as const;

async function main() {
  if (getNetworkTarget() !== 'anvil') {
    throw new Error('06-anvil-sponsor-variant-report.ts must run with --network=anvil');
  }

  const originalMintConfig = readMintConfigSnapshot();
  const publicClient = getPublicClient();
  const alice = getAccount('alice');
  const aliceWallet = getWalletClient('alice');
  const bob = getAccount('bob');
  const bobWallet = getWalletClient('bob');
  const executor = getWalletClient('deployer');

  await setNativeBalance(alice.address, '0x3635c9adc5dea00000'); // 1000 ETH
  await setNativeBalance(executor.account.address, '0x3635c9adc5dea00000'); // 1000 ETH
  await setNativeBalance(bob.address, '0x0');

  const report: CaseReport[] = [];

  for (const sponsorCase of sponsorCases) {
    updateMintConfigForCase(sponsorCase);
    runMintGiftcard();

    const state = readState();
    if (!state.giftcard) {
      throw new Error(`Missing giftcard state after mint case ${sponsorCase.label}`);
    }

    const nftArtifact = loadArtifact(artifactForMintType(state.giftcard.mintyType));
    const collection = state.giftcard.collection;
    const tokenId = BigInt(state.giftcard.tokenId);
    const gasReserveBefore = await readGasReserve(sponsorCase, collection, tokenId);

    const aliceTransferHash = await aliceWallet.writeContract({
      address: collection,
      abi: nftArtifact.abi,
      functionName: 'transferFrom',
      args: [alice.address, bob.address, tokenId],
    });
    await waitFor(aliceTransferHash);

    const ownerAfterAliceToBob = (await publicClient.readContract({
      address: collection,
      abi: nftArtifact.abi,
      functionName: 'ownerOf',
      args: [tokenId],
    })) as Address;

    await setNativeBalance(bob.address, '0x0');
    const bobNativeBeforeTransfer = await publicClient.getBalance({ address: bob.address });
    const normalBobAttempt = await attemptNormalBobTransfer(collection, tokenId);
    const ownerBeforeSponsoredAttempt = (await publicClient.readContract({
      address: collection,
      abi: nftArtifact.abi,
      functionName: 'ownerOf',
      args: [tokenId],
    })) as Address;

    let reserveFundedSponsoredTransfer: CaseReport['reserveFundedSponsoredTransfer'] =
      'not-applicable';
    let sponsoredTransferFailure = '';
    let executorBalanceBefore = await publicClient.getBalance({
      address: executor.account.address,
    });
    let executorBalanceAfter = executorBalanceBefore;

    if (gasReserveBefore.amount > 0n) {
      try {
        const gasSponsor = gasSponsorAddress(sponsorCase, collection);
        const signature = await signSponsoredTransfer({
          collection,
          tokenId,
          from: bob.address,
          to: sponsoredTransferRecipient,
          executor: executor.account.address,
          gasSponsor,
          maxGasReimbursement: gasReserveBefore.amount,
        });

        executorBalanceBefore = await publicClient.getBalance({
          address: executor.account.address,
        });
        const sponsoredHash = await executor.writeContract({
          address: collection,
          abi: nftArtifact.abi,
          functionName: 'sponsoredTransfer',
          args: [
            bob.address,
            sponsoredTransferRecipient,
            tokenId,
            executor.account.address,
            gasSponsor,
            gasReserveBefore.amount,
            0n,
            signature,
          ],
        });
        await waitFor(sponsoredHash);
        executorBalanceAfter = await publicClient.getBalance({
          address: executor.account.address,
        });
        reserveFundedSponsoredTransfer = 'passed';
      } catch (error) {
        sponsoredTransferFailure = errorSummary(error);
        reserveFundedSponsoredTransfer = 'failed';
      }
    }

    const gasReserveAfter = await readGasReserve(sponsorCase, collection, tokenId);
    const ownerAfterSponsoredAttempt = (await publicClient.readContract({
      address: collection,
      abi: nftArtifact.abi,
      functionName: 'ownerOf',
      args: [tokenId],
    })) as Address;

    const finalResult = finalResultFor({
      sponsorGasType: sponsorCase.sponsor_gas_type,
      reserveFundedSponsoredTransfer,
      gasReserveLocation: gasReserveBefore.location,
      ownerAfterSponsoredAttempt,
      sponsoredTransferTarget: sponsoredTransferRecipient,
    });

    report.push({
      variant: sponsorCase.label,
      finalResult,
      mint_config: {
        minty_type: 'erc721',
        sponsor_gas_type: sponsorCase.sponsor_gas_type,
        reservation_type: sponsorCase.reservation_type || 'none',
      },
      collection,
      tokenId: tokenId.toString(),
      alice: alice.address,
      bob: bob.address,
      normalTransferTarget: normalBobTransferRecipient,
      sponsoredTransferTarget: sponsoredTransferRecipient,
      aliceToBobTransfer: 'passed',
      ownerAfterAliceToBob,
      bobNativeBeforeTransfer: bobNativeBeforeTransfer.toString(),
      normalBobTransferWithZeroNative: normalBobAttempt.ok,
      normalBobTransferFailure: normalBobAttempt.error,
      ownerBeforeSponsoredAttempt,
      reserveFundedSponsoredTransfer,
      sponsoredTransferFailure,
      ownerAfterSponsoredAttempt,
      gasReserveLocation: gasReserveBefore.location,
      gasReserveBeforeEth: formatEther(gasReserveBefore.amount),
      gasReserveAfterEth: formatEther(gasReserveAfter.amount),
      gasReimbursedEth: formatEther(gasReserveBefore.amount - gasReserveAfter.amount),
      executor: executor.account.address,
      executorBalanceBeforeWei: executorBalanceBefore.toString(),
      executorBalanceAfterWei: executorBalanceAfter.toString(),
      note: noteForVariant(sponsorCase, reserveFundedSponsoredTransfer),
    });
  }

  restoreMintConfigSnapshot(originalMintConfig);

  const markdown = toMarkdown(report, {
    alice: alice.address,
    bob: bob.address,
    executor: executor.account.address,
    normalTransferTarget: normalBobTransferRecipient,
    sponsoredTransferTarget: sponsoredTransferRecipient,
  });
  writeFileSync(markdownReportPath, markdown);

  console.log(markdown);
  console.log(`\nMarkdown report written to ${markdownReportPath}`);
}

function readMintConfigSnapshot() {
  const raw = readFileSync(configPath, 'utf8');
  return {
    mintyType: matchConfigValue(raw, 'minty_type'),
    sponsorGasType: matchConfigValue(raw, 'sponsor_gas_type'),
    reservationType: matchConfigValue(raw, 'reservation_type'),
  };
}

function restoreMintConfigSnapshot(snapshot: {
  mintyType: string;
  sponsorGasType: string;
  reservationType: string;
}) {
  const raw = readFileSync(configPath, 'utf8');
  const next = raw
    .replace(
      /minty_type:\s*"[^"]+"\s+as MintyType,/,
      `minty_type: "${snapshot.mintyType}" as MintyType,`,
    )
    .replace(
      /sponsor_gas_type:\s*"[^"]*"\s+as SponsorGasType,/,
      `sponsor_gas_type: "${snapshot.sponsorGasType}" as SponsorGasType,`,
    )
    .replace(
      /reservation_type:\s*"[^"]*"\s+as ReservationType,/,
      `reservation_type: "${snapshot.reservationType}" as ReservationType,`,
    );

  writeFileSync(configPath, next);
}

function matchConfigValue(raw: string, key: string) {
  const match = new RegExp(`${key}:\\s*"([^"]*)"\\s+as`).exec(raw);
  if (!match?.[1]) throw new Error(`Unable to read mint_config.${key}`);
  return match[1];
}

async function attemptNormalBobTransfer(collection: Address, tokenId: bigint) {
  const bob = getAccount('bob');
  const bobWallet = getWalletClient('bob');
  const nftArtifact = loadArtifact('ERC721Basic');

  try {
    const bobTransferHash = await bobWallet.writeContract({
      address: collection,
      abi: nftArtifact.abi,
      functionName: 'transferFrom',
      args: [bob.address, normalBobTransferRecipient, tokenId],
    });
    await waitFor(bobTransferHash);
    return { ok: true, error: '' };
  } catch (error) {
    return { ok: false, error: errorSummary(error) };
  }
}

async function signSponsoredTransfer(input: {
  collection: Address;
  tokenId: bigint;
  from: Address;
  to: Address;
  executor: Address;
  gasSponsor: Address;
  maxGasReimbursement: bigint;
}) {
  const bob = getAccount('bob');
  const publicClient = getPublicClient();
  const nftArtifact = loadArtifact('ERC721Basic');
  const nonce = (await publicClient.readContract({
    address: input.collection,
    abi: nftArtifact.abi,
    functionName: 'sponsoredTransferNonce',
    args: [input.from],
  })) as bigint;
  const chainId = getChainId();

  return bob.signTypedData({
    domain: {
      name: 'Mogate ERC721 Basic',
      version: '1',
      chainId: Number(chainId),
      verifyingContract: input.collection,
    },
    types: sponsoredTransferTypes,
    primaryType: 'SponsoredTransfer',
    message: {
      collection: input.collection,
      tokenId: input.tokenId,
      from: input.from,
      to: input.to,
      executor: input.executor,
      gasSponsor: input.gasSponsor,
      maxGasReimbursement: input.maxGasReimbursement,
      nonce,
      deadline: 0n,
      chainId,
    },
  });
}

function gasSponsorAddress(sponsorCase: SponsorCase, collection: Address): Address {
  if (sponsorCase.reservation_type === 'direct-NFT') return collection;
  const state = readState();
  const vault = state.contracts.gasSponsorVault;
  if (!vault) throw new Error('Missing gasSponsorVault for vault sponsored transfer');
  return vault;
}

function updateMintConfigForCase(sponsorCase: SponsorCase) {
  const raw = readFileSync(configPath, 'utf8');
  const mintyTypePattern = /minty_type:\s*"[^"]+"\s+as MintyType,/;
  const sponsorGasTypePattern = /sponsor_gas_type:\s*"[^"]*"\s+as SponsorGasType,/;
  const reservationTypePattern = /reservation_type:\s*"[^"]*"\s+as ReservationType,/;

  if (
    !mintyTypePattern.test(raw) ||
    !sponsorGasTypePattern.test(raw) ||
    !reservationTypePattern.test(raw)
  ) {
    throw new Error('Unable to find mint_config fields in scripts/e2e/config.ts');
  }

  const next = raw
    .replace(
      mintyTypePattern,
      'minty_type: "erc721" as MintyType,',
    )
    .replace(
      sponsorGasTypePattern,
      `sponsor_gas_type: "${sponsorCase.sponsor_gas_type}" as SponsorGasType,`,
    )
    .replace(
      reservationTypePattern,
      `reservation_type: "${sponsorCase.reservation_type}" as ReservationType,`,
    );

  writeFileSync(configPath, next);
}

function runMintGiftcard() {
  const result = spawnSync(
    'npm',
    ['run', 'mint:giftcard', '--', '--network=anvil'],
    {
      cwd: fileURLToPath(new URL('../..', import.meta.url)),
      encoding: 'utf8',
      env: process.env,
    },
  );

  if (result.status !== 0) {
    throw new Error(
      [
        'mint:giftcard failed',
        result.stdout.trim(),
        result.stderr.trim(),
      ].filter(Boolean).join('\n'),
    );
  }
}

async function readGasReserve(
  sponsorCase: SponsorCase,
  collection: Address,
  tokenId: bigint,
): Promise<GasReserveSnapshot> {
  const state = readState();
  const publicClient = getPublicClient();

  if (sponsorCase.reservation_type === 'direct-NFT') {
    const nftArtifact = loadArtifact('ERC721Basic');
    const amount = (await publicClient.readContract({
      address: collection,
      abi: nftArtifact.abi,
      functionName: 'gasReserve',
      args: [collection, tokenId],
    })) as bigint;
    return { location: 'direct-NFT', amount };
  }

  if (sponsorCase.reservation_type === 'vault') {
    const gasSponsorVault = state.contracts.gasSponsorVault;
    if (!gasSponsorVault) {
      throw new Error('Missing gasSponsorVault after vault mint case');
    }

    const vaultArtifact = loadArtifact('MogateGasSponsorVault');
    const amount = (await publicClient.readContract({
      address: gasSponsorVault,
      abi: vaultArtifact.abi,
      functionName: 'gasReserve',
      args: [collection, tokenId],
    })) as bigint;
    return { location: 'vault', amount };
  }

  return { location: 'none', amount: 0n };
}

function finalResultFor(input: {
  sponsorGasType: SponsorCase['sponsor_gas_type'];
  reserveFundedSponsoredTransfer: CaseReport['reserveFundedSponsoredTransfer'];
  gasReserveLocation: string;
  ownerAfterSponsoredAttempt: Address;
  sponsoredTransferTarget: Address;
}): CaseReport['finalResult'] {
  if (
    input.reserveFundedSponsoredTransfer === 'passed' &&
    input.ownerAfterSponsoredAttempt.toLowerCase() === input.sponsoredTransferTarget.toLowerCase()
  ) {
    return 'SUCCESS';
  }

  if (input.sponsorGasType === '7702-only') {
    return 'DIFFERENT_ROUTE_7702_ONLY';
  }

  if (input.sponsorGasType === 'var_B') {
    return 'DIFFERENT_ROUTE_VAR_B';
  }

  if (
    input.reserveFundedSponsoredTransfer === 'not-applicable' &&
    input.gasReserveLocation === 'none'
  ) {
    return 'NOT_THIS_ROUTE_NO_SPONSOR';
  }

  return 'FAILED';
}

function toMarkdown(report: CaseReport[], roles: RoleAddresses) {
  const now = new Date().toISOString();
  const successCount = report.filter((item) => item.finalResult === 'SUCCESS').length;
  const differentRouteCount = report.filter((item) =>
    item.finalResult === 'DIFFERENT_ROUTE_7702_ONLY' ||
    item.finalResult === 'DIFFERENT_ROUTE_VAR_B',
  ).length;
  const failedCount = report.filter((item) => item.finalResult === 'FAILED').length;

  const rows = report
    .map((item) => [
      item.variant,
      item.finalResult,
      item.mint_config.sponsor_gas_type,
      item.mint_config.reservation_type,
      item.tokenId,
      item.bobNativeBeforeTransfer,
      item.ownerBeforeSponsoredAttempt,
      actionForVariant(item),
      bobTransferResult(item),
      item.sponsoredTransferTarget,
      item.gasReserveLocation,
      `${item.gasReserveBeforeEth} -> ${item.gasReserveAfterEth}`,
      item.gasReimbursedEth,
      item.ownerAfterSponsoredAttempt,
    ].join(' | '))
    .join('\n');

  const details = report
    .map((item) => [
      `### ${item.variant}`,
      '',
      `- final result: \`${item.finalResult}\``,
      `- collection: \`${item.collection}\``,
      `- tokenId: \`${item.tokenId}\``,
      `- mint_config: \`minty_type="erc721"\`, \`sponsor_gas_type="${item.mint_config.sponsor_gas_type}"\`, \`reservation_type="${item.mint_config.reservation_type}"\``,
      '',
      '**Addresses**',
      '',
      `- Alice / setup sender: \`${item.alice}\``,
      `- Bob / zero-native holder: \`${item.bob}\``,
      `- recipient X for sponsored route: \`${item.sponsoredTransferTarget}\``,
      `- normal EOA test target: \`${item.normalTransferTarget}\``,
      `- executor / funded submitter: \`${item.executor}\``,
      '',
      '**Setup**',
      '',
      `- Alice -> Bob setup transfer: \`${item.aliceToBobTransfer}\``,
      `- owner after Alice -> Bob setup: \`${item.ownerAfterAliceToBob}\``,
      `- Bob native before Bob-transfer checks: \`${item.bobNativeBeforeTransfer}\` wei`,
      '',
      '**Main Check: Bob -> X**',
      '',
      `- normal Bob EOA transfer with 0 wei: \`${item.normalBobTransferWithZeroNative ? 'unexpectedly passed' : 'failed as expected'}\``,
      `- normal transfer failure reason: ${item.normalBobTransferFailure ? `\`${item.normalBobTransferFailure}\`` : '`none`'}`,
      `- owner before sponsored attempt: \`${item.ownerBeforeSponsoredAttempt}\``,
      `- reserve-funded sponsored Bob -> X transfer: \`${item.reserveFundedSponsoredTransfer}\``,
      `- sponsored transfer failure reason: ${item.sponsoredTransferFailure ? `\`${item.sponsoredTransferFailure}\`` : '`none`'}`,
      `- owner after sponsored attempt: \`${item.ownerAfterSponsoredAttempt}\``,
      '',
      '**Gas Reserve**',
      '',
      `- gas reserve before: \`${item.gasReserveBeforeEth}\` ETH`,
      `- gas reserve after: \`${item.gasReserveAfterEth}\` ETH`,
      `- gas reimbursed to executor: \`${item.gasReimbursedEth}\` ETH`,
      `- executor balance before sponsored transfer: \`${item.executorBalanceBeforeWei}\` wei`,
      `- executor balance after sponsored transfer: \`${item.executorBalanceAfterWei}\` wei`,
      `- note: ${item.note}`,
    ].join('\n'))
    .join('\n\n');

  return [
    '# Anvil ERC721Basic Sponsor Variant Report',
    '',
    `Generated: \`${now}\``,
    '',
    'This report tests the sponsor system after mint: Alice first transfers the NFT to Bob as setup, then Bob has `0` native gas and tries to move the NFT to recipient X.',
    '',
    'Anvil uses `minty_type: "erc721"` only. `ERC721MG` and `ERC721MG-VA` require Sepolia/a real CoFHE environment.',
    '',
    'Alice -> Bob is only setup and is expected to pass. The real result is whether Bob -> recipient X works while Bob has `0` wei.',
    '',
    '## Final Verdict',
    '',
    failedCount === 0
      ? `PASS: ${successCount} reserve-backed variants completed Bob -> recipient X using sponsored gas. ${differentRouteCount} variants use different methods and are not executed by this reserve-reimbursement report.`
      : `FAIL: ${failedCount} variants failed. ${successCount} reserve-backed variants succeeded and ${differentRouteCount} variants use different methods.`,
    '',
    '## Address Legend',
    '',
    `- Alice / setup sender: \`${roles.alice}\``,
    `- Bob / zero-native holder: \`${roles.bob}\``,
    `- recipient X for sponsored route: \`${roles.sponsoredTransferTarget}\``,
    `- executor / funded submitter: \`${roles.executor}\``,
    `- normal EOA test target: \`${roles.normalTransferTarget}\``,
    '',
    '## Summary',
    '',
    'variant | final result | sponsor_gas_type | reservation_type | tokenId | Bob native wei | owner before Bob sponsored attempt | main action | Bob -> X result | recipient X | reserve location | reserve ETH before -> after | reimbursed ETH | final owner',
    '--- | --- | --- | --- | ---: | ---: | --- | --- | --- | --- | --- | ---: | ---: | ---',
    rows,
    '',
    '## Details',
    '',
    details,
    '',
  ].join('\n');
}

function actionForVariant(item: CaseReport) {
  if (item.mint_config.sponsor_gas_type === '7702-only') {
    return 'different route: raw EIP-7702 delegated execution policy';
  }

  if (item.mint_config.sponsor_gas_type === 'var_B') {
    return 'different route: next-person/merchant submits and pays gas';
  }

  if (item.gasReserveLocation === 'none') {
    return 'not this route: no sponsor configured';
  }

  return `Bob -> recipient X via sponsoredTransfer`;
}

function bobTransferResult(item: CaseReport) {
  if (item.finalResult === 'SUCCESS') {
    return 'SUCCESS: NFT moved from Bob to recipient X';
  }

  if (item.finalResult === 'DIFFERENT_ROUTE_7702_ONLY') {
    return 'NOT RUN HERE: raw 7702 route is investigation/TBC';
  }

  if (item.finalResult === 'DIFFERENT_ROUTE_VAR_B') {
    return 'NOT RUN HERE: var_B merchant/next-person-pays route';
  }

  if (item.finalResult === 'NOT_THIS_ROUTE_NO_SPONSOR') {
    return 'NOT RUN HERE: no sponsor configured';
  }

  return 'FAILED';
}

function noteForVariant(
  sponsorCase: SponsorCase,
  sponsoredStatus: CaseReport['reserveFundedSponsoredTransfer'],
) {
  if (sponsoredStatus === 'passed') {
    if (sponsorCase.sponsor_gas_type === 'var_A-7702') {
      return 'Reserve funding works. This Anvil run uses the ERC721Basic signed fallback because the local Anvil version does not execute real EIP-7702 delegation.';
    }
    return 'Reserve-funded sponsored transfer works: Bob signs, executor submits, reserve reimburses executor.';
  }
  if (sponsorCase.sponsor_gas_type === '7702-only') {
    return 'Different method per SPONSOR_GAS_VARIANTS.md: raw EIP-7702 delegated execution with no separate EIP-712 payment intent. Policy restrictions must live in delegated code or another policy layer. Investigation further.';
  }
  if (sponsorCase.sponsor_gas_type === 'var_B') {
    return 'Different method per SPONSOR_GAS_VARIANTS.md: next-person flow. The next person/merchant submits and pays gas upfront; EVM programmable payment code still executes through EIP-7702. Base var-B has no reimbursement unless combined with var-A/var-A+7702.';
  }
  return 'Reserve-funded sponsored transfer did not execute.';
}

function errorSummary(error: unknown) {
  const err = error as { shortMessage?: string; details?: string; message?: string };
  const message = err.shortMessage ?? err.details ?? err.message ?? String(error);
  return message.split('\n')[0] ?? message;
}

async function setNativeBalance(address: Address, hexWei: `0x${string}`) {
  const publicClient = getPublicClient();
  await (publicClient as { request: (args: { method: string; params: unknown[] }) => Promise<unknown> }).request({
    method: 'anvil_setBalance',
    params: [address, hexWei],
  });
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
