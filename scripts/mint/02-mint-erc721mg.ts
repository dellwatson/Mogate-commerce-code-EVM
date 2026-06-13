import { existsSync, readFileSync } from 'node:fs';
import { config as loadEnv } from 'dotenv';
import { ethers } from 'ethers';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { flowConfig, type Erc721mgMintConfig } from '../e2e/config';
import {
  configAddress,
  getContractAddresses,
  getNetworkTarget,
  getRpcUrl,
  loadArtifact,
  readState,
  writeState,
} from '../e2e/lib';

type EncPart = {
  name?: string;
  ctHash?: string | number | bigint;
  securityZone?: number;
  utype?: number;
  signature?: string;
  handle?: string;
};

type KeyHandlePayload = {
  scheme?: string;
  parts?: EncPart[];
  ctHash?: string | number | bigint;
  securityZone?: number;
  utype?: number;
  signature?: string;
};

type InEuint128Input = {
  ctHash: bigint;
  securityZone: number;
  utype: number;
  signature: string;
};

const rootDir = fileURLToPath(new URL('../..', import.meta.url));
loadEnv({ path: join(rootDir, '.env') });

async function main() {
  const target = getNetworkTarget();
  const addressBook = getContractAddresses(target);
  const state = readState();
  const collectionAddress =
    configAddress(addressBook.nft_erc721mg) ??
    state.contracts.nft_erc721mg;

  if (!collectionAddress) {
    throw new Error('Missing ERC721MG collection address. Run npm run mint:deploy-erc721mg first.');
  }

  const minterPrivateKey = normalizePrivateKey(
    process.env.PVT_KEY_MINTER ??
      process.env.PVT_KEY_DEPLOYER ??
      process.env.PRIVATE_KEY_ETH ??
      process.env.PRIVATE_KEY_ETH_2,
  );
  if (!minterPrivateKey) {
    throw new Error('PVT_KEY_MINTER, PVT_KEY_DEPLOYER, PRIVATE_KEY_ETH, or PRIVATE_KEY_ETH_2 is required');
  }

  const mintPayload = resolveMintPayload(flowConfig.mint_config.erc721mg);
  const encKeyForContract = encKeyFromHandle(mintPayload.keyHandle);

  const provider = new ethers.JsonRpcProvider(getRpcUrl(target), undefined, {
    batchMaxCount: 1,
  });
  const signer = new ethers.Wallet(minterPrivateKey, provider);
  const artifact = loadArtifact('ERC721MG');
  const collection = new ethers.Contract(
    collectionAddress,
    artifact.abi as ethers.InterfaceAbi,
    signer,
  ) as any;

  console.log('Mint-only ERC721MG mode');
  console.log('Signer:', signer.address);
  console.log('Collection:', collectionAddress);
  console.log('Recipient:', mintPayload.to);
  console.log('URI:', mintPayload.uri);
  console.log('CipherRef:', mintPayload.cipherRef);

  await ensureMinter(collection, signer.address);

  console.log('Calling mint...');
  const tx = await collection.mint(
    mintPayload.to,
    mintPayload.uri,
    encKeyForContract,
    mintPayload.cipherRef,
  );
  console.log('mint tx:', tx.hash);

  const receipt = await tx.wait();
  console.log('Confirmed in block:', receipt.blockNumber);

  const mintedTokenId = findMintedTokenId(receipt, collectionAddress, mintPayload.to);
  if (mintedTokenId === null) {
    throw new Error('Could not infer minted tokenId from Transfer logs');
  }

  writeState({
    ...state,
    network: target,
    chainId: flowConfig.network.chainIds[target].toString(),
    contracts: {
      ...state.contracts,
      nft_erc721mg: collectionAddress,
    },
    giftcard: {
      mintyType: 'erc721mg',
      valueMode: flowConfig.mint_config.metadata_obj.giftcard_type,
      fundingVariant: 'none',
      tokenId: mintedTokenId.toString(),
      collection: collectionAddress,
      metadataUri: mintPayload.uri,
      currentOwner: mintPayload.to,
    },
  });

  console.log('Minted tokenId:', mintedTokenId.toString());
}

async function ensureMinter(collection: any, signerAddress: string) {
  const isMinter = await collection.minters(signerAddress);
  if (isMinter) {
    console.log('Signer already has minter role; skipping setMinter.');
    return;
  }

  const [ownerAddress, isOperator] = await Promise.all([
    collection.owner(),
    collection.operators(signerAddress),
  ]);
  const canGrantRole =
    ownerAddress.toLowerCase() === signerAddress.toLowerCase() || isOperator;
  if (!canGrantRole) {
    throw new Error(
      `Signer ${signerAddress} is not a minter and cannot call setMinter. Ask owner/operator to whitelist this wallet first.`,
    );
  }

  const txRole = await collection.setMinter(signerAddress, true);
  console.log('setMinter tx:', txRole.hash);
  await txRole.wait();
}

