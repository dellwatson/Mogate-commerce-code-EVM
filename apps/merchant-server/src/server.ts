import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { config as loadEnv } from 'dotenv';
import {
  type Address,
  type Hex,
  createPublicClient,
  createWalletClient,
  defineChain,
  http,
} from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import {
  VisibilityPaymentCode,
  buildMerchantPaymentCodeExecution,
  decodeAndValidateMerchantPaymentCode,
  isLockedRecipient,
} from '@mogate/programmable-payment-sdk/evm';
import { flowConfig } from '../../../scripts/e2e/config';

const rootDir = new URL('../../..', import.meta.url).pathname;
loadEnv({ path: join(rootDir, '.env') });

const target = flowConfig.network.target;
const rpcUrl = process.env[`${target.toUpperCase()}_RPC_URL`] ?? flowConfig.network.rpcUrls[target];
const chainId = Number(flowConfig.network.chainIds[target]);
const network = flowConfig.network.codePrefix[target];
const merchantExecutorPrivateKey = normalizePrivateKey(process.env.PVT_KEY_MERCHANT_EXECUTOR);

if (!merchantExecutorPrivateKey) {
  throw new Error('PVT_KEY_MERCHANT_EXECUTOR is required for merchant backend');
}

const chain = defineChain({
  id: chainId,
  name: network,
  nativeCurrency: { decimals: 18, name: 'Ether', symbol: 'ETH' },
  rpcUrls: { default: { http: [rpcUrl] } },
});

const publicClient = createPublicClient({ chain, transport: http(rpcUrl) });
const merchantExecutor = createWalletClient({
  account: privateKeyToAccount(merchantExecutorPrivateKey),
  chain,
  transport: http(rpcUrl),
});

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

    return cors(json({ ok: false, message: 'Not found' }, 404));
  },
});

console.log(`merchant backend listening on http://127.0.0.1:${process.env.MERCHANT_BACKEND_PORT ?? 8787}`);

async function validate(input: unknown) {
  try {
    const envelope = getEnvelope(input);
    const nftArtifact = loadArtifact('IERC721Giftcard');
    const gatewayArtifact = loadArtifact('MogatePaymentCodeGateway7702');

    const owner = await publicClient.readContract({
      address: envelope.intent.collection,
      abi: nftArtifact.abi,
      functionName: 'ownerOf',
      args: [envelope.intent.tokenId],
    });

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

    return {
      ok: true,
      data: {
        tokenId: envelope.intent.tokenId.toString(),
        collection: envelope.intent.collection,
        owner,
        holderMatchesOwner: String(owner).toLowerCase() === envelope.intent.holder.toLowerCase(),
        recipientMode: isLockedRecipient(envelope.intent) ? 'locked' : 'free',
        recipient: isLockedRecipient(envelope.intent)
          ? envelope.intent.recipient
          : 'executor receives',
        consumed,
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
    const envelope = getEnvelope(input);
    if (envelope.intent.visibilityPaymentCode === VisibilityPaymentCode.PrivateFHE) {
      throw new Error('Private/FHE consume belongs to the separate FHE gateway variant.');
    }

    const accountArtifact = loadArtifact('Mogate7702Account');
    const { functionName, paymentCodePackage } =
      buildMerchantPaymentCodeExecution(envelope);

    const hash = await merchantExecutor.writeContract({
      address: envelope.intent.holder,
      abi: accountArtifact.abi,
      functionName,
      args: [paymentCodePackage],
    });
    await publicClient.waitForTransactionReceipt({ hash });

    return {
      ok: true,
      txHash: hash,
      message: 'Consumed',
    };
  } catch (error) {
    return {
      ok: false,
      message: error instanceof Error ? error.message : 'Consume failed',
    };
  }
}

function getEnvelope(input: unknown) {
  const code = typeof input === 'object' && input && 'code' in input
    ? String((input as { code?: unknown }).code)
    : '';
  return decodeAndValidateMerchantPaymentCode(code, network);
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

  throw new Error('PVT_KEY_MERCHANT_EXECUTOR must be a 32-byte private key, with or without 0x prefix');
}
