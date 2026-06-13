import {
  type Address,
  type Hex,
  PaymentCodeGenerationMode,
  SponsorMode,
  VisibilityPaymentCode,
  ZERO_ADDRESS,
  ZERO_BYTES32,
} from "../../packages/sdk/payment-code";

export type NetworkTarget = "sepolia" | "anvil";

export type AccountRole =
  | "deployer"
  | "alice"
  | "bob"
  | "merchantExecutor"
  | "merchantRecipient";

export type ContractAddressBook = {
  mintAuthorityGateway: Address;
  paymentCodeGateway: Address;
  nft_erc721: Address;
  nft_erc721mg: Address;
  nft_erc721mg_va: Address;
  nft_erc721mg_a: Address;
  nft_erc721mg_e: Address;
  gasSponsorVault: Address;
  centralVault: Address;
  mockUSDC: Address;
};

export type MintyType =
  | "erc721"
  | "erc721mg"
  | "erc721mg-VA"
  | "erc721mg-A"
  | "erc721mg-E";
export type SponsorGasType =
  | ""
  | "var_A"
  | "var_A-7702"
  | "7702-only"
  | "var_B";
export type ReservedGasSponsorType = "var_A" | "var_A-7702";
export type ReservationType = "" | "direct-NFT" | "vault"; // only for var_A / var_A-7702
export type SponsorGasVariantCase = {
  label: string;
  sponsor_gas_type: Exclude<SponsorGasType, "">;
  reservation_type: ReservationType;
};
export type InitialTransferGasMode = "no-sponsor" | "sponsor-gas-tbc";
export type PaymentCodeRecipientMode = "locked" | "free";
export type VisibilityConfig = "auto" | VisibilityPaymentCode;
export type SponsorModeConfig = "from-giftcard" | SponsorMode;
export type ExpiryConfig =
  | ""
  | "none"
  | `${number}s`
  | `${number}m`
  | `${number}h`
  | `${number}d`;
export type GiftcardMetadataConfig = {
  name: string;
  description: string;
  image: string;
  giftcard_type: "voucher" | "funded";
  value: string;
  currency: "NONE" | "ETH" | "USDC";
  decimals: number;
  token_address: Address;
};
export type Erc721mgMintConfig = {
  name: string;
  symbol: string;
  sample_json_path: string;
  to: Address;
  uri: string;
  cipher_ref: string;
  key_handle: string;
};

export const sponsorGasVariantCases = [
  {
    label: "var_A vault",
    sponsor_gas_type: "var_A",
    reservation_type: "vault",
  },
  {
    label: "var_A direct-NFT",
    sponsor_gas_type: "var_A",
    reservation_type: "direct-NFT",
  },
  {
    label: "var_A-7702 vault",
    sponsor_gas_type: "var_A-7702",
    reservation_type: "vault",
  },
  {
    label: "var_A-7702 direct-NFT",
    sponsor_gas_type: "var_A-7702",
    reservation_type: "direct-NFT",
  },
  {
    label: "7702-only",
    sponsor_gas_type: "7702-only",
    reservation_type: "",
  },
  {
    label: "var_B",
    sponsor_gas_type: "var_B",
    reservation_type: "",
  },
] as const satisfies readonly SponsorGasVariantCase[];

export function isReservedGasSponsorType(
  sponsorGasType: SponsorGasType,
): sponsorGasType is ReservedGasSponsorType {
  return sponsorGasType === "var_A" || sponsorGasType === "var_A-7702";
}