function resolveMintPayload(config: Erc721mgMintConfig) {
  const samplePath = resolve(rootDir, config.sample_json_path);
  if (existsSync(samplePath)) {
    return deriveFieldsFromSample(samplePath);
  }

  if (!config.to || config.to === ethers.ZeroAddress) {
    throw new Error(`Missing recipient. Add prepared sample at ${samplePath} or set mint_config.erc721mg.to`);
  }
  if (!config.uri) {
    throw new Error(`Missing metadata URI. Add prepared sample at ${samplePath} or set mint_config.erc721mg.uri`);
  }
  if (!config.cipher_ref) {
    throw new Error(`Missing cipher_ref. Add prepared sample at ${samplePath} or set mint_config.erc721mg.cipher_ref`);
  }
  if (!config.key_handle) {
    throw new Error(`Missing key_handle. Add prepared sample at ${samplePath} or set mint_config.erc721mg.key_handle`);
  }

  return {
    to: config.to,
    uri: config.uri,
    cipherRef: config.cipher_ref,
    keyHandle: config.key_handle,
  };
}

function deriveFieldsFromSample(samplePath: string) {
  const raw = readFileSync(samplePath, 'utf8');
  const data = JSON.parse(raw);

  const to = data.prepared?.receiver_wallet ?? data.prepared?.permit?.receiver_wallet ?? '';
  const uri =
    data.prepared?.metadata?.upload?.url ??
    data.prepared?.permit?.metadata_url ??
    data.prepared?.permit?.execution?.evm?.uri ??
    '';
  const cipherRef =
    data.prepared?.encryption?.cipher_ref ??
    data.prepared?.permit?.execution?.evm?.cipher_ref ??
    '';
  const keyHandle =
    data.prepared?.encryption?.key_handle ??
    data.prepared?.permit?.execution?.evm?.enc_key ??
    '';

  if (!to) throw new Error('Missing recipient wallet in sample.json');
  if (!uri) throw new Error('Missing metadata URI in sample.json');
  if (!cipherRef) throw new Error('Missing cipher_ref in sample.json');
  if (!keyHandle) throw new Error('Missing key_handle in sample.json');

  return { to: to as `0x${string}`, uri, cipherRef, keyHandle };
}

function selectEncPart(keyHandle: string): EncPart {
  try {
    const parsed = JSON.parse(keyHandle) as KeyHandlePayload;
    if (parsed && Array.isArray(parsed.parts) && parsed.parts.length > 0) {
      const low = parsed.parts.find((part) => part.name === 'low');
      return low ?? parsed.parts[0]!;
    }
    if (parsed && parsed.ctHash) {
      return parsed;
    }
  } catch {
    // Not JSON.
  }

  throw new Error('key_handle must be JSON with ctHash or parts array');
}

function encKeyFromHandle(keyHandle: string): InEuint128Input {
  const part = selectEncPart(keyHandle);
  if (!part.ctHash || !part.signature) {
    throw new Error('key_handle part missing ctHash/signature');
  }

  return {
    ctHash: BigInt(part.ctHash),
    securityZone: Number(part.securityZone ?? 0),
    utype: Number(part.utype ?? 6),
    signature: String(part.signature),
  };
}

function findMintedTokenId(receipt: ethers.ContractTransactionReceipt, collection: string, to: string) {
  const erc721Iface = new ethers.Interface([
    'event Transfer(address indexed from, address indexed to, uint256 indexed tokenId)',
  ]);

  for (const log of receipt.logs) {
    try {
      if (String(log.address).toLowerCase() !== collection.toLowerCase()) {
        continue;
      }
      const parsed = erc721Iface.parseLog(log);
      if (
        parsed?.name === 'Transfer' &&
        parsed.args.from === ethers.ZeroAddress &&
        String(parsed.args.to).toLowerCase() === to.toLowerCase()
      ) {
        return parsed.args.tokenId as bigint;
      }
    } catch {
      // Ignore non-ERC721 logs.
    }
  }

  return null;
}

function normalizePrivateKey(value: string | undefined): `0x${string}` | undefined {
  if (!value) return undefined;

  const trimmed = value.trim();
  if (/^0x[0-9a-fA-F]{64}$/.test(trimmed)) return trimmed as `0x${string}`;
  if (/^[0-9a-fA-F]{64}$/.test(trimmed)) return `0x${trimmed}` as `0x${string}`;

  throw new Error('Private key must be a 32-byte hex string, with or without 0x');
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
