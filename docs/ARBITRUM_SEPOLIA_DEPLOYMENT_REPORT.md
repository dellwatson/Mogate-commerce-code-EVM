# Arbitrum Sepolia Deployment Report

Date: 2026-06-14  
Network: Arbitrum Sepolia  
Chain ID: 421614  
Deployer/owner: `0xA31A54e4C258B1BE8cE887a2724906BfCe88Cc6A`

## Contracts

| Contract | Address | Source verification |
| --- | --- | --- |
| `MogatePaymentCodeGateway7702` | [`0xd290428e60932a34551cd385adcbb9faf8850c89`](https://sepolia.arbiscan.io/address/0xd290428e60932a34551cd385adcbb9faf8850c89#code) | verified |
| `Mogate7702Account` | [`0xe2eec3443af330514e9fb6b3fa6880f56c069d8c`](https://sepolia.arbiscan.io/address/0xe2eec3443af330514e9fb6b3fa6880f56c069d8c#code) | verified |
| `MogateMintFundGateway` | [`0x4066b3aedf992980618a0aead2bb4f87a00a9f49`](https://sepolia.arbiscan.io/address/0x4066b3aedf992980618a0aead2bb4f87a00a9f49#code) | verified |
| `MogateGasSponsorVault` | [`0x7a596d23c80000cc3aecf9cdd6be086cd8a2ab6c`](https://sepolia.arbiscan.io/address/0x7a596d23c80000cc3aecf9cdd6be086cd8a2ab6c#code) | verified |
| `MogateCentralVault` | [`0x9cf184163351a9b2cab63a351f34532ea2913764`](https://sepolia.arbiscan.io/address/0x9cf184163351a9b2cab63a351f34532ea2913764#code) | verified |
| `ERC721Basic` | [`0x558a682636988925f48ef58d3975293665b69c86`](https://sepolia.arbiscan.io/address/0x558a682636988925f48ef58d3975293665b69c86#code) | verified |
| `ERC721MG` | [`0xb5b1f04020b1226c545bed6f122a5726664aec0f`](https://sepolia.arbiscan.io/address/0xb5b1f04020b1226c545bed6f122a5726664aec0f#code) | verified |
| `MockERC20` | [`0x981a93ba85ca910beb8b093cc3677e195d2a1984`](https://sepolia.arbiscan.io/address/0x981a93ba85ca910beb8b093cc3677e195d2a1984#code) | verified |
| `AuthorityMintGateway` v3 | [`0x58C18578885BdB7f469612aAB662cfDF33dde3e1`](https://sepolia.arbiscan.io/address/0x58C18578885BdB7f469612aAB662cfDF33dde3e1#code) | verified |
| `FHEAuthorityMintWithPermit` | [`0xd4788131B6DA08a941e8934202e58784cdf41EE6`](https://sepolia.arbiscan.io/address/0xd4788131B6DA08a941e8934202e58784cdf41EE6#code) | verified |

## Wiring

`MogateGasSponsorVault`, `MogateCentralVault`, and `ERC721Basic` authorize `MogatePaymentCodeGateway7702` for gas reimbursement.

`MogatePaymentCodeGateway7702` allows `ERC721Basic` and `ERC721MG`.

`MogateMintFundGateway` allows `ERC721Basic`, `ERC721MG`, and `MogateCentralVault`.

`ERC721MG` grants minter role to `MogateMintFundGateway`, `AuthorityMintGateway`, and `FHEAuthorityMintWithPermit`.

`AuthorityMintGateway` and `FHEAuthorityMintWithPermit` both allow the deployed `ERC721MG` collection.

## Config Updates

Updated `mogate-programmable-payment-evm/scripts/e2e/config.ts` under `contracts.arbitrumSepolia` with the deployed addresses above.

Updated `packages/core/evm/address-book.ts` so SDK/UI consumers default to
Arbitrum Sepolia with `arb:MGPC1:...`, `chainId` `421614`, and the deployed
programmable payment contracts.

Updated `ota-backend` Arbitrum checkout config:

- `giftcard/lib/checkout-preparer.ts`: `arbitrum:testnet` uses `AuthorityMintGateway` v3 for both normal and FHERC20/private CoFHE payment gateway resolution.
- `giftcard/migrations/8_checkout_payment_options.up.sql`: seeds `wallet:ARB` for Arbitrum testnet.
- `pricing/lib/pyth.ts` and `giftcard/api/checkout/init.ts`: adds `ARB_USD` rate loading.
- `payments/lib/crypto/config.ts` and `giftcard/lib/checkout-orchestrator.ts`: allows direct payment conversion to `ARB`.
- `giftcard/api/_admin/_checkoutPaymentOptionsAdmin.ts`: treats `ARB` on Arbitrum as native.
- `giftcard/lib/fherc20-wrapper-resolver.ts`: defaults Arbitrum testnet private gateway to the same v3 authority gateway.

Arbitrum Sepolia native gas is still represented by the chain as ETH, but checkout/payment UI should display the payment asset as `$ARB` and price it with the ARB/USD feed.

## Raw Artifacts

- Programmable deployment JSON: `.mogate-flow/arbitrum-sepolia-deployment.json`
- Programmable verification JSON: `.mogate-flow/arbitrum-sepolia-verification.json`
- Authority gateway deployment JSON: `../mogate-nft-giftcards-evm/data/arbitrum-sepolia-authority-gateways.json`
- Authority gateway verification JSON: `../mogate-nft-giftcards-evm/data/arbitrum-sepolia-authority-verification.json`

## Checks

- `npm run build` in `mogate-programmable-payment-evm`: passed.
- `npm run evm:compile` in `mogate-nft-giftcards-evm`: passed with existing warnings.
- Bytecode exists for all deployed addresses on Arbitrum Sepolia.
- Source verification passed for all deployed contracts through Etherscan API v2.
- `npm run typecheck` in `mogate-programmable-payment-evm`: passed.
- `npx tsc --noEmit` in `ota-backend`: failed due existing unrelated repository-wide TypeScript errors; edited Arbitrum checkout files were not listed as new failures.
- `npx tsc --noEmit` in `mogate-nft-giftcards-evm`: no `tsconfig.json`, so no TS project check is available.
