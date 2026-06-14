import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { config as loadEnv } from 'dotenv';
import {
  getAddress,
  isAddress,
  type Address,
  type Hex,
  createPublicClient,
  createWalletClient,
  defineChain,
  http,
  recoverTypedDataAddress,
} from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import {
  PAYMENT_INTENT_TYPES,
  PaymentCodeGenerationMode,
  VisibilityPaymentCode,
  ZERO_ADDRESS,
  buildMerchantPaymentCodeExecution,
  decodeAndValidateMerchantPaymentCode,
  isLockedRecipient,
  paymentCodeDomain,
} from '@mogate/programmable-payment-sdk/evm';
import { flowConfig } from '../../../scripts/e2e/config';

const rootDir = new URL('../../..', import.meta.url).pathname;
loadEnv({ path: join(rootDir, '.env') });

const target = flowConfig.network.target;
const rpcUrl = getRpcUrl();
const chainId = Number(flowConfig.network.chainIds[target]);
const network = flowConfig.network.codePrefix[target];
const acceptedCodePrefixes = getAcceptedCodePrefixes();
const merchantExecutorPrivateKey = normalizePrivateKey(process.env.PVT_KEY_MERCHANT_EXECUTOR);

const chain = defineChain({
  id: chainId,
  name: network,
  nativeCurrency: { decimals: 18, name: 'Ether', symbol: 'ETH' },
  rpcUrls: { default: { http: [rpcUrl] } },
});

const publicClient = createPublicClient({ chain, transport: http(rpcUrl) });
const merchantExecutor = merchantExecutorPrivateKey
  ? createWalletClient({
      account: privateKeyToAccount(merchantExecutorPrivateKey),
      chain,
      transport: http(rpcUrl),
    })
  : undefined;
const GAS_BUFFER_NUMERATOR = 14n;
const GAS_BUFFER_DENOMINATOR = 10n;
const EIP7702_AUTHORIZATION_GAS_BUFFER = 80_000n;

Bun.serve({
  hostname: '127.0.0.1',
  port: Number(process.env.MERCHANT_BACKEND_PORT ?? 8787),
  async fetch(request) {
    if (request.method === 'OPTIONS') return cors(new Response(null, { status: 204 }));

    const url = new URL(request.url);
    if (request.method === 'POST' && url.pathname === '/api/validate') {
      return cors(json(await validate(await request.json())));
    }
    if (request.method === 'POST' && url.pathname === '/api/consume') {
      return cors(json(await consume(await request.json())));
    }
    if (request.method === 'GET' && url.pathname === '/health') {
      return cors(json({
        ok: true,
        network,
        acceptedCodePrefixes,
        chainId,
        consumeReady: Boolean(merchantExecutor),
      }));
    }

    return cors(json({ ok: false, message: 'Not found' }, 404));
  },
});

console.log(`merchant backend listening on http://127.0.0.1:${process.env.MERCHANT_BACKEND_PORT ?? 8787}`);
console.log(`merchant backend network: ${target} (${network}, chainId ${chainId})`);
console.log(`merchant backend accepted code prefixes: ${acceptedCodePrefixes.join(', ')}`);
console.log(`merchant recipient config: ${flowConfig.merchant_consume.recipient}`);
if (!merchantExecutor) {
  console.warn('PVT_KEY_MERCHANT_EXECUTOR missing: /api/validate works, /api/consume will return an error.');
} else {
  console.log(`merchant executor address: ${merchantExecutor.account.address}`);
  console.log(`merchant executor private key: ${maskPrivateKey(merchantExecutorPrivateKey)}`);
}

