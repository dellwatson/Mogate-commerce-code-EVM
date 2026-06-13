/**
 * 02 route: Bob writes/executes something against the NFT he received.
 *
 * This is the main step-02 script. It keeps execution knobs local to this file,
 * while tokenId, collection, contracts, network, and accounts still come from
 * the shared e2e config/state.
 *
 * Local config fallback rule:
 * - blank action uses flowConfig.bobNftExecution.action
 * - zero transfer_to uses flowConfig.bobNftExecution.transfer_to
 * - blank executor_role tries merchantExecutor, then deployer
 */
import { type Address, type Hex, formatEther, isAddress, toHex } from 'viem';
import { ZERO_ADDRESS } from '../../packages/sdk/payment-code';
import {
  flowConfig,
  isReservedGasSponsorType,
  type AccountRole,
  type BobNftExecutionAction,
} from './config';
import {
  assertNetworkReady,
  artifactForMintType,
  getAccount,
  getChainId,
  getPublicClient,
  getWalletClient,
  loadArtifact,
  parseEthConfig,
  readCurrentSponsorGasBalance,
  readSponsorGasBalance,
  recentMintedConfigFromState,
  readStateWithRecentMinted,
  setAnvilNativeBalance,
  updateConfigRecentBobExecution,
  updateConfigRecentMinted,
  waitFor,
  writeState,
} from './lib';

type BobExecutionActionConfig = '' | BobNftExecutionAction;
type BobExecutionExecutorRole = '' | Extract<AccountRole, 'deployer' | 'merchantExecutor'>;

const bob_execution_config = {
  // Local override. Leave "" to use flowConfig.bobNftExecution.action.
  action: '' as BobExecutionActionConfig,

  // Local transfer target. ZERO_ADDRESS means use global fallback, then env,
  // then the hardcoded test recipient.
  transfer_to: ZERO_ADDRESS as Address,

  // Leave "" to try merchantExecutor first, then deployer.
  executor_role: '' as BobExecutionExecutorRole,

  // Anvil test mode: Bob should have no native token when executing step 02.
  force_bob_zero_native: true,

  // Human ETH string; converted internally.
  anvil_executor_fund_eth: '1000',
};

const fallbackTransferTarget = '0x000000000000000000000000000000000000bEEF' as Address;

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

const actionCodes = {
  transfer: 1,
  burn: 2,
  unwrap: 3,
} as const satisfies Record<BobNftExecutionAction, number>;

