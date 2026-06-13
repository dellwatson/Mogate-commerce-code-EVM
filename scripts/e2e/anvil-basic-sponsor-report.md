# Anvil ERC721Basic Sponsor Variant Report

Generated: `2026-06-13T13:21:33.911Z`

This is the single Anvil flow report for mint + post-mint sponsor execution.

Flow: Alice mints the NFT directly to Bob, Bob is forced to `0` wei, a normal Bob EOA transfer is checked, then the configured sponsor route attempts Bob -> merchant recipient.

Anvil uses `minty_type: "erc721"` only. `ERC721MG` and `ERC721MG-VA` require Sepolia/a real CoFHE environment.

The real result is whether Bob -> merchant recipient works while Bob has `0` wei. No Alice -> Bob transfer is part of this main report.

## Final Verdict

PASS: 5 routes executed Bob -> merchant recipient with Bob at 0 wei. 1 raw 7702-only row is still marked investigation/TBC. Normal Bob EOA transfer failed as expected in 6/6 rows.

## Address Legend

- Alice / mint actor: `0xA31A...Cc6A`
- Bob / zero-native holder: `0x1A98...9278`
- Merchant recipient: `0x0000...bEEF`
- Merchant executor: `0xA31A...Cc6A` (deployer-fallback-for-merchantExecutor)
- normal EOA test target: `0x0000...dEaD`

## Reserve-Backed Routes

<table border="1" cellpadding="6" cellspacing="0" style="border-collapse: collapse;">
<tr><th align="left">variant</th><th align="left">result</th><th align="left">reserve</th><th align="left">reserve ETH</th><th align="left">reimbursed</th><th align="left">final owner</th></tr>
<tr><td>var_A vault</td><td><strong>SUCCESS</strong></td><td>vault</td><td>0.003 -> 0</td><td>0.003 ETH</td><td>0x0000...bEEF</td></tr>
<tr><td>var_A direct-NFT</td><td><strong>SUCCESS</strong></td><td>direct-NFT</td><td>0.003 -> 0</td><td>0.003 ETH</td><td>0x0000...bEEF</td></tr>
<tr><td>var_A-7702 vault</td><td><strong>SUCCESS</strong></td><td>vault</td><td>0.003 -> 0</td><td>0.003 ETH</td><td>0x0000...bEEF</td></tr>
<tr><td>var_A-7702 direct-NFT</td><td><strong>SUCCESS</strong></td><td>direct-NFT</td><td>0.003 -> 0</td><td>0.003 ETH</td><td>0x0000...bEEF</td></tr>
</table>

## Merchant-Pays / Policy Routes

<table border="1" cellpadding="6" cellspacing="0" style="border-collapse: collapse;">
<tr><th align="left">variant</th><th align="left">result</th><th align="left">gas payer</th><th align="left">executed</th><th align="left">final owner</th></tr>
<tr><td>7702-only</td><td><strong>7702-ONLY TBC</strong></td><td>holder 7702 account</td><td>not run</td><td>0x1A98...9278</td></tr>
<tr><td>var_B</td><td><strong>SUCCESS</strong></td><td>merchant / next person</td><td>yes</td><td>0x0000...bEEF</td></tr>
</table>

## Variant Cards

<table border="1" cellpadding="6" cellspacing="0" style="border-collapse: collapse; width: 100%;">
<tr><th colspan="2" align="left">var_A vault - <strong>SUCCESS</strong></th></tr>
<tr><td><strong>Config</strong></td><td>var_A / vault</td></tr>
<tr><td><strong>Token</strong></td><td>#1 at 0x16f0...f93e</td></tr>
<tr><td><strong>Bob holder state</strong></td><td>0x1A98...9278 owns before sponsor; Bob native = 0 wei</td></tr>
<tr><td><strong>Normal Bob EOA tx</strong></td><td>failed as expected to 0x0000...dEaD</td></tr>
<tr><td><strong>Sponsor execution route</strong></td><td>reserve-backed reimbursement</td></tr>
<tr><td><strong>Merchant recipient</strong></td><td>0x0000...bEEF</td></tr>
<tr><td><strong>Owner after sponsor attempt</strong></td><td>0x0000...bEEF</td></tr>
<tr><td><strong>Bob execution</strong></td><td>passed</td></tr>
<tr><td><strong>Failure</strong></td><td>none</td></tr>
<tr><td><strong>Gas reserve</strong></td><td>vault; 0.003 -&gt; 0 ETH</td></tr>
<tr><td><strong>Reimbursed</strong></td><td>0.003 ETH</td></tr>
<tr><td><strong>Executor</strong></td><td>0xA31A...Cc6A (deployer-fallback-for-merchantExecutor)</td></tr>
<tr><td><strong>Var_B allowed</strong></td><td>no</td></tr>
<tr><td><strong>Note</strong></td><td>Reserve-funded sponsored execution works: Bob signs, executor submits, reserve reimburses executor.</td></tr>
</table>

