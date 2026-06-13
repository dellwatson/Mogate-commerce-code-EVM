# Mogate Sponsor Gas Variants

This document fixes the naming and counting for Mogate's zero-token holder flow.

Core invariant:

- Bob/holder can have a zero native-token wallet.
- Bob/holder signs or authorizes offchain, but does not pay transaction gas.
- The transaction submitter pays gas upfront.
- A reserved-gas NFT may reimburse the submitter when that mode is enabled.
- For EVM programmable payment code, execution uses EIP-7702.

## Fixed Names

### var-A

Name:

`reimbursement-eip712 model`

Meaning:

Bob signs a scoped EIP-712 action. A merchant, recipient, Alice, or another
executor submits the transaction and pays gas upfront. The reserved-gas NFT
reimburses the executor from the tokenId-scoped gas reserve.

The signed action must bind the relevant rules, such as:

- collection
- tokenId
- holder
- action
- recipient or merchant
- nonce
- chainId
- sponsor mode
- max gas reimbursement
- optional expiry

### var-A+7702

Name:

`reimbursement-eip712+7702 model`

Meaning:

This is var-A plus EIP-7702 delegated execution. Bob signs the scoped EIP-712
intent and also authorizes his EOA to execute through the Mogate 7702 account
code.

This is the preferred EVM programmable payment-code path because:

- Bob still pays zero gas.
- The submitter pays upfront and can be reimbursed.
- The delegated call can execute as Bob.
- ERC721 approval is not needed for the scoped NFT action.
- The action can be restricted to one Mogate collection, tokenId, and allowed
  method family.

The 7702 code must not be a generic wallet that can call arbitrary targets. It
should be restricted to Mogate payment-code/gateway methods and scoped intent
rules.

### 7702-only

Name:

`7702-only`

Status:

Investigation further.

Meaning:

Bob authorizes EIP-7702 delegated execution, and someone else submits the
transaction. There is no separate EIP-712 payment intent in this bare model.

This is not the default production path yet because raw 7702 only delegates Bob's
EOA to code. The collection, tokenId, method, reimbursement limit, and recipient
restrictions must then be enforced entirely by the delegated code or by some
other policy layer.

If this model also uses a reserved-gas NFT and executor reimbursement, it should
usually be treated as var-A+7702 instead.

### var-B

Name:

`next-person flow`

Meaning:

Bob gives the next person or merchant a valid payment/transfer code. The next
person or merchant submits the transaction and pays gas upfront.

For Mogate EVM programmable payment code, var-B still executes through EIP-7702.
The difference is economic: the next person or merchant is the submitter and may
choose to eat the gas cost.

If the next person or merchant is reimbursed from the reserved-gas NFT, that is a
combination of var-B submitter behavior with var-A or var-A+7702 reimbursement.

## Reserved-Gas NFT Storage

The reserved gas belongs to the NFT/giftcard object, not to Alice after funding.
It should be keyed by collection and tokenId so it follows the giftcard across
owners.

There are two implementation locations:

### Vault-Backed Reserve

The reserve is held in a vault keyed by:

`collection + tokenId`

This is the preferred default because ERC721MG can remain focused on identity,
privacy, unwrap/SBT state, and giftcode access, while the vault handles
tokenId-scoped value and gas accounting.

### Direct NFT Reserve

The reserve is held directly by the NFT contract or direct-custody variant.

This fits ERC721MG-A or another explicit direct-custody giftcard variant. It
should not be forced into the original ERC721MG contract unless that product
variant explicitly chooses direct custody.

## Counting

There are four sponsor-flow names:

1. var-A
2. var-A+7702
3. 7702-only
4. var-B

There are two storage options for reserved-gas NFT modes:

1. vault-backed reserve
2. direct NFT reserve

If counting concrete rows, the current useful total is six:

1. var-A with vault-backed reserve
2. var-A with direct NFT reserve
3. var-A+7702 with vault-backed reserve
4. var-A+7702 with direct NFT reserve
5. 7702-only, investigation further
6. var-B, next-person flow

Do not count `7702-only + reserved-gas NFT` as a separate production row by
default. Once it has reserved gas and reimbursement, it is effectively
var-A+7702 unless the policy layer is intentionally different.

Do not count `var-B + reimbursement` as a separate base variant by default. It is
var-B as the submitter/incentive flow combined with var-A or var-A+7702
reimbursement.

## ERC721MG State Rule

Current ERC721MG owns unwrap/SBT state:

- `ERC721MG` stores `_unwrapped[tokenId]`.
- `unwrap(tokenId)` sets `_unwrapped[tokenId] = true`.
- Transfers call `_requireNotSoulbound(tokenId)`.
- After unwrap, normal ERC721 transfers fail.
- The decrypt permission is granted to the holder/Bob, not to the executor.

Therefore, for ERC721MG, a 7702 submitter cannot bypass SBT transfer blocking
after unwrap. Any future 7702 unwrap/burn/payment method must still respect the
ERC721MG state rules and only execute the scoped Mogate action.

## Recommended Default

Use:

`var-A+7702 with vault-backed reserve`

Reason:

- Bob can hold zero native token.
- The reserved-gas NFT funds reimbursement.
- The vault keeps value/gas accounting separate from ERC721MG.
- EIP-7702 lets the action execute as Bob without a separate ERC721 approval.
- EIP-712 intent rules restrict execution to the intended collection, tokenId,
  action, nonce, recipient/merchant, and gas reimbursement limit.
