import { type Address, formatEther } from "viem";
import { signAuthorization } from "viem/actions";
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
  assertNetworkReady,
  artifactForMintType,
  configAddress,
  getChainId,
  getCodePrefix,
  getNetworkTarget,
  getAccount,
  getContractAddresses,
  getPaymentCodePath,
  getPublicClient,
  getWalletClient,
  loadArtifact,
  parseExpirySeconds,
  readCurrentSponsorGasBalance,
  readStateWithRecentMinted,
  resolveGasLimit,
  resolveSponsorMode,
  updateConfigRecentGeneratedCode,
  waitFor,
  writePaymentCode,
  writeState,
} from "./lib";

const holderRoles: AccountRole[] = ["alice", "bob"];

async function main() {
  await assertNetworkReady('03-bob-generate-payment-code');
  const state = readStateWithRecentMinted();
  if (!state.giftcard) {
    throw new Error("Missing recent minted giftcard. Run 01-mint-giftcard first.");
  }

  const publicClient = getPublicClient();
  const generationMode = resolvePaymentCodeGenerationMode();
  const nftArtifact = loadArtifact(artifactForMintType(state.giftcard.mintyType));
  const tokenId = BigInt(state.giftcard.tokenId);

  console.log("03 generate payment code");
  console.log(`- network: ${getNetworkTarget()} (chainId ${getChainId().toString()})`);
  console.log(`- giftcard: ${state.giftcard.mintyType} / ${state.giftcard.valueMode}`);
  console.log(`- collection: ${state.giftcard.collection}`);
  console.log(`- tokenId: ${state.giftcard.tokenId}`);
  console.log(`- generation_route: ${flowConfig.paymentCode.generation_route}`);
  console.log(`- recipient: ${flowConfig.paymentCode.recipient}`);
  console.log(`- recipient rule: ${isUnlockedRecipient(flowConfig.paymentCode.recipient) ? 'unlocked/free' : 'locked'}`);
  console.log(`- visibilityPaymentCode: ${flowConfig.paymentCode.visibilityPaymentCode}`);
  console.log(`- expiry config: ${flowConfig.paymentCode.expiry}`);
  console.log(`- rulesHash: ${flowConfig.paymentCode.rulesHash}`);
  console.log(`- sponsor_gas_type source: ${flowConfig.mint_config.sponsor_gas_type || 'none'}`);
  console.log(`- merchant_sponsor (var_B system): ${flowConfig.paymentCode.merchant_sponsor ? 'enabled' : 'disabled'}`);
  if (flowConfig.paymentCode.merchant_sponsor && flowConfig.mint_config.sponsor_gas_type) {
    console.log(
      `- sponsor override: merchant_sponsor=true, so signed sponsorMode will be recipient/merchant-pays even though mint_config has ${flowConfig.mint_config.sponsor_gas_type}`,
    );
  }
  console.log(`- config current_owner: ${state.giftcard.currentOwner}`);

  const currentOwner = (await publicClient.readContract({
    address: state.giftcard.collection,
    abi: nftArtifact.abi,
    functionName: "ownerOf",
    args: [tokenId],
  })) as Address;
  console.log(`- chain ownerOf(tokenId): ${currentOwner}`);

  const configuredHolderRole = holderRoles.find(
    (role) =>
      getAccount(role).address.toLowerCase() === state.giftcard!.currentOwner.toLowerCase(),
  );
  if (!configuredHolderRole) {
    throw new Error(
      [
        `Cannot generate payment code for tokenId ${state.giftcard.tokenId}.`,
        `Config recent_minted.current_owner is ${state.giftcard.currentOwner}, not Alice/Bob.`,
        '',
        'This means the configured giftcard has already left Bob/Alice, usually because step 02 transferred it.',
        'Programmable payment code must be generated before Bob transfers/unwraps/burns the giftcard.',
        '',
        'Next step: mint a fresh giftcard with 01, then run 03 before 02.',
      ].join('\n'),
    );
  }

  const holderRole = holderRoles.find(
    (role) =>
      getAccount(role).address.toLowerCase() === currentOwner.toLowerCase(),
  );
  if (!holderRole) {
    throw new Error(
      [
        `Cannot generate payment code for tokenId ${state.giftcard.tokenId}.`,
        `Current owner is ${currentOwner}, but configured holder keys only exist for Alice/Bob.`,
        '',
        'This usually means step 02 already transferred the NFT away.',
        'Programmable payment code must be generated before Bob transfers/unwraps/burns the giftcard.',
        '',
        'Next step: mint a fresh giftcard with 01, then run 03 before 02.',
      ].join('\n'),
    );
  }

  const paymentCodeGateway = resolvePaymentCodeGateway(state);
  const mogate7702Account = resolveMogate7702Account(state);
  console.log(`- paymentCodeGateway: ${paymentCodeGateway}`);
  console.log(`- mogate7702Account: ${mogate7702Account}`);

  const paymentCodeSecret = createPaymentCodeSecret();
  const isFree = isUnlockedRecipient(flowConfig.paymentCode.recipient);
  const recipient = flowConfig.paymentCode.recipient;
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

  const sponsorMode = resolveSponsorMode();
  const gasReimbursementLimit = resolveGasLimit();

  console.log(`- current holder: ${currentOwner} (${holderRole})`);
  console.log(`- resolved recipient: ${recipient}`);
  console.log(`- resolved visibilityPaymentCode: ${visibilityPaymentCode}`);
  console.log(`- resolved signed sponsorMode: ${sponsorMode}`);
  console.log(`- reimbursementLimit: ${gasReimbursementLimit.toString()} wei (${formatEther(gasReimbursementLimit)} ETH)`);
  console.log(`- expiry: ${expiry === 0n ? "none" : expiry.toString()}`);

  const intent = withPaymentCodeSecret(
    {
      collection: state.giftcard.collection,
      tokenId,
      holder: currentOwner,
      recipient,
      nonce: BigInt(Date.now()),
      expiry,
      chainId: getChainId(),
      rulesHash: flowConfig.paymentCode.rulesHash,
      visibilityPaymentCode,
      sponsorMode,
      gasReimbursementLimit,
    },
    paymentCodeSecret,
  );

  const domain = paymentCodeDomain(
    getChainId(),
    paymentCodeGateway,
  );
  let encoded: string;

  if (generationMode === PaymentCodeGenerationMode.SignatureOnly) {
    if (mogate7702Account === ZERO_ADDRESS) {
      throw new Error(
        [
          "Missing mogate7702Account implementation address.",
          "Current offchain generation is intentionally EIP-712 + EIP-7702.",
          "Deploy/configure Mogate7702Account first so merchant consume can use authorizationList.",
          "This does not deploy or replace ERC721MG.",
        ].join("\n"),
      );
    }

    const holderWallet = getWalletClient(holderRole);
    const holderSignature = await holderWallet.signTypedData({
      account: holderWallet.account,
      domain,
      types: PAYMENT_INTENT_TYPES,
      primaryType: "PaymentIntent",
      message: intent,
    });
    const authorization7702 = await signAuthorization(holderWallet, {
      account: holderWallet.account,
      contractAddress: mogate7702Account,
      executor: getAccount("merchantExecutor").address,
    });

    encoded = encodePaymentCode(
      createSignatureOnlyEnvelope({
        network: getCodePrefix(),
        paymentCodeGateway,
        intent,
        paymentCodeSecret,
        holderSignature,
        authorization7702,
      }),
    );
  } else {
    await ensureOnchainGenerationCanBeSubmitted(currentOwner);

    const accountArtifact = loadArtifact("Mogate7702Account");
    const sponsorWallet = getWalletClient("merchantExecutor");
    const hash = await sponsorWallet.writeContract({
      address: currentOwner,
      abi: accountArtifact.abi,
      functionName: "generatePaymentCode",
      args: [paymentCodeGateway, intent],
    });
    await waitFor(hash);

    encoded = encodePaymentCode(
      createOnchainActivatedEnvelope({
        network: getCodePrefix(),
        paymentCodeGateway,
        intent,
        paymentCodeSecret,
      }),
    );
  }

  writePaymentCode(encoded);
  const paymentCodePath = getPaymentCodePath();
  writeState({
    ...state,
    giftcard: {
      ...state.giftcard,
      currentOwner,
    },
    paymentCode: {
      encoded,
      generationMode,
      holder: currentOwner,
    },
  });
  updateConfigRecentGeneratedCode({
    network: getNetworkTarget(),
    chainId: getChainId().toString(),
    generation_route: flowConfig.paymentCode.generation_route,
    code_file: paymentCodePath,
    code_preview: previewCode(encoded),
    paymentCodeGateway,
    collection: state.giftcard.collection,
    tokenId: tokenId.toString(),
    holder: currentOwner,
    recipient: intent.recipient,
    visibilityPaymentCode,
    expiry: expiry === 0n ? "none" : expiry.toString(),
    rulesHash: flowConfig.paymentCode.rulesHash,
    signedSponsorMode: sponsorMode,
    reimbursementLimitEth: formatEther(gasReimbursementLimit),
  });

  console.log("result");
  console.log(`- generated: ${generationMode}`);
  console.log(`- code file: ${paymentCodePath}`);
  console.log(`- code preview: ${previewCode(encoded)}`);
  console.log("- updated config.recent_generated_code");
  console.log(encoded);
}

