import { config as loadEnv } from "dotenv";
import { fileURLToPath } from "node:url";
import {
  type Address,
  type Hex,
  SponsorMode,
  VisibilityPaymentCode,
  ZERO_ADDRESS,
  ZERO_BYTES32,
} from "../../packages/sdk/payment-code";

loadEnv({ path: fileURLToPath(new URL("../../.env", import.meta.url)) });

export type NetworkTarget = "sepolia" | "arbitrumSepolia" | "anvil";

export type AccountRole =
  | "deployer"
  | "alice"
  | "bob"
  | "merchantExecutor"
  | "merchantRecipient";

export type ContractAddressBook = {
  mintAuthorityGateway: Address;
  paymentCodeGateway: Address;
  mogate7702Account: Address;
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
export type MintRecipientMode = "alice" | "bob";
export type BobNftExecutionAction = "transfer" | "burn" | "unwrap";
export type PaymentCodeGenerationRoute = "offchain" | "onchain";
export type VisibilityConfig = "auto" | VisibilityPaymentCode;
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
export type RecentMintedConfig = {
  network: "" | NetworkTarget;
  chainId: string;
  minty_type: "" | MintyType;
  giftcard_type: "" | "voucher" | "funded";
  funding_variant: string;
  collection: Address;
  tokenId: string;
  minted_to_role: "" | MintRecipientMode;
  minted_to: Address;
  current_owner: Address;
  metadata_uri: string;
  sponsor_gas_type: SponsorGasType;
  reservation_type: ReservationType;
  sponsor_gas_eth: string;
  gas_sponsor_vault: Address;
  central_vault: Address;
};
export type RecentGeneratedCodeConfig = {
  network: "" | NetworkTarget;
  chainId: string;
  generation_route: "" | PaymentCodeGenerationRoute;
  code_file: string;
  code_preview: string;
  paymentCodeGateway: Address;
  collection: Address;
  tokenId: string;
  holder: Address;
  recipient: Address;
  visibilityPaymentCode: "" | VisibilityPaymentCode;
  expiry: string;
  rulesHash: Hex;
  signedSponsorMode: "" | SponsorMode;
  reimbursementLimitEth: string;
};
export type MerchantConsumeConfig = {
  recipient: Address; // Merchant settlement/NFT recipient. For locked codes, this must equal paymentCode.intent.recipient.
  executor: string | undefined; // Direct executor private key. Example: process.env.PVT_KEY_MERCHANT_EXECUTOR.
  sponsor_by_merchant: boolean; // True means executor/merchant pays tx gas, matching the var_B economics. Final policy is code-config driven.
};
export type RecentMerchantConsumptionConfig = {
  network: "" | NetworkTarget;
  chainId: string;
  status: "" | "passed" | "failed";
  consumed_at: string;
  paymentCodeGateway: Address;
  collection: Address;
  tokenId: string;
  holder: Address;
  recipient: Address;
  executor: Address;
  owner_before: Address;
  owner_after: Address;
  tx_hash: "" | Hex;
  merchant_native_before_wei: string;
  merchant_native_after_wei: string;
  merchant_tx_cost_wei: string;
  gas_reimbursed_wei: string;
  failure_reason: string;
};
export type RecentBobExecutionConfig = {
  network: "" | NetworkTarget;
  chainId: string;
  status: "" | "passed" | "not-executed" | "failed";
  executed_at: string;
  action: "" | BobNftExecutionAction;
  collection_id: Address;
  nft_id: string;
  minty_type: "" | MintyType;
  giftcard_type: "" | "voucher" | "funded";
  holder_bob: Address;
  action_target: Address;
  executor: Address;
  executor_role: string;
  owner_before: Address;
  owner_after: Address;
  tx_hash: "" | Hex;
  sponsor_gas_type: SponsorGasType;
  reservation_type: ReservationType;
  sponsor_route: string;
  gas_sponsor: Address;
  reserve_location: "" | "none" | "vault" | "direct-NFT";
  reserve_before_wei: string;
  reserve_after_wei: string;
  reimbursed_wei: string;
  reserve_spent_percent: string;
  bob_native_before_wei: string;
  bob_native_after_wei: string;
  executor_native_before_wei: string;
  executor_native_after_wei: string;
  executor_tx_cost_wei: string;
  executor_net_delta_wei: string;
  failure_reason: string;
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
    target: "arbitrumSepolia" as NetworkTarget,
    // target: "anvil" as NetworkTarget,
    codePrefix: {
      sepolia: "sep",
      arbitrumSepolia: "arb",
      anvil: "anvil",
    } satisfies Record<NetworkTarget, string>,
    rpcUrls: {
      sepolia: "https://ethereum-sepolia-rpc.publicnode.com",
      arbitrumSepolia: "https://sepolia-rollup.arbitrum.io/rpc",
      anvil: "http://127.0.0.1:8545",
    } satisfies Record<NetworkTarget, string>,
    chainIds: {
      sepolia: 11155111n,
      arbitrumSepolia: 421614n,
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
      mogate7702Account:
        "0x5a5c8b5af0dcbe2aa5345b3f87bbeebf5b6f6dcb" as Address,
      nft_erc721: "0x391a53086026600d9c388dd759209d937f495973" as Address,
      nft_erc721mg: "0x4cf031C2ecf8ee6b08bF7ab16a49636A0FADBF9D" as Address,
      nft_erc721mg_va: "0x0000000000000000000000000000000000000000" as Address,
      nft_erc721mg_a: "0x0000000000000000000000000000000000000000" as Address,
      nft_erc721mg_e: "0x0000000000000000000000000000000000000000" as Address,
      gasSponsorVault: "0x411d575c0381a758d7ed690d248df33c78203387" as Address,
      centralVault: "0x0000000000000000000000000000000000000000" as Address,
      mockUSDC: "0x0000000000000000000000000000000000000000" as Address,
    },
    arbitrumSepolia: {
      mintAuthorityGateway:
        "0x58C18578885BdB7f469612aAB662cfDF33dde3e1" as Address,
      paymentCodeGateway:
        "0xd290428e60932a34551cd385adcbb9faf8850c89" as Address,
      mogate7702Account:
        "0xe2eec3443af330514e9fb6b3fa6880f56c069d8c" as Address,
      nft_erc721: "0x558a682636988925f48ef58d3975293665b69c86" as Address,
      nft_erc721mg: "0xb5b1f04020b1226c545bed6f122a5726664aec0f" as Address,
      nft_erc721mg_va: "0x0000000000000000000000000000000000000000" as Address,
      nft_erc721mg_a: "0x0000000000000000000000000000000000000000" as Address,
      nft_erc721mg_e: "0x0000000000000000000000000000000000000000" as Address,
      gasSponsorVault: "0x7a596d23c80000cc3aecf9cdd6be086cd8a2ab6c" as Address,
      centralVault: "0x9cf184163351a9b2cab63a351f34532ea2913764" as Address,
      mockUSDC: "0x981a93ba85ca910beb8b093cc3677e195d2a1984" as Address,
    },
    anvil: {
      mintAuthorityGateway:
        "0x0000000000000000000000000000000000000000" as Address,
      paymentCodeGateway:
        "0xe2eec3443af330514e9fb6b3fa6880f56c069d8c" as Address,
      mogate7702Account:
        "0x0000000000000000000000000000000000000000" as Address,
      nft_erc721: "0x4066b3aedf992980618a0aead2bb4f87a00a9f49" as Address,
      nft_erc721mg: "0x0000000000000000000000000000000000000000" as Address,
      nft_erc721mg_va: "0x0000000000000000000000000000000000000000" as Address,
      nft_erc721mg_a: "0x0000000000000000000000000000000000000000" as Address,
      nft_erc721mg_e: "0x0000000000000000000000000000000000000000" as Address,
      gasSponsorVault: "0xd290428e60932a34551cd385adcbb9faf8850c89" as Address,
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
    mint_to: "bob" as MintRecipientMode, // "alice" = mint to self, "bob" = hand giftcard to Bob immediately
    sponsor_gas_type: "var_A" as SponsorGasType,
    reservation_type: "direct-NFT" as ReservationType,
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
  recent_minted: {
    network: "sepolia" as "" | NetworkTarget,
    chainId: "11155111",
    minty_type: "erc721mg" as "" | MintyType,
    giftcard_type: "voucher" as "" | "voucher" | "funded",
    funding_variant: "none",
    collection: "0x4cf031C2ecf8ee6b08bF7ab16a49636A0FADBF9D" as Address,
    tokenId: "47",
    minted_to_role: "bob" as "" | MintRecipientMode,
    minted_to: "0x1A98A4C71912e31a512DCBdEc061c36E75119278" as Address,
    current_owner: "0xb82C17d56dEd14A8ebbf58268140e51c46B88234" as Address,
    metadata_uri: "https://encorestatic.com/b/1v3tm0kb0mg6uavp66q0/giftcard_71_1780400738869.json",
    sponsor_gas_type: "var_A" as SponsorGasType,
    reservation_type: "direct-NFT" as ReservationType,
    sponsor_gas_eth: "0.003",
    gas_sponsor_vault: "0x411d575c0381a758d7ed690d248df33c78203387" as Address,
    central_vault: "0x0000000000000000000000000000000000000000" as Address,
  } satisfies RecentMintedConfig,

  bobNftExecution: {
    action: "transfer" as BobNftExecutionAction,
    transfer_to: "0x000000000000000000000000000000000000bEEF" as Address,
  },

  recent_bob_execution: {
    network: "anvil" as "" | NetworkTarget,
    chainId: "31337",
    status: "passed" as "" | "passed" | "failed",
    executed_at: "2026-06-13T17:27:13.774Z",
    action: "transfer" as "" | BobNftExecutionAction,
    collection_id: "0x16f0eb9cd042e3d9e519baf660c18f4e8e4ef93e" as Address,
    nft_id: "2",
    minty_type: "erc721" as "" | MintyType,
    giftcard_type: "voucher" as "" | "voucher" | "funded",
    holder_bob: "0x1A98A4C71912e31a512DCBdEc061c36E75119278" as Address,
    action_target: "0x000000000000000000000000000000000000bEEF" as Address,
    executor: "0xA31A54e4C258B1BE8cE887a2724906BfCe88Cc6A" as Address,
    executor_role: "deployer",
    owner_before: "0x1A98A4C71912e31a512DCBdEc061c36E75119278" as Address,
    owner_after: "0x000000000000000000000000000000000000bEEF" as Address,
    tx_hash:
      "0xf229d557b6976caadf0d2831f87e8c12d99cda4c6b2d7c50ce521111bf80d183" as
        | ""
        | Hex,
    sponsor_gas_type: "var_A" as SponsorGasType,
    reservation_type: "vault" as ReservationType,
    sponsor_route: "reserve-backed reimbursement",
    gas_sponsor: "0xfe9df23d3efab6cc71d3395affb3aa505d1935eb" as Address,
    reserve_location: "vault" as "" | "none" | "vault" | "direct-NFT",
    reserve_before_wei: "3000000000000000",
    reserve_after_wei: "0",
    reimbursed_wei: "3000000000000000",
    reserve_spent_percent: "100.00",
    bob_native_before_wei: "0",
    bob_native_after_wei: "0",
    executor_native_before_wei: "1000000000000000000000",
    executor_native_after_wei: "1000002764291461035499",
    executor_tx_cost_wei: "235708538964501",
    executor_net_delta_wei: "2764291461035499",
    failure_reason: "",
  } satisfies RecentBobExecutionConfig,
  // if paymentcode is generating it onchain -> it can use gas sponsored too that's created either by varA,varA-7702 etc

  paymentCode: {
    generation_route: "offchain" as PaymentCodeGenerationRoute,
    merchant_sponsor: true, // true = merchant/recipient can submit/pay through the var_B next-person sponsor system.
    recipient: "0xb82C17d56dEd14A8ebbf58268140e51c46B88234" as Address, // ZERO_ADDRESS = unlocked/free. Non-zero address = locked recipient.
    // recipient: ZERO_ADDRESS as Address, // ZERO_ADDRESS = unlocked/free. Non-zero address = locked recipient. //ZERO ADDRESS CAN BE USED BY ANYONE MEANS
    visibilityPaymentCode: "auto" as VisibilityConfig,
    expiry: "none" as ExpiryConfig,
    rulesHash: ZERO_BYTES32 as Hex, // Optional hash of extra merchant/program rules. ZERO_BYTES32 means no extra rule document is bound to the code.
    reimbursementLimitEth: "0.0", // Reserve reimbursement cap. Ignored when sponsor_gas_type resolves to var_B/merchant-pays. -->> IGNORE IF IT'S OFFCHAIN version
  },
  //todo: include sponsor using: reserved-gas (which is varA, etc)

  recent_generated_code: {
    network: "sepolia" as "" | NetworkTarget,
    chainId: "11155111",
    generation_route: "offchain" as "" | PaymentCodeGenerationRoute,
    code_file: "/Users/dellwatson/Desktop/MOGATE_DEFI/mogate-programmable-payment-evm/.mogate-flow/sepolia-payment-code.txt",
    code_preview: "sep:MGPC1:eyJuZXR3b3JrIj...JlLW9ubHkifQ",
    paymentCodeGateway: "0xa0b23ed315aa54eac446ed418f6078f6b6c65655" as Address,
    collection: "0x4cf031C2ecf8ee6b08bF7ab16a49636A0FADBF9D" as Address,
    tokenId: "47",
    holder: "0x1A98A4C71912e31a512DCBdEc061c36E75119278" as Address,
    recipient: "0xb82C17d56dEd14A8ebbf58268140e51c46B88234" as Address,
    visibilityPaymentCode: 0,
    expiry: "none",
    rulesHash: "0x0000000000000000000000000000000000000000000000000000000000000000" as Hex,
    signedSponsorMode: 0,
    reimbursementLimitEth: "0",
  } satisfies RecentGeneratedCodeConfig,

  merchant_consume: {
    recipient: "0xb82C17d56dEd14A8ebbf58268140e51c46B88234" as Address,
    executor: process.env.PVT_KEY_MERCHANT_EXECUTOR,
    // executor submits the tx and pays gas, but does not have to be the recipient.
    // Unlocked/free code behavior is TBC. Current contract sends unlocked codes to executor/msg.sender.
    // Locked code behavior is strict: SDK/script must confirm code recipient == merchant_consume.recipient before executing.
    sponsor_by_merchant: true,
  } satisfies MerchantConsumeConfig,
  recent_merchant_consumption: {
    network: "sepolia" as "" | NetworkTarget,
    chainId: "11155111",
    status: "passed" as "" | "passed" | "failed",
    consumed_at: "2026-06-13T21:08:16.835Z",
    paymentCodeGateway: "0xa0b23ed315aa54eac446ed418f6078f6b6c65655" as Address,
    collection: "0x4cf031C2ecf8ee6b08bF7ab16a49636A0FADBF9D" as Address,
    tokenId: "47",
    holder: "0x1A98A4C71912e31a512DCBdEc061c36E75119278" as Address,
    recipient: "0xb82C17d56dEd14A8ebbf58268140e51c46B88234" as Address,
    executor: "0x21093183C5568e3fB56d67425569Afa8191A5cB4" as Address,
    owner_before: "0x1A98A4C71912e31a512DCBdEc061c36E75119278" as Address,
    owner_after: "0xb82C17d56dEd14A8ebbf58268140e51c46B88234" as Address,
    tx_hash: "0x5e4b87c9d6f64cb7ad192e3cd89caa450e63756baaad618857ed1d570308c64e" as "" | Hex,
    merchant_native_before_wei: "355662937359853232",
    merchant_native_after_wei: "355473121702718404",
    merchant_tx_cost_wei: "189815657134828",
    gas_reimbursed_wei: "TBC: parse GasReimbursed event",
    failure_reason: "",
  } satisfies RecentMerchantConsumptionConfig,

  state: {
    sepolia: {
      stateFile: ".mogate-flow/sepolia-state.json",
      paymentCodeFile: ".mogate-flow/sepolia-payment-code.txt",
    },
    arbitrumSepolia: {
      stateFile: ".mogate-flow/arbitrum-sepolia-state.json",
      paymentCodeFile: ".mogate-flow/arbitrum-sepolia-payment-code.txt",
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
