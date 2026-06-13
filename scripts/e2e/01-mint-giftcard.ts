import { Buffer } from 'node:buffer';
import { type Address, parseUnits } from 'viem';
import {
  flowConfig,
  type ContractAddressBook,
  type GiftcardMetadataConfig,
  isReservedGasSponsorType,
} from './config';
import {
  artifactForMintType,
  canUseDirectNftReserve,
  collectionKeyForMintType,
  configAddress,
  deployContract,
  getAccount,
  getChainId,
  getContractAddresses,
  getNetworkTarget,
  getPublicClient,
  getWalletClient,
  isTbcCollection,
  loadArtifact,
  parseEthConfig,
  readState,
  updateConfigContractAddress,
  waitFor,
  writeState,
} from './lib';

const mintConfig = flowConfig.mint_config;

async function main() {
  const target = getNetworkTarget();
  const publicClient = getPublicClient();
  const deployer = getWalletClient('deployer');
  const alice = getAccount('alice');
  const state = readState();
  const addressBook = getContractAddresses(target);
  const sponsorGasAmount = parseEthConfig(
    'mint_config.sponsor_gas_eth',
    mintConfig.sponsor_gas_eth,
  );
  const metadata = mintConfig.metadata_obj as GiftcardMetadataConfig;
  const metadataUri = resolveMetadataUri(metadata);

  validateMintConfig();

  const collectionKey = collectionKeyForMintType(mintConfig.minty_type);
  const artifactName = artifactForMintType(mintConfig.minty_type);
  const valueMode = metadata.giftcard_type;
  const fundingVariant = fundingVariantForMintType(mintConfig.minty_type, metadata);
  const needsReservedSponsorGas = isReservedGasSponsorType(mintConfig.sponsor_gas_type);
  const needsGasVault =
    needsReservedSponsorGas &&
    mintConfig.reservation_type === 'vault' &&
    sponsorGasAmount > 0n;
  const needsCentralVault = metadata.giftcard_type === 'funded';

  let centralVault =
    configAddress(addressBook.centralVault) ??
    state.contracts.centralVault;
  centralVault = await ignoreStaleLocalAddress(publicClient, centralVault, 'centralVault', target);
  if (needsCentralVault && !centralVault) {
    centralVault = await deployContract('MogateCentralVault', [deployer.account.address]);
    updateConfigContractAddress('centralVault', centralVault, target);
    console.log(`deployed Mogate central vault: ${centralVault}`);
  }

  let gasSponsorVault =
    configAddress(addressBook.gasSponsorVault) ??
    state.contracts.gasSponsorVault;
  gasSponsorVault = await ignoreStaleLocalAddress(
    publicClient,
    gasSponsorVault,
    'gasSponsorVault',
    target,
  );
  if (needsGasVault && !gasSponsorVault) {
    gasSponsorVault = await deployContract('MogateGasSponsorVault', [deployer.account.address]);
    updateConfigContractAddress('gasSponsorVault', gasSponsorVault, target);
    console.log(`deployed gas sponsor vault: ${gasSponsorVault}`);
  }

  let collection =
    configAddress(addressBook[collectionKey]) ??
    state.contracts[collectionKey];
  collection = await ignoreStaleLocalAddress(publicClient, collection, collectionKey, target);
  if (!collection) {
    collection = await deployContract(artifactName);
    updateConfigContractAddress(collectionKey, collection, target);
    console.log(`deployed ${artifactName}: ${collection}`);
  }

  const nftArtifact = loadArtifact(artifactName);
  const tokenId = (await publicClient.readContract({
    address: collection,
    abi: nftArtifact.abi,
    functionName: 'nextTokenId',
  })) as bigint;

  if (
    needsReservedSponsorGas &&
    mintConfig.reservation_type === 'direct-NFT' &&
    canUseDirectNftReserve(mintConfig.minty_type) &&
    sponsorGasAmount > 0n
  ) {
    const mintHash = await deployer.writeContract({
      address: collection,
      abi: nftArtifact.abi,
      functionName: 'mintWithGasReserve',
      args: [alice.address, metadataUri],
      value: sponsorGasAmount,
    });
    await waitFor(mintHash);
  } else {
    const mintHash = await deployer.writeContract({
      address: collection,
      abi: nftArtifact.abi,
      functionName: 'mint',
      args: [alice.address, metadataUri],
    });
    await waitFor(mintHash);
  }

  console.log(`minted token ${tokenId.toString()} to Alice: ${alice.address}`);

  if (gasSponsorVault && needsGasVault) {
    const vaultArtifact = loadArtifact('MogateGasSponsorVault');
    await waitFor(await deployer.writeContract({
      address: gasSponsorVault,
      abi: vaultArtifact.abi,
      functionName: 'setAuthorizedReimburser',
      args: [collection, true],
    }));

    const hash = await deployer.writeContract({
      address: gasSponsorVault,
      abi: vaultArtifact.abi,
      functionName: 'reserveGas',
      args: [collection, tokenId],
      value: sponsorGasAmount,
    });
    await waitFor(hash);
    console.log(`authorized collection for vault gas reimbursement: ${collection}`);
    console.log(`reserved sponsor gas in vault: ${mintConfig.sponsor_gas_eth} ETH`);
  }

  await fundGiftcardFromMetadata(metadata, collection, tokenId, centralVault);

  const contracts: Partial<ContractAddressBook> = {
    ...state.contracts,
    [collectionKey]: collection as Address,
    ...(centralVault ? { centralVault } : {}),
    ...(gasSponsorVault ? { gasSponsorVault } : {}),
  };

  writeState({
    ...state,
    network: target,
    chainId: getChainId(target).toString(),
    contracts,
    giftcard: {
      mintyType: mintConfig.minty_type,
      valueMode,
      fundingVariant,
      tokenId: tokenId.toString(),
      collection: collection as Address,
      metadataUri,
      currentOwner: alice.address,
    },
  });
}

