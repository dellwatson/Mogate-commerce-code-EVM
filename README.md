# Mogate Programmable Payment EVM

EVM proof-of-concept for Mogate programmable giftcard payments.

The core flow is:

1. The holder owns an EVM giftcard NFT.
2. The Mogate app generates a payment code.
3. The merchant app validates the code against checkout rules.
4. The merchant backend submits the consume transaction and pays gas.
5. The holder account executes through EIP-7702 and transfers the NFT to the locked merchant recipient.

## Layout

```txt
apps/
  merchant/          # Walletless merchant checkout UI
  merchant-server/   # Bun backend; submits merchant consume transactions
  mogate/            # Demo Mogate holder app

packages/
  core/              # Payment-code types, encoding, address book
  sdk/               # Headless merchant/app helpers
  ui/                # Shared React components

contracts/
  Mogate7702Account.sol              # EIP-7702 delegated account implementation
  MogatePaymentCodeGateway7702.sol   # Payment-code validation/consume gateway
  collections/                       # ERC721Basic, ERC721MG, ERC721MG-VA
```

## Important Concepts

### EIP-712 vs EIP-7702

The payment code is mostly an offchain EIP-712 signed intent:

- `holderSignature` proves the giftcard holder approved the exact payment intent.
- `intent.recipient` locks where the giftcard goes.
- `paymentCodeSecret` proves the QR/code holder has the real payment code.

EIP-712 alone is not enough for a fresh EOA holder. The merchant backend can pay gas, but the contract still needs the holder account to execute as the NFT owner. That happens through EIP-7702:

- If the holder account is already delegated on the target chain, the merchant can consume the EIP-712 code directly.
- If the holder account is not delegated, the payment code should include `authorization7702`.
- Browser injected wallets may not expose EIP-7702 signing yet. Privy embedded EVM wallets can sign the 7702 authorization through Privy APIs.

EIP-7702 delegation is chain-specific. A Sepolia delegation does not count on Arbitrum Sepolia.

### Merchant Recipient vs Merchant Executor

Do not mix these up:

- **Merchant recipient** receives the giftcard/NFT after consume. This is the locked address inside the payment code, usually from metadata or checkout config.
- **Merchant executor** submits the transaction and pays gas. This is loaded from `PVT_KEY_MERCHANT_EXECUTOR` by the merchant backend.

They may be the same wallet, but they do not have to be.

If the failed transaction says:

```txt
from: 0x...
to: holder address
insufficient funds
```

then `from` is the merchant executor. Fund that executor on the target chain, or set `PVT_KEY_MERCHANT_EXECUTOR` to the private key for the intended gas-payer wallet.

`PVT_KEY_MERCHANT_EXECUTOR` must be a private key, not an address.

## Networks

Configured in `scripts/e2e/config.ts`.

| Network | Prefix | Chain ID | RPC |
| --- | --- | ---: | --- |
| Sepolia | `sep` | `11155111` | `https://ethereum-sepolia-rpc.publicnode.com` |
| Arbitrum Sepolia | `arb` | `421614` | `https://sepolia-rollup.arbitrum.io/rpc` |
| Anvil | `anvil` | `31337` | `http://127.0.0.1:8545` |

The merchant backend target currently comes from:

```ts
flowConfig.network.target
```

For Arbitrum Sepolia, the backend accepts both `arb:MGPC1:...` and `arb-sep:MGPC1:...`.

### Current Testnet Addresses

| Network | Contract | Address |
| --- | --- | --- |
| Arbitrum Sepolia | `Mogate7702Account` | `0xe2eec3443af330514e9fb6b3fa6880f56c069d8c` |
| Arbitrum Sepolia | `MogatePaymentCodeGateway7702` | `0xd290428e60932a34551cd385adcbb9faf8850c89` |
| Arbitrum Sepolia | `ERC721MG` | `0xb5b1f04020b1226c545bed6f122a5726664aec0f` |
| Sepolia | `Mogate7702Account` | `0x5a5c8b5af0dcbe2aa5345b3f87bbeebf5b6f6dcb` |
| Sepolia | `MogatePaymentCodeGateway7702` | `0xa0b23ed315aa54eac446ed418f6078f6b6c65655` |
| Sepolia | `ERC721MG` | `0x4cf031C2ecf8ee6b08bF7ab16a49636A0FADBF9D` |