async function validate(input: unknown) {
  try {
    const envelope = getEnvelope(input);
    const checkoutRules = getCheckoutGiftcardRules(input);

    const owner = await publicClient.readContract({
      address: envelope.intent.collection,
      abi: erc721ReadAbi,
      functionName: 'ownerOf',
      args: [envelope.intent.tokenId],
    });

    const tokenUri = await readTokenUri(envelope.intent.collection, envelope.intent.tokenId);
    const metadata = await readTokenMetadata(tokenUri);
    const giftcard = extractGiftcardMetadata(metadata);
    const merchantValidation = validateGiftcardForCheckout(giftcard, checkoutRules);
    console.log('[validate] merchant giftcard validation', {
      tokenId: envelope.intent.tokenId.toString(),
      metadataUri: tokenUri,
      detectedBrandId: giftcard.brandId,
      detectedBrandName: giftcard.brandName,
      detectedCurrency: giftcard.currency,
      detectedCreditAmount: giftcard.creditAmount,
      requiredBrandId: checkoutRules.acceptedBrandId,
      requiredBrandName: checkoutRules.acceptedBrandName,
      requiredCurrency: checkoutRules.currency,
      requiredAmount: checkoutRules.minCreditAmount,
      appliedAmount: merchantValidation.appliedAmount,
      remainingAmount: merchantValidation.remainingAmount,
      ok: merchantValidation.ok,
      failures: merchantValidation.failures,
    });
    const gatewayState = await readGatewayState(envelope);
    const funded = await readFundedState(envelope.intent.collection, envelope.intent.tokenId);
    const requestedRecipient = getRequestedRecipient(input);
    const recipientMatchesRequest = recipientMatches(envelope, requestedRecipient);
    const holderSignatureCheck = await verifyHolderSignature(envelope);
    const holderMatchesOwner = String(owner).toLowerCase() === envelope.intent.holder.toLowerCase();
    const consumed = gatewayState.consumed === true;
    const validationFailures = [
      ...merchantValidation.failures,
      ...(recipientMatchesRequest ? [] : ['payment code recipient does not match merchant recipient']),
      ...(holderMatchesOwner ? [] : [`current NFT owner is ${owner}, expected holder ${envelope.intent.holder}`]),
      ...(holderSignatureCheck.ok ? [] : [holderSignatureCheck.message]),
      ...(consumed ? ['payment code has already been consumed'] : []),
    ];
    const ok =
      merchantValidation.ok &&
      recipientMatchesRequest &&
      holderMatchesOwner &&
      holderSignatureCheck.ok &&
      !consumed;

    return {
      ok,
      message: ok
        ? 'Giftcard accepted for this Starbucks checkout.'
        : `Giftcard rejected for this checkout: ${validationFailures.join('; ')}.`,
      data: {
        tokenId: envelope.intent.tokenId.toString(),
        collection: envelope.intent.collection,
        owner,
        holderMatchesOwner,
        metadataUri: tokenUri,
        metadata,
        giftcard,
        merchantValidation,
        recipientMode: isLockedRecipient(envelope.intent) ? 'locked' : 'free',
        recipient: isLockedRecipient(envelope.intent)
          ? envelope.intent.recipient
          : 'executor receives',
        requestedRecipient,
        recipientMatchesRequest,
        holderSignatureCheck,
        consumed: gatewayState.consumed,
        generated: gatewayState.generated,
        funded,
      },
    };
  } catch (error) {
    return {
      ok: false,
      message: error instanceof Error ? error.message : 'Validate failed',
    };
  }
}

