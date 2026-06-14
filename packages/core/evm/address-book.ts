import { type Address, ZERO_ADDRESS } from './payment-code';

export type EvmNetworkTarget = 'sepolia' | 'arbitrumSepolia' | 'anvil';

export type EvmContractAddressBook = {
  mintAuthorityGateway: Address;
  paymentCodeGateway7702: Address;
  mogate7702Account: Address;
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
  uiDefaults: {
    lockedRecipient: Address;
    scanTokenIdFrom: number;
    scanTokenIdTo: number;
  };
};

export const evmNetworks = {
  sepolia: {
    codePrefix: 'sep',
    chainId: 11155111n,
    defaultRpcUrl: 'https://ethereum-sepolia-rpc.publicnode.com',
    contracts: {
      mintAuthorityGateway: '0x0E6aE325c227355219F31D37039C1bf0BfF0d8a5',
      paymentCodeGateway7702: '0xa0b23ed315aa54eac446ed418f6078f6b6c65655',
      mogate7702Account: '0x5a5c8b5af0dcbe2aa5345b3f87bbeebf5b6f6dcb',
      nftErc721: '0x391a53086026600d9c388dd759209d937f495973',
      nftErc721mg: '0x4cf031C2ecf8ee6b08bF7ab16a49636A0FADBF9D',
      nftErc721mgVA: ZERO_ADDRESS,
      nftErc721mgA: ZERO_ADDRESS,
      nftErc721mgE: ZERO_ADDRESS,
      gasVault: '0x411d575c0381a758d7ed690d248df33c78203387',
      centralVault: ZERO_ADDRESS,
      mockUSDC: ZERO_ADDRESS,
    },
    uiDefaults: {
      lockedRecipient: '0xb82C17d56dEd14A8ebbf58268140e51c46B88234',
      scanTokenIdFrom: 1,
      scanTokenIdTo: 60,
    },
  },
  arbitrumSepolia: {
    codePrefix: 'arb',
    chainId: 421614n,
    defaultRpcUrl: 'https://sepolia-rollup.arbitrum.io/rpc',
    contracts: {
      mintAuthorityGateway: '0x58C18578885BdB7f469612aAB662cfDF33dde3e1',
      paymentCodeGateway7702: '0xd290428e60932a34551cd385adcbb9faf8850c89',
      mogate7702Account: '0xe2eec3443af330514e9fb6b3fa6880f56c069d8c',
      nftErc721: '0x558a682636988925f48ef58d3975293665b69c86',
      nftErc721mg: '0xb5b1f04020b1226c545bed6f122a5726664aec0f',
      nftErc721mgVA: ZERO_ADDRESS,
      nftErc721mgA: ZERO_ADDRESS,
      nftErc721mgE: ZERO_ADDRESS,
      gasVault: '0x7a596d23c80000cc3aecf9cdd6be086cd8a2ab6c',
      centralVault: '0x9cf184163351a9b2cab63a351f34532ea2913764',
      mockUSDC: '0x981a93ba85ca910beb8b093cc3677e195d2a1984',
    },
    uiDefaults: {
      lockedRecipient: '0xb82C17d56dEd14A8ebbf58268140e51c46B88234',
      scanTokenIdFrom: 1,
      scanTokenIdTo: 60,
    },
  },
  anvil: {
    codePrefix: 'anvil',
    chainId: 31337n,
    defaultRpcUrl: 'http://127.0.0.1:8545',
    contracts: {
      mintAuthorityGateway: ZERO_ADDRESS,
      paymentCodeGateway7702: ZERO_ADDRESS,
      mogate7702Account: ZERO_ADDRESS,
      nftErc721: ZERO_ADDRESS,
      nftErc721mg: ZERO_ADDRESS,
      nftErc721mgVA: ZERO_ADDRESS,
      nftErc721mgA: ZERO_ADDRESS,
      nftErc721mgE: ZERO_ADDRESS,
      gasVault: ZERO_ADDRESS,
      centralVault: ZERO_ADDRESS,
      mockUSDC: ZERO_ADDRESS,
    },
    uiDefaults: {
      lockedRecipient: ZERO_ADDRESS,
      scanTokenIdFrom: 1,
      scanTokenIdTo: 60,
    },
  },
} satisfies Record<EvmNetworkTarget, EvmNetworkConfig>;

export function getEvmNetworkConfig(target: EvmNetworkTarget) {
  return evmNetworks[target];
}

export function getEvmContractAddresses(target: EvmNetworkTarget) {
  return evmNetworks[target].contracts;
}
