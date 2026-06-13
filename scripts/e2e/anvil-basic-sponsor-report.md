# Anvil ERC721Basic Sponsor Variant Report

Generated: `2026-06-13T12:31:28.815Z`

This report tests the sponsor system after mint: Alice first transfers the NFT to Bob as setup, then Bob has `0` native gas and tries to move the NFT to recipient X.

Anvil uses `minty_type: "erc721"` only. `ERC721MG` and `ERC721MG-VA` require Sepolia/a real CoFHE environment.

Alice -> Bob is only setup and is expected to pass. The real result is whether Bob -> recipient X works while Bob has `0` wei.

## Final Verdict

PASS: 4 reserve-backed variants completed Bob -> recipient X using sponsored gas. 2 variants use different methods and are not executed by this reserve-reimbursement report.

## Address Legend

- Alice / setup sender: `0xA31A54e4C258B1BE8cE887a2724906BfCe88Cc6A`
- Bob / zero-native holder: `0x1A98A4C71912e31a512DCBdEc061c36E75119278`
- recipient X for sponsored route: `0x000000000000000000000000000000000000bEEF`
- executor / funded submitter: `0xA31A54e4C258B1BE8cE887a2724906BfCe88Cc6A`
- normal EOA test target: `0x000000000000000000000000000000000000dEaD`

## Summary

variant | final result | sponsor_gas_type | reservation_type | tokenId | Bob native wei | owner before Bob sponsored attempt | main action | Bob -> X result | recipient X | reserve location | reserve ETH before -> after | reimbursed ETH | final owner
--- | --- | --- | --- | ---: | ---: | --- | --- | --- | --- | --- | ---: | ---: | ---
var_A vault | SUCCESS | var_A | vault | 1 | 0 | 0x1A98A4C71912e31a512DCBdEc061c36E75119278 | Bob -> recipient X via sponsoredTransfer | SUCCESS: NFT moved from Bob to recipient X | 0x000000000000000000000000000000000000bEEF | vault | 0.003 -> 0 | 0.003 | 0x000000000000000000000000000000000000bEEF
var_A direct-NFT | SUCCESS | var_A | direct-NFT | 2 | 0 | 0x1A98A4C71912e31a512DCBdEc061c36E75119278 | Bob -> recipient X via sponsoredTransfer | SUCCESS: NFT moved from Bob to recipient X | 0x000000000000000000000000000000000000bEEF | direct-NFT | 0.003 -> 0 | 0.003 | 0x000000000000000000000000000000000000bEEF
var_A-7702 vault | SUCCESS | var_A-7702 | vault | 3 | 0 | 0x1A98A4C71912e31a512DCBdEc061c36E75119278 | Bob -> recipient X via sponsoredTransfer | SUCCESS: NFT moved from Bob to recipient X | 0x000000000000000000000000000000000000bEEF | vault | 0.003 -> 0 | 0.003 | 0x000000000000000000000000000000000000bEEF
var_A-7702 direct-NFT | SUCCESS | var_A-7702 | direct-NFT | 4 | 0 | 0x1A98A4C71912e31a512DCBdEc061c36E75119278 | Bob -> recipient X via sponsoredTransfer | SUCCESS: NFT moved from Bob to recipient X | 0x000000000000000000000000000000000000bEEF | direct-NFT | 0.003 -> 0 | 0.003 | 0x000000000000000000000000000000000000bEEF
7702-only | DIFFERENT_ROUTE_7702_ONLY | 7702-only | none | 5 | 0 | 0x1A98A4C71912e31a512DCBdEc061c36E75119278 | different route: raw EIP-7702 delegated execution policy | NOT RUN HERE: raw 7702 route is investigation/TBC | 0x000000000000000000000000000000000000bEEF | none | 0 -> 0 | 0 | 0x1A98A4C71912e31a512DCBdEc061c36E75119278
var_B | DIFFERENT_ROUTE_VAR_B | var_B | none | 6 | 0 | 0x1A98A4C71912e31a512DCBdEc061c36E75119278 | different route: next-person/merchant submits and pays gas | NOT RUN HERE: var_B merchant/next-person-pays route | 0x000000000000000000000000000000000000bEEF | none | 0 -> 0 | 0 | 0x1A98A4C71912e31a512DCBdEc061c36E75119278

