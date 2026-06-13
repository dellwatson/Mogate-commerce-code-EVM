# Mint First Notes

Current focus: **mint first**.

This repo keeps the collection contracts organized under
`contracts/collections/`. Programmable payment-code generation/consumption is
intentionally not part of the active mint flow yet.

Short human-readable payment codes are documented in
`docs/SHORT_PAYMENT_CODES.md`, but that work is **on hold**. The current protocol
keeps using self-contained payment-code packages.

## Collection Contracts

- `contracts/collections/ERC721MG.sol`
  - copied from `mogate-nft-giftcards-evm/contracts/ERC721MG.sol`
  - CoFHE encrypted giftcode NFT
  - supports `mint(to, uri, encKey, cipherRef)`
  - supports unwrap/burn/SBT-style transfer restrictions from the source repo
- `contracts/collections/ERC721Basic.sol`
  - basic product ERC721 collection
  - kept under collections for organization
  - used for public/open Anvil mint testing
- `contracts/collections/ERC721MG-VA.sol`
  - product collection scaffold for direct tokenId sponsor reserve
  - Solidity contract identifier is `ERC721MG_VA`

`ERC721MG-A` and `ERC721MG-E` are still TBC and are not part of this mint pass.

`contracts/references/AuthorityMintGateway.fhe.faucet.sol` is reference-only
source copied from the earlier gateway direction. It is kept near contracts for
comparison, not as an active deploy target.

## Config

Mint config lives in `scripts/e2e/config.ts`.

For Anvil, use `minty_type: "erc721"` only. `ERC721MG` and `ERC721MG-VA`
require Sepolia/a real CoFHE environment.

`01-mint-giftcard` uses this switchboard directly:

```ts
mint_config: {
  minty_type: "erc721",
  mint_to: "bob",
  sponsor_gas_type: "var_A",
  reservation_type: "vault",
  metadata_uri: "...",
  metadata_obj: {
    giftcard_type: "voucher",
    value: "0",
    currency: "NONE",
  },
  erc721mg: {
    name: "Mogate Giftcode",
    symbol: "MGC",
    sample_json_path: "scripts/mint/sample.json",
    to: "0x0000000000000000000000000000000000000000",
    uri: "",
    cipher_ref: "",
    key_handle: "",
  },
  sponsor_gas_eth: "0.003",
}
```

`mint_to` controls the first owner:

- `"alice"` means Alice mints to herself.
- `"bob"` means Alice mints and gives the giftcard to Bob immediately.

Step 2 uses local config in `scripts/e2e/02-bob-write-something.ts`, with
fallback to global `bobNftExecution`:

```ts
bobNftExecution: {
  action: "transfer", // "transfer" | "burn" | "unwrap"
  transfer_to: "0x000000000000000000000000000000000000bEEF",
}
```

`transfer_to` is only used when `action` is `"transfer"`.

Valid sponsor/reservation combinations:

| case                  | sponsor_gas_type | reservation_type | reserve created at mint |
| --------------------- | ---------------- | ---------------- | ----------------------- |
| no sponsor            | `""`             | `""`             | no                      |
| var_A vault           | `"var_A"`        | `"vault"`        | yes                     |
| var_A direct-NFT      | `"var_A"`        | `"direct-NFT"`   | yes                     |
| var_A-7702 vault      | `"var_A-7702"`   | `"vault"`        | yes                     |
| var_A-7702 direct-NFT | `"var_A-7702"`   | `"direct-NFT"`   | yes                     |
| 7702-only             | `"7702-only"`    | `""`             | no                      |
| var_B                 | `"var_B"`        | `""`             | no                      |

The six non-empty sponsor variants are exported from config as
`sponsorGasVariantCases`. `reservation_type` is only valid for `var_A` and
`var_A-7702`; `7702-only`, `var_B`, and no-sponsor must keep it empty.

For direct ERC721MG minting, either:

- place a prepared payload at `scripts/mint/sample.json`, using the same shape as
  the old repo's `scripts/fhe/sample.json`, or
- fill `mint_config.erc721mg.to`, `uri`, `cipher_ref`, and `key_handle`
  directly.

`scripts/mint/sample.json` is intentionally ignored because it can contain a real
receiver wallet, ciphertext URL, and encrypted key handle.

## Commands

Build contracts:

```bash
npm run build
```

Typecheck scripts:

```bash
npm run typecheck
```

