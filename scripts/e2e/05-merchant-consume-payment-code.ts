import {
  VisibilityPaymentCode,
  decodePaymentCode,
  encodePaymentCodePackageBytes,
  paymentCodeExecutionFunction,
  validatePaymentCodeEnvelope,
} from '../../packages/sdk/payment-code';
import {
  artifactForMintType,
  getCodePrefix,
  getPublicClient,
  getWalletClient,
  loadArtifact,
  readPaymentCode,
  readState,
  waitFor,
  writeState,
} from './lib';

async function main() {
  const state = readState();
  const envelope = decodePaymentCode(readPaymentCode());
  validatePaymentCodeEnvelope(envelope, getCodePrefix());

  if (envelope.intent.visibilityPaymentCode === VisibilityPaymentCode.PrivateFHE) {
    throw new Error('Private/FHE payment-code consume is TBC in the separate FHE gateway variant.');
  }

  const publicClient = getPublicClient();
  const accountArtifact = loadArtifact('Mogate7702Account');
  const nftArtifact = loadArtifact(artifactForMintType(state.giftcard?.mintyType));
  const merchantExecutor = getWalletClient('merchantExecutor');

  const functionName = paymentCodeExecutionFunction(envelope);
  const paymentCodePackage = encodePaymentCodePackageBytes(envelope);

  const beforeOwner = await publicClient.readContract({
    address: envelope.intent.collection,
    abi: nftArtifact.abi,
    functionName: 'ownerOf',
    args: [envelope.intent.tokenId],
  });

  console.log(`before owner: ${beforeOwner}`);
  console.log(`merchant executor: ${merchantExecutor.account.address}`);
  console.log(`calling ${functionName} on holder 7702 account: ${envelope.intent.holder}`);

  const hash = await merchantExecutor.writeContract({
    address: envelope.intent.holder,
    abi: accountArtifact.abi,
    functionName,
    args: [paymentCodePackage],
  });
  await waitFor(hash);

  const afterOwner = await publicClient.readContract({
    address: envelope.intent.collection,
    abi: nftArtifact.abi,
    functionName: 'ownerOf',
    args: [envelope.intent.tokenId],
  });

  console.log(`after owner: ${afterOwner}`);
  console.log(`tx: ${hash}`);

  if (!state.giftcard) return;

  writeState({
    ...state,
    giftcard: {
      ...state.giftcard,
      currentOwner: String(afterOwner) as `0x${string}`,
    },
  });
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
