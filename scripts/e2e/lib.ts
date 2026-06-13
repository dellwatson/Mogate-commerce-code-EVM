import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { config as loadEnv } from 'dotenv';
import {
  type Address,
  type Hex,
  createPublicClient,
  createWalletClient,
  defineChain,
  formatEther,
  getContract,
  http,
  parseEther,
} from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import {
  SponsorMode,
  ZERO_ADDRESS,
} from '../../packages/sdk/payment-code';
import {
  flowConfig,
  type AccountRole,
  type ContractAddressBook,
  type ExpiryConfig,
  type MintyType,
  type NetworkTarget,
} from './config';

const rootDir = fileURLToPath(new URL('../..', import.meta.url));
const configPath = fileURLToPath(new URL('./config.ts', import.meta.url));

loadEnv({ path: join(rootDir, '.env') });

export type FlowState = {
  network: NetworkTarget;
  chainId: string;
  contracts: Partial<ContractAddressBook>;
  giftcard?: {
    mintyType: MintyType;
    valueMode: 'voucher' | 'funded';
    fundingVariant: string;
    tokenId: string;
    collection: Address;
    metadataUri: string;
    currentOwner: Address;
  };
  paymentCode?: {
    encoded: string;
    generationMode: string;
    holder: Address;
  };
};

export type SponsorGasBalance = {
  sponsorGasType: string;
  reservationType: string;
  collection: Address;
  tokenId: string;
  location: 'none' | 'vault' | 'direct-NFT';
  sponsorAddress?: Address;
  amountWei: bigint;
  amountEth: string;
};

export function getNetworkTarget(): NetworkTarget {
  const cliNetwork = process.argv
    .find((arg) => arg.startsWith('--network='))
    ?.split('=')[1] as NetworkTarget | undefined;
  const target = cliNetwork ?? flowConfig.network.target;

  if (!(target in flowConfig.network.chainIds)) {
    throw new Error(`Unsupported network target: ${target}`);
  }

  return target;
}

export function getChainId(target = getNetworkTarget()) {
  return flowConfig.network.chainIds[target];
}

export function getCodePrefix(target = getNetworkTarget()) {
  return flowConfig.network.codePrefix[target];
}

export function getContractAddresses(target = getNetworkTarget()) {
  return flowConfig.contracts[target];
}

export function getStateConfig(target = getNetworkTarget()) {
  return flowConfig.state[target];
}

export function getChain() {
  const target = getNetworkTarget();
  return defineChain({
    id: Number(getChainId(target)),
    name: target,
    nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
    rpcUrls: { default: { http: [getRpcUrl(target)] } },
  });
}

export function getPublicClient() {
  const target = getNetworkTarget();
  return createPublicClient({
    chain: getChain(),
    transport: http(getRpcUrl(target)),
  });
}

export function getAccount(role: AccountRole) {
  const accountConfig = flowConfig.accounts[role];
  const privateKey = normalizePrivateKey(
    process.env[accountConfig.privateKeyEnv],
    accountConfig.privateKeyEnv,
  );
  if (!privateKey) {
    throw new Error(`${accountConfig.privateKeyEnv} is required for ${role}`);
  }
  return privateKeyToAccount(privateKey);
}

export function getWalletClient(role: AccountRole) {
  const target = getNetworkTarget();
  return createWalletClient({
    account: getAccount(role),
    chain: getChain(),
    transport: http(getRpcUrl(target)),
  });
}

export function getStatePath() {
  return join(rootDir, getStateConfig().stateFile);
}

export function getPaymentCodePath() {
  return join(rootDir, getStateConfig().paymentCodeFile);
}

export function readState(): FlowState {
  const target = getNetworkTarget();
  const path = getStatePath();
  if (!existsSync(path)) {
    return {
      network: target,
      chainId: getChainId(target).toString(),
      contracts: {},
    };
  }

  return JSON.parse(readFileSync(path, 'utf8')) as FlowState;
}

