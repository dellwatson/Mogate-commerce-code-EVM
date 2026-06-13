# Short Payment-Code Variants

Status: **on hold**.

Current programmable payment codes are intentionally self-contained. They carry
the network, gateway, payment intent, holder signature or activation route,
recipient rule, expiry, sponsor rule, and secret material needed by the merchant
SDK. That makes the code long, but it keeps the flow permissionless and avoids a
required Mogate lookup server.

Short human codes are possible, but each option changes where the real payment
intent lives and how the system resists guessing, replay, or theft.

## Option 1: Self-Contained Code

Example shape:

```text
arb:MGPC1:<base64url-package>
```

This is the current model.

- The full payment-code package is inside the string.
- Merchant SDK can validate and submit without a Mogate lookup service.
- Best for direct contract usage and permissionless integrations.
- Worst UX for manual typing because the string is long.

Keep this as the default while the protocol surface is still changing.

## Option 2: Short Reference Code

Example shape:

```text
MGPC-7K4D-Q9X2-P8WA
```

The short code is only a lookup key. The full envelope is stored elsewhere:
Mogate API, merchant backend, decentralized storage, or a registry.

- Much better for copy/paste and manual entry.
- Requires a storage/lookup layer.
- The lookup layer must enforce expiry, rate limits, and single-use state.
- Not fully permissionless unless the storage layer is public and verifiable.

This is useful for mainstream checkout UX, but it is not the first protocol
surface.

## Option 3: Dual Code + PIN

Example shape:

```text
Code: MGPC-7K4D-Q9X2
PIN: 482913
```

The code locates the payment envelope. The PIN unlocks or derives the secret
needed to consume it.

- Familiar gift-card/reload UX.
- Easier to show in UI and QR.
- Safer than one tiny bearer string because the lookup key and secret can be
  separated.
- Still needs rate limiting and expiry if the PIN is short.

This is a good candidate for later merchant UX.

## Option 4: Locked-Recipient Short Code

Example shape:

```text
MGPC-8W2P-K6TD
```

This only works cleanly when the payment code already embeds a non-zero
recipient. If the code is stolen, the NFT can only move to that locked recipient.

- Shorter codes become more acceptable because theft is less useful.
- Merchant SDK must confirm decoded/stored recipient equals merchant recipient
  before submitting a transaction.
- Still needs expiry and replay protection.

This is the safest short-code direction for merchant checkout.

## Option 5: Rotating Short Code

Example shape:

```text
MGPC-914-208
```

The code changes every short time window, similar to OTP/TOTP.

- Good for in-person checkout and QR refresh.
- More complex because generation and validation must share time/session state.
- Needs careful handling for clock drift and failed attempts.

This is not part of the first implementation.

## Security Notes

A very short open bearer code is not safe by itself. Expiry helps, but expiry is
not enough. Short codes should have at least one of these protections:

- locked recipient
- backend or registry rate limiting
- private/FHE visibility mode
- dual code + PIN
- short expiration window
- single-use nonce/consumed state

For now, keep the production protocol on self-contained codes. Short codes stay
on hold until the payment-code consume path and merchant SDK are stable.
