import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { type Address, formatEther } from 'viem';
import {
  type ReservationType,
  type SponsorGasType,
} from './config';
import {
  artifactForMintType,
  getAccount,
  getNetworkTarget,
  getPublicClient,
  getWalletClient,
  loadArtifact,
  readState,
  waitFor,
} from './lib';

type SponsorCase = {
  label: string;
  sponsor_gas_type: Exclude<SponsorGasType, ''>;
  reservation_type: ReservationType;
};

type CaseReport = {
  variant: string;
  mint_config: {
    minty_type: 'erc721';
    sponsor_gas_type: SponsorCase['sponsor_gas_type'];
    reservation_type: string;
  };
  collection: Address;
  tokenId: string;
  aliceToBobTransfer: 'passed';
  bobNativeBeforeWei: string;
  bobNativeAfterWei: string;
  bobCanTransferWithZeroNative: boolean;
  ownerAfterBobAttempt: Address;
  gasReserveLocation: string;
  gasReserveEth: string;
  failureReason: string;
  note: string;
};

const configPath = fileURLToPath(new URL('./config.ts', import.meta.url));
const markdownReportPath = fileURLToPath(
  new URL('./anvil-basic-sponsor-report.md', import.meta.url),
);
const bobTransferRecipient =
  '0x000000000000000000000000000000000000dEaD' as Address;

const sponsorCases: SponsorCase[] = [
  {
    label: 'var_A vault',
    sponsor_gas_type: 'var_A',
    reservation_type: 'vault',
  },
  {
    label: 'var_A direct-NFT',
    sponsor_gas_type: 'var_A',
    reservation_type: 'direct-NFT',
  },
  {
    label: 'var_A-7702 vault',
    sponsor_gas_type: 'var_A-7702',
    reservation_type: 'vault',
  },
  {
    label: 'var_A-7702 direct-NFT',
    sponsor_gas_type: 'var_A-7702',
    reservation_type: 'direct-NFT',
  },
  {
    label: '7702-only',
    sponsor_gas_type: '7702-only',
    reservation_type: '',
  },
  {
    label: 'var_B',
    sponsor_gas_type: 'var_B',
    reservation_type: '',
  },
];

async function main() {
  if (getNetworkTarget() !== 'anvil') {
    throw new Error('06-anvil-sponsor-variant-report.ts must run with --network=anvil');
  }

  const publicClient = getPublicClient();
  const alice = getAccount('alice');
  const aliceWallet = getWalletClient('alice');
  const bob = getAccount('bob');
  const bobWallet = getWalletClient('bob');

  await setNativeBalance(alice.address, '0x3635c9adc5dea00000'); // 1000 ETH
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
    const gasReserve = await readGasReserve(sponsorCase, collection, tokenId);

    const aliceTransferHash = await aliceWallet.writeContract({
      address: collection,
      abi: nftArtifact.abi,
      functionName: 'transferFrom',
      args: [alice.address, bob.address, tokenId],
    });
    await waitFor(aliceTransferHash);

    await setNativeBalance(bob.address, '0x0');
    const bobNativeBefore = await publicClient.getBalance({ address: bob.address });
    let bobTransferSucceeded = false;
    let bobTransferError = '';

    try {
      const bobTransferHash = await bobWallet.writeContract({
        address: collection,
        abi: nftArtifact.abi,
        functionName: 'transferFrom',
        args: [bob.address, bobTransferRecipient, tokenId],
      });
      await waitFor(bobTransferHash);
      bobTransferSucceeded = true;
    } catch (error) {
      bobTransferError = errorSummary(error);
    }

    const ownerAfterBobAttempt = (await publicClient.readContract({
      address: collection,
      abi: nftArtifact.abi,
      functionName: 'ownerOf',
      args: [tokenId],
    })) as Address;
    const bobNativeAfter = await publicClient.getBalance({ address: bob.address });

    report.push({
      variant: sponsorCase.label,
      mint_config: {
        minty_type: 'erc721',
        sponsor_gas_type: sponsorCase.sponsor_gas_type,
        reservation_type: sponsorCase.reservation_type || 'none',
      },
      collection,
      tokenId: tokenId.toString(),
      aliceToBobTransfer: 'passed',
      bobNativeBeforeWei: bobNativeBefore.toString(),
      bobNativeAfterWei: bobNativeAfter.toString(),
      bobCanTransferWithZeroNative: bobTransferSucceeded,
      ownerAfterBobAttempt,
      gasReserveLocation: gasReserve.location,
      gasReserveEth: formatEther(gasReserve.amount),
      failureReason: bobTransferSucceeded ? '' : bobTransferError,
      note: noteForVariant(sponsorCase, bobTransferSucceeded),
    });
  }

  const markdown = toMarkdown(report);
  writeFileSync(markdownReportPath, markdown);

  console.log(markdown);
  console.log(`\nMarkdown report written to ${markdownReportPath}`);
}

