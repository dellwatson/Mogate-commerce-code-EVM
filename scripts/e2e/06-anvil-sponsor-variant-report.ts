import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { type Address, formatEther } from 'viem';
import { ZERO_ADDRESS } from '../../packages/sdk/payment-code';
import {
  sponsorGasVariantCases,
} from './config';
import {
  assertNetworkReady,
  artifactForMintType,
  getAccount,
  getChainId,
  getNetworkTarget,
  getPublicClient,
  getWalletClient,
  loadArtifact,
  readState,
  waitFor,
  writeState,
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
  merchantRecipient: Address;
  mintToBob: 'passed';
  ownerAfterMint: Address;
  bobNativeBeforeTransfer: string;
  normalBobTransferWithZeroNative: boolean;
  normalBobTransferFailure: string;
  ownerBeforeSponsoredAttempt: Address;
  bobExecution: 'passed' | 'failed' | 'not-applicable';
  bobExecutionFailure: string;
  executionRoute: string;
  giftcardAllowsVarB: boolean;
  ownerAfterSponsoredAttempt: Address;
  gasReserveLocation: string;
  gasReserveBeforeEth: string;
  gasReserveAfterEth: string;
  gasReimbursedEth: string;
  executor: Address;
  executorRole: string;
  executorBalanceBeforeWei: string;
  executorBalanceAfterWei: string;
  note: string;
};

type RoleAddresses = {
  alice: Address;
  bob: Address;
  executor: Address;
  executorRole: string;
  normalTransferTarget: Address;
  merchantRecipient: Address;
};

const configPath = fileURLToPath(new URL('./config.ts', import.meta.url));
const markdownReportPath = fileURLToPath(
  new URL('./anvil-basic-sponsor-report.md', import.meta.url),
);
const normalBobTransferRecipient =
  '0x000000000000000000000000000000000000dEaD' as Address;
const fallbackMerchantRecipient =
  '0x000000000000000000000000000000000000bEEF' as Address;

const sponsorCases = sponsorGasVariantCases;

const sponsoredActionTypes = {
  SponsoredAction: [
    { name: 'collection', type: 'address' },
    { name: 'tokenId', type: 'uint256' },
    { name: 'from', type: 'address' },
    { name: 'to', type: 'address' },
    { name: 'executor', type: 'address' },
    { name: 'gasSponsor', type: 'address' },
    { name: 'action', type: 'uint8' },
    { name: 'maxGasReimbursement', type: 'uint256' },
    { name: 'nonce', type: 'uint256' },
    { name: 'deadline', type: 'uint256' },
    { name: 'chainId', type: 'uint256' },
  ],
} as const;

const ACTION_TRANSFER = 1;