## Details

### var_A vault

- final result: `SUCCESS`
- collection: `0x16f0eb9cd042e3d9e519baf660c18f4e8e4ef93e`
- tokenId: `1`
- mint_config: `minty_type="erc721"`, `sponsor_gas_type="var_A"`, `reservation_type="vault"`

**Addresses**

- Alice / setup sender: `0xA31A54e4C258B1BE8cE887a2724906BfCe88Cc6A`
- Bob / zero-native holder: `0x1A98A4C71912e31a512DCBdEc061c36E75119278`
- recipient X for sponsored route: `0x000000000000000000000000000000000000bEEF`
- normal EOA test target: `0x000000000000000000000000000000000000dEaD`
- executor / funded submitter: `0xA31A54e4C258B1BE8cE887a2724906BfCe88Cc6A`

**Setup**

- Alice -> Bob setup transfer: `passed`
- owner after Alice -> Bob setup: `0x1A98A4C71912e31a512DCBdEc061c36E75119278`
- Bob native before Bob-transfer checks: `0` wei

**Main Check: Bob -> X**

- normal Bob EOA transfer with 0 wei: `failed as expected`
- normal transfer failure reason: `The amount of gas provided for the transaction exceeds the limit allowed for the block.`
- owner before sponsored attempt: `0x1A98A4C71912e31a512DCBdEc061c36E75119278`
- reserve-funded sponsored Bob -> X transfer: `passed`
- sponsored transfer failure reason: `none`
- owner after sponsored attempt: `0x000000000000000000000000000000000000bEEF`

**Gas Reserve**

- gas reserve before: `0.003` ETH
- gas reserve after: `0` ETH
- gas reimbursed to executor: `0.003` ETH
- executor balance before sponsored transfer: `999996037075314134717` wei
- executor balance after sponsored transfer: `999998786286343541883` wei
- note: Reserve-funded sponsored transfer works: Bob signs, executor submits, reserve reimburses executor.

### var_A direct-NFT

- final result: `SUCCESS`
- collection: `0x16f0eb9cd042e3d9e519baf660c18f4e8e4ef93e`
- tokenId: `2`
- mint_config: `minty_type="erc721"`, `sponsor_gas_type="var_A"`, `reservation_type="direct-NFT"`

**Addresses**

- Alice / setup sender: `0xA31A54e4C258B1BE8cE887a2724906BfCe88Cc6A`
- Bob / zero-native holder: `0x1A98A4C71912e31a512DCBdEc061c36E75119278`
- recipient X for sponsored route: `0x000000000000000000000000000000000000bEEF`
- normal EOA test target: `0x000000000000000000000000000000000000dEaD`
- executor / funded submitter: `0xA31A54e4C258B1BE8cE887a2724906BfCe88Cc6A`

**Setup**

- Alice -> Bob setup transfer: `passed`
- owner after Alice -> Bob setup: `0x1A98A4C71912e31a512DCBdEc061c36E75119278`
- Bob native before Bob-transfer checks: `0` wei

**Main Check: Bob -> X**

- normal Bob EOA transfer with 0 wei: `failed as expected`
- normal transfer failure reason: `The amount of gas provided for the transaction exceeds the limit allowed for the block.`
- owner before sponsored attempt: `0x1A98A4C71912e31a512DCBdEc061c36E75119278`
- reserve-funded sponsored Bob -> X transfer: `passed`
- sponsored transfer failure reason: `none`
- owner after sponsored attempt: `0x000000000000000000000000000000000000bEEF`

**Gas Reserve**

- gas reserve before: `0.003` ETH
- gas reserve after: `0` ETH
- gas reimbursed to executor: `0.003` ETH
- executor balance before sponsored transfer: `999995259531793104741` wei
- executor balance after sponsored transfer: `999998134271416788001` wei
- note: Reserve-funded sponsored transfer works: Bob signs, executor submits, reserve reimburses executor.

### var_A-7702 vault