async function main() {
  await assertNetworkReady('02-bob-write-something');
  const state = readStateWithRecentMinted();
  if (!state.giftcard) {
    throw new Error('Missing minted giftcard. Run npm run mint:giftcard first.');
  }

  if (state.giftcard.mintyType !== 'erc721') {
    throw new Error(
      `02 currently supports ERC721Basic for Anvil. ${state.giftcard.mintyType} sponsor execution is Sepolia/TBC.`,
    );
  }

  const publicClient = getPublicClient();
  const bob = getAccount('bob');
  const executionConfig = resolveBobExecutionConfig();
  const executor = resolveExecutor(executionConfig.executorRoles);
  const nftArtifact = loadArtifact(artifactForMintType(state.giftcard.mintyType));
  const tokenId = BigInt(state.giftcard.tokenId);

  console.log('02 Bob NFT execution');
  console.log(`- network: ${state.network} (chainId ${state.chainId})`);
  console.log(`- giftcard: ${state.giftcard.mintyType} / ${state.giftcard.valueMode}`);
  console.log(`- collection: ${state.giftcard.collection}`);
  console.log(`- tokenId: ${state.giftcard.tokenId}`);
  console.log(`- sponsor_gas_type: ${flowConfig.mint_config.sponsor_gas_type || 'none'}`);
  console.log(`- reservation_type: ${flowConfig.mint_config.reservation_type || 'none'}`);
  console.log(`- configured action: ${executionConfig.action}`);
  console.log(`- Bob/holder: ${bob.address}`);
  console.log(`- action target: ${executionConfig.actionTarget}`);
  console.log(`- executor: ${executor.client.account.address} (${executor.label})`);

  const ownerBefore = (await publicClient.readContract({
    address: state.giftcard.collection,
    abi: nftArtifact.abi,
    functionName: 'ownerOf',
    args: [tokenId],
  })) as Address;

  if (ownerBefore.toLowerCase() !== bob.address.toLowerCase()) {
    throw new Error(
      `Bob is not current owner. ownerOf(${tokenId})=${ownerBefore}. Use mint_config.mint_to="bob" or run scripts/e2e/02c-transfer-alice-to-bob.ts first.`,
    );
  }

  if (executionConfig.forceBobZeroNative) {
    await setAnvilNativeBalance(bob.address, '0x0');
  }
  await setAnvilNativeBalance(executor.client.account.address, executionConfig.executorFundHex);

  const bobNativeBefore = await publicClient.getBalance({ address: bob.address });
  const executorNativeBefore = await publicClient.getBalance({
    address: executor.client.account.address,
  });
  const gasReserveBefore = await readCurrentSponsorGasBalance();
  const sponsorExecution = resolveSponsorExecution(gasReserveBefore);

  console.log('gas sponsor state');
  console.log(`- reserve location: ${gasReserveBefore.location}`);
  console.log(`- sponsor address: ${gasReserveBefore.sponsorAddress ?? ZERO_ADDRESS}`);
  console.log(`- reserve before: ${gasReserveBefore.amountWei.toString()} wei (${gasReserveBefore.amountEth} ETH)`);
  console.log(`- Bob native before: ${bobNativeBefore.toString()} wei`);
  console.log(`- sponsor execution route: ${sponsorExecution.route}`);

  if (!sponsorExecution.canExecute) {
    updateConfigRecentBobExecution({
      network: state.network,
      chainId: state.chainId,
      status: 'not-executed',
      executed_at: new Date().toISOString(),
      action: executionConfig.action,
      collection_id: state.giftcard.collection,
      nft_id: state.giftcard.tokenId,
      minty_type: state.giftcard.mintyType,
      giftcard_type: state.giftcard.valueMode,
      holder_bob: bob.address,
      action_target: executionConfig.actionTarget,
      executor: executor.client.account.address,
      executor_role: executor.label,
      owner_before: ownerBefore,
      owner_after: ownerBefore,
      tx_hash: '',
      sponsor_gas_type: flowConfig.mint_config.sponsor_gas_type,
      reservation_type: flowConfig.mint_config.reservation_type,
      sponsor_route: sponsorExecution.route,
      gas_sponsor: sponsorExecution.gasSponsor,
      reserve_location: gasReserveBefore.location,
      reserve_before_wei: gasReserveBefore.amountWei.toString(),
      reserve_after_wei: gasReserveBefore.amountWei.toString(),
      reimbursed_wei: '0',
      reserve_spent_percent: '0.00',
      bob_native_before_wei: bobNativeBefore.toString(),
      bob_native_after_wei: bobNativeBefore.toString(),
      executor_native_before_wei: executorNativeBefore.toString(),
      executor_native_after_wei: executorNativeBefore.toString(),
      executor_tx_cost_wei: '0',
      executor_net_delta_wei: '0',
      failure_reason: sponsorExecution.reason,
    });
    console.log('result');
    console.log('- status: not-executed');
    console.log(`- reason: ${sponsorExecution.reason}`);
    console.log('- updated config.recent_bob_execution');
    return;
  }

  const nonce = (await publicClient.readContract({
    address: state.giftcard.collection,
    abi: nftArtifact.abi,
    functionName: 'sponsoredTransferNonce',
    args: [bob.address],
  })) as bigint;

  const deadline = 0n;
  const request = {
    from: bob.address,
    to: executionConfig.actionTarget,
    tokenId,
    executor: executor.client.account.address,
    gasSponsor: sponsorExecution.gasSponsor,
    action: actionCodes[executionConfig.action],
    maxGasReimbursement: sponsorExecution.maxGasReimbursement,
    deadline,
  };
  const signature = await bob.signTypedData({
    domain: {
      name: 'Mogate ERC721 Basic',
      version: '1',
      chainId: Number(getChainId()),
      verifyingContract: state.giftcard.collection,
    },
    types: sponsoredActionTypes,
    primaryType: 'SponsoredAction',
    message: {
      collection: state.giftcard.collection,
      tokenId,
      from: bob.address,
      to: executionConfig.actionTarget,
      executor: executor.client.account.address,
      gasSponsor: sponsorExecution.gasSponsor,
      action: actionCodes[executionConfig.action],
      maxGasReimbursement: sponsorExecution.maxGasReimbursement,
      nonce,
      deadline,
      chainId: getChainId(),
    },
  });

  const hash = await executor.client.writeContract({
    address: state.giftcard.collection,
    abi: nftArtifact.abi,
    functionName: 'sponsoredExecute',
    args: [request, signature],
  });
  await waitFor(hash);

  const gasReserveAfter = await readSponsorGasBalance({
    collection: state.giftcard.collection,
    mintyType: state.giftcard.mintyType,
    tokenId,
  });
  const ownerAfter = await readOwnerAfterAction({
    collection: state.giftcard.collection,
    abi: nftArtifact.abi,
    tokenId,
  });
  const currentOwner = ownerAfter === 'burned' ? ZERO_ADDRESS : ownerAfter;
  const bobNativeAfter = await publicClient.getBalance({ address: bob.address });
  const executorNativeAfter = await publicClient.getBalance({
    address: executor.client.account.address,
  });

  writeState({
    ...state,
    giftcard: {
      ...state.giftcard,
      currentOwner,
    },
  });
  updateConfigRecentMinted(recentMintedConfigFromState(state, currentOwner));

  const reimbursedWei = gasReserveBefore.amountWei - gasReserveAfter.amountWei;
  const reserveSpentPercent = reserveSpentPercentText(
    reimbursedWei,
    gasReserveBefore.amountWei,
  );
  const executorTxCostWei = executorNativeBefore + reimbursedWei - executorNativeAfter;
  const executorNetDeltaWei = executorNativeAfter - executorNativeBefore;
  updateConfigRecentBobExecution({
    network: state.network,
    chainId: state.chainId,
    status: 'passed',
    executed_at: new Date().toISOString(),
    action: executionConfig.action,
    collection_id: state.giftcard.collection,
    nft_id: state.giftcard.tokenId,
    minty_type: state.giftcard.mintyType,
    giftcard_type: state.giftcard.valueMode,
    holder_bob: bob.address,
    action_target: executionConfig.actionTarget,
    executor: executor.client.account.address,
    executor_role: executor.label,
    owner_before: ownerBefore,
    owner_after: currentOwner,
    tx_hash: hash as Hex,
    sponsor_gas_type: flowConfig.mint_config.sponsor_gas_type,
    reservation_type: flowConfig.mint_config.reservation_type,
    sponsor_route: sponsorExecution.route,
    gas_sponsor: sponsorExecution.gasSponsor,
    reserve_location: gasReserveBefore.location,
    reserve_before_wei: gasReserveBefore.amountWei.toString(),
    reserve_after_wei: gasReserveAfter.amountWei.toString(),
    reimbursed_wei: reimbursedWei.toString(),
    reserve_spent_percent: reserveSpentPercent,
    bob_native_before_wei: bobNativeBefore.toString(),
    bob_native_after_wei: bobNativeAfter.toString(),
    executor_native_before_wei: executorNativeBefore.toString(),
    executor_native_after_wei: executorNativeAfter.toString(),
    executor_tx_cost_wei: executorTxCostWei.toString(),
    executor_net_delta_wei: executorNetDeltaWei.toString(),
    failure_reason: '',
  });
  console.log('result');
  console.log('- status: passed');
  console.log(`- tx: ${hash}`);
  console.log(`- owner before: ${ownerBefore}`);
  console.log(`- owner after: ${ownerAfter}`);
  console.log(`- Bob native after: ${bobNativeAfter.toString()} wei`);
  console.log(`- executor native before: ${executorNativeBefore.toString()} wei`);
  console.log(`- executor native after: ${executorNativeAfter.toString()} wei`);
  console.log('sponsor reserve spend');
  console.log(`- reserve before / total funded: ${gasReserveBefore.amountWei.toString()} wei (${gasReserveBefore.amountEth} ETH)`);
  console.log(`- spent from reserve: ${reimbursedWei.toString()} wei (${formatEther(reimbursedWei)} ETH)`);
  console.log(`- reserve after / remaining: ${gasReserveAfter.amountWei.toString()} wei (${gasReserveAfter.amountEth} ETH)`);
  console.log(`- reserve spent percent: ${reserveSpentPercent}%`);
  console.log(`- executor tx gas cost before reimbursement: ${executorTxCostWei.toString()} wei (${formatEther(executorTxCostWei)} ETH)`);
  console.log(`- executor net native delta after reimbursement: ${executorNetDeltaWei.toString()} wei (${formatEther(executorNetDeltaWei)} ETH)`);
  console.log('- updated config.recent_minted.current_owner');
  console.log('- updated config.recent_bob_execution');
}