Prepare local Anvil with ERC721Basic only:

```bash
npm run anvil:prepare-basic
```

Run the ERC721Basic six-sponsor-variant report on Anvil:

```bash
npm run anvil:basic-sponsor-report
```

This writes the single flow report at
`scripts/e2e/anvil-basic-sponsor-report.md`. It mints each ERC721Basic test
giftcard directly to Bob, resets Bob to `0` wei, proves a normal Bob EOA
transfer cannot pay gas, then runs the configured sponsor route to the merchant
recipient. In this report, `var_B` is the merchant/next-person-pays route.

Run the focused reserve-backed sponsor-gas flow on Anvil:

```bash
npm run anvil:prepare-basic
npm run mint:giftcard -- --network=anvil
npm run sponsor:gas-balance -- --network=anvil
npm run nft:bob-execute -- --network=anvil
```

`nft:bob-execute` is step 2. Bob is reset to `0` native gas on Anvil, signs the
configured scoped NFT action, and a funded executor submits it. Supported
actions are `transfer`, `burn`, and `unwrap`.

The primary step-02 file is `scripts/e2e/02-bob-write-something.ts`. Its local
`bob_execution_config` owns action/executor test knobs; tokenId, collection,
network, contracts, and account roles still come from shared config/state.

This script mutates the NFT. If the configured action transfers, burns, or
unwraps the token, run payment-code generation from a fresh mint or before this
step, because programmable payment codes only apply before SBT/unwrap.

For `var_A + vault`, `var_A + direct-NFT`, `var_A-7702 + vault`, and
`var_A-7702 + direct-NFT`, the giftcard gas reserve reimburses the executor.
For `var_B`, the executor/next person pays and there is no reimbursement in the
base route. `7702-only` is a different raw delegated execution/policy
investigation route and is not executed by the Anvil signed-action fallback.

`transfer:alice-to-bob` now points to `02c-transfer-alice-to-bob.ts` and is only
an optional handoff fallback when `mint_config.mint_to` is `"alice"`. Its small
handoff settings live inside that script; collection and tokenId still come from
the shared `.mogate-flow` state.

Payment-code generation uses:

```ts
paymentCode: {
  generation_route: "offchain", // "offchain" | "onchain"
  recipient: "0x0000000000000000000000000000000000000000", // zero = unlocked/free, non-zero = locked
}
```

`offchain` creates a signature-only payment code. `onchain` calls the
7702/account activation route; if the holder has `0` wei, the script checks for
a sponsor reserve first and otherwise uses
`paymentCode.merchant_sponsor` to allow the merchant/recipient-sponsored var_B
route. The signed payment intent's low-level `sponsorMode` is derived from
`mint_config.sponsor_gas_type`: var_A/var_A-7702 with a reserve becomes reserved
reimbursement, while var_B becomes recipient/merchant pays.

Read the configured sponsor-gas reserve without transferring:

```bash
npm run sponsor:gas-balance -- --network=anvil
```

Merchant consume uses two separate addresses:

```ts
merchant_consume: {
  recipient: "0x...", // where the NFT should land
  executor: process.env.PVT_KEY_MERCHANT_EXECUTOR, // private key that submits the tx and pays gas
}
```

For locked payment codes, the SDK/script must confirm the decoded code recipient
equals `merchant_consume.recipient` before spending gas. For unlocked/free codes,
the current contract sends the NFT to executor/msg.sender; separate unlocked
recipient routing is left TBC.

Deploy ERC721MG:

```bash
PVT_KEY_DEPLOYER=0x... npm run mint:deploy-erc721mg -- --network=sepolia
```

Mint ERC721MG:

```bash
PVT_KEY_MINTER=0x... npm run mint:erc721mg -- --network=sepolia
```

The deploy script updates `contracts.sepolia.nft_erc721mg` in
`scripts/e2e/config.ts` and writes the same address into
`.mogate-flow/sepolia-state.json`.

## Notes

- The real copied ERC721MG depends on `@fhenixprotocol/cofhe-contracts`.
- Hardhat compile is used because the local Foundry install cannot compile the
  CoFHE dependency range cleanly.
- Plain Anvil deploy of the real CoFHE ERC721MG currently fails with
  `NotActivated`; use Sepolia/a CoFHE-ready network for `ERC721MG` and
  `ERC721MG-VA`.
- Anvil mint testing uses `ERC721Basic`.