async function consume(input: unknown) {
  try {
    if (!merchantExecutor) {
      throw new Error('PVT_KEY_MERCHANT_EXECUTOR is required to consume payment codes.');
    }

    const envelope = getEnvelope(input);
    const requestedRecipient = getRequestedRecipient(input);
    const checkoutRules = getCheckoutGiftcardRules(input);
    console.log('[consume] decoded payment code', {
      network: envelope.network,
      collection: envelope.intent.collection,
      tokenId: envelope.intent.tokenId.toString(),
      holder: envelope.intent.holder,
      codeRecipient: envelope.intent.recipient,
      requestedRecipient,
      executor: merchantExecutor.account.address,
      hasAuthorization7702: Boolean(envelope.authorization7702),
    });

    const holderSignatureCheck = await verifyHolderSignature(envelope);
    console.log('[consume] holder signature preflight', holderSignatureCheck);
    if (!holderSignatureCheck.ok) {
      throw new Error(holderSignatureCheck.message);
    }

    if (!recipientMatches(envelope, requestedRecipient)) {
      throw new Error(
        `Locked recipient mismatch. Code recipient ${envelope.intent.recipient}, merchant recipient ${requestedRecipient}.`,
      );
    }

    if (envelope.intent.visibilityPaymentCode === VisibilityPaymentCode.PrivateFHE) {
      throw new Error('Private/FHE consume belongs to the separate FHE gateway variant.');
    }

    const tokenUri = await readTokenUri(envelope.intent.collection, envelope.intent.tokenId);
    const metadata = await readTokenMetadata(tokenUri);
    const giftcard = extractGiftcardMetadata(metadata);
    const merchantValidation = validateGiftcardForCheckout(giftcard, checkoutRules);
    console.log('[consume] merchant giftcard validation', merchantValidation);
    if (!merchantValidation.ok) {
      throw new Error(merchantValidation.message);
    }

    const holderCode = await publicClient.getCode({ address: envelope.intent.holder });
    const holderAlreadyDelegated = Boolean(holderCode && holderCode !== '0x');
    console.log('[consume] holder 7702 state', {
      holder: envelope.intent.holder,
      holderAlreadyDelegated,
      holderCodePrefix: holderCode ? `${holderCode.slice(0, 18)}...` : '0x',
    });

    if (!envelope.authorization7702 && !holderAlreadyDelegated) {
      throw new Error(
        [
          'Payment code is EIP-712-only and the holder account has no EIP-7702 delegation onchain.',
          'The backend can submit/pay the transaction, but it cannot execute as the holder unless the code includes a holder-signed 7702 authorization or the holder account is already delegated.',
        ].join(' '),
      );
    }

    const accountArtifact = loadArtifact('Mogate7702Account');
    const gatewayArtifact = loadArtifact('MogatePaymentCodeGateway7702');
    const { functionName, paymentCodePackage } =
      buildMerchantPaymentCodeExecution(envelope);
    const authorizationList = envelope.authorization7702 && !holderAlreadyDelegated
      ? [envelope.authorization7702]
      : undefined;
    const executionRequest = {
      address: envelope.intent.holder,
      abi: [...accountArtifact.abi, ...gatewayArtifact.abi],
      functionName,
      args: [paymentCodePackage],
      ...(authorizationList
        ? { authorizationList }
        : {}),
    } as const;
    const estimatedGas = await publicClient.estimateContractGas({
      account: merchantExecutor.account,
      ...executionRequest,
    });
    const gas =
      (estimatedGas * GAS_BUFFER_NUMERATOR) / GAS_BUFFER_DENOMINATOR +
      (authorizationList ? EIP7702_AUTHORIZATION_GAS_BUFFER : 0n);
    console.log('[consume] execution gas', {
      estimatedGas: estimatedGas.toString(),
      gas: gas.toString(),
      holderAlreadyDelegated,
      sendsAuthorization7702: Boolean(authorizationList),
    });

    const hash = await merchantExecutor.writeContract({
      ...executionRequest,
      gas,
    });
    await publicClient.waitForTransactionReceipt({ hash });

    return {
      ok: true,
      txHash: hash,
      message: 'Consumed',
    };
  } catch (error) {
    const message = explainConsumeError(error);
    console.error('[consume] failed', message);
    return {
      ok: false,
      message,
    };
  }
}

async function readTokenUri(collection: Address, tokenId: bigint) {
  try {
    return await publicClient.readContract({
      address: collection,
      abi: erc721ReadAbi,
      functionName: 'tokenURI',
      args: [tokenId],
    }) as string;
  } catch {
    return '';
  }
}

async function readTokenMetadata(uri: string): Promise<Record<string, unknown> | undefined> {
  if (!uri) return undefined;

  try {
    if (uri.startsWith('data:application/json;base64,')) {
      return JSON.parse(atob(uri.replace('data:application/json;base64,', ''))) as Record<string, unknown>;
    }
    if (uri.startsWith('data:application/json,')) {
      return JSON.parse(decodeURIComponent(uri.replace('data:application/json,', ''))) as Record<string, unknown>;
    }
    if (uri.startsWith('http://') || uri.startsWith('https://')) {
      const response = await fetch(uri);
      if (!response.ok) return undefined;
      return await response.json() as Record<string, unknown>;
    }
  } catch {
    return undefined;
  }

  return undefined;
}

type GiftcardMetadataSummary = {
  productType: string;
  brandId: string;
  brandName: string;
  category: string;
  currency: string;
  creditAmount: number | undefined;
  provider: string;
  image: string;
  metadataLoaded: boolean;
};