async function main() {
  if (getNetworkTarget() !== 'anvil') {
    throw new Error('06-anvil-sponsor-variant-report.ts must run with --network=anvil');
  }
  await assertNetworkReady('06-anvil-sponsor-variant-report');

  const originalMintConfig = readMintConfigSnapshot();
  const originalState = readState();
  const publicClient = getPublicClient();
  const alice = getAccount('alice');
  const bob = getAccount('bob');
  const executor = resolveMerchantExecutor();
  const merchantRecipient = resolveMerchantRecipient();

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

    const ownerAfterMint = (await publicClient.readContract({
      address: collection,
      abi: nftArtifact.abi,
      functionName: 'ownerOf',
      args: [tokenId],
    })) as Address;
    if (ownerAfterMint.toLowerCase() !== bob.address.toLowerCase()) {
      throw new Error(
        `Mint case ${sponsorCase.label} did not mint directly to Bob. ownerOf(${tokenId})=${ownerAfterMint}`,
      );
    }

    await setNativeBalance(bob.address, '0x0');
    const bobNativeBeforeTransfer = await publicClient.getBalance({ address: bob.address });
    const normalBobAttempt = await attemptNormalBobTransfer(collection, tokenId);
    const ownerBeforeSponsoredAttempt = (await publicClient.readContract({
      address: collection,
      abi: nftArtifact.abi,
      functionName: 'ownerOf',
      args: [tokenId],
    })) as Address;

    let bobExecution: CaseReport['bobExecution'] =
      'not-applicable';
    let bobExecutionFailure = '';
    const executionPlan = executionPlanFor(sponsorCase, gasReserveBefore, collection);
    let executorBalanceBefore = await publicClient.getBalance({
      address: executor.account.address,
    });
    let executorBalanceAfter = executorBalanceBefore;

    if (executionPlan.canExecute) {
      try {
        const signature = await signSponsoredAction({
          collection,
          tokenId,
          from: bob.address,
          to: merchantRecipient,
          executor: executor.account.address,
          gasSponsor: executionPlan.gasSponsor,
          maxGasReimbursement: executionPlan.maxGasReimbursement,
        });

        executorBalanceBefore = await publicClient.getBalance({
          address: executor.account.address,
        });
        const sponsoredHash = await executor.writeContract({
          address: collection,
          abi: nftArtifact.abi,
          functionName: 'sponsoredExecute',
          args: [
            {
              from: bob.address,
              to: merchantRecipient,
              tokenId,
              executor: executor.account.address,
              gasSponsor: executionPlan.gasSponsor,
              action: ACTION_TRANSFER,
              maxGasReimbursement: executionPlan.maxGasReimbursement,
              deadline: 0n,
            },
            signature,
          ],
        });
        await waitFor(sponsoredHash);
        executorBalanceAfter = await publicClient.getBalance({
          address: executor.account.address,
        });
        bobExecution = 'passed';
      } catch (error) {
        bobExecutionFailure = errorSummary(error);
        bobExecution = 'failed';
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
      bobExecution,
      gasReserveLocation: gasReserveBefore.location,
      ownerAfterSponsoredAttempt,
      merchantRecipient,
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
      merchantRecipient,
      mintToBob: 'passed',
      ownerAfterMint,
      bobNativeBeforeTransfer: bobNativeBeforeTransfer.toString(),
      normalBobTransferWithZeroNative: normalBobAttempt.ok,
      normalBobTransferFailure: normalBobAttempt.error,
      ownerBeforeSponsoredAttempt,
      bobExecution,
      bobExecutionFailure,
      executionRoute: executionPlan.route,
      giftcardAllowsVarB: sponsorCase.sponsor_gas_type === 'var_B',
      ownerAfterSponsoredAttempt,
      gasReserveLocation: gasReserveBefore.location,
      gasReserveBeforeEth: formatEther(gasReserveBefore.amount),
      gasReserveAfterEth: formatEther(gasReserveAfter.amount),
      gasReimbursedEth: formatEther(gasReserveBefore.amount - gasReserveAfter.amount),
      executor: executor.account.address,
      executorRole: executor.role,
      executorBalanceBeforeWei: executorBalanceBefore.toString(),
      executorBalanceAfterWei: executorBalanceAfter.toString(),
      note: noteForVariant(sponsorCase, bobExecution),
    });
  }

  restoreMintConfigSnapshot(originalMintConfig);
  writeState(originalState);

  const markdown = toMarkdown(report, {
    alice: alice.address,
    bob: bob.address,
    executor: executor.account.address,
    executorRole: executor.role,
    normalTransferTarget: normalBobTransferRecipient,
    merchantRecipient,
  });
  writeFileSync(markdownReportPath, markdown);

  console.log(markdown);
  console.log(`\nMarkdown report written to ${markdownReportPath}`);
}

function readMintConfigSnapshot() {
  const raw = readFileSync(configPath, 'utf8');
  return {
    mintyType: matchConfigValue(raw, 'minty_type'),
    mintTo: matchConfigValue(raw, 'mint_to'),
    sponsorGasType: matchConfigValue(raw, 'sponsor_gas_type'),
    reservationType: matchConfigValue(raw, 'reservation_type'),
  };
}

function restoreMintConfigSnapshot(snapshot: {
  mintyType: string;
  mintTo: string;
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
      /mint_to:\s*"[^"]+"\s+as MintRecipientMode,/,
      `mint_to: "${snapshot.mintTo}" as MintRecipientMode,`,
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

async function signSponsoredAction(input: {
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
    types: sponsoredActionTypes,
    primaryType: 'SponsoredAction',
    message: {
      collection: input.collection,
      tokenId: input.tokenId,
      from: input.from,
      to: input.to,
      executor: input.executor,
      gasSponsor: input.gasSponsor,
      action: ACTION_TRANSFER,
      maxGasReimbursement: input.maxGasReimbursement,
      nonce,
      deadline: 0n,
      chainId,
    },
  });
}