export const programmablePaymentConfig = {
  network: {
    target: "sepolia" as NetworkTarget,
    codePrefix: {
      sepolia: "sep",
      anvil: "anvil",
    } satisfies Record<NetworkTarget, string>,
    rpcUrls: {
      sepolia: "https://ethereum-sepolia-rpc.publicnode.com",
      anvil: "http://127.0.0.1:8545",
    } satisfies Record<NetworkTarget, string>,
    chainIds: {
      sepolia: 11155111n,
      anvil: 31337n,
    } satisfies Record<NetworkTarget, bigint>,
  },

  // Keep private keys in .env, not in config. These names match the script role.
  accounts: {
    deployer: { privateKeyEnv: "PVT_KEY_DEPLOYER" },
    alice: { privateKeyEnv: "PVT_KEY_ALICE" },
    bob: { privateKeyEnv: "PVT_KEY_BOB" },
    merchantExecutor: { privateKeyEnv: "PVT_KEY_MERCHANT_EXECUTOR" },
    merchantRecipient: { privateKeyEnv: "PVT_KEY_MERCHANT_RECIPIENT" },
  } satisfies Record<AccountRole, { privateKeyEnv: string }>,

  // Deployment scripts update these address strings after deployment.
  contracts: {
    sepolia: {
      mintAuthorityGateway:
        "0x0E6aE325c227355219F31D37039C1bf0BfF0d8a5" as Address, // no-fherc20
      paymentCodeGateway:
        "0xa0b23ed315aa54eac446ed418f6078f6b6c65655" as Address,
      nft_erc721: "0x391a53086026600d9c388dd759209d937f495973" as Address,
      nft_erc721mg: "0x4cf031C2ecf8ee6b08bF7ab16a49636A0FADBF9D" as Address,
      nft_erc721mg_va: "0x0000000000000000000000000000000000000000" as Address,
      nft_erc721mg_a: "0x0000000000000000000000000000000000000000" as Address,
      nft_erc721mg_e: "0x0000000000000000000000000000000000000000" as Address,
      gasSponsorVault: "0x0000000000000000000000000000000000000000" as Address,
      centralVault: "0x0000000000000000000000000000000000000000" as Address,
      mockUSDC: "0x0000000000000000000000000000000000000000" as Address,
    },
    anvil: {
      mintAuthorityGateway:
        "0x0000000000000000000000000000000000000000" as Address,
      paymentCodeGateway:
        "0x0000000000000000000000000000000000000000" as Address,
      nft_erc721: "0x16f0eb9cd042e3d9e519baf660c18f4e8e4ef93e" as Address,
      nft_erc721mg: "0x0000000000000000000000000000000000000000" as Address,
      nft_erc721mg_va: "0x0000000000000000000000000000000000000000" as Address,
      nft_erc721mg_a: "0x0000000000000000000000000000000000000000" as Address,
      nft_erc721mg_e: "0x0000000000000000000000000000000000000000" as Address,
      gasSponsorVault: "0xfe9df23d3efab6cc71d3395affb3aa505d1935eb" as Address,
      centralVault: "0x0000000000000000000000000000000000000000" as Address,
      mockUSDC: "0x0000000000000000000000000000000000000000" as Address,
    },
  } satisfies Record<NetworkTarget, ContractAddressBook>,

  // This is the 01-mint-giftcard switchboard.
  // 01-mint-giftcard uses this exact object shape from scripts/e2e/config.ts:
  // minty_type: "erc721" | "erc721mg" | "erc721mg-VA" | "erc721mg-A" | "erc721mg-E"
  // sponsor_gas_type: "" | "var_A" | "var_A-7702" | "7702-only" | "var_B"
  // reservation_type: "" | "direct-NFT" | "vault"
  // Valid sponsor matrix: no-sponsor, var_A+vault, var_A+direct-NFT,
  // var_A-7702+vault, var_A-7702+direct-NFT, 7702-only, var_B.
  // The six non-empty sponsor variants are exported as sponsorGasVariantCases.
  mint_config: {
    minty_type: "erc721" as MintyType,
    sponsor_gas_type: "var_A" as SponsorGasType,
    reservation_type: "vault" as ReservationType,
    metadata_uri:
      "https://encorestatic.com/b/1v3tm0kb0mg6uavp66q0/giftcard_71_1780400738869.json",
    metadata_obj: {
      name: "Mogate Test Giftcard",
      description: "Programmable payment code test giftcard",
      image: "",
      giftcard_type: "voucher",
      value: "0",
      currency: "NONE",
      decimals: 0,
      token_address: ZERO_ADDRESS as Address,
    } satisfies GiftcardMetadataConfig,
    erc721mg: {
      name: "Mogate Giftcode",
      symbol: "MGC",
      sample_json_path: "scripts/mint/sample.json",
      to: ZERO_ADDRESS as Address,
      uri: "",
      cipher_ref: "",
      key_handle: "",
    } satisfies Erc721mgMintConfig,
    sponsor_gas_eth: "0.003",
  },

  initialTransfer: {
    enabled: true,
    gasMode: "no-sponsor" as InitialTransferGasMode,
  },

  paymentCode: {
    generationMode: PaymentCodeGenerationMode.SignatureOnly,
    recipientMode: "locked" as PaymentCodeRecipientMode,
    visibilityPaymentCode: "auto" as VisibilityConfig,
    expiry: "60s" as ExpiryConfig,
    rulesHash: ZERO_BYTES32 as Hex,
    sponsorMode: "from-giftcard" as SponsorModeConfig,
    gasReimbursementLimitEth: "0.0",
    lockedRecipient: ZERO_ADDRESS as Address,
  },

  state: {
    sepolia: {
      stateFile: ".mogate-flow/sepolia-state.json",
      paymentCodeFile: ".mogate-flow/sepolia-payment-code.txt",
    },
    anvil: {
      stateFile: ".mogate-flow/anvil-state.json",
      paymentCodeFile: ".mogate-flow/anvil-payment-code.txt",
    },
  } satisfies Record<
    NetworkTarget,
    { stateFile: string; paymentCodeFile: string }
  >,
} as const;

export const flowConfig = programmablePaymentConfig;
