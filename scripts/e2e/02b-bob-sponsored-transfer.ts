/**
 * 02b route: reserve-backed sponsored transfer after mint + Alice -> Bob.
 *
 * Supported config combinations:
 * - sponsor_gas_type: "var_A", reservation_type: "vault"
 * - sponsor_gas_type: "var_A", reservation_type: "direct-NFT"
 * - sponsor_gas_type: "var_A-7702", reservation_type: "vault"
 * - sponsor_gas_type: "var_A-7702", reservation_type: "direct-NFT"
 *
 * Not this route:
 * - sponsor_gas_type: "", reservation_type: ""        => no sponsor
 * - sponsor_gas_type: "7702-only", reservation_type: "" => different route:
 *   raw EIP-7702 delegated execution/policy investigation.
 * - sponsor_gas_type: "var_B", reservation_type: ""     => different route:
 *   next-person/merchant submits and pays gas.
 */
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { type Address, type Hex, formatEther, isAddress } from 'viem';
import { ZERO_ADDRESS } from '../../packages/sdk/payment-code';
import { flowConfig, isReservedGasSponsorType } from './config';
import {
  artifactForMintType,
  getAccount,
  getChainId,
  getNetworkTarget,
  getPublicClient,
  getWalletClient,
  loadArtifact,
  readCurrentSponsorGasBalance,
  readSponsorGasBalance,
  readState,
  setAnvilNativeBalance,
  waitFor,
  writeState,
} from './lib';

const reportPath = fileURLToPath(
  new URL('./02b-bob-sponsored-transfer-report.md', import.meta.url),
);

const fallbackRecipient = '0x000000000000000000000000000000000000bEEF' as Address;
const anvilFundedBalance = '0x3635c9adc5dea00000'; // 1000 ETH.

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
  const state = readState();
  if (!state.giftcard) {
    throw new Error('Missing minted giftcard. Run npm run mint:giftcard first.');
  }

  if (state.giftcard.mintyType !== 'erc721') {
    throw new Error(
      `02b currently supports ERC721Basic for Anvil. ${state.giftcard.mintyType} sponsor transfer is Sepolia/TBC.`,
    );
  }

  const publicClient = getPublicClient();
  const alice = getAccount('alice');
  const bob = getAccount('bob');
  const executor = resolveExecutor();
  const recipient = resolveSponsoredRecipient();
  const nftArtifact = loadArtifact(artifactForMintType(state.giftcard.mintyType));
  const tokenId = BigInt(state.giftcard.tokenId);

  const ownerBefore = (await publicClient.readContract({
    address: state.giftcard.collection,
    abi: nftArtifact.abi,
    functionName: 'ownerOf',
    args: [tokenId],
  })) as Address;

  if (ownerBefore.toLowerCase() !== bob.address.toLowerCase()) {
    throw new Error(
      `Bob is not current owner. ownerOf(${tokenId})=${ownerBefore}. Run scripts/e2e/02-transfer-alice-to-bob.ts first.`,
    );
  }

  await setAnvilNativeBalance(bob.address, '0x0');
  await setAnvilNativeBalance(executor.client.account.address, anvilFundedBalance);

  const bobNativeBefore = await publicClient.getBalance({ address: bob.address });
  const executorNativeBefore = await publicClient.getBalance({
    address: executor.client.account.address,
  });
  const gasReserveBefore = await readCurrentSponsorGasBalance();

  if (shouldSkipSponsorTransfer(gasReserveBefore.amountWei)) {
    const markdown = toSkippedMarkdown({
      collection: state.giftcard.collection,
      tokenId: tokenId.toString(),
      ownerBefore,
      aliceAddress: alice.address,
      bobAddress: bob.address,
      recipient,
      executorAddress: executor.client.account.address,
      executorLabel: executor.label,
      bobNativeBefore,
      gasReserveBefore,
    });
    writeFileSync(reportPath, markdown);
    console.log(markdown);
    return;
  }

  if (!gasReserveBefore.sponsorAddress) {
    throw new Error('Sponsor gas reserve has no sponsor address');
  }

  const nonce = (await publicClient.readContract({
    address: state.giftcard.collection,
    abi: nftArtifact.abi,
    functionName: 'sponsoredTransferNonce',
    args: [bob.address],
  })) as bigint;

  const deadline = 0n;
  const signature = await bob.signTypedData({
    domain: {
      name: 'Mogate ERC721 Basic',
      version: '1',
      chainId: Number(getChainId()),
      verifyingContract: state.giftcard.collection,
    },
    types: sponsoredTransferTypes,
    primaryType: 'SponsoredTransfer',
    message: {
      collection: state.giftcard.collection,
      tokenId,
      from: bob.address,
      to: recipient,
      executor: executor.client.account.address,
      gasSponsor: gasReserveBefore.sponsorAddress,
      maxGasReimbursement: gasReserveBefore.amountWei,
      nonce,
      deadline,
      chainId: getChainId(),
    },
  });

  const hash = await executor.client.writeContract({
    address: state.giftcard.collection,
    abi: nftArtifact.abi,
    functionName: 'sponsoredTransfer',
    args: [
      bob.address,
      recipient,
      tokenId,
      executor.client.account.address,
      gasReserveBefore.sponsorAddress,
      gasReserveBefore.amountWei,
      deadline,
      signature,
    ],
  });
  await waitFor(hash);

  const gasReserveAfter = await readSponsorGasBalance({
    collection: state.giftcard.collection,
    mintyType: state.giftcard.mintyType,
    tokenId,
  });
  const ownerAfter = (await publicClient.readContract({
    address: state.giftcard.collection,
    abi: nftArtifact.abi,
    functionName: 'ownerOf',
    args: [tokenId],
  })) as Address;
  const bobNativeAfter = await publicClient.getBalance({ address: bob.address });
  const executorNativeAfter = await publicClient.getBalance({
    address: executor.client.account.address,
  });

  writeState({
    ...state,
    giftcard: {
      ...state.giftcard,
      currentOwner: ownerAfter,
    },
  });

  const markdown = toPassedMarkdown({
    collection: state.giftcard.collection,
    tokenId: tokenId.toString(),
    ownerBefore,
    ownerAfter,
    bobAddress: bob.address,
    aliceAddress: alice.address,
    recipient,
    executorAddress: executor.client.account.address,
    executorLabel: executor.label,
    bobNativeBefore,
    bobNativeAfter,
    executorNativeBefore,
    executorNativeAfter,
    gasReserveBefore,
    gasReserveAfter,
    txHash: hash,
  });

  writeFileSync(reportPath, markdown);
  console.log(markdown);
}