<table border="1" cellpadding="6" cellspacing="0" style="border-collapse: collapse; width: 100%;">
<tr><th colspan="2" align="left">var_A direct-NFT - <strong>SUCCESS</strong></th></tr>
<tr><td><strong>Config</strong></td><td>var_A / direct-NFT</td></tr>
<tr><td><strong>Token</strong></td><td>#2 at 0x16f0...f93e</td></tr>
<tr><td><strong>Bob holder state</strong></td><td>0x1A98...9278 owns before sponsor; Bob native = 0 wei</td></tr>
<tr><td><strong>Normal Bob EOA tx</strong></td><td>failed as expected to 0x0000...dEaD</td></tr>
<tr><td><strong>Sponsor execution route</strong></td><td>reserve-backed reimbursement</td></tr>
<tr><td><strong>Merchant recipient</strong></td><td>0x0000...bEEF</td></tr>
<tr><td><strong>Owner after sponsor attempt</strong></td><td>0x0000...bEEF</td></tr>
<tr><td><strong>Bob execution</strong></td><td>passed</td></tr>
<tr><td><strong>Failure</strong></td><td>none</td></tr>
<tr><td><strong>Gas reserve</strong></td><td>direct-NFT; 0.003 -&gt; 0 ETH</td></tr>
<tr><td><strong>Reimbursed</strong></td><td>0.003 ETH</td></tr>
<tr><td><strong>Executor</strong></td><td>0xA31A...Cc6A (deployer-fallback-for-merchantExecutor)</td></tr>
<tr><td><strong>Var_B allowed</strong></td><td>no</td></tr>
<tr><td><strong>Note</strong></td><td>Reserve-funded sponsored execution works: Bob signs, executor submits, reserve reimburses executor.</td></tr>
</table>

<table border="1" cellpadding="6" cellspacing="0" style="border-collapse: collapse; width: 100%;">
<tr><th colspan="2" align="left">var_A-7702 vault - <strong>SUCCESS</strong></th></tr>
<tr><td><strong>Config</strong></td><td>var_A-7702 / vault</td></tr>
<tr><td><strong>Token</strong></td><td>#3 at 0x16f0...f93e</td></tr>
<tr><td><strong>Bob holder state</strong></td><td>0x1A98...9278 owns before sponsor; Bob native = 0 wei</td></tr>
<tr><td><strong>Normal Bob EOA tx</strong></td><td>failed as expected to 0x0000...dEaD</td></tr>
<tr><td><strong>Sponsor execution route</strong></td><td>reserve-backed reimbursement</td></tr>
<tr><td><strong>Merchant recipient</strong></td><td>0x0000...bEEF</td></tr>
<tr><td><strong>Owner after sponsor attempt</strong></td><td>0x0000...bEEF</td></tr>
<tr><td><strong>Bob execution</strong></td><td>passed</td></tr>
<tr><td><strong>Failure</strong></td><td>none</td></tr>
<tr><td><strong>Gas reserve</strong></td><td>vault; 0.003 -&gt; 0 ETH</td></tr>
<tr><td><strong>Reimbursed</strong></td><td>0.003 ETH</td></tr>
<tr><td><strong>Executor</strong></td><td>0xA31A...Cc6A (deployer-fallback-for-merchantExecutor)</td></tr>
<tr><td><strong>Var_B allowed</strong></td><td>no</td></tr>
<tr><td><strong>Note</strong></td><td>Reserve funding works. This Anvil run uses the ERC721Basic signed fallback because the local Anvil version does not execute real EIP-7702 delegation.</td></tr>
</table>