- final result: `SUCCESS`
- collection: `0x16f0eb9cd042e3d9e519baf660c18f4e8e4ef93e`
- tokenId: `3`
- mint_config: `minty_type="erc721"`, `sponsor_gas_type="var_A-7702"`, `reservation_type="vault"`

**Addresses**

- Alice / setup sender: `0xA31A54e4C258B1BE8cE887a2724906BfCe88Cc6A`
- Bob / zero-native holder: `0x1A98A4C71912e31a512DCBdEc061c36E75119278`
- recipient X for sponsored route: `0x000000000000000000000000000000000000bEEF`
- normal EOA test target: `0x000000000000000000000000000000000000dEaD`
- executor / funded submitter: `0xA31A54e4C258B1BE8cE887a2724906BfCe88Cc6A`

**Setup**

- Alice -> Bob setup transfer: `passed`
- owner after Alice -> Bob setup: `0x1A98A4C71912e31a512DCBdEc061c36E75119278`
- Bob native before Bob-transfer checks: `0` wei

**Main Check: Bob -> X**

- normal Bob EOA transfer with 0 wei: `failed as expected`
- normal transfer failure reason: `The amount of gas provided for the transaction exceeds the limit allowed for the block.`
- owner before sponsored attempt: `0x1A98A4C71912e31a512DCBdEc061c36E75119278`
- reserve-funded sponsored Bob -> X transfer: `passed`
- sponsored transfer failure reason: `none`
- owner after sponsored attempt: `0x000000000000000000000000000000000000bEEF`

**Gas Reserve**

- gas reserve before: `0.003` ETH
- gas reserve after: `0` ETH
- gas reimbursed to executor: `0.003` ETH
- executor balance before sponsored transfer: `999994630343194442373` wei
- executor balance after sponsored transfer: `999997524889680542143` wei
- note: Reserve funding works. This Anvil run uses the ERC721Basic signed fallback because the local Anvil version does not execute real EIP-7702 delegation.

### var_A-7702 direct-NFT

- final result: `SUCCESS`
- collection: `0x16f0eb9cd042e3d9e519baf660c18f4e8e4ef93e`
- tokenId: `4`
- mint_config: `minty_type="erc721"`, `sponsor_gas_type="var_A-7702"`, `reservation_type="direct-NFT"`

**Addresses**

- Alice / setup sender: `0xA31A54e4C258B1BE8cE887a2724906BfCe88Cc6A`
- Bob / zero-native holder: `0x1A98A4C71912e31a512DCBdEc061c36E75119278`
- recipient X for sponsored route: `0x000000000000000000000000000000000000bEEF`
- normal EOA test target: `0x000000000000000000000000000000000000dEaD`
- executor / funded submitter: `0xA31A54e4C258B1BE8cE887a2724906BfCe88Cc6A`

**Setup**

- Alice -> Bob setup transfer: `passed`
- owner after Alice -> Bob setup: `0x1A98A4C71912e31a512DCBdEc061c36E75119278`
- Bob native before Bob-transfer checks: `0` wei

**Main Check: Bob -> X**

- normal Bob EOA transfer with 0 wei: `failed as expected`
- normal transfer failure reason: `The amount of gas provided for the transaction exceeds the limit allowed for the block.`
- owner before sponsored attempt: `0x1A98A4C71912e31a512DCBdEc061c36E75119278`
- reserve-funded sponsored Bob -> X transfer: `passed`
- sponsored transfer failure reason: `none`
- owner after sponsored attempt: `0x000000000000000000000000000000000000bEEF`

**Gas Reserve**

- gas reserve before: `0.003` ETH
- gas reserve after: `0` ETH
- gas reimbursed to executor: `0.003` ETH
- executor balance before sponsored transfer: `999994183823569393480` wei
- executor balance after sponsored transfer: `999997097894398218530` wei
- note: Reserve funding works. This Anvil run uses the ERC721Basic signed fallback because the local Anvil version does not execute real EIP-7702 delegation.

### 7702-only