Default Starbucks merchant recipient:

```txt
0xb82C17d56dEd14A8ebbf58268140e51c46B88234
```

## Environment

Create `.env` in the repo root.

```bash
SEPOLIA_RPC_URL=
ARBITRUM_SEPOLIA_RPC_URL=
ANVIL_RPC_URL=http://127.0.0.1:8545

PVT_KEY_DEPLOYER=
PVT_KEY_ALICE=
PVT_KEY_BOB=

# Pays gas for merchant consume transactions.
PVT_KEY_MERCHANT_EXECUTOR=

# Optional separate merchant recipient wallet.
PVT_KEY_MERCHANT_RECIPIENT=

MERCHANT_BACKEND_PORT=8787
```

After changing `.env`, restart the merchant backend. `apps/merchant-server` runs with `bun src/server.ts` and does not watch/reload env changes.

## Commands

```bash
npm run build
npm run typecheck

npm run dev:mogate
npm run dev:merchant
npm run dev:merchant-server
```

Anvil/local:

```bash
npm run anvil:prepare-basic
npm run anvil:basic-sponsor-report
```

Arbitrum Sepolia deployment helper:

```bash
npm run deploy:arbitrum-stack
```

## Merchant Consume Flow

The merchant backend:

1. Decodes and validates the payment code prefix.
2. Reads the NFT owner and metadata.
3. Checks the locked code recipient matches checkout recipient.
4. Verifies the holder EIP-712 signature.
5. Checks holder EIP-7702 delegation state.
6. Calls `executeSignedPaymentCode(bytes)` on the holder account.
7. Sends `authorizationList` only if the holder is not already delegated.
8. Estimates gas and adds a safety buffer for EIP-7702 execution.

The consume transaction is sent to the holder address, not the gateway:

```txt
from: merchant executor
to: holder EIP-7702 account
method: executeSignedPaymentCode(bytes)
```

This is expected. Under EIP-7702, the holder EOA temporarily behaves like `Mogate7702Account`.

## Common Failures

### `insufficient funds for transfer`

The merchant executor has no gas on the target chain.

Check the failed tx `from` address. That is the gas payer. Fund it or update `PVT_KEY_MERCHANT_EXECUTOR`.

### Tx fails but `gasUsed == gasLimit`

This is likely out-of-gas. EIP-7702 authorization overhead can make wallet/RPC gas defaults too tight.

The merchant backend now explicitly estimates gas and applies:

- 40% execution buffer
- extra `80_000` gas when sending a fresh EIP-7702 authorization

Restart the merchant backend after pulling the patch.

### `Payment code is EIP-712-only and holder account has no EIP-7702 delegation`

The holder has not delegated on this chain, and the payment code did not include `authorization7702`.

Generate the code from a wallet that can sign EIP-7702 authorization, or pre-delegate the holder account on that chain.

### `Connected wallet is not the current owner`

The UI wallet is not the current NFT holder.

For Privy login, make sure the giftcard NFT is held by the Privy embedded EVM wallet address, not by an old MetaMask/test script wallet.

### Wrong network

`arb:MGPC1:...` should be consumed on Arbitrum Sepolia. `sep:MGPC1:...` should be consumed on Sepolia.

If the backend target and code prefix differ, validation rejects the code before execution.

## Notes

- `ERC721Basic` is the Anvil/public-test collection.
- `ERC721MG` and `ERC721MG-VA` require CoFHE-ready deployments.
- Do not commit private keys or real merchant executor secrets.
