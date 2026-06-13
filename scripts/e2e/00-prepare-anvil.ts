import { rmSync } from 'node:fs';
import { type Address } from 'viem';
import { flowConfig, type ContractAddressBook } from './config';
import {
  deployContract,
  getAccount,
  getNetworkTarget,
  getPaymentCodePath,
  getPublicClient,
  getStatePath,
  getWalletClient,
  updateConfigContractAddress,
  writeState,
} from './lib';

async function main() {
  const target = getNetworkTarget();
  if (target !== 'anvil') {
    throw new Error('00-prepare-anvil.ts must be run with --network=anvil');
  }

  rmSync(getStatePath(), { force: true });
  rmSync(getPaymentCodePath(), { force: true });

  const publicClient = getPublicClient();
  const deployer = getWalletClient('deployer');
  const alice = getAccount('alice');
  const bob = getAccount('bob');

  await setNativeBalance(deployer.account.address, '0x3635c9adc5dea00000'); // 1000 ETH
  await setNativeBalance(alice.address, '0x3635c9adc5dea00000'); // 1000 ETH

  const gasSponsorVault = await ensureContract(
    'gasSponsorVault',
    'MogateGasSponsorVault',
    [deployer.account.address],
  );

  const nftErc721 = await ensureContract('nft_erc721', 'ERC721Basic', []);
  await zeroNativeBalance(bob.address);

  writeState({
    network: 'anvil',
    chainId: flowConfig.network.chainIds.anvil.toString(),
    contracts: {
      gasSponsorVault,
      nft_erc721: nftErc721,
    },
  });

  const bobBalance = await publicClient.getBalance({ address: bob.address });
  console.log(
    JSON.stringify(
      {
        ok: true,
        gasSponsorVault,
        nft_erc721: nftErc721,
        alice: alice.address,
        bob: bob.address,
        bobNativeWei: bobBalance.toString(),
        note: 'Anvil preparation is ERC721Basic-only. ERC721MG/ERC721MG-VA stay Sepolia/CoFHE-only.',
      },
      null,
      2,
    ),
  );
}

async function ensureContract(
  key: keyof ContractAddressBook,
  artifactName: string,
  args: readonly unknown[],
) {
  const address = await deployContract(artifactName, args);
  updateConfigContractAddress(key, address, 'anvil');
  console.log(`prepared ${key}: ${address}`);
  return address;
}

async function setNativeBalance(address: Address, hexWei: `0x${string}`) {
  const publicClient = getPublicClient();
  await (publicClient as { request: (args: { method: string; params: unknown[] }) => Promise<unknown> }).request({
    method: 'anvil_setBalance',
    params: [address, hexWei],
  });
}

async function zeroNativeBalance(address: Address) {
  const publicClient = getPublicClient();
  await (publicClient as { request: (args: { method: string; params: unknown[] }) => Promise<unknown> }).request({
    method: 'anvil_setBalance',
    params: [address, '0x0'],
  });
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
