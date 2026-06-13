import { Buffer } from 'node:buffer';
import { type Address, parseUnits } from 'viem';
import { ZERO_ADDRESS } from '../../packages/sdk/payment-code';
import {
  flowConfig,
  type ContractAddressBook,
  type GiftcardMetadataConfig,
  isReservedGasSponsorType,
} from './config';
import {
  assertNetworkReady,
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
  updateConfigRecentMinted,
  updateConfigContractAddress,
  waitFor,
  writeState,
} from './lib';

const mintConfig = flowConfig.mint_config;

async function main() {
  const target = getNetworkTarget();
  await assertNetworkReady('01-mint-giftcard');

  const publicClient = getPublicClient();
  const deployer = getWalletClient('deployer');
  const minter = getWalletClient('alice');
  const mintRecipient = resolveMintRecipient();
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

  console.log('01 mint giftcard');
  console.log(`- network: ${target} (chainId ${getChainId(target).toString()})`);
  console.log(`- giftcard type: ${metadata.giftcard_type}`);
  console.log(`- minty_type: ${mintConfig.minty_type} -> ${collectionKey} / ${artifactName}`);
  console.log(`- mint_to: ${mintConfig.mint_to} (${mintRecipient.address})`);
  console.log(`- sponsor_gas_type: ${mintConfig.sponsor_gas_type || 'none'}`);
  console.log(`- reservation_type: ${mintConfig.reservation_type || 'none'}`);
  console.log(`- sponsor_gas_eth: ${mintConfig.sponsor_gas_eth}`);
  console.log(`- Alice/minter: ${minter.account.address}`);
  console.log(`- deployer: ${deployer.account.address}`);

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
  console.log(`- collection address: ${collection}`);
  console.log(`- gas sponsor vault: ${gasSponsorVault ?? ZERO_ADDRESS}`);
  console.log(`- central vault: ${centralVault ?? ZERO_ADDRESS}`);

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
    const mintHash = await minter.writeContract({
      address: collection,
      abi: nftArtifact.abi,
      functionName: 'mintWithGasReserve',
      args: [mintRecipient.address, metadataUri],
      value: sponsorGasAmount,
    });
    await waitFor(mintHash);
  } else {
    const mintHash = await minter.writeContract({
      address: collection,
      abi: nftArtifact.abi,
      functionName: 'mint',
      args: [mintRecipient.address, metadataUri],
    });
    await waitFor(mintHash);
  }

  console.log(
    `Alice minted token ${tokenId.toString()} to ${mintRecipient.role}: ${mintRecipient.address}`,
  );

  if (gasSponsorVault && needsGasVault) {
    const vaultArtifact = loadArtifact('MogateGasSponsorVault');
    await waitFor(await deployer.writeContract({
      address: gasSponsorVault,
      abi: vaultArtifact.abi,
      functionName: 'setAuthorizedReimburser',
      args: [collection, true],
    }));

    const hash = await minter.writeContract({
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

  const nextState = {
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
      currentOwner: mintRecipient.address,
    },
  };

  writeState(nextState);
  updateConfigRecentMinted({
    network: target,
    chainId: getChainId(target).toString(),
    minty_type: mintConfig.minty_type,
    giftcard_type: valueMode,
    funding_variant: fundingVariant,
    collection: collection as Address,
    tokenId: tokenId.toString(),
    minted_to_role: mintConfig.mint_to,
    minted_to: mintRecipient.address,
    current_owner: mintRecipient.address,
    metadata_uri: metadataUri,
    sponsor_gas_type: mintConfig.sponsor_gas_type,
    reservation_type: mintConfig.reservation_type,
    sponsor_gas_eth: mintConfig.sponsor_gas_eth,
    gas_sponsor_vault: gasSponsorVault ?? ZERO_ADDRESS,
    central_vault: centralVault ?? ZERO_ADDRESS,
  });

  console.log('mint result');
  console.log(`- tokenId: ${tokenId.toString()}`);
  console.log(`- owner: ${mintRecipient.address}`);
  console.log('- updated config.recent_minted');
}

function resolveMintRecipient() {
  if (mintConfig.mint_to === 'bob') {
    const bob = getAccount('bob');
    return { role: 'bob', address: bob.address };
  }

  const alice = getAccount('alice');
  return { role: 'alice', address: alice.address };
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
    const hash = await getWalletClient('alice').writeContract({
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
    const minter = getWalletClient('alice');
    const mockToken = configAddress(getContractAddresses(getNetworkTarget()).mockUSDC);

    if (getNetworkTarget() === 'anvil' || token.toLowerCase() === mockToken?.toLowerCase()) {
      await waitFor(await minter.writeContract({
        address: token,
        abi: erc20Artifact.abi,
        functionName: 'mint',
        args: [minter.account.address, amount],
      }));
    }

    await waitFor(await minter.writeContract({
      address: token,
      abi: erc20Artifact.abi,
      functionName: 'approve',
      args: [centralVault, amount],
    }));

    await waitFor(await minter.writeContract({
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

  throw new Error(
    [
      `01-mint-giftcard: configured Anvil ${label} has no code at ${address}.`,
      '',
      'Anvil is running, but this is a fresh local chain or the prepared contracts are missing.',
      'Run this first:',
      '  npm run anvil:prepare-basic',
      '',
      'Then run mint again:',
      '  npm run mint:giftcard -- --network=anvil',
    ].join('\n'),
  );
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
