import { config as loadEnv } from 'dotenv';
import { ethers } from 'ethers';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { flowConfig } from '../e2e/config';
import {
  getNetworkTarget,
  getRpcUrl,
  loadArtifact,
  readState,
  updateConfigContractAddress,
  writeState,
} from '../e2e/lib';

const rootDir = fileURLToPath(new URL('../..', import.meta.url));
loadEnv({ path: join(rootDir, '.env') });

async function main() {
  const target = getNetworkTarget();
  const deployerPrivateKey = normalizePrivateKey(
    process.env.PVT_KEY_DEPLOYER ?? process.env.PRIVATE_KEY_ETH ?? process.env.PRIVATE_KEY_ETH_2,
  );
  if (!deployerPrivateKey) {
    throw new Error('PVT_KEY_DEPLOYER, PRIVATE_KEY_ETH, or PRIVATE_KEY_ETH_2 is required');
  }

  const provider = new ethers.JsonRpcProvider(getRpcUrl(target), undefined, {
    batchMaxCount: 1,
  });
  const deployer = new ethers.Wallet(deployerPrivateKey, provider);
  const artifact = loadArtifact('ERC721MG');
  const name = flowConfig.mint_config.erc721mg.name;
  const symbol = flowConfig.mint_config.erc721mg.symbol;

  console.log('Deploying ERC721MG with:', deployer.address);
  console.log('Name:', name);
  console.log('Symbol:', symbol);

  const factory = new ethers.ContractFactory(
    artifact.abi as ethers.InterfaceAbi,
    artifact.bytecode.object,
    deployer,
  );
  const collection = await factory.deploy(name, symbol);
  const receipt = await collection.deploymentTransaction()?.wait();
  const address = await collection.getAddress();

  updateConfigContractAddress('nft_erc721mg', address as `0x${string}`, target);

  const state = readState();
  writeState({
    ...state,
    network: target,
    chainId: flowConfig.network.chainIds[target].toString(),
    contracts: {
      ...state.contracts,
      nft_erc721mg: address as `0x${string}`,
    },
  });

  console.log('ERC721MG deployed to:', address);
  if (receipt) {
    console.log('Deploy tx:', receipt.hash, 'block:', receipt.blockNumber);
  }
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
