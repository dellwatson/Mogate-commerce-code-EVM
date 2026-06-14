# App Dev Notes

## Commands

Run Mogate holder UI:

```bash
bun run dev:mogate
```

Direct app command:

```bash
cd apps/mogate
bun run dev
```

Run merchant backend:

```bash
bun run dev:merchant-server
```

Direct backend command:

```bash
cd apps/merchant-server
bun run dev
```

Run merchant checkout UI:

```bash
bun run dev:merchant
```

Direct app command:

```bash
cd apps/merchant
bun run dev
```

Local ports:

- Mogate UI: `http://127.0.0.1:5301`
- Merchant UI: `http://127.0.0.1:5302`
- Merchant backend: `http://127.0.0.1:8787`

## Mogate UI

Config lives in `apps/mogate/src/main.tsx` as `mogate_ui_config`.
The default network is Arbitrum Sepolia and generated payment codes use
`arb:MGPC1:...`. Set `VITE_MOGATE_NETWORK=sepolia` only when deliberately
testing the older Sepolia stack.

The current flow:

- load NFTs from a configured collection
- warn the user to mint or get an NFT from scripts first
- scan token IDs because ERC721Basic is not enumerable
- select an NFT
- unwrap
- send
- connect MetaMask through wagmi only
- generate an offchain programmable payment code with an EIP-712 holder signature
- consume through the 7702 backend path when the code includes 7702 authorization or the holder account is already delegated
- choose locked recipient or free/unlocked recipient
- optionally include expiry
- render the generated code as a QR

Environment overrides:

- `VITE_MOGATE_NETWORK`
- `VITE_MOGATE_COLLECTION_ADDRESS`
- `VITE_MOGATE_PAYMENT_CODE_GATEWAY`
- `VITE_MOGATE_7702_ACCOUNT`
- `VITE_MOGATE_RPC_URL`
- `VITE_MOGATE_SCAN_FROM`
- `VITE_MOGATE_SCAN_TO`

## Merchant UI

Checkout config lives in `apps/merchant/src/main.tsx` as `checkout_config`.

The current flow:

- show editable preset price summary
- paste payment code
- upload QR image for scan when the browser supports `BarcodeDetector`
- show a request QR placeholder marked TBC
- validate code through the Bun backend
- show NFT owner, metadata, consumed state, funded balance, and gas reserve when available
- apply the checkout total as a giftcard deduction after validation
- pay by calling `/api/consume`, which uses the Mogate SDK on the backend

The merchant app is pure web2 UI. It does not use wagmi or Privy. The backend
holds the merchant executor private key and submits the consume transaction.

## Merchant Backend

The backend follows `scripts/e2e/config.ts`. The default target is Arbitrum
Sepolia, so it expects `arb:MGPC1:...` codes and uses
`ARBITRUM_SEPOLIA_RPC_URL` when present. During migration it also accepts the old
`arb-sep:MGPC1:...` prefix.

The backend validates without a private key. Consumption requires:

```bash
PVT_KEY_MERCHANT_EXECUTOR=0x...
```

If the private key is missing or malformed, `/api/validate` still works and
`/api/consume` returns an explicit error.
