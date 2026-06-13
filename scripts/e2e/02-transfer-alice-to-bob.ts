import { flowConfig } from './config';
import {
  artifactForMintType,
  getAccount,
  getPublicClient,
  getWalletClient,
  loadArtifact,
  readState,
  resolveInitialRecipient,
  waitFor,
  writeState,
} from './lib';

async function main() {
  const state = readState();
  if (!state.giftcard) {
    throw new Error('Missing minted giftcard. Run flow:mint first.');
  }

  if (!flowConfig.initialTransfer.enabled) {
    console.log('initial transfer disabled');
    return;
  }

  const publicClient = getPublicClient();
  const alice = getAccount('alice');
  const aliceWallet = getWalletClient('alice');
  const recipient = resolveInitialRecipient();
  const nftArtifact = loadArtifact(artifactForMintType(state.giftcard.mintyType));
  const tokenId = BigInt(state.giftcard.tokenId);

  if (flowConfig.initialTransfer.gasMode !== 'no-sponsor') {
    console.log(
      `initial transfer sponsor mode is ${flowConfig.initialTransfer.gasMode}/${flowConfig.mint_config.sponsor_gas_type}; actual sponsored transfer is TBC, script uses Alice transaction for now.`,
    );
  }

  const owner = await publicClient.readContract({
    address: state.giftcard.collection,
    abi: nftArtifact.abi,
    functionName: 'ownerOf',
    args: [tokenId],
  });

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
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
