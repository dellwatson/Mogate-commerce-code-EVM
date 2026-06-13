# Mogate Programmable Payment EVM

Current implementation focus: **EVM mint first**, with package structure ready
for Sui/Solana later.

## Layout

```txt
apps/
  merchant/          # walletless merchant test UI
  merchant-server/   # Bun server; owns merchant executor private key
  mogate/            # Mogate user app; Privy + wagmi wallet shell

packages/
  core/              # protocol types, address book, EVM/Sui/Solana namespaces
  sdk/               # headless merchant/app helpers; no React
  ui/                # React components

contracts/
  collections/       # ERC721Basic, ERC721MG, ERC721MG-VA
```

## Package Roles

- `packages/core/evm`: EVM payment-code types, encoding, domain helpers, and
  network contract address book.
- `packages/core/sui` and `packages/core/solana`: reserved namespaces for later
  chain support.
- `packages/sdk`: merchant/server-safe SDK helpers. Merchant consume execution
  belongs on the server because it uses a private key.
- `packages/ui`: reusable React components only.
- `apps/mogate`: user-facing app with Privy/wagmi scaffold for wallet
  transactions.
- `apps/merchant`: walletless merchant UI that calls the server.
- `apps/merchant-server`: Bun backend for validate/consume.

## Commands

```bash
npm run build
npm run typecheck

npm run anvil:prepare-basic
npm run anvil:basic-sponsor-report

npm run dev:mogate
npm run dev:merchant
npm run dev:merchant-server
```

`ERC721Basic` is the Anvil/public-test collection. `ERC721MG` and
`ERC721MG-VA` require real CoFHE and should be used on Sepolia/CoFHE-ready
networks.