type CheckoutGiftcardRules = {
  merchantName: string;
  total: number;
  currency: string;
  acceptedBrandId: string;
  acceptedBrandName: string;
  minCreditAmount: number;
};

function extractGiftcardMetadata(metadata: Record<string, unknown> | undefined): GiftcardMetadataSummary {
  const attributes = Array.isArray(metadata?.attributes)
    ? metadata.attributes as Array<Record<string, unknown>>
    : [];
  const properties = isRecord(metadata?.properties) ? metadata.properties : {};

  return {
    metadataLoaded: Boolean(metadata),
    productType: firstString([
      attributeValue(attributes, 'Product Type'),
      properties.product_type,
    ]),
    brandId: firstString([
      attributeValue(attributes, 'Brand ID'),
      properties.brand_id,
    ]),
    brandName: firstString([
      attributeValue(attributes, 'Brand Name'),
      metadata?.name,
    ]).replace(/\s+Giftcard$/i, ''),
    category: firstString([
      attributeValue(attributes, 'Category'),
      properties.category,
    ]),
    currency: firstString([
      attributeValue(attributes, 'Currency'),
      properties.currency,
    ]),
    creditAmount: firstNumber([
      attributeValue(attributes, 'Credit Amount'),
      metadata?.value,
    ]),
    provider: firstString([
      attributeValue(attributes, 'Giftcard Provider'),
      properties.giftcard_provider,
    ]),
    image: firstString([metadata?.image]),
  };
}

function validateGiftcardForCheckout(
  giftcard: GiftcardMetadataSummary,
  rules: CheckoutGiftcardRules,
) {
  const failures: string[] = [];
  const brandNameMatches =
    giftcard.brandName.toLowerCase() === rules.acceptedBrandName.toLowerCase();

  if (!giftcard.metadataLoaded) {
    failures.push('metadata could not be loaded from tokenURI');
  }
  if (giftcard.productType.toLowerCase() !== 'giftcard') {
    failures.push(`product type is ${giftcard.productType || 'missing'}, expected Giftcard`);
  }
  if (giftcard.brandId !== rules.acceptedBrandId) {
    failures.push(`brand ID is ${giftcard.brandId || 'missing'}, expected ${rules.acceptedBrandId}`);
  }
  if (!brandNameMatches) {
    failures.push(`brand is ${giftcard.brandName || 'missing'}, expected ${rules.acceptedBrandName}`);
  }
  if (giftcard.currency.toUpperCase() !== rules.currency.toUpperCase()) {
    failures.push(`currency is ${giftcard.currency || 'missing'}, expected ${rules.currency}`);
  }
  if (typeof giftcard.creditAmount !== 'number') {
    failures.push('credit amount is missing');
  } else if (giftcard.creditAmount <= 0) {
    failures.push(`credit amount is ${giftcard.creditAmount}, expected a positive amount`);
  }

  const appliedAmount =
    typeof giftcard.creditAmount === 'number' && giftcard.creditAmount > 0
      ? Math.min(giftcard.creditAmount, rules.minCreditAmount)
      : 0;
  const remainingAmount = Math.max(0, rules.minCreditAmount - appliedAmount);
  const coversFullAmount = remainingAmount === 0;

  return {
    ok: failures.length === 0,
    merchant: rules.merchantName,
    acceptedBrandId: rules.acceptedBrandId,
    acceptedBrandName: rules.acceptedBrandName,
    requiredCurrency: rules.currency,
    requiredAmount: rules.minCreditAmount,
    giftcardValue: giftcard.creditAmount,
    appliedAmount,
    remainingAmount,
    coversFullAmount,
    message: failures.length === 0
      ? coversFullAmount
        ? `${giftcard.brandName} ${giftcard.currency} ${giftcard.creditAmount ?? ''} giftcard accepted.`
        : `${giftcard.brandName} ${giftcard.currency} ${giftcard.creditAmount ?? ''} giftcard accepted. ${formatAmount(remainingAmount, rules.currency)} remains due.`
      : `Giftcard rejected for this checkout: ${failures.join('; ')}.`,
    failures,
  };
}

