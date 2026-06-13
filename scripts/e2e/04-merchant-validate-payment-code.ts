import {
  PaymentCodeGenerationMode,
  decodePaymentCode,
  isExpired,
  isLockedRecipient,
  validatePaymentCodeEnvelope,
} from '../../packages/sdk/payment-code';
import {
  assertNetworkReady,
  artifactForMintType,
  canUseDirectNftReserve,
  getChainId,
  getCodePrefix,
  getNetworkTarget,
  getPublicClient,
  loadArtifact,
  readPaymentCode,
  readStateWithRecentMinted,
  type FlowState,
} from './lib';

async function main() {
  await assertNetworkReady('04-merchant-validate-payment-code');
  const state = readStateWithRecentMinted();
  const code = readPaymentCode();
  const envelope = decodePaymentCode(code);

  validatePaymentCodeEnvelope(envelope, getCodePrefix());

  console.log('04 merchant validate payment code');
  console.log(`- network: ${getNetworkTarget()} (chainId ${getChainId().toString()})`);
  console.log(`- code network prefix: ${envelope.network}`);
  console.log(`- paymentCodeGateway: ${envelope.paymentCodeGateway}`);
  console.log(`- collection: ${envelope.intent.collection}`);
  console.log(`- tokenId: ${envelope.intent.tokenId.toString()}`);
  console.log(`- holder in code: ${envelope.intent.holder}`);
  console.log(`- recipient in code: ${envelope.intent.recipient}`);
  console.log(`- generationMode: ${envelope.generationMode}`);

  const publicClient = getPublicClient();
  const nftArtifact = loadArtifact(artifactForMintType(state.giftcard?.mintyType));
  const gatewayArtifact = loadArtifact('MogatePaymentCodeGateway7702');

  const owner = await publicClient.readContract({
    address: envelope.intent.collection,
    abi: nftArtifact.abi,
    functionName: 'ownerOf',
    args: [envelope.intent.tokenId],
  });

  let tokenUri = '';
  try {
    tokenUri = await publicClient.readContract({
      address: envelope.intent.collection,
      abi: nftArtifact.abi,
      functionName: 'tokenURI',
      args: [envelope.intent.tokenId],
    }) as string;
  } catch {
    tokenUri = 'TBC: tokenURI unavailable on this NFT';
  }

  const codeHash = await publicClient.readContract({
    address: envelope.paymentCodeGateway,
    abi: gatewayArtifact.abi,
    functionName: 'hashPaymentIntent',
    args: [envelope.intent],
  });

  const generated = await publicClient.readContract({
    address: envelope.paymentCodeGateway,
    abi: gatewayArtifact.abi,
    functionName: 'codeGenerated',
    args: [codeHash],
  });

  const consumed = await publicClient.readContract({
    address: envelope.paymentCodeGateway,
    abi: gatewayArtifact.abi,
    functionName: 'codeConsumed',
    args: [codeHash],
  });

  const funded = await readFundedBalances(state, envelope.intent.collection, envelope.intent.tokenId);

  const summary = {
    ok: true,
    tokenId: envelope.intent.tokenId.toString(),
    collection: envelope.intent.collection,
    metadataUri: tokenUri,
    currentOwner: owner,
    holderInCode: envelope.intent.holder,
    currentHolderMatchesCode: String(owner).toLowerCase() === envelope.intent.holder.toLowerCase(),
    recipient: envelope.intent.recipient,
    recipientRule: isLockedRecipient(envelope.intent) ? 'locked' : 'unlocked/free; executor receives',
    generationMode: envelope.generationMode,
    onchainGenerated:
      envelope.generationMode === PaymentCodeGenerationMode.OnchainActivated ? generated : 'not required',
    consumed,
    expired: isExpired(envelope.intent),
    expiry: envelope.intent.expiry === 0n ? 'none' : envelope.intent.expiry.toString(),
    visibilityPaymentCode: envelope.intent.visibilityPaymentCode,
    sponsorMode: envelope.intent.sponsorMode,
    gasReimbursementLimit: envelope.intent.gasReimbursementLimit.toString(),
    funded,
  };

  console.log(JSON.stringify(summary, null, 2));
}

async function readFundedBalances(
  state: FlowState,
  collection: `0x${string}`,
  tokenId: bigint,
) {
  const publicClient = getPublicClient();

  let gasReserveWei: string | undefined;
  if (state.contracts.gasSponsorVault) {
    const gasVaultArtifact = loadArtifact('MogateGasSponsorVault');
    try {
      const gasReserve = await publicClient.readContract({
        address: state.contracts.gasSponsorVault,
        abi: gasVaultArtifact.abi,
        functionName: 'gasReserve',
        args: [collection, tokenId],
      });
      gasReserveWei = String(gasReserve);
    } catch {
      gasReserveWei = 'TBC/gas vault read failed';
    }
  }

  if (canUseDirectNftReserve(state.giftcard?.mintyType)) {
    const directReserveArtifact = loadArtifact(artifactForMintType(state.giftcard?.mintyType));
    const gasReserve = await publicClient.readContract({
      address: collection,
      abi: directReserveArtifact.abi,
      functionName: 'gasReserve',
      args: [collection, tokenId],
    });
    gasReserveWei = String(gasReserve);
  }

  if (!state.contracts.centralVault) {
    return {
      nativeBalanceWei: 'TBC/no funded vault configured',
      gasReserveWei: gasReserveWei ?? 'TBC/no gas sponsor reserve configured',
    };
  }

  const vaultArtifact = loadArtifact('MogateCentralVault');

  const nativeBalance = await publicClient.readContract({
    address: state.contracts.centralVault,
    abi: vaultArtifact.abi,
    functionName: 'nativeBalance',
    args: [collection, tokenId],
  });

  const gasReserve = await publicClient.readContract({
    address: state.contracts.centralVault,
    abi: vaultArtifact.abi,
    functionName: 'gasReserve',
    args: [collection, tokenId],
  });

  return {
    nativeBalanceWei: String(nativeBalance),
    gasReserveWei: gasReserveWei ?? String(gasReserve),
  };
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