function shouldSkipSponsorTransfer(amountWei: bigint) {
  // 02b only executes the four reserve-backed routes:
  // var_A/vault, var_A/direct-NFT, var_A-7702/vault, var_A-7702/direct-NFT.
  // 7702-only and var_B are intentionally not executed here because they are
  // different methods in docs/SPONSOR_GAS_VARIANTS.md, not failed reserve routes.
  const isReserveBackedRoute =
    isReservedGasSponsorType(flowConfig.mint_config.sponsor_gas_type) &&
    (flowConfig.mint_config.reservation_type === 'vault' ||
      flowConfig.mint_config.reservation_type === 'direct-NFT');

  return !isReserveBackedRoute || amountWei === 0n;
}

function resolveExecutor() {
  try {
    return {
      label: 'merchantExecutor',
      client: getWalletClient('merchantExecutor'),
    };
  } catch {
    return {
      label: 'deployer-fallback',
      client: getWalletClient('deployer'),
    };
  }
}

function resolveSponsoredRecipient(): Address {
  const lockedRecipient = flowConfig.paymentCode.lockedRecipient;
  if (lockedRecipient.toLowerCase() !== ZERO_ADDRESS) return lockedRecipient;

  return (
    addressFromEnv('MERCHANT_RECIPIENT_ADDRESS') ??
    addressFromEnv('CHARLIE_ADDRESS') ??
    addressFromEnv('PVT_KEY_MERCHANT_RECIPIENT') ??
    fallbackRecipient
  );
}

function addressFromEnv(envName: string): Address | undefined {
  const value = process.env[envName]?.trim();
  if (!value || !isAddress(value)) return undefined;
  return value as Address;
}