function executionPlanFor(
  sponsorCase: SponsorCase,
  gasReserveBefore: GasReserveSnapshot,
  collection: Address,
) {
  if (sponsorCase.sponsor_gas_type === 'var_B') {
    return {
      canExecute: true as const,
      route: 'var_B merchant/next-person pays gas',
      gasSponsor: ZERO_ADDRESS as Address,
      maxGasReimbursement: 0n,
    };
  }

  if (sponsorCase.sponsor_gas_type === '7702-only') {
    return {
      canExecute: false as const,
      route: '7702-only raw delegated execution not run in this report',
      gasSponsor: ZERO_ADDRESS as Address,
      maxGasReimbursement: 0n,
    };
  }

  if (gasReserveBefore.amount > 0n) {
    return {
      canExecute: true as const,
      route: 'reserve-backed reimbursement',
      gasSponsor: gasSponsorAddress(sponsorCase, collection),
      maxGasReimbursement: gasReserveBefore.amount,
    };
  }

  return {
    canExecute: false as const,
    route: 'no sponsored execution route',
    gasSponsor: ZERO_ADDRESS as Address,
    maxGasReimbursement: 0n,
  };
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
  const mintToPattern = /mint_to:\s*"[^"]+"\s+as MintRecipientMode,/;
  const sponsorGasTypePattern = /sponsor_gas_type:\s*"[^"]*"\s+as SponsorGasType,/;
  const reservationTypePattern = /reservation_type:\s*"[^"]*"\s+as ReservationType,/;

  if (
    !mintyTypePattern.test(raw) ||
    !mintToPattern.test(raw) ||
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
      mintToPattern,
      'mint_to: "bob" as MintRecipientMode,',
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

function resolveMerchantExecutor() {
  try {
    const client = getWalletClient('merchantExecutor');
    return { role: 'merchantExecutor', ...client };
  } catch {
    const client = getWalletClient('deployer');
    return { role: 'deployer-fallback-for-merchantExecutor', ...client };
  }
}

function resolveMerchantRecipient(): Address {
  const envRecipient = process.env.MERCHANT_RECIPIENT_ADDRESS?.trim();
  if (envRecipient && /^0x[0-9a-fA-F]{40}$/.test(envRecipient)) {
    return envRecipient as Address;
  }

  try {
    return getAccount('merchantRecipient').address;
  } catch {
    return fallbackMerchantRecipient;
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
  bobExecution: CaseReport['bobExecution'];
  gasReserveLocation: string;
  ownerAfterSponsoredAttempt: Address;
  merchantRecipient: Address;
}): CaseReport['finalResult'] {
  if (
    input.bobExecution === 'passed' &&
    input.ownerAfterSponsoredAttempt.toLowerCase() === input.merchantRecipient.toLowerCase()
  ) {
    return 'SUCCESS';
  }

  if (input.sponsorGasType === '7702-only') {
    return 'DIFFERENT_ROUTE_7702_ONLY';
  }

  if (
    input.bobExecution === 'not-applicable' &&
    input.gasReserveLocation === 'none'
  ) {
    return 'NOT_THIS_ROUTE_NO_SPONSOR';
  }

  return 'FAILED';
}

function toMarkdown(report: CaseReport[], roles: RoleAddresses) {
  const now = new Date().toISOString();
  const successCount = report.filter((item) => item.finalResult === 'SUCCESS').length;
  const notRunCount = report.filter((item) => item.finalResult === 'DIFFERENT_ROUTE_7702_ONLY').length;
  const failedCount = report.filter((item) => item.finalResult === 'FAILED').length;
  const reserveRows = report
    .filter((item) => item.mint_config.sponsor_gas_type === 'var_A' || item.mint_config.sponsor_gas_type === 'var_A-7702')
    .map((item) => [
      item.variant,
      resultLabel(item.finalResult),
      item.gasReserveLocation,
      `${item.gasReserveBeforeEth} -> ${item.gasReserveAfterEth}`,
      `${item.gasReimbursedEth} ETH`,
      shortAddress(item.ownerAfterSponsoredAttempt),
    ]);
  const merchantRows = report
    .filter((item) => item.mint_config.sponsor_gas_type === 'var_B' || item.mint_config.sponsor_gas_type === '7702-only')
    .map((item) => [
      item.variant,
      resultLabel(item.finalResult),
      item.mint_config.sponsor_gas_type === 'var_B' ? 'merchant / next person' : 'holder 7702 account',
      item.bobExecution === 'passed' ? 'yes' : 'not run',
      shortAddress(item.ownerAfterSponsoredAttempt),
    ]);
  const variantCards = report.map(variantCard).join('\n\n');
  const normalZeroGasFailures = report.filter(
    (item) => item.normalBobTransferWithZeroNative === false,
  ).length;

  return [
    '# Anvil ERC721Basic Sponsor Variant Report',
    '',
    `Generated: \`${now}\``,
    '',
    'This is the single Anvil flow report for mint + post-mint sponsor execution.',
    '',
    'Flow: Alice mints the NFT directly to Bob, Bob is forced to `0` wei, a normal Bob EOA transfer is checked, then the configured sponsor route attempts Bob -> merchant recipient.',
    '',
    'Anvil uses `minty_type: "erc721"` only. `ERC721MG` and `ERC721MG-VA` require Sepolia/a real CoFHE environment.',
    '',
    'The real result is whether Bob -> merchant recipient works while Bob has `0` wei. No Alice -> Bob transfer is part of this main report.',
    '',
    '## Final Verdict',
    '',
    failedCount === 0
      ? `PASS: ${successCount} routes executed Bob -> merchant recipient with Bob at 0 wei. ${notRunCount} raw 7702-only row is still marked investigation/TBC. Normal Bob EOA transfer failed as expected in ${normalZeroGasFailures}/${report.length} rows.`
      : `FAIL: ${failedCount} variants failed. ${successCount} variants executed and ${notRunCount} raw 7702-only row is not run.`,
    '',
    '## Address Legend',
    '',
    `- Alice / mint actor: \`${shortAddress(roles.alice)}\``,
    `- Bob / zero-native holder: \`${shortAddress(roles.bob)}\``,
    `- Merchant recipient: \`${shortAddress(roles.merchantRecipient)}\``,
    `- Merchant executor: \`${shortAddress(roles.executor)}\` (${roles.executorRole})`,
    `- normal EOA test target: \`${shortAddress(roles.normalTransferTarget)}\``,
    '',
    '## Reserve-Backed Routes',
    '',
    compactTable(
      ['variant', 'result', 'reserve', 'reserve ETH', 'reimbursed', 'final owner'],
      reserveRows,
    ),
    '',
    '## Merchant-Pays / Policy Routes',
    '',
    compactTable(
      ['variant', 'result', 'gas payer', 'executed', 'final owner'],
      merchantRows,
    ),
    '',
    '## Variant Cards',
    '',
    variantCards,
    '',
  ].join('\n');
}

function variantCard(item: CaseReport) {
  const normalBobResult = item.normalBobTransferWithZeroNative
    ? 'unexpected pass'
    : 'failed as expected';
  const reserveText =
    item.gasReserveLocation === 'none'
      ? 'none'
      : `${item.gasReserveLocation}; ${item.gasReserveBeforeEth} -> ${item.gasReserveAfterEth} ETH`;

  return [
    `<table border="1" cellpadding="6" cellspacing="0" style="border-collapse: collapse; width: 100%;">`,
    `<tr><th colspan="2" align="left">${escapeHtml(item.variant)} - ${resultLabel(item.finalResult)}</th></tr>`,
    `<tr><td><strong>Config</strong></td><td>${escapeHtml(item.mint_config.sponsor_gas_type || 'none')} / ${escapeHtml(item.mint_config.reservation_type)}</td></tr>`,
    `<tr><td><strong>Token</strong></td><td>#${escapeHtml(item.tokenId)} at ${shortAddress(item.collection)}</td></tr>`,
    `<tr><td><strong>Bob holder state</strong></td><td>${shortAddress(item.bob)} owns before sponsor; Bob native = ${escapeHtml(item.bobNativeBeforeTransfer)} wei</td></tr>`,
    `<tr><td><strong>Normal Bob EOA tx</strong></td><td>${normalBobResult} to ${shortAddress(item.normalTransferTarget)}</td></tr>`,
    `<tr><td><strong>Sponsor execution route</strong></td><td>${escapeHtml(item.executionRoute)}</td></tr>`,
    `<tr><td><strong>Merchant recipient</strong></td><td>${shortAddress(item.merchantRecipient)}</td></tr>`,
    `<tr><td><strong>Owner after sponsor attempt</strong></td><td>${shortAddress(item.ownerAfterSponsoredAttempt)}</td></tr>`,
    `<tr><td><strong>Bob execution</strong></td><td>${escapeHtml(item.bobExecution)}</td></tr>`,
    `<tr><td><strong>Failure</strong></td><td>${escapeHtml(item.bobExecutionFailure || 'none')}</td></tr>`,
    `<tr><td><strong>Gas reserve</strong></td><td>${escapeHtml(reserveText)}</td></tr>`,
    `<tr><td><strong>Reimbursed</strong></td><td>${escapeHtml(item.gasReimbursedEth)} ETH</td></tr>`,
    `<tr><td><strong>Executor</strong></td><td>${shortAddress(item.executor)} (${escapeHtml(item.executorRole)})</td></tr>`,
    `<tr><td><strong>Var_B allowed</strong></td><td>${item.giftcardAllowsVarB ? 'yes' : 'no'}</td></tr>`,
    `<tr><td><strong>Note</strong></td><td>${escapeHtml(item.note)}</td></tr>`,
    `</table>`,
  ].join('\n');
}

function compactTable(headers: string[], rows: string[][]) {
  if (rows.length === 0) return '_No rows._';

  return [
    '<table border="1" cellpadding="6" cellspacing="0" style="border-collapse: collapse;">',
    `<tr>${headers.map((header) => `<th align="left">${escapeHtml(header)}</th>`).join('')}</tr>`,
    ...rows.map(
      (row) => `<tr>${row.map((cell) => `<td>${cell}</td>`).join('')}</tr>`,
    ),
    '</table>',
  ].join('\n');
}

function resultLabel(result: CaseReport['finalResult']) {
  if (result === 'SUCCESS') return '<strong>SUCCESS</strong>';
  if (result === 'FAILED') return '<strong>FAILED</strong>';
  if (result === 'DIFFERENT_ROUTE_7702_ONLY') return '<strong>7702-ONLY TBC</strong>';
  return '<strong>NOT APPLICABLE</strong>';
}

function shortAddress(address: Address | string) {
  if (!address.startsWith('0x') || address.length < 12) return address;
  return `${address.slice(0, 6)}...${address.slice(-4)}`;
}

function escapeHtml(value: string) {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function noteForVariant(
  sponsorCase: SponsorCase,
  sponsoredStatus: CaseReport['bobExecution'],
) {
  if (sponsoredStatus === 'passed') {
    if (sponsorCase.sponsor_gas_type === 'var_B') {
      return 'Merchant/next-person pays gas and receives the NFT. Local Anvil uses the signed fallback; production programmable-payment-code uses the holder EIP-7702 account path.';
    }
    if (sponsorCase.sponsor_gas_type === 'var_A-7702') {
      return 'Reserve funding works. This Anvil run uses the ERC721Basic signed fallback because the local Anvil version does not execute real EIP-7702 delegation.';
    }
    return 'Reserve-funded sponsored execution works: Bob signs, executor submits, reserve reimburses executor.';
  }
  if (sponsorCase.sponsor_gas_type === '7702-only') {
    return 'Different method per SPONSOR_GAS_VARIANTS.md: raw EIP-7702 delegated execution with no separate EIP-712 payment intent. Policy restrictions must live in delegated code or another policy layer. Investigation further.';
  }
  return 'Sponsored execution did not execute.';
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
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