export function writeState(state: FlowState) {
  const path = getStatePath();
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify(state, null, 2)}\n`);
}

export function writePaymentCode(code: string) {
  const path = getPaymentCodePath();
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${code}\n`);
}

export function readPaymentCode() {
  const stateCode = readState().paymentCode?.encoded;
  if (stateCode) return stateCode;

  const path = getPaymentCodePath();
  if (!existsSync(path)) throw new Error('Missing payment code. Run flow:generate first.');
  return readFileSync(path, 'utf8').trim();
}

export function loadArtifact(contractName: string) {
  let path = '';
  const artifactsDir = join(rootDir, 'artifacts', 'contracts');
  const hardhatArtifact = findArtifact(artifactsDir, contractName);
  if (hardhatArtifact) {
    path = hardhatArtifact;
  }

  if (!existsSync(path)) {
    path = join(rootDir, 'out', `${contractName}.sol`, `${contractName}.json`);
  }

  if (!existsSync(path)) {
    const outDir = join(rootDir, 'out');
    const found = existsSync(outDir)
      ? readdirSync(outDir)
          .map((entry) => join(outDir, entry, `${contractName}.json`))
          .find((candidate) => existsSync(candidate))
      : undefined;
    if (found) path = found;
  }

  if (!existsSync(path)) {
    throw new Error(`Missing ${contractName} artifact. Run npm run build first.`);
  }

  const rawArtifact = JSON.parse(readFileSync(path, 'utf8')) as {
    abi: unknown[];
    bytecode: Hex | { object: Hex };
    deployedBytecode: Hex | { object: Hex };
  };

  return {
    ...rawArtifact,
    bytecode:
      typeof rawArtifact.bytecode === 'string'
        ? { object: rawArtifact.bytecode }
        : rawArtifact.bytecode,
    deployedBytecode:
      typeof rawArtifact.deployedBytecode === 'string'
        ? { object: rawArtifact.deployedBytecode }
        : rawArtifact.deployedBytecode,
  };
}

function findArtifact(baseDir: string, contractName: string): string | undefined {
  if (!existsSync(baseDir)) return undefined;

  for (const entry of readdirSync(baseDir, { withFileTypes: true })) {
    const fullPath = join(baseDir, entry.name);
    if (entry.isDirectory()) {
      const nested = findArtifact(fullPath, contractName);
      if (nested) return nested;
      continue;
    }

    if (entry.name === `${contractName}.json`) {
      return fullPath;
    }
  }

  return undefined;
}

export async function deployContract(
  contractName: string,
  args: readonly unknown[] = [],
): Promise<Address> {
  const publicClient = getPublicClient();
  const deployer = getWalletClient('deployer');
  const artifact = loadArtifact(contractName);

  const hash = await deployer.deployContract({
    abi: artifact.abi,
    bytecode: artifact.bytecode.object,
    args,
  });
  const receipt = await publicClient.waitForTransactionReceipt({ hash });
  if (!receipt.contractAddress) throw new Error(`${contractName} deployment did not return address`);
  return receipt.contractAddress;
}

export function getRpcUrl(target = getNetworkTarget()) {
  const envName = `${target.toUpperCase()}_RPC_URL`;
  return process.env[envName] ?? flowConfig.network.rpcUrls[target];
}

export function configAddress(address: Address | undefined): Address | undefined {
  if (!address || address.toLowerCase() === ZERO_ADDRESS) {
    return undefined;
  }
  return address;
}

export function updateConfigContractAddress(
  key: keyof ContractAddressBook,
  address: Address,
  target = getNetworkTarget(),
) {
  const raw = readFileSync(configPath, 'utf8');
  const pattern = new RegExp(
    `(${target}:\\s*\\{[\\s\\S]*?${key}:\\s*(?:\\n\\s*)?["'])0x[0-9a-fA-F]{40}(["']\\s*as Address)`,
  );
  if (!pattern.test(raw)) {
    throw new Error(`Unable to find config contract address for ${target}.${key}`);
  }
  const next = raw.replace(pattern, `$1${address}$2`);
  if (next === raw) {
    return;
  }
  writeFileSync(configPath, next);
}