function resolvePaymentCodeGenerationMode() {
  return flowConfig.paymentCode.generation_route === "offchain"
    ? PaymentCodeGenerationMode.SignatureOnly
    : PaymentCodeGenerationMode.OnchainActivated;
}

function resolvePaymentCodeGateway(state: ReturnType<typeof readStateWithRecentMinted>) {
  const gateway =
    configAddress(state.contracts.paymentCodeGateway) ??
    configAddress(getContractAddresses(getNetworkTarget()).paymentCodeGateway);

  if (!gateway) {
    throw new Error(
      [
        "Missing paymentCodeGateway address.",
        "Ownership is valid, but 03 cannot build a payment-code domain without the gateway contract.",
        "",
        "Deploy/configure MogatePaymentCodeGateway7702 for this network first.",
        "Also remember: if step 02 already transferred this token, mint a fresh giftcard and run 03 before 02.",
      ].join('\n'),
    );
  }

  return gateway;
}

function resolveMogate7702Account(state: ReturnType<typeof readStateWithRecentMinted>) {
  return (
    configAddress(state.contracts.mogate7702Account) ??
    configAddress(getContractAddresses(getNetworkTarget()).mogate7702Account) ??
    ZERO_ADDRESS
  );
}

async function ensureOnchainGenerationCanBeSubmitted(holder: Address) {
  const publicClient = getPublicClient();
  const holderNative = await publicClient.getBalance({ address: holder });
  if (holderNative > 0n) return;

  const reserve = await readCurrentSponsorGasBalance().catch(() => undefined);
  if (reserve && reserve.amountWei > 0n) {
    console.log(
      `onchain generation: holder has 0 wei; sponsor reserve available (${reserve.amountEth} ETH via ${reserve.location}).`,
    );
    return;
  }

  if (flowConfig.paymentCode.merchant_sponsor) {
    console.log(
      "onchain generation: holder has 0 wei and no reserve; merchant_sponsor is enabled, so merchantExecutor submits/pays through the var_B system.",
    );
    return;
  }

  throw new Error(
    "onchain payment-code generation needs holder gas, a sponsored giftcard reserve, or paymentCode.merchant_sponsor=true.",
  );
}

function isUnlockedRecipient(recipient: Address) {
  return recipient.toLowerCase() === ZERO_ADDRESS;
}

function resolveVisibility(isFree: boolean) {
  const configured = flowConfig.paymentCode.visibilityPaymentCode;
  if (configured !== "auto") return configured;
  return isFree
    ? VisibilityPaymentCode.PrivateFHE
    : VisibilityPaymentCode.Public;
}

function previewCode(code: string) {
  if (code.length <= 40) return code;
  return `${code.slice(0, 24)}...${code.slice(-12)}`;
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