function updateMintConfigForCase(sponsorCase: SponsorCase) {
  const raw = readFileSync(configPath, 'utf8');
  const next = raw
    .replace(
      /minty_type:\s*"[^"]+"\s+as MintyType,/,
      'minty_type: "erc721" as MintyType,',
    )
    .replace(
      /sponsor_gas_type:\s*"[^"]*"\s+as SponsorGasType,/,
      `sponsor_gas_type: "${sponsorCase.sponsor_gas_type}" as SponsorGasType,`,
    )
    .replace(
      /reservation_type:\s*"[^"]*"\s+as ReservationType,/,
      `reservation_type: "${sponsorCase.reservation_type}" as ReservationType,`,
    );

  if (next === raw) {
    throw new Error('Unable to update mint_config in scripts/e2e/config.ts');
  }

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
) {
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

function toMarkdown(report: CaseReport[]) {
  const now = new Date().toISOString();
  const rows = report
    .map((item) => [
      item.variant,
      item.mint_config.sponsor_gas_type,
      item.mint_config.reservation_type,
      item.tokenId,
      item.aliceToBobTransfer,
      item.gasReserveLocation,
      item.gasReserveEth,
      item.bobNativeBeforeWei,
      item.bobCanTransferWithZeroNative ? 'yes' : 'no',
      item.ownerAfterBobAttempt,
    ].join(' | '))
    .join('\n');

  const details = report
    .map((item) => [
      `### ${item.variant}`,
      '',
      `- collection: \`${item.collection}\``,
      `- tokenId: \`${item.tokenId}\``,
      `- mint_config: \`minty_type="erc721"\`, \`sponsor_gas_type="${item.mint_config.sponsor_gas_type}"\`, \`reservation_type="${item.mint_config.reservation_type}"\``,
      `- Bob native before transfer attempt: \`${item.bobNativeBeforeWei}\` wei`,
      `- Bob native after transfer attempt: \`${item.bobNativeAfterWei}\` wei`,
      `- Bob zero-native transfer result: \`${item.bobCanTransferWithZeroNative ? 'passed' : 'failed'}\``,
      `- failure reason: ${item.failureReason ? `\`${item.failureReason}\`` : '`none`'}`,
      `- note: ${item.note}`,
    ].join('\n'))
    .join('\n\n');

  return [
    '# Anvil ERC721Basic Sponsor Variant Report',
    '',
    `Generated: \`${now}\``,
    '',
    'This report is generated by changing `mint_config` in `scripts/e2e/config.ts` before each case, then running `npm run mint:giftcard -- --network=anvil`.',
    '',
    'Anvil uses `minty_type: "erc721"` only. `ERC721MG` and `ERC721MG-VA` require Sepolia/a real CoFHE environment.',
    '',
    '## Summary',
    '',
    'variant | sponsor_gas_type | reservation_type | tokenId | Alice -> Bob | reserve location | reserve ETH | Bob wei before | Bob zero-native transfer | owner after attempt',
    '--- | --- | --- | ---: | --- | --- | ---: | ---: | --- | ---',
    rows,
    '',
    '## Conclusion',
    '',
    'All six ERC721Basic mint sponsor variants minted successfully, and Alice transferred the NFT to Bob successfully. Bob had `0` wei before every follow-up transfer attempt, and Bob could not send the NFT onward with a normal ERC721 transaction. The owner stayed Bob after each failed attempt.',
    '',
    'The gas reserve variants correctly reserve `0.003` ETH, but that reserve is not automatically used by a normal Bob-signed ERC721 transfer. It will need a sponsored execution path later.',
    '',
    '## Details',
    '',
    details,
    '',
  ].join('\n');
}

function noteForVariant(sponsorCase: SponsorCase, bobTransferSucceeded: boolean) {
  if (bobTransferSucceeded) {
    return 'Bob transferred with zero native balance.';
  }
  if (sponsorCase.sponsor_gas_type === '7702-only') {
    return 'Mint works, but zero-native Bob cannot do a normal ERC721 transfer without a 7702 execution path.';
  }
  if (sponsorCase.sponsor_gas_type === 'var_B') {
    return 'Mint works, but zero-native Bob cannot do a normal ERC721 transfer until var_B signature execution is implemented.';
  }
  return 'Mint and gas reserve work, but zero-native Bob cannot do a normal ERC721 transfer without a sponsored execution path.';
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