export function collectionKeyForMintType(mintyType: MintyType): keyof ContractAddressBook {
  if (mintyType === 'erc721') return 'nft_erc721';
  if (mintyType === 'erc721mg-VA') return 'nft_erc721mg_va';
  if (mintyType === 'erc721mg-A') return 'nft_erc721mg_a';
  if (mintyType === 'erc721mg-E') return 'nft_erc721mg_e';
  return 'nft_erc721mg';
}

export function artifactForMintType(mintyType: MintyType | string | undefined) {
  if (mintyType === 'erc721') return 'ERC721Basic';
  if (mintyType === 'erc721mg-VA') return 'ERC721MG_VA';
  return 'ERC721MG';
}

export function canUseDirectNftReserve(mintyType: MintyType | string | undefined) {
  return mintyType === 'erc721' || mintyType === 'erc721mg-VA';
}

export function isTbcCollection(mintyType: MintyType) {
  return mintyType === 'erc721mg-A' || mintyType === 'erc721mg-E';
}

export async function waitFor(hash: Hex) {
  const publicClient = getPublicClient();
  return publicClient.waitForTransactionReceipt({ hash });
}

export function getNftContract(address: Address, artifactName = 'ERC721MG') {
  const publicClient = getPublicClient();
  const artifact = loadArtifact(artifactName);
  return getContract({
    address,
    abi: artifact.abi,
    client: publicClient,
  });
}

export function getGatewayContract(address: Address) {
  const publicClient = getPublicClient();
  const artifact = loadArtifact('MogatePaymentCodeGateway7702');
  return getContract({
    address,
    abi: artifact.abi,
    client: publicClient,
  });
}

export function getVaultContract(address: Address) {
  const publicClient = getPublicClient();
  const artifact = loadArtifact('MogateCentralVault');
  return getContract({
    address,
    abi: artifact.abi,
    client: publicClient,
  });
}

export function getGasSponsorVaultContract(address: Address) {
  const publicClient = getPublicClient();
  const artifact = loadArtifact('MogateGasSponsorVault');
  return getContract({
    address,
    abi: artifact.abi,
    client: publicClient,
  });
}

export async function readCurrentSponsorGasBalance(): Promise<SponsorGasBalance> {
  const state = readState();
  if (!state.giftcard) {
    throw new Error('Missing minted giftcard. Run mint:giftcard first.');
  }

  return readSponsorGasBalance({
    collection: state.giftcard.collection,
    mintyType: state.giftcard.mintyType,
    tokenId: BigInt(state.giftcard.tokenId),
  });
}

export async function readSponsorGasBalance(input: {
  collection: Address;
  mintyType: MintyType | string;
  tokenId: bigint;
}): Promise<SponsorGasBalance> {
  const publicClient = getPublicClient();
  const state = readState();
  const target = getNetworkTarget();
  const addressBook = getContractAddresses(target);
  const reservationType = flowConfig.mint_config.reservation_type;
  const base = {
    sponsorGasType: flowConfig.mint_config.sponsor_gas_type || 'none',
    reservationType: reservationType || 'none',
    collection: input.collection,
    tokenId: input.tokenId.toString(),
  };

  if (reservationType === 'direct-NFT') {
    const nftArtifact = loadArtifact(artifactForMintType(input.mintyType));
    const amountWei = (await publicClient.readContract({
      address: input.collection,
      abi: nftArtifact.abi,
      functionName: 'gasReserve',
      args: [input.collection, input.tokenId],
    })) as bigint;

    return {
      ...base,
      location: 'direct-NFT',
      sponsorAddress: input.collection,
      amountWei,
      amountEth: formatEther(amountWei),
    };
  }

  if (reservationType === 'vault') {
    const gasSponsorVault =
      state.contracts.gasSponsorVault ??
      configAddress(addressBook.gasSponsorVault);
    if (!gasSponsorVault) {
      throw new Error('Missing gasSponsorVault for vault sponsor balance');
    }

    const vaultArtifact = loadArtifact('MogateGasSponsorVault');
    const amountWei = (await publicClient.readContract({
      address: gasSponsorVault,
      abi: vaultArtifact.abi,
      functionName: 'gasReserve',
      args: [input.collection, input.tokenId],
    })) as bigint;

    return {
      ...base,
      location: 'vault',
      sponsorAddress: gasSponsorVault,
      amountWei,
      amountEth: formatEther(amountWei),
    };
  }

  return {
    ...base,
    location: 'none',
    amountWei: 0n,
    amountEth: '0',
  };
}

