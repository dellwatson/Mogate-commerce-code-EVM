import { type SignedAuthorization, encodeAbiParameters, keccak256 } from 'viem';

export type Address = `0x${string}`;
export type Hex = `0x${string}`;

export const ZERO_ADDRESS = '0x0000000000000000000000000000000000000000' as const;
export const ZERO_BYTES32 = `0x${'00'.repeat(32)}` as Hex;

export enum VisibilityPaymentCode {
  Public = 0,
  PrivateFHE = 1,
}

export enum SponsorMode {
  RecipientPays = 0,
  ReservedFixed = 1,
  ReservedMeasured = 2,
}

export enum PaymentCodeGenerationMode {
  OnchainActivated = 'onchain-activated',
  SignatureOnly = 'signature-only',
}

export type PaymentIntent = {
  collection: Address;
  tokenId: bigint;
  holder: Address;
  recipient: Address; // ZERO_ADDRESS = unlocked/free recipient.
  nonce: bigint;
  expiry: bigint; // 0n = no expiry.
  chainId: bigint;
  rulesHash: Hex;
  visibilityPaymentCode: VisibilityPaymentCode;
  sponsorMode: SponsorMode;
  gasReimbursementLimit: bigint;
  paymentCodeCommitment: Hex;
};

export type PaymentCodeEnvelope = {
  version: 'MGPC1';
  network: string;
  generationMode: PaymentCodeGenerationMode;
  paymentCodeGateway: Address;
  intent: PaymentIntent;
  paymentCodeSecret: Hex;
  holderSignature?: Hex;
  authorization7702?: SignedAuthorization;
};

export const PAYMENT_INTENT_TYPES = {
  PaymentIntent: [
    { name: 'collection', type: 'address' },
    { name: 'tokenId', type: 'uint256' },
    { name: 'holder', type: 'address' },
    { name: 'recipient', type: 'address' },
    { name: 'nonce', type: 'uint256' },
    { name: 'expiry', type: 'uint256' },
    { name: 'chainId', type: 'uint256' },
    { name: 'rulesHash', type: 'bytes32' },
    { name: 'visibilityPaymentCode', type: 'uint8' },
    { name: 'sponsorMode', type: 'uint8' },
    { name: 'gasReimbursementLimit', type: 'uint256' },
    { name: 'paymentCodeCommitment', type: 'bytes32' },
  ],
} as const;

export function paymentCodeDomain(chainId: number | bigint, verifyingContract: Address) {
  return {
    name: 'Mogate Payment Code Gateway 7702',
    version: '1',
    chainId,
    verifyingContract,
  } as const;
}

export function createPaymentCodeSecret(bytes = 32): Hex {
  if (bytes < 16) {
    throw new Error('Mogate payment-code secret must be at least 16 bytes');
  }

  const cryptoProvider = globalThis.crypto;
  if (!cryptoProvider?.getRandomValues) {
    throw new Error('Secure random source is not available');
  }

  const raw = new Uint8Array(bytes);
  cryptoProvider.getRandomValues(raw);
  return toHex(raw);
}

export function paymentCodeCommitment(paymentCodeSecret: Hex): Hex {
  return keccak256(paymentCodeSecret) as Hex;
}

export function withPaymentCodeSecret(
  intent: Omit<PaymentIntent, 'paymentCodeCommitment'>,
  paymentCodeSecret: Hex,
): PaymentIntent {
  return {
    ...intent,
    paymentCodeCommitment: paymentCodeCommitment(paymentCodeSecret),
  };
}

export function createLockedRecipientCode(
  input: Omit<PaymentIntent, 'visibilityPaymentCode' | 'paymentCodeCommitment'> & {
    visibilityPaymentCode?: VisibilityPaymentCode;
    paymentCodeCommitment?: Hex;
  },
): PaymentIntent {
  return {
    ...input,
    visibilityPaymentCode: input.visibilityPaymentCode ?? VisibilityPaymentCode.Public,
    paymentCodeCommitment: input.paymentCodeCommitment ?? ZERO_BYTES32,
  };
}