function reserveSpentPercentText(spent: bigint, total: bigint) {
  if (total === 0n) return '0.00';
  const basisPoints = (spent * 10000n) / total;
  const whole = basisPoints / 100n;
  const fraction = basisPoints % 100n;
  return `${whole.toString()}.${fraction.toString().padStart(2, '0')}`;
}

async function readOwnerAfterAction(input: {
  collection: Address;
  abi: unknown[];
  tokenId: bigint;
}): Promise<Address | 'burned'> {
  try {
    return (await getPublicClient().readContract({
      address: input.collection,
      abi: input.abi,
      functionName: 'ownerOf',
      args: [input.tokenId],
    })) as Address;
  } catch {
    return 'burned';
  }
}

function resolveBobExecutionConfig() {
  const action = bob_execution_config.action || flowConfig.bobNftExecution.action;
  const configuredTransferTarget =
    bob_execution_config.transfer_to.toLowerCase() !== ZERO_ADDRESS
      ? bob_execution_config.transfer_to
      : flowConfig.bobNftExecution.transfer_to;

  return {
    action,
    actionTarget:
      action === 'transfer'
        ? resolveTransferTarget(configuredTransferTarget)
        : ZERO_ADDRESS as Address,
    forceBobZeroNative: bob_execution_config.force_bob_zero_native,
    executorRoles: resolveExecutorRoles(),
    executorFundHex: toHex(
      parseEthConfig(
        'bob_execution_config.anvil_executor_fund_eth',
        bob_execution_config.anvil_executor_fund_eth,
      ),
    ),
  };
}