export async function setAnvilNativeBalance(address: Address, hexWei: `0x${string}`) {
  if (getNetworkTarget() !== 'anvil') return;

  const publicClient = getPublicClient();
  await (publicClient as { request: (args: { method: string; params: unknown[] }) => Promise<unknown> }).request({
    method: 'anvil_setBalance',
    params: [address, hexWei],
  });
}

export function resolveInitialRecipient(): { role: AccountRole; address: Address } {
  const account = getAccount('bob');
  return { role: 'bob', address: account.address };
}

export function parseEthConfig(label: string, value: string) {
  const trimmed = value.trim();
  if (!/^\d+(\.\d+)?$/.test(trimmed)) {
    throw new Error(`${label} must be a human ETH amount string, e.g. "0.01"`);
  }
  return parseEther(trimmed);
}

export function parseExpirySeconds(expiry: ExpiryConfig): bigint {
  if (!expiry || expiry === 'none') return 0n;

  const match = /^(\d+)([smhd])$/.exec(expiry);
  if (!match) {
    throw new Error('paymentCode.expiry must be "", "none", "60s", "5m", "1h", or "1d"');
  }

  const amount = BigInt(match[1]!);
  const unit = match[2]!;
  if (unit === 's') return amount;
  if (unit === 'm') return amount * 60n;
  if (unit === 'h') return amount * 60n * 60n;
  return amount * 24n * 60n * 60n;
}

export function resolveSponsorMode() {
  const configured = flowConfig.paymentCode.sponsorMode;
  if (configured !== 'from-giftcard') return configured;
  if (
    flowConfig.mint_config.sponsor_gas_type === '' ||
    flowConfig.mint_config.sponsor_gas_type === '7702-only'
  ) {
    return SponsorMode.RecipientPays;
  }

  const sponsorAmount = parseEthConfig(
    'mint_config.sponsor_gas_eth',
    flowConfig.mint_config.sponsor_gas_eth,
  );
  const hasReservedGas =
    sponsorAmount > 0n &&
    (flowConfig.mint_config.reservation_type === 'vault' ||
      flowConfig.mint_config.reservation_type === 'direct-NFT');

  return hasReservedGas ? SponsorMode.ReservedMeasured : SponsorMode.RecipientPays;
}

export function resolveGasLimit() {
  const explicitLimit = parseEthConfig(
    'paymentCode.gasReimbursementLimitEth',
    flowConfig.paymentCode.gasReimbursementLimitEth,
  );
  if (explicitLimit > 0n) return explicitLimit;

  const sponsorAmount = parseEthConfig(
    'mint_config.sponsor_gas_eth',
    flowConfig.mint_config.sponsor_gas_eth,
  );
  return sponsorAmount;
}

export { parseEther };

function normalizePrivateKey(value: string | undefined, envName: string): Hex | undefined {
  if (!value) return undefined;

  const trimmed = value.trim();
  if (/^0x[0-9a-fA-F]{64}$/.test(trimmed)) return trimmed as Hex;
  if (/^[0-9a-fA-F]{64}$/.test(trimmed)) return `0x${trimmed}` as Hex;

  throw new Error(`${envName} must be a 32-byte private key, with or without 0x prefix`);
}