function formatAmount(amount: number, currency: string) {
  return `${amount.toFixed(2)} ${currency}`;
}

function getCheckoutGiftcardRules(input: unknown): CheckoutGiftcardRules {
  const checkout = typeof input === 'object' && input && 'checkout' in input
    ? (input as { checkout?: Record<string, unknown> }).checkout
    : undefined;
  const acceptedGiftcard = isRecord(checkout?.acceptedGiftcard)
    ? checkout.acceptedGiftcard
    : {};
  const items = Array.isArray(checkout?.items)
    ? checkout.items as Array<{ amount?: unknown }>
    : [];
  const itemTotal = items.reduce((sum, item) => sum + numberFromUnknown(item.amount), 0);
  const total = numberFromUnknown(checkout?.total) ||
    itemTotal +
      numberFromUnknown(checkout?.tax) +
      numberFromUnknown(checkout?.serviceFee);

  return {
    merchantName: stringFromUnknown(checkout?.merchantName) || 'Merchant',
    total,
    currency: stringFromUnknown(checkout?.currency) || 'USD',
    acceptedBrandId: stringFromUnknown(acceptedGiftcard.brandId) || '379',
    acceptedBrandName: stringFromUnknown(acceptedGiftcard.brandName) || 'Starbucks',
    minCreditAmount:
      numberFromUnknown(acceptedGiftcard.minValue) ||
      numberFromUnknown(acceptedGiftcard.exactValue) ||
      total,
  };
}

function attributeValue(attributes: Array<Record<string, unknown>>, traitType: string) {
  const found = attributes.find((attribute) =>
    stringFromUnknown(attribute.trait_type).toLowerCase() === traitType.toLowerCase(),
  );
  return found?.value;
}

function firstString(values: unknown[]) {
  for (const value of values) {
    const normalized = stringFromUnknown(value);
    if (normalized) return normalized;
  }
  return '';
}

function firstNumber(values: unknown[]) {
  for (const value of values) {
    const normalized = numberFromUnknown(value);
    if (normalized !== 0 || value === 0 || value === '0') return normalized;
  }
  return undefined;
}

function stringFromUnknown(value: unknown) {
  return typeof value === 'string' ? value.trim() : '';
}