export function createUnlockedCode(
  input: Omit<PaymentIntent, 'recipient' | 'visibilityPaymentCode' | 'paymentCodeCommitment'> & {
    visibilityPaymentCode?: VisibilityPaymentCode;
    paymentCodeCommitment?: Hex;
  },
): PaymentIntent {
  return {
    ...input,
    recipient: ZERO_ADDRESS,
    visibilityPaymentCode: input.visibilityPaymentCode ?? VisibilityPaymentCode.Public,
    paymentCodeCommitment: input.paymentCodeCommitment ?? ZERO_BYTES32,
  };
}

export function createOnchainActivatedEnvelope(
  input: Omit<PaymentCodeEnvelope, 'version' | 'generationMode' | 'holderSignature'>,
): PaymentCodeEnvelope {
  return {
    ...input,
    version: 'MGPC1',
    generationMode: PaymentCodeGenerationMode.OnchainActivated,
  };
}

export function createSignatureOnlyEnvelope(
  input: Omit<PaymentCodeEnvelope, 'version' | 'generationMode'> & { holderSignature: Hex },
): PaymentCodeEnvelope {
  return {
    ...input,
    version: 'MGPC1',
    generationMode: PaymentCodeGenerationMode.SignatureOnly,
  };
}

export function encodePaymentCode(envelope: PaymentCodeEnvelope): string {
  const json = JSON.stringify(envelope, (_key, value) => {
    if (typeof value === 'bigint') return value.toString();
    return value;
  });

  return `${envelope.network}:MGPC1:${base64UrlEncode(json)}`;
}

export function decodePaymentCode(encoded: string): PaymentCodeEnvelope {
  const parts = encoded.split(':');
  const network = parts[0];
  const marker = parts[1];
  const payload = parts[2];

  if (parts.length !== 3 || !network || marker !== 'MGPC1' || !payload) {
    throw new Error('Invalid Mogate programmable payment code');
  }

  const parsed = JSON.parse(base64UrlDecode(payload)) as PaymentCodeEnvelope;
  if (parsed.version !== 'MGPC1' || parsed.network !== network) {
    throw new Error('Mogate programmable payment code header mismatch');
  }
  parsed.generationMode ??= PaymentCodeGenerationMode.OnchainActivated;

  parsed.intent = {
    ...parsed.intent,
    tokenId: BigInt(parsed.intent.tokenId),
    nonce: BigInt(parsed.intent.nonce),
    expiry: BigInt(parsed.intent.expiry),
    chainId: BigInt(parsed.intent.chainId),
    gasReimbursementLimit: BigInt(parsed.intent.gasReimbursementLimit),
  };

  return parsed;
}

export function encodePaymentCodePackageBytes(envelope: PaymentCodeEnvelope): Hex {
  if (envelope.generationMode === PaymentCodeGenerationMode.SignatureOnly) {
    if (!envelope.holderSignature) {
      throw new Error('Signature-only payment code is missing holderSignature');
    }

    return encodeAbiParameters(
      [
        signedPaymentCodePackageAbi,
      ],
      [
        {
          paymentCodeGateway: envelope.paymentCodeGateway,
          intent: intentToAbi(envelope.intent),
          paymentCodeSecret: envelope.paymentCodeSecret,
          holderSignature: envelope.holderSignature,
        },
      ],
    ) as Hex;
  }

  return encodeAbiParameters(
    [
      paymentCodePackageAbi,
    ],
    [
      {
        paymentCodeGateway: envelope.paymentCodeGateway,
        intent: intentToAbi(envelope.intent),
        paymentCodeSecret: envelope.paymentCodeSecret,
      },
    ],
  ) as Hex;
}

export function paymentCodeExecutionFunction(envelope: PaymentCodeEnvelope) {
  return envelope.generationMode === PaymentCodeGenerationMode.SignatureOnly
    ? 'executeSignedPaymentCode'
    : 'executePaymentCode';
}