function resolveSponsorExecution(gasReserveBefore: Awaited<ReturnType<typeof readCurrentSponsorGasBalance>>) {
  const sponsorType = flowConfig.mint_config.sponsor_gas_type;
  const reserveBackedRoute =
    isReservedGasSponsorType(sponsorType) &&
    (flowConfig.mint_config.reservation_type === 'vault' ||
      flowConfig.mint_config.reservation_type === 'direct-NFT');

  if (reserveBackedRoute && gasReserveBefore.amountWei > 0n && gasReserveBefore.sponsorAddress) {
    return {
      canExecute: true as const,
      route: 'reserve-backed reimbursement',
      gasSponsor: gasReserveBefore.sponsorAddress,
      maxGasReimbursement: gasReserveBefore.amountWei,
      reason: '',
    };
  }

  if (sponsorType === 'var_B') {
    return {
      canExecute: true as const,
      route: 'var_B next-person/merchant pays',
      gasSponsor: ZERO_ADDRESS as Address,
      maxGasReimbursement: 0n,
      reason: '',
    };
  }

  if (sponsorType === '7702-only') {
    return {
      canExecute: false as const,
      route: '7702-only',
      gasSponsor: ZERO_ADDRESS as Address,
      maxGasReimbursement: 0n,
      reason: '7702-only is a raw delegated execution/policy route and is not executed by this Anvil signed-action fallback.',
    };
  }

  return {
    canExecute: false as const,
    route: 'none',
    gasSponsor: ZERO_ADDRESS as Address,
    maxGasReimbursement: 0n,
    reason: 'No sponsored execution route is configured for Bob with zero native gas.',
  };
}

function resolveTransferTarget(configured: Address): Address {
  if (configured.toLowerCase() !== ZERO_ADDRESS) return configured;

  return (
    addressFromEnv('MERCHANT_RECIPIENT_ADDRESS') ??
    addressFromEnv('CHARLIE_ADDRESS') ??
    accountAddress('merchantRecipient') ??
    fallbackTransferTarget
  );
}

function resolveExecutorRoles() {
  if (bob_execution_config.executor_role) return [bob_execution_config.executor_role];
  return ['merchantExecutor', 'deployer'] as const;
}

function resolveExecutor(roles: readonly Extract<AccountRole, 'deployer' | 'merchantExecutor'>[]) {
  const errors: string[] = [];
  for (const role of roles) {
    try {
      return {
        label: role,
        client: getWalletClient(role),
      };
    } catch (error) {
      errors.push(`${role}: ${errorSummary(error)}`);
    }
  }

  throw new Error(`Unable to resolve Bob execution executor. ${errors.join('; ')}`);
}

function addressFromEnv(envName: string): Address | undefined {
  const value = process.env[envName]?.trim();
  if (!value || !isAddress(value)) return undefined;
  return value as Address;
}

function accountAddress(role: AccountRole): Address | undefined {
  try {
    return getAccount(role).address;
  } catch {
    return undefined;
  }
}

function errorSummary(error: unknown) {
  const err = error as { shortMessage?: string; details?: string; message?: string };
  const message = err.shortMessage ?? err.details ?? err.message ?? String(error);
  return message.split('\n')[0] ?? message;
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