function numberFromUnknown(value: unknown) {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  return 0;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

async function readGatewayState(envelope: ReturnType<typeof getEnvelope>) {
  if (envelope.paymentCodeGateway === ZERO_ADDRESS) {
    return {
      codeHash: 'TBC/no gateway configured',
      consumed: 'TBC/no gateway configured',
      generated: 'TBC/no gateway configured',
    };
  }

  try {
    const gatewayArtifact = loadArtifact('MogatePaymentCodeGateway7702');
    const codeHash = await publicClient.readContract({
      address: envelope.paymentCodeGateway,
      abi: gatewayArtifact.abi,
      functionName: 'hashPaymentIntent',
      args: [envelope.intent],
    });
    const consumed = await publicClient.readContract({
      address: envelope.paymentCodeGateway,
      abi: gatewayArtifact.abi,
      functionName: 'codeConsumed',
      args: [codeHash],
    });
    const generated = await publicClient.readContract({
      address: envelope.paymentCodeGateway,
      abi: gatewayArtifact.abi,
      functionName: 'codeGenerated',
      args: [codeHash],
    });

    return {
      codeHash,
      consumed,
      generated,
    };
  } catch (error) {
    return {
      codeHash: 'TBC/gateway read failed',
      consumed: error instanceof Error ? error.message : 'TBC/gateway read failed',
      generated: 'TBC/gateway read failed',
    };
  }
}

async function readFundedState(collection: Address, tokenId: bigint) {
  const gasSponsorVault = flowConfig.contracts[target].gasSponsorVault;
  const centralVault = flowConfig.contracts[target].centralVault;
  let gasReserveWei = 'TBC/no gas sponsor vault configured';
  let nativeBalanceWei = 'TBC/no central vault configured';

  if (gasSponsorVault !== ZERO_ADDRESS) {
    try {
      const vaultArtifact = loadArtifact('MogateGasSponsorVault');
      const reserve = await publicClient.readContract({
        address: gasSponsorVault,
        abi: vaultArtifact.abi,
        functionName: 'gasReserve',
        args: [collection, tokenId],
      });
      gasReserveWei = String(reserve);
    } catch {
      gasReserveWei = 'TBC/gas reserve read failed';
    }
  }

  if (centralVault !== ZERO_ADDRESS) {
    try {
      const vaultArtifact = loadArtifact('MogateCentralVault');
      const balance = await publicClient.readContract({
        address: centralVault,
        abi: vaultArtifact.abi,
        functionName: 'nativeBalance',
        args: [collection, tokenId],
      });
      nativeBalanceWei = String(balance);
    } catch {
      nativeBalanceWei = 'TBC/central vault read failed';
    }
  }

  return {
    nativeBalanceWei,
    gasReserveWei,
  };
}

function getEnvelope(input: unknown) {
  const code = typeof input === 'object' && input && 'code' in input
    ? String((input as { code?: unknown }).code)
    : '';
  return decodeAndValidateMerchantPaymentCode(code, acceptedCodePrefixes);
}

function getRpcUrl() {
  const envNames: Record<typeof target, string[]> = {
    sepolia: ['SEPOLIA_RPC_URL'],
    arbitrumSepolia: ['ARBITRUM_SEPOLIA_RPC_URL', 'ARBITRUMSEPOLIA_RPC_URL'],
    anvil: ['ANVIL_RPC_URL'],
  };

  for (const envName of envNames[target]) {
    if (process.env[envName]) return process.env[envName]!;
  }

  return flowConfig.network.rpcUrls[target];
}

function getAcceptedCodePrefixes() {
  if (target === 'arbitrumSepolia') {
    return [network, 'arb-sep'];
  }

  return [network];
}

function getRequestedRecipient(input: unknown): Address {
  const checkout = typeof input === 'object' && input && 'checkout' in input
    ? (input as { checkout?: { requestedRecipient?: unknown } }).checkout
    : undefined;
  const value = String(checkout?.requestedRecipient ?? '');
  if (!isAddress(value)) return ZERO_ADDRESS;
  return getAddress(value);
}

function recipientMatches(
  envelope: ReturnType<typeof getEnvelope>,
  requestedRecipient: Address,
) {
  if (!isLockedRecipient(envelope.intent)) return true;
  if (requestedRecipient === ZERO_ADDRESS) return false;
  return envelope.intent.recipient.toLowerCase() === requestedRecipient.toLowerCase();
}

async function verifyHolderSignature(envelope: ReturnType<typeof getEnvelope>) {
  if (envelope.generationMode !== PaymentCodeGenerationMode.SignatureOnly) {
    return {
      ok: true,
      mode: envelope.generationMode,
      message: 'Onchain-generated code does not need holder signature preflight.',
    };
  }

  if (!envelope.holderSignature) {
    return {
      ok: false,
      mode: envelope.generationMode,
      message: 'Signature-only payment code is missing holderSignature.',
    };
  }

  try {
    const recovered = await recoverTypedDataAddress({
      domain: paymentCodeDomain(envelope.intent.chainId, envelope.paymentCodeGateway),
      types: PAYMENT_INTENT_TYPES,
      primaryType: 'PaymentIntent',
      message: envelope.intent,
      signature: envelope.holderSignature,
    });
    const ok = recovered.toLowerCase() === envelope.intent.holder.toLowerCase();
    return {
      ok,
      mode: envelope.generationMode,
      holder: envelope.intent.holder,
      recovered,
      message: ok
        ? 'Holder signature matches payment intent.'
        : `Bad holder signature. Recovered ${recovered}, expected ${envelope.intent.holder}. Regenerate the payment code from the current holder wallet.`,
    };
  } catch (error) {
    return {
      ok: false,
      mode: envelope.generationMode,
      holder: envelope.intent.holder,
      recovered: ZERO_ADDRESS,
      message: error instanceof Error
        ? `Unable to verify holder signature before consume: ${error.message}`
        : 'Unable to verify holder signature before consume.',
    };
  }
}

function loadArtifact(name: string) {
  const artifactPath =
    findArtifact(join(rootDir, 'artifacts', 'contracts'), name) ??
    findArtifact(join(rootDir, 'out'), name);

  if (!artifactPath) {
    throw new Error(`Missing ${name} artifact. Run npm run build first.`);
  }

  return JSON.parse(readFileSync(artifactPath, 'utf8')) as {
    abi: unknown[];
    deployedBytecode: { object: Hex };
  };
}

function findArtifact(baseDir: string, name: string): string | undefined {
  if (!existsSync(baseDir)) return undefined;

  for (const entry of readdirSync(baseDir, { withFileTypes: true })) {
    const fullPath = join(baseDir, entry.name);
    if (entry.isDirectory()) {
      const nested = findArtifact(fullPath, name);
      if (nested) return nested;
      continue;
    }

    if (entry.name === `${name}.json`) return fullPath;
  }

  return undefined;
}

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    headers: { 'content-type': 'application/json' },
    status,
  });
}