export function isLockedRecipient(intent: PaymentIntent): boolean {
  return intent.recipient.toLowerCase() !== ZERO_ADDRESS;
}

export function isExpired(intent: PaymentIntent, nowSeconds = Math.floor(Date.now() / 1000)) {
  return intent.expiry !== 0n && BigInt(nowSeconds) > intent.expiry;
}

export function validatePaymentCodeEnvelope(
  envelope: PaymentCodeEnvelope,
  expectedNetwork?: string | readonly string[],
) {
  const expectedNetworks = Array.isArray(expectedNetwork)
    ? expectedNetwork
    : expectedNetwork
      ? [expectedNetwork]
      : [];

  if (expectedNetworks.length && !expectedNetworks.includes(envelope.network)) {
    throw new Error(
      `Wrong network: expected ${expectedNetworks.join(' or ')}, received ${envelope.network}`,
    );
  }
  if (envelope.intent.paymentCodeCommitment !== paymentCodeCommitment(envelope.paymentCodeSecret)) {
    throw new Error('Payment-code secret does not match commitment');
  }
  if (
    envelope.generationMode === PaymentCodeGenerationMode.SignatureOnly
      && !envelope.holderSignature
  ) {
    throw new Error('Signature-only payment code is missing holder signature');
  }
  if (isExpired(envelope.intent)) {
    throw new Error('Payment code is expired');
  }
}

function base64UrlEncode(value: string): string {
  const bytes = new TextEncoder().encode(value);
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
}

function base64UrlDecode(value: string): string {
  const padded = value.padEnd(value.length + ((4 - (value.length % 4)) % 4), '=');
  const binary = atob(padded.replaceAll('-', '+').replaceAll('_', '/'));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

function toHex(bytes: Uint8Array): Hex {
  return `0x${Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')}`;
}

function intentToAbi(intent: PaymentIntent) {
  return {
    collection: intent.collection,
    tokenId: intent.tokenId,
    holder: intent.holder,
    recipient: intent.recipient,
    nonce: intent.nonce,
    expiry: intent.expiry,
    chainId: intent.chainId,
    rulesHash: intent.rulesHash,
    visibilityPaymentCode: intent.visibilityPaymentCode,
    sponsorMode: intent.sponsorMode,
    gasReimbursementLimit: intent.gasReimbursementLimit,
    paymentCodeCommitment: intent.paymentCodeCommitment,
  };
}

const paymentIntentAbi = {
  name: 'intent',
  type: 'tuple',
  components: [
    { name: 'collection', type: 'address' },
    { name: 'tokenId', type: 'uint256' },
    { name: 'holder', type: 'address' },
    { name: 'recipient', type: 'address' },
    { name: 'nonce', type: 'uint256' },
    { name: 'expiry', type: 'uint256' },
    { name: 'chainId', type: 'uint256' },
    { name: 'rulesHash', type: 'bytes32' },
    { name: 'visibilityPaymentCode', type: 'uint8' },
    { name: 'sponsorMode', type: 'uint8' },
    { name: 'gasReimbursementLimit', type: 'uint256' },
    { name: 'paymentCodeCommitment', type: 'bytes32' },
  ],
} as const;

const paymentCodePackageAbi = {
  name: 'paymentCodePackage',
  type: 'tuple',
  components: [
    { name: 'paymentCodeGateway', type: 'address' },
    paymentIntentAbi,
    { name: 'paymentCodeSecret', type: 'bytes32' },
  ],
} as const;

const signedPaymentCodePackageAbi = {
  name: 'signedPaymentCodePackage',
  type: 'tuple',
  components: [
    { name: 'paymentCodeGateway', type: 'address' },
    paymentIntentAbi,
    { name: 'paymentCodeSecret', type: 'bytes32' },
    { name: 'holderSignature', type: 'bytes' },
  ],
} as const;
