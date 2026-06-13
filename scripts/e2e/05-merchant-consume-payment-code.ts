import { createWalletClient, http } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import {
  VisibilityPaymentCode,
  ZERO_ADDRESS,
  decodePaymentCode,
  encodePaymentCodePackageBytes,
  isLockedRecipient,
  paymentCodeExecutionFunction,
  validatePaymentCodeEnvelope,
} from "../../packages/sdk/payment-code";
import { flowConfig } from "./config";
import {
  assertNetworkReady,
  artifactForMintType,
  getChain,
  getChainId,
  getCodePrefix,
  getNetworkTarget,
  getPublicClient,
  getRpcUrl,
  loadArtifact,
  normalizePrivateKey,
  readPaymentCode,
  recentMintedConfigFromState,
  readStateWithRecentMinted,
  updateConfigRecentMerchantConsumption,
  updateConfigRecentMinted,
  waitFor,
  writeState,
} from "./lib";

async function main() {
  await assertNetworkReady("05-merchant-consume-payment-code");
  const state = readStateWithRecentMinted();
  const envelope = decodePaymentCode(readPaymentCode());
  validatePaymentCodeEnvelope(envelope, getCodePrefix());

  if (
    envelope.intent.visibilityPaymentCode === VisibilityPaymentCode.PrivateFHE
  ) {
    throw new Error(
      "Private/FHE payment-code consume is TBC in the separate FHE gateway variant.",
    );
  }

  const publicClient = getPublicClient();
  const accountArtifact = loadArtifact("Mogate7702Account");
  const nftArtifact = loadArtifact(
    artifactForMintType(state.giftcard?.mintyType),
  );
  const merchantExecutor = getMerchantExecutorWallet();
  const merchantRecipient = flowConfig.merchant_consume.recipient;

  const functionName = paymentCodeExecutionFunction(envelope);
  const paymentCodePackage = encodePaymentCodePackageBytes(envelope);
  const lockedRecipient = isLockedRecipient(envelope.intent);
  const expectedRecipient = lockedRecipient
    ? envelope.intent.recipient
    : merchantExecutor.account.address;

  if (!envelope.authorization7702) {
    throw new Error(
      [
        "Payment code is missing EIP-7702 authorization.",
        "Current merchant consume must use EIP-7702, so regenerate the code with 03 after mogate7702Account is deployed/configured.",
      ].join("\n"),
    );
  }

  console.log("05 merchant consume payment code");
  console.log(
    `- network: ${getNetworkTarget()} (chainId ${getChainId().toString()})`,
  );
  console.log(
    `- giftcard: ${state.giftcard?.mintyType ?? "unknown"} / ${state.giftcard?.valueMode ?? "unknown"}`,
  );
  console.log(`- paymentCodeGateway: ${envelope.paymentCodeGateway}`);
  console.log(`- collection: ${envelope.intent.collection}`);
  console.log(`- tokenId: ${envelope.intent.tokenId.toString()}`);
  console.log(`- holder 7702 account: ${envelope.intent.holder}`);
  console.log(`- merchant executor: ${merchantExecutor.account.address}`);
  console.log(`- merchant recipient: ${merchantRecipient}`);
  console.log(
    `- code recipient rule: ${lockedRecipient ? "locked; code recipient must match merchant recipient" : "unlocked/free; current contract sends to executor"}`,
  );
  console.log(
    `- expected NFT recipient from decoded code: ${expectedRecipient}`,
  );
  console.log(
    `- sponsor_by_merchant: ${flowConfig.merchant_consume.sponsor_by_merchant}`,
  );
  console.log(`- execution function: ${functionName}`);

  if (sameAddress(merchantRecipient, ZERO_ADDRESS)) {
    throw new Error(
      "merchant_consume.recipient must be a real merchant recipient address. ZERO_ADDRESS only belongs inside the payment code for unlocked/free mode.",
    );
  }

  if (!sameAddress(merchantRecipient, expectedRecipient)) {
    throw new Error(
      [
        "Merchant recipient preflight failed.",
        `merchant_consume.recipient: ${merchantRecipient}`,
        `decoded/contract recipient: ${expectedRecipient}`,
        lockedRecipient
          ? "Locked code requires merchant_consume.recipient to equal the recipient embedded in the payment code."
          : "Unlocked/free code with a separate recipient is TBC; current contract sends the NFT to executor/msg.sender.",
      ].join("\n"),
    );
  }

  const merchantNativeBefore = await publicClient.getBalance({
    address: merchantExecutor.account.address,
  });
  const beforeOwner = await publicClient.readContract({
    address: envelope.intent.collection,
    abi: nftArtifact.abi,
    functionName: "ownerOf",
    args: [envelope.intent.tokenId],
  });

  console.log(`- owner before: ${beforeOwner}`);

  const hash = await merchantExecutor.writeContract({
    address: envelope.intent.holder,
    abi: accountArtifact.abi,
    functionName,
    args: [paymentCodePackage],
    authorizationList: [envelope.authorization7702],
  });
  await waitFor(hash);
  const receipt = await publicClient.getTransactionReceipt({ hash });

  const afterOwner = await publicClient.readContract({
    address: envelope.intent.collection,
    abi: nftArtifact.abi,
    functionName: "ownerOf",
    args: [envelope.intent.tokenId],
  });

  console.log("result");
  console.log(`- tx: ${hash}`);
  console.log(`- owner after: ${afterOwner}`);
  const merchantNativeAfter = await publicClient.getBalance({
    address: merchantExecutor.account.address,
  });
  const gasPrice = receipt.effectiveGasPrice ?? 0n;
  const merchantTxCost = receipt.gasUsed * gasPrice;
  console.log(
    `- merchant native before: ${merchantNativeBefore.toString()} wei`,
  );
  console.log(`- merchant native after: ${merchantNativeAfter.toString()} wei`);
  console.log(`- merchant tx gas cost: ${merchantTxCost.toString()} wei`);

  if (!state.giftcard) return;

  writeState({
    ...state,
    giftcard: {
      ...state.giftcard,
      currentOwner: String(afterOwner) as `0x${string}`,
    },
  });
  updateConfigRecentMinted(
    recentMintedConfigFromState(state, String(afterOwner) as `0x${string}`),
  );
  updateConfigRecentMerchantConsumption({
    network: getNetworkTarget(),
    chainId: getChainId().toString(),
    status: "passed",
    consumed_at: new Date().toISOString(),
    paymentCodeGateway: envelope.paymentCodeGateway,
    collection: envelope.intent.collection,
    tokenId: envelope.intent.tokenId.toString(),
    holder: envelope.intent.holder,
    recipient: String(afterOwner) as `0x${string}`,
    executor: merchantExecutor.account.address,
    owner_before: String(beforeOwner) as `0x${string}`,
    owner_after: String(afterOwner) as `0x${string}`,
    tx_hash: hash,
    merchant_native_before_wei: merchantNativeBefore.toString(),
    merchant_native_after_wei: merchantNativeAfter.toString(),
    merchant_tx_cost_wei: merchantTxCost.toString(),
    gas_reimbursed_wei: "TBC: parse GasReimbursed event",
    failure_reason: "",
  });
  console.log("- updated config.recent_minted.current_owner");
  console.log("- updated config.recent_merchant_consumption");
}

function sameAddress(a: string, b: string) {
  return a.toLowerCase() === b.toLowerCase();
}

function getMerchantExecutorWallet() {
  const privateKey = normalizePrivateKey(
    flowConfig.merchant_consume.executor,
    "merchant_consume.executor / PVT_KEY_MERCHANT_EXECUTOR",
  );
  if (!privateKey) {
    throw new Error(
      [
        "merchant_consume.executor is required.",
        "Set it directly in config as:",
        "  executor: process.env.PVT_KEY_MERCHANT_EXECUTOR",
        "and put PVT_KEY_MERCHANT_EXECUTOR in .env or your shell.",
      ].join("\n"),
    );
  }

  return createWalletClient({
    account: privateKeyToAccount(privateKey),
    chain: getChain(),
    transport: http(getRpcUrl()),
  });
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
