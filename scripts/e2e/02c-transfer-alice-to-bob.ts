import {
  assertNetworkReady,
  artifactForMintType,
  getAccount,
  getPublicClient,
  getWalletClient,
  loadArtifact,
  recentMintedConfigFromState,
  readStateWithRecentMinted,
  updateConfigRecentMinted,
  waitFor,
  writeState,
} from './lib';

const handoff_config = {
  enabled: true,
  recipient: 'bob' as const,
  gasMode: 'no-sponsor' as 'no-sponsor' | 'sponsor-gas-tbc',
};

async function main() {
  await assertNetworkReady('02c-transfer-alice-to-bob');
  const state = readStateWithRecentMinted();
  if (!state.giftcard) {
    throw new Error('Missing minted giftcard. Run flow:mint first.');
  }

  if (!handoff_config.enabled) {
    console.log('initial transfer disabled');
    return;
  }

  const publicClient = getPublicClient();
  const alice = getAccount('alice');
  const bob = getAccount('bob');
  const aliceWallet = getWalletClient('alice');
  const recipient = resolveHandoffRecipient();
  const nftArtifact = loadArtifact(artifactForMintType(state.giftcard.mintyType));
  const tokenId = BigInt(state.giftcard.tokenId);

  console.log('02c Alice -> Bob handoff');
  console.log(`- network: ${state.network} (chainId ${state.chainId})`);
  console.log(`- collection: ${state.giftcard.collection}`);
  console.log(`- tokenId: ${state.giftcard.tokenId}`);
  console.log(`- Alice: ${alice.address}`);
  console.log(`- Bob: ${bob.address}`);
  console.log(`- recipient: ${recipient.role} (${recipient.address})`);

  if (handoff_config.gasMode !== 'no-sponsor') {
    console.log(
      `02c handoff gas mode is ${handoff_config.gasMode}; actual sponsored handoff is TBC, script uses Alice transaction for now.`,
    );
  }

  const owner = await publicClient.readContract({
    address: state.giftcard.collection,
    abi: nftArtifact.abi,
    functionName: 'ownerOf',
    args: [tokenId],
  });

  if (String(owner).toLowerCase() === bob.address.toLowerCase()) {
    console.log(
      `02c handoff skipped: token ${tokenId.toString()} is already owned by Bob (${bob.address}).`,
    );
    return;
  }

  if (String(owner).toLowerCase() !== alice.address.toLowerCase()) {
    throw new Error(`Alice is not current owner. ownerOf(${tokenId})=${owner}`);
  }

  const hash = await aliceWallet.writeContract({
    address: state.giftcard.collection,
    abi: nftArtifact.abi,
    functionName: 'transferFrom',
    args: [alice.address, recipient.address, tokenId],
  });
  await waitFor(hash);

  console.log(`transferred token ${tokenId.toString()} from Alice to ${recipient.role}: ${recipient.address}`);

  writeState({
    ...state,
    giftcard: {
      ...state.giftcard,
      currentOwner: recipient.address,
    },
  });
  updateConfigRecentMinted(recentMintedConfigFromState(state, recipient.address));
  console.log('- updated config.recent_minted.current_owner');
}

function resolveHandoffRecipient() {
  if (handoff_config.recipient === 'bob') {
    const account = getAccount('bob');
    return { role: 'bob', address: account.address };
  }

  throw new Error(`Unsupported 02c handoff recipient: ${handoff_config.recipient}`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
