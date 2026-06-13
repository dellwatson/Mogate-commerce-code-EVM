import { type Address, ZERO_ADDRESS } from './payment-code';

export type EvmNetworkTarget = 'sepolia' | 'anvil';

export type EvmContractAddressBook = {
  mintAuthorityGateway: Address;
  paymentCodeGateway7702: Address;
  nftErc721: Address;
  nftErc721mg: Address;
  nftErc721mgVA: Address;
  nftErc721mgA: Address;
  nftErc721mgE: Address;
  gasVault: Address;
  centralVault: Address;
  mockUSDC: Address;
};

export type EvmNetworkConfig = {
  codePrefix: string;
  chainId: bigint;
  defaultRpcUrl: string;
  contracts: EvmContractAddressBook;
};

export const evmNetworks = {
  sepolia: {
    codePrefix: 'sep',
    chainId: 11155111n,
    defaultRpcUrl: 'https://ethereum-sepolia-rpc.publicnode.com',
    contracts: {
      mintAuthorityGateway: '0x0E6aE325c227355219F31D37039C1bf0BfF0d8a5',
      paymentCodeGateway7702: '0xa0b23ed315aa54eac446ed418f6078f6b6c65655',
      nftErc721: '0x391a53086026600d9c388dd759209d937f495973',
      nftErc721mg: '0x4cf031C2ecf8ee6b08bF7ab16a49636A0FADBF9D',
      nftErc721mgVA: ZERO_ADDRESS,
      nftErc721mgA: ZERO_ADDRESS,
      nftErc721mgE: ZERO_ADDRESS,
      gasVault: ZERO_ADDRESS,
      centralVault: ZERO_ADDRESS,
      mockUSDC: ZERO_ADDRESS,
    },
  },
  anvil: {
    codePrefix: 'anvil',
    chainId: 31337n,
    defaultRpcUrl: 'http://127.0.0.1:8545',
    contracts: {
      mintAuthorityGateway: ZERO_ADDRESS,
      paymentCodeGateway7702: ZERO_ADDRESS,
      nftErc721: ZERO_ADDRESS,
      nftErc721mg: ZERO_ADDRESS,
      nftErc721mgVA: ZERO_ADDRESS,
      nftErc721mgA: ZERO_ADDRESS,
      nftErc721mgE: ZERO_ADDRESS,
      gasVault: ZERO_ADDRESS,
      centralVault: ZERO_ADDRESS,
      mockUSDC: ZERO_ADDRESS,
    },
  },
} satisfies Record<EvmNetworkTarget, EvmNetworkConfig>;

export function getEvmNetworkConfig(target: EvmNetworkTarget) {
  return evmNetworks[target];
}

export function getEvmContractAddresses(target: EvmNetworkTarget) {
  return evmNetworks[target].contracts;
}
