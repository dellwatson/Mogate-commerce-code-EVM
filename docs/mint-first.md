# Mint First Notes

Current focus: **mint first**.

This repo keeps the collection contracts organized under
`contracts/collections/`. Programmable payment-code generation/consumption is
intentionally not part of the active mint flow yet.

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

## Config

Mint config lives in `scripts/e2e/config.ts`.

For Anvil, use `minty_type: "erc721"` only. `ERC721MG` and `ERC721MG-VA`
require Sepolia/a real CoFHE environment.

```ts
mint_config: {
  minty_type: "erc721",
  sponsor_gas_type: "",
  reservation_type: "",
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