function toPassedMarkdown(input: {
  collection: Address;
  tokenId: string;
  ownerBefore: Address;
  ownerAfter: Address;
  aliceAddress: Address;
  bobAddress: Address;
  recipient: Address;
  executorAddress: Address;
  executorLabel: string;
  bobNativeBefore: bigint;
  bobNativeAfter: bigint;
  executorNativeBefore: bigint;
  executorNativeAfter: bigint;
  gasReserveBefore: Awaited<ReturnType<typeof readCurrentSponsorGasBalance>>;
  gasReserveAfter: Awaited<ReturnType<typeof readCurrentSponsorGasBalance>>;
  txHash: Hex;
}) {
  const reimbursedWei = input.gasReserveBefore.amountWei - input.gasReserveAfter.amountWei;
  return [
    '# 02b Bob Sponsored Transfer Report',
    '',
    `Generated: \`${new Date().toISOString()}\``,
    '',
    '## Result',
    '',
    '- status: `passed`',
    '- meaning: Bob had `0` native gas, signed a sponsored transfer, executor submitted the transaction, and the giftcard sponsor reserve reimbursed executor.',
    '',
    '## 02b Route',
    '',
    '- route: reserve-backed sponsored transfer',
    '- supported combinations: `var_A + vault`, `var_A + direct-NFT`, `var_A-7702 + vault`, `var_A-7702 + direct-NFT`',
    '- not this route: no-sponsor, `7702-only` raw 7702 policy route, `var_B` next-person/merchant-pays route',
    '',
    '## Transfer',
    '',
    `- collection: \`${input.collection}\``,
    `- tokenId: \`${input.tokenId}\``,
    `- Alice / setup sender: \`${input.aliceAddress}\``,
    `- owner before: \`${input.ownerBefore}\``,
    `- Bob: \`${input.bobAddress}\``,
    `- recipient/merchant: \`${input.recipient}\``,
    `- owner after: \`${input.ownerAfter}\``,
    `- executor: \`${input.executorAddress}\` (${input.executorLabel})`,
    `- tx: \`${input.txHash}\``,
    '',
    '## Gas',
    '',
    `- sponsor_gas_type: \`${input.gasReserveBefore.sponsorGasType}\``,
    `- reservation_type: \`${input.gasReserveBefore.reservationType}\``,
    `- reserve location: \`${input.gasReserveBefore.location}\``,
    `- sponsor address: \`${input.gasReserveBefore.sponsorAddress}\``,
    `- reserve before: \`${input.gasReserveBefore.amountWei.toString()}\` wei (${input.gasReserveBefore.amountEth} ETH)`,
    `- reserve after: \`${input.gasReserveAfter.amountWei.toString()}\` wei (${input.gasReserveAfter.amountEth} ETH)`,
    `- reimbursed to executor: \`${reimbursedWei.toString()}\` wei (${formatEther(reimbursedWei)} ETH)`,
    `- Bob native before: \`${input.bobNativeBefore.toString()}\` wei`,
    `- Bob native after: \`${input.bobNativeAfter.toString()}\` wei`,
    `- executor native before: \`${input.executorNativeBefore.toString()}\` wei`,
    `- executor native after: \`${input.executorNativeAfter.toString()}\` wei`,
    '',
  ].join('\n');
}

function toSkippedMarkdown(input: {
  collection: Address;
  tokenId: string;
  ownerBefore: Address;
  aliceAddress: Address;
  bobAddress: Address;
  recipient: Address;
  executorAddress: Address;
  executorLabel: string;
  bobNativeBefore: bigint;
  gasReserveBefore: Awaited<ReturnType<typeof readCurrentSponsorGasBalance>>;
}) {
  return [
    '# 02b Bob Sponsored Transfer Report',
    '',
    `Generated: \`${new Date().toISOString()}\``,
    '',
    '## Result',
    '',
    '- status: `skipped`',
    '- reason: current `mint_config` is not one of the reserve-backed 02b routes, or it has no sponsor reserve to spend. `7702-only` and `var_B` use different execution methods.',
    '',
    '## 02b Route',
    '',
    '- route: reserve-backed sponsored transfer',
    '- supported combinations: `var_A + vault`, `var_A + direct-NFT`, `var_A-7702 + vault`, `var_A-7702 + direct-NFT`',
    '- not executed here: no-sponsor, `7702-only` raw 7702 policy route, `var_B` next-person/merchant-pays route',
    '',
    '## Transfer',
    '',
    `- collection: \`${input.collection}\``,
    `- tokenId: \`${input.tokenId}\``,
    `- Alice / setup sender: \`${input.aliceAddress}\``,
    `- owner before: \`${input.ownerBefore}\``,
    `- Bob: \`${input.bobAddress}\``,
    `- recipient/merchant target: \`${input.recipient}\``,
    `- executor target: \`${input.executorAddress}\` (${input.executorLabel})`,
    '',
    '## Gas',
    '',
    `- sponsor_gas_type: \`${input.gasReserveBefore.sponsorGasType}\``,
    `- reservation_type: \`${input.gasReserveBefore.reservationType}\``,
    `- reserve location: \`${input.gasReserveBefore.location}\``,
    `- reserve before: \`${input.gasReserveBefore.amountWei.toString()}\` wei (${input.gasReserveBefore.amountEth} ETH)`,
    `- Bob native before: \`${input.bobNativeBefore.toString()}\` wei`,
    '',
  ].join('\n');
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