function cors(response: Response) {
  response.headers.set('access-control-allow-origin', '*');
  response.headers.set('access-control-allow-methods', 'POST, OPTIONS');
  response.headers.set('access-control-allow-headers', 'content-type');
  return response;
}

function normalizePrivateKey(value: string | undefined): Hex | undefined {
  if (!value) return undefined;

  const trimmed = value.trim();
  if (/^0x[0-9a-fA-F]{64}$/.test(trimmed)) return trimmed as Hex;
  if (/^[0-9a-fA-F]{64}$/.test(trimmed)) return `0x${trimmed}` as Hex;

  console.warn('PVT_KEY_MERCHANT_EXECUTOR is malformed. Expected a 32-byte private key, with or without 0x prefix.');
  return undefined;
}

function maskPrivateKey(value: Hex | undefined) {
  if (!value) return 'missing';
  return `${value.slice(0, 6)}...${value.slice(-4)}`;
}

function explainConsumeError(error: unknown) {
  const selector = findErrorSelector(error);
  const decoded = selector ? errorSelectorNames[selector] : undefined;
  const baseMessage = error instanceof Error ? error.message : 'Consume failed';
  return decoded ? `${decoded}: ${baseMessage}` : baseMessage;
}

function findErrorSelector(value: unknown): Hex | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const candidate = value as {
    data?: unknown;
    details?: unknown;
    message?: unknown;
    cause?: unknown;
  };
  for (const source of [candidate.data, candidate.details, candidate.message]) {
    const selector = selectorFromUnknown(source);
    if (selector) return selector;
  }
  return findErrorSelector(candidate.cause);
}

function selectorFromUnknown(value: unknown): Hex | undefined {
  if (typeof value !== 'string') return undefined;
  const match = value.match(/0x[0-9a-fA-F]{8}/);
  return match?.[0]?.toLowerCase() as Hex | undefined;
}

const errorSelectorNames: Record<string, string> = {
  '0x27e24087': 'BadHolderSignature()',
  '0xa92d091b': 'BadHolderAccount()',
  '0xc00c4460': 'NotCurrentHolder()',
  '0x129813b5': 'LockedRecipientMismatch()',
  '0x10dfc033': 'WrongChain()',
  '0x203d82d8': 'Expired()',
  '0x1f6d5aef': 'NonceUsed()',
  '0x3ba985c2': 'CodeAlreadyConsumed()',
  '0x2839faab': 'BadPaymentCodeSecret()',
  '0x581b7d1e': 'BadSponsorMode()',
  '0x1143dade': 'GasSponsorUnavailable()',
  '0x2fa5206b': 'NotDelegatedHolder()',
  '0xb19a87ae': 'BadGateway()',
  '0x4be6321b': 'InvalidSignatureLength()',
  '0xbf4bf5b8': 'InvalidSignatureS()',
  '0xff551e89': 'InvalidSignatureV()',
  '0x8baa579f': 'InvalidSignature()',
};

const erc721ReadAbi = [
  {
    inputs: [{ name: 'tokenId', type: 'uint256' }],
    name: 'ownerOf',
    outputs: [{ name: 'owner', type: 'address' }],
    stateMutability: 'view',
    type: 'function',
  },
  {
    inputs: [{ name: 'tokenId', type: 'uint256' }],
    name: 'tokenURI',
    outputs: [{ name: 'uri', type: 'string' }],
    stateMutability: 'view',
    type: 'function',
  },
] as const;