<table border="1" cellpadding="6" cellspacing="0" style="border-collapse: collapse; width: 100%;">
<tr><th colspan="2" align="left">var_A-7702 direct-NFT - <strong>SUCCESS</strong></th></tr>
<tr><td><strong>Config</strong></td><td>var_A-7702 / direct-NFT</td></tr>
<tr><td><strong>Token</strong></td><td>#4 at 0x16f0...f93e</td></tr>
<tr><td><strong>Bob holder state</strong></td><td>0x1A98...9278 owns before sponsor; Bob native = 0 wei</td></tr>
<tr><td><strong>Normal Bob EOA tx</strong></td><td>failed as expected to 0x0000...dEaD</td></tr>
<tr><td><strong>Sponsor execution route</strong></td><td>reserve-backed reimbursement</td></tr>
<tr><td><strong>Merchant recipient</strong></td><td>0x0000...bEEF</td></tr>
<tr><td><strong>Owner after sponsor attempt</strong></td><td>0x0000...bEEF</td></tr>
<tr><td><strong>Bob execution</strong></td><td>passed</td></tr>
<tr><td><strong>Failure</strong></td><td>none</td></tr>
<tr><td><strong>Gas reserve</strong></td><td>direct-NFT; 0.003 -&gt; 0 ETH</td></tr>
<tr><td><strong>Reimbursed</strong></td><td>0.003 ETH</td></tr>
<tr><td><strong>Executor</strong></td><td>0xA31A...Cc6A (deployer-fallback-for-merchantExecutor)</td></tr>
<tr><td><strong>Var_B allowed</strong></td><td>no</td></tr>
<tr><td><strong>Note</strong></td><td>Reserve funding works. This Anvil run uses the ERC721Basic signed fallback because the local Anvil version does not execute real EIP-7702 delegation.</td></tr>
</table>

<table border="1" cellpadding="6" cellspacing="0" style="border-collapse: collapse; width: 100%;">
<tr><th colspan="2" align="left">7702-only - <strong>7702-ONLY TBC</strong></th></tr>
<tr><td><strong>Config</strong></td><td>7702-only / none</td></tr>
<tr><td><strong>Token</strong></td><td>#5 at 0x16f0...f93e</td></tr>
<tr><td><strong>Bob holder state</strong></td><td>0x1A98...9278 owns before sponsor; Bob native = 0 wei</td></tr>
<tr><td><strong>Normal Bob EOA tx</strong></td><td>failed as expected to 0x0000...dEaD</td></tr>
<tr><td><strong>Sponsor execution route</strong></td><td>7702-only raw delegated execution not run in this report</td></tr>
<tr><td><strong>Merchant recipient</strong></td><td>0x0000...bEEF</td></tr>
<tr><td><strong>Owner after sponsor attempt</strong></td><td>0x1A98...9278</td></tr>
<tr><td><strong>Bob execution</strong></td><td>not-applicable</td></tr>
<tr><td><strong>Failure</strong></td><td>none</td></tr>
<tr><td><strong>Gas reserve</strong></td><td>none</td></tr>
<tr><td><strong>Reimbursed</strong></td><td>0 ETH</td></tr>
<tr><td><strong>Executor</strong></td><td>0xA31A...Cc6A (deployer-fallback-for-merchantExecutor)</td></tr>
<tr><td><strong>Var_B allowed</strong></td><td>no</td></tr>
<tr><td><strong>Note</strong></td><td>Different method per SPONSOR_GAS_VARIANTS.md: raw EIP-7702 delegated execution with no separate EIP-712 payment intent. Policy restrictions must live in delegated code or another policy layer. Investigation further.</td></tr>
</table>

<table border="1" cellpadding="6" cellspacing="0" style="border-collapse: collapse; width: 100%;">
<tr><th colspan="2" align="left">var_B - <strong>SUCCESS</strong></th></tr>
<tr><td><strong>Config</strong></td><td>var_B / none</td></tr>
<tr><td><strong>Token</strong></td><td>#6 at 0x16f0...f93e</td></tr>
<tr><td><strong>Bob holder state</strong></td><td>0x1A98...9278 owns before sponsor; Bob native = 0 wei</td></tr>
<tr><td><strong>Normal Bob EOA tx</strong></td><td>failed as expected to 0x0000...dEaD</td></tr>
<tr><td><strong>Sponsor execution route</strong></td><td>var_B merchant/next-person pays gas</td></tr>
<tr><td><strong>Merchant recipient</strong></td><td>0x0000...bEEF</td></tr>
<tr><td><strong>Owner after sponsor attempt</strong></td><td>0x0000...bEEF</td></tr>
<tr><td><strong>Bob execution</strong></td><td>passed</td></tr>
<tr><td><strong>Failure</strong></td><td>none</td></tr>
<tr><td><strong>Gas reserve</strong></td><td>none</td></tr>
<tr><td><strong>Reimbursed</strong></td><td>0 ETH</td></tr>
<tr><td><strong>Executor</strong></td><td>0xA31A...Cc6A (deployer-fallback-for-merchantExecutor)</td></tr>
<tr><td><strong>Var_B allowed</strong></td><td>yes</td></tr>
<tr><td><strong>Note</strong></td><td>Merchant/next-person pays gas and receives the NFT. Local Anvil uses the signed fallback; production programmable-payment-code uses the holder EIP-7702 account path.</td></tr>
</table>