function validateMintConfig() {
  const usesReservedSponsorGas = isReservedGasSponsorType(mintConfig.sponsor_gas_type);

  if (mintConfig.sponsor_gas_type === '') {
    if (mintConfig.reservation_type !== '') {
      throw new Error('reservation_type must be "" when sponsor_gas_type is empty');
    }
  }

  if (usesReservedSponsorGas && mintConfig.reservation_type === '') {
    throw new Error(
      `${mintConfig.sponsor_gas_type} requires reservation_type "vault" or "direct-NFT"`,
    );
  }

  if (!usesReservedSponsorGas && mintConfig.reservation_type !== '') {
    throw new Error(
      `${mintConfig.sponsor_gas_type} does not use reservation_type; use ""`,
    );
  }

  if (usesReservedSponsorGas) {
    const sponsorGasAmount = parseEthConfig(
      'mint_config.sponsor_gas_eth',
      mintConfig.sponsor_gas_eth,
    );
    if (sponsorGasAmount === 0n) {
      throw new Error(`${mintConfig.sponsor_gas_type} requires sponsor_gas_eth > 0`);
    }
  }

  if (
    mintConfig.reservation_type === 'direct-NFT' &&
    !canUseDirectNftReserve(mintConfig.minty_type)
  ) {
    throw new Error(
      'direct-NFT reservation is supported by minty_type "erc721" or "erc721mg-VA". Use vault for plain ERC721MG.',
    );
  }

  if (isTbcCollection(mintConfig.minty_type)) {
    throw new Error(`${mintConfig.minty_type} is scaffolded as TBC and is not deployable yet`);
  }
}

function fundingVariantForMintType(
  mintyType: string,
  metadata: GiftcardMetadataConfig,
) {
  if (metadata.giftcard_type !== 'funded') return 'none';
  if (mintyType === 'erc721mg-A') return 'direct-NFT';
  return 'central-vault';
}

function resolveMetadataUri(metadata: GiftcardMetadataConfig) {
  if (mintConfig.metadata_uri.trim()) return mintConfig.metadata_uri;

  const encoded = Buffer.from(JSON.stringify(metadata)).toString('base64');
  return `data:application/json;base64,${encoded}`;
}

async function fundGiftcardFromMetadata(
  metadata: GiftcardMetadataConfig,
  collection: Address,
  tokenId: bigint,
  centralVault: Address | undefined,
) {
  if (metadata.giftcard_type !== 'funded') return;
  if (!centralVault) throw new Error('funded metadata requires centralVault');

  if (metadata.currency === 'ETH') {
    const amount = parseEthConfig('metadata_obj.value', metadata.value);
    const vaultArtifact = loadArtifact('MogateCentralVault');
    const hash = await getWalletClient('deployer').writeContract({
      address: centralVault,
      abi: vaultArtifact.abi,
      functionName: 'fundGiftcard',
      args: [collection, tokenId],
      value: amount,
    });
    await waitFor(hash);
    console.log(`funded giftcard from metadata: ${metadata.value} ETH`);
    return;
  }

  if (metadata.currency === 'USDC') {
    const token = await resolveFundingToken(metadata);
    const amount = parseUnits(metadata.value, metadata.decimals);
    const erc20Artifact = loadArtifact('MockERC20');
    const vaultArtifact = loadArtifact('MogateCentralVault');
    const deployer = getWalletClient('deployer');

    await waitFor(await deployer.writeContract({
      address: token,
      abi: erc20Artifact.abi,
      functionName: 'approve',
      args: [centralVault, amount],
    }));

    await waitFor(await deployer.writeContract({
      address: centralVault,
      abi: vaultArtifact.abi,
      functionName: 'fundGiftcardErc20',
      args: [collection, tokenId, token, amount],
    }));

    console.log(`funded giftcard from metadata: ${metadata.value} USDC`);
  }
}

async function resolveFundingToken(metadata: GiftcardMetadataConfig) {
  const target = getNetworkTarget();
  const addressBook = getContractAddresses(target);
  let token =
    configAddress(metadata.token_address) ??
    configAddress(addressBook.mockUSDC);

  token = await ignoreStaleLocalAddress(getPublicClient(), token, 'mockUSDC', target);
  if (!token) {
    token = await deployContract('MockERC20', ['Mock USDC', 'mUSDC', 6]);
    updateConfigContractAddress('mockUSDC', token, target);
    console.log(`deployed mock USDC: ${token}`);
  }

  return token;
}

async function ignoreStaleLocalAddress(
  publicClient: ReturnType<typeof getPublicClient>,
  address: Address | undefined,
  label: string,
  target: string,
) {
  if (!address || target !== 'anvil') return address;

  const code = await publicClient.getCode({ address });
  if (code && code !== '0x') return address;

  console.log(`configured anvil ${label} has no code; redeploying`);
  return undefined;
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