- final result: `DIFFERENT_ROUTE_7702_ONLY`
- collection: `0x16f0eb9cd042e3d9e519baf660c18f4e8e4ef93e`
- tokenId: `5`
- mint_config: `minty_type="erc721"`, `sponsor_gas_type="7702-only"`, `reservation_type="none"`

**Addresses**

- Alice / setup sender: `0xA31A54e4C258B1BE8cE887a2724906BfCe88Cc6A`
- Bob / zero-native holder: `0x1A98A4C71912e31a512DCBdEc061c36E75119278`
- recipient X for sponsored route: `0x000000000000000000000000000000000000bEEF`
- normal EOA test target: `0x000000000000000000000000000000000000dEaD`
- executor / funded submitter: `0xA31A54e4C258B1BE8cE887a2724906BfCe88Cc6A`

**Setup**

- Alice -> Bob setup transfer: `passed`
- owner after Alice -> Bob setup: `0x1A98A4C71912e31a512DCBdEc061c36E75119278`
- Bob native before Bob-transfer checks: `0` wei

**Main Check: Bob -> X**

- normal Bob EOA transfer with 0 wei: `failed as expected`
- normal transfer failure reason: `The amount of gas provided for the transaction exceeds the limit allowed for the block.`
- owner before sponsored attempt: `0x1A98A4C71912e31a512DCBdEc061c36E75119278`
- reserve-funded sponsored Bob -> X transfer: `not-applicable`
- sponsored transfer failure reason: `none`
- owner after sponsored attempt: `0x1A98A4C71912e31a512DCBdEc061c36E75119278`

**Gas Reserve**

- gas reserve before: `0` ETH
- gas reserve after: `0` ETH
- gas reimbursed to executor: `0` ETH
- executor balance before sponsored transfer: `999996819767259347318` wei
- executor balance after sponsored transfer: `999996819767259347318` wei
- note: Different method per SPONSOR_GAS_VARIANTS.md: raw EIP-7702 delegated execution with no separate EIP-712 payment intent. Policy restrictions must live in delegated code or another policy layer. Investigation further.

### var_B

- final result: `DIFFERENT_ROUTE_VAR_B`
- collection: `0x16f0eb9cd042e3d9e519baf660c18f4e8e4ef93e`
- tokenId: `6`
- mint_config: `minty_type="erc721"`, `sponsor_gas_type="var_B"`, `reservation_type="none"`

**Addresses**

- Alice / setup sender: `0xA31A54e4C258B1BE8cE887a2724906BfCe88Cc6A`
- Bob / zero-native holder: `0x1A98A4C71912e31a512DCBdEc061c36E75119278`
- recipient X for sponsored route: `0x000000000000000000000000000000000000bEEF`
- normal EOA test target: `0x000000000000000000000000000000000000dEaD`
- executor / funded submitter: `0xA31A54e4C258B1BE8cE887a2724906BfCe88Cc6A`

**Setup**

- Alice -> Bob setup transfer: `passed`
- owner after Alice -> Bob setup: `0x1A98A4C71912e31a512DCBdEc061c36E75119278`
- Bob native before Bob-transfer checks: `0` wei

**Main Check: Bob -> X**

- normal Bob EOA transfer with 0 wei: `failed as expected`
- normal transfer failure reason: `The amount of gas provided for the transaction exceeds the limit allowed for the block.`
- owner before sponsored attempt: `0x1A98A4C71912e31a512DCBdEc061c36E75119278`
- reserve-funded sponsored Bob -> X transfer: `not-applicable`
- sponsored transfer failure reason: `none`
- owner after sponsored attempt: `0x1A98A4C71912e31a512DCBdEc061c36E75119278`

**Gas Reserve**

- gas reserve before: `0` ETH
- gas reserve after: `0` ETH
- gas reimbursed to executor: `0` ETH
- executor balance before sponsored transfer: `999996575740842270464` wei
- executor balance after sponsored transfer: `999996575740842270464` wei
- note: Different method per SPONSOR_GAS_VARIANTS.md: next-person flow. The next person/merchant submits and pays gas upfront; EVM programmable payment code still executes through EIP-7702. Base var-B has no reimbursement unless combined with var-A/var-A+7702.
