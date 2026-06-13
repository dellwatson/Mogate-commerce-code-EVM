import { type Address } from "viem";
import {
  PAYMENT_INTENT_TYPES,
  PaymentCodeGenerationMode,
  VisibilityPaymentCode,
  ZERO_ADDRESS,
  createOnchainActivatedEnvelope,
  createPaymentCodeSecret,
  createSignatureOnlyEnvelope,
  encodePaymentCode,
  paymentCodeDomain,
  withPaymentCodeSecret,
} from "../../packages/sdk/payment-code";
import { flowConfig, type AccountRole } from "./config";
import {
  artifactForMintType,
  getChainId,
  getCodePrefix,
  getAccount,
  getPublicClient,
  getWalletClient,
  loadArtifact,
  parseExpirySeconds,
  readState,
  resolveGasLimit,
  resolveSponsorMode,
  waitFor,
  writePaymentCode,
  writeState,
} from "./lib";

const holderRoles: AccountRole[] = ["alice", "bob"];

const generate_config = {
  // choices
};

async function main() {
  const state = readState();
  if (
    !state.contracts.paymentCodeGateway ||
    !state.giftcard
  ) {
    throw new Error("Missing giftcard/gateway state. Run flow:mint first.");
  }

  const publicClient = getPublicClient();
  const nftArtifact = loadArtifact(artifactForMintType(state.giftcard.mintyType));
  const tokenId = BigInt(state.giftcard.tokenId);

  const currentOwner = (await publicClient.readContract({
    address: state.giftcard.collection,
    abi: nftArtifact.abi,
    functionName: "ownerOf",
    args: [tokenId],
  })) as Address;

  const holderRole = holderRoles.find(
    (role) =>
      getAccount(role).address.toLowerCase() === currentOwner.toLowerCase(),
  );
  if (!holderRole) {
    throw new Error(
      `No configured private key for current holder ${currentOwner}`,
    );
  }

  const paymentCodeSecret = createPaymentCodeSecret();
  const isFree = flowConfig.paymentCode.recipientMode === "free";
  const lockedRecipient =
    flowConfig.paymentCode.lockedRecipient === ZERO_ADDRESS
      ? getAccount("merchantRecipient").address
      : flowConfig.paymentCode.lockedRecipient;
  const visibilityPaymentCode = resolveVisibility(isFree);
  const expiryDeltaSeconds = parseExpirySeconds(flowConfig.paymentCode.expiry);
  const expiry =
    expiryDeltaSeconds === 0n
      ? 0n
      : BigInt(Math.floor(Date.now() / 1000)) + expiryDeltaSeconds;

  if (isFree && visibilityPaymentCode === VisibilityPaymentCode.PrivateFHE) {
    console.log(
      "free recipient + auto visibility => Private/FHE. Current public gateway can validate/generate but not consume FHE mode yet.",
    );
  }

  const intent = withPaymentCodeSecret(
    {
      collection: state.giftcard.collection,
      tokenId,
      holder: currentOwner,
      recipient: isFree ? ZERO_ADDRESS : lockedRecipient,
      nonce: BigInt(Date.now()),
      expiry,
      chainId: getChainId(),
      rulesHash: flowConfig.paymentCode.rulesHash,
      visibilityPaymentCode,
      sponsorMode: resolveSponsorMode(),
      gasReimbursementLimit: resolveGasLimit(),
    },
    paymentCodeSecret,
  );

  const domain = paymentCodeDomain(
    getChainId(),
    state.contracts.paymentCodeGateway,
  );
  let encoded: string;

  if (
    flowConfig.paymentCode.generationMode ===
    PaymentCodeGenerationMode.SignatureOnly
  ) {
    const holderWallet = getWalletClient(holderRole);
    const holderSignature = await holderWallet.signTypedData({
      account: holderWallet.account,
      domain,
      types: PAYMENT_INTENT_TYPES,
      primaryType: "PaymentIntent",
      message: intent,
    });

    encoded = encodePaymentCode(
      createSignatureOnlyEnvelope({
        network: getCodePrefix(),
        paymentCodeGateway: state.contracts.paymentCodeGateway,
        intent,
        paymentCodeSecret,
        holderSignature,
      }),
    );
  } else {
    const accountArtifact = loadArtifact("Mogate7702Account");
    const sponsorWallet = getWalletClient("merchantExecutor");
    const hash = await sponsorWallet.writeContract({
      address: currentOwner,
      abi: accountArtifact.abi,
      functionName: "generatePaymentCode",
      args: [state.contracts.paymentCodeGateway, intent],
    });
    await waitFor(hash);

    encoded = encodePaymentCode(
      createOnchainActivatedEnvelope({
        network: getCodePrefix(),
        paymentCodeGateway: state.contracts.paymentCodeGateway,
        intent,
        paymentCodeSecret,
      }),
    );
  }

  writePaymentCode(encoded);
  writeState({
    ...state,
    giftcard: {
      ...state.giftcard,
      currentOwner,
    },
    paymentCode: {
      encoded,
      generationMode: flowConfig.paymentCode.generationMode,
      holder: currentOwner,
    },
  });

  console.log(
    `generated ${flowConfig.paymentCode.generationMode} payment code for token ${tokenId.toString()}`,
  );
  console.log(encoded);
}

function resolveVisibility(isFree: boolean) {
  const configured = flowConfig.paymentCode.visibilityPaymentCode;
  if (configured !== "auto") return configured;
  return isFree
    ? VisibilityPaymentCode.PrivateFHE
    : VisibilityPaymentCode.Public;
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
