# Security Model & Audit Reference — `stream_payroll`

This document defines the threat model, security invariants, and line-by-line on-chain enforcement matrix for the **ChronoStream** continuous payroll & linear vesting protocol (`on-chain/validators/stream_payroll.ak`), compiled to **Plutus V3** with **Aiken v1.1.24**.

The protocol directly composes standardized, formally verified (Lean 4) primitives from [`input-output-hk/contracts-library-aiken`](https://github.com/input-output-hk/contracts-library-aiken) (`v0.2.0`):
- `contracts_library/authorization.is_authorized` — pluggable `Credential` authorization supporting both `VerificationKey` signatures (`extra_signatories`) and `Script` credentials (`withdrawals`, withdraw-0 pattern for multisigs, Smart Wallets, and DAOs).
- `contracts_library/vesting/linear.vested_quantity` — deterministic linear vesting calculation over an immutable inline datum.

---

## 1. On-Chain Trust Boundary & Architecture

All funds and protocol invariants are enforced strictly **on-chain**. The off-chain SDK (`off-chain/`), indexers, and frontend (`frontend/`) are treated as **untrusted**: any malformed or adversarial transaction crafted outside the SDK is rejected by the validator.

| Component | Path | Responsibility |
|---|---|---|
| Entry point | [`on-chain/validators/stream_payroll.ak`](on-chain/validators/stream_payroll.ak#L12-L30) | Thin multi-purpose Plutus V3 wrapper (`mint` + `spend`) with `else(_) { fail }` rejecting all other script purposes (`withdraw`, `publish`, `vote`, `propose`). |
| Minting policy | [`on-chain/lib/stream_payroll/mint.ak`](on-chain/lib/stream_payroll/mint.ak#L16-L94) | Enforces one-shot receipt NFT uniqueness, initial datum integrity, principal funding, reference-script exclusion, on-chain treasury fee, and burn-only closure. |
| Spending validator | [`on-chain/lib/stream_payroll/spend.ak`](on-chain/lib/stream_payroll/spend.ak#L15-L140) | Enforces receipt NFT authenticity, role authorization, symmetric clock bounds, immutable continuation, fair-split cancellation to exact `beneficiary_address`, single-script-input cancellation, and receipt burn on close. |
| Pure helpers | [`on-chain/lib/stream_payroll/utils.ak`](on-chain/lib/stream_payroll/utils.ak#L16-L88) | Deterministic `stream_id` derivation, ceiling fee math, finite validity bound extractors, credential payout summation, and exact full-address payout summation. |
| On-chain types | [`on-chain/lib/stream_payroll/types.ak`](on-chain/lib/stream_payroll/types.ak#L9-L51) | `StreamParams`, immutable `StreamDatum` (with full `beneficiary_address: Address`), `StreamMintRedeemer`, and `StreamSpendRedeemer`. |

---

## 2. Threat Model

| Adversary | Capabilities | Primary Attack Objectives | Core Mitigations |
|---|---|---|---|
| **Malicious Employer** | Controls `employer` credential; can craft arbitrary transactions and choose validity intervals. | Evade 1% protocol fee (dust-splitting or underpayment); lock less than `total_amount` or invalid dates; backdate `Cancel` clock to underpay accrued wages; cancel two streams with one beneficiary payout (double satisfaction); strip or hijack beneficiary's stake credential on `Cancel`; forge or retain receipt NFTs; impersonate beneficiary on `Claim`. | Ceiling fee division; strict datum & balance checks at `CreateStream`; `Finite` `upper_bound` on `Cancel`; single-script-input guard (`list.count == 1`); exact `output.address == datum.beneficiary_address` matching; mandatory `-1` receipt burn; `authorization.is_authorized` role separation. |
| **Malicious Beneficiary** | Controls `beneficiary_address.payment_credential`; can craft arbitrary `Claim` transactions and choose validity intervals. | Over-withdraw even 1 base unit ahead of schedule; withdraw before `start_time`; advance clock via unbounded `lower_bound`; mutate `StreamDatum` (`end_time`, `total_amount`, parties) in continuation; hijack script UTxO's stake credential; steal receipt NFT during partial claim; skip receipt burn on final claim; unauthorized `Cancel`. | `Finite` `lower_bound` on `Claim`; `linear.vested_quantity` remainder check; exact `output.address == own_output.address` and `output.datum == own_output.datum` continuation equality; mandatory receipt NFT retention (partial) or `-1` burn (final); `authorization.is_authorized` role separation. |
| **Unauthenticated Third Party / MEV Bot** | Can observe mempool/UTxOs and submit arbitrary transactions without employer or beneficiary credentials. | Unauthorized `Claim` or `Cancel`; mint counterfeit receipt NFTs without consuming `seed_utxo` or by double-minting; mint tokens under `CloseStream`; pollute script UTxOs with injected reference scripts (min-UTxO griefing); spend unauthenticated dust UTxOs at script address. | `is_authorized` credential checks; one-shot `seed_utxo` consumption; exact `[Pair(stream_id, 1)]` mint equality; strictly negative quantities on `CloseStream`; `reference_script == None` on create & continuation; `has_receipt == 1` gate on `validate_spend`. |
| **Compromised Off-Chain / Frontend** | Can construct arbitrary datums, redeemers, outputs, and validity ranges. | Violate any economic or authorization invariant via UI or API manipulation. | Zero trust in off-chain code: all 7 protocol invariants are enforced unconditionally by Plutus V3 validators on-chain. |

---

## 3. Core Security Invariants

1. **One-Shot Receipt Authenticity:** Every valid stream UTxO carries `(own_policy, stream_id, 1)` where `stream_id = blake2b_256(cbor.serialise(seed_utxo))` and `seed_utxo` is consumed in the creation tx ([`mint.ak#L36-L42`](on-chain/lib/stream_payroll/mint.ak#L36-L42), [`spend.ak#L25-L26`](on-chain/lib/stream_payroll/spend.ak#L25-L26)).
2. **No Fee Bypass (Including Dust-Split Evasion):** Creation fee uses ceiling division `(total_amount * fee_bps + 9_999) / 10_000`, so splitting a stream into tiny dust UTxOs can never round the fee down to `0` ([`utils.ak#L22-L28`](on-chain/lib/stream_payroll/utils.ak#L22-L28), [`mint.ak#L75-L82`](on-chain/lib/stream_payroll/mint.ak#L75-L82)).
3. **Symmetric Clock Bounds:**
   - `Claim` requires `Finite(now)` on `tx.validity_range.lower_bound` (`now <= ledger_time`), preventing beneficiaries from advancing the clock ([`spend.ak#L49`](on-chain/lib/stream_payroll/spend.ak#L49), [`utils.ak#L32-L37`](on-chain/lib/stream_payroll/utils.ak#L32-L37)).
   - `Cancel` requires `Finite(now)` on `tx.validity_range.upper_bound` (`ledger_time <= now`), preventing employers from backdating the clock ([`spend.ak#L112`](on-chain/lib/stream_payroll/spend.ak#L112), [`utils.ak#L41-L46`](on-chain/lib/stream_payroll/utils.ak#L41-L46)).
4. **Immutable Schedule & Continuation Integrity:** Partial claims require exact byte-for-byte preservation of `output.address` (including staking credential), `output.datum` (`InlineDatum`), receipt NFT (`1`), `reference_script == None`, and remaining balance `>= total_amount - vested` ([`spend.ak#L64-L80`](on-chain/lib/stream_payroll/spend.ak#L64-L80)).
5. **Anti-Double-Satisfaction on `Cancel`:** Exactly one input from `Script(own_policy)` may be spent in a `Cancel` transaction, making cross-stream payout reuse impossible ([`spend.ak#L103-L109`](on-chain/lib/stream_payroll/spend.ak#L103-L109)).
6. **Full-Address Beneficiary Payout on `Cancel`:** `StreamDatum` stores `beneficiary_address: Address` (payment + optional stake credential), and `Cancel` enforces `output.address == datum.beneficiary_address` via `utils.paid_to_address`, preventing stake-credential stripping or hijacking ([`spend.ak#L127-L133`](on-chain/lib/stream_payroll/spend.ak#L127-L133), [`utils.ak#L71-L88`](on-chain/lib/stream_payroll/utils.ak#L71-L88)).
7. **Strict Role Separation:** Only `datum.beneficiary_address.payment_credential` can authorize `Claim` ([`spend.ak#L41-L46`](on-chain/lib/stream_payroll/spend.ak#L41-L46)); only `datum.employer` can authorize `Cancel` ([`spend.ak#L95-L100`](on-chain/lib/stream_payroll/spend.ak#L95-L100)).

---

## 4. Verified Attack Rejection Matrix (27 Concrete Attacks)

All **27** adversarial scenarios below are automatically executed and verified on every `just test-on-chain` run (out of **38** total Aiken tests: 11 positive/boundary scenarios + 27 concrete attack rejections, 0 warnings, 0 failures).

### 4.1 Minting Policy Attacks (`CreateStream` & `CloseStream` — 11 attacks)

| # | Attack Vector | Adversary | On-Chain Enforcement | Verification Test |
|---|---|---|---|---|
| 1 | **Dust-split protocol fee evasion** (creating a 50-unit stream where floor division would yield fee `0`) | Employer | [`mint.ak#L75-L82`](on-chain/lib/stream_payroll/mint.ak#L75-L82) & [`utils.ak#L22-L28`](on-chain/lib/stream_payroll/utils.ak#L22-L28) | [`create_stream_dust_amount_requires_ceiling_fee_of_1`](on-chain/lib/stream_payroll/mint.test.ak#L85-L120) |
| 2 | **Treasury fee underpayment by 1 unit** (paying 9 instead of 10 on a 1,000-unit stream at 1%) | Employer | [`mint.ak#L76-L82`](on-chain/lib/stream_payroll/mint.ak#L76-L82) & [`utils.ak#L50-L67`](on-chain/lib/stream_payroll/utils.ak#L50-L67) | [`create_stream_fails_when_fee_underpaid_by_1`](on-chain/lib/stream_payroll/mint.test.ak#L122-L147) |
| 3 | **Zero-duration schedule (`start_time == end_time`)** (potential division-by-zero / degenerate schedule) | Employer | [`mint.ak#L64-L65`](on-chain/lib/stream_payroll/mint.ak#L64-L65) | [`create_stream_fails_when_start_equals_end`](on-chain/lib/stream_payroll/mint.test.ak#L153-L177) |
| 4 | **Inverted schedule (`start_time > end_time`)** | Employer | [`mint.ak#L64-L65`](on-chain/lib/stream_payroll/mint.ak#L64-L65) | [`create_stream_fails_when_start_after_end`](on-chain/lib/stream_payroll/mint.test.ak#L179-L203) |
| 5 | **Zero principal (`total_amount == 0`)** (spamming empty authenticated streams without paying fees) | Employer | [`mint.ak#L64-L65`](on-chain/lib/stream_payroll/mint.ak#L64-L65) | [`create_stream_fails_when_total_amount_zero`](on-chain/lib/stream_payroll/mint.test.ak#L205-L221) |
| 6 | **Principal underfunded by 1 unit** (locking 999 while declaring `total_amount = 1,000` in datum) | Employer | [`mint.ak#L67-L72`](on-chain/lib/stream_payroll/mint.ak#L67-L72) | [`create_stream_fails_when_principal_underfunded_by_1`](on-chain/lib/stream_payroll/mint.test.ak#L223-L247) |
| 7 | **Self-referential asset spoofing (`asset_policy == own_policy`)** (using the receipt NFT itself as the streamed asset) | Employer | [`mint.ak#L64-L65`](on-chain/lib/stream_payroll/mint.ak#L64-L65) | [`create_stream_fails_when_asset_policy_is_own_policy`](on-chain/lib/stream_payroll/mint.test.ak#L249-L274) |
| 8 | **One-shot replay (`seed_utxo` not consumed in `tx.inputs`)** (forging duplicate stream IDs) | Any | [`mint.ak#L36-L37`](on-chain/lib/stream_payroll/mint.ak#L36-L37) | [`create_stream_fails_when_seed_utxo_not_consumed`](on-chain/lib/stream_payroll/mint.test.ak#L280-L304) |
| 9 | **Receipt NFT double-mint (`quantity == +2`)** (minting an extra counterfeit receipt NFT to wallet) | Any | [`mint.ak#L40-L42`](on-chain/lib/stream_payroll/mint.ak#L40-L42) | [`create_stream_fails_on_double_mint`](on-chain/lib/stream_payroll/mint.test.ak#L306-L330) |
| 10 | **Reference-script injection griefing on creation** (bloating stream UTxO with an arbitrary `reference_script`) | Any | [`mint.ak#L58`](on-chain/lib/stream_payroll/mint.ak#L58) | [`create_stream_fails_with_injected_reference_script`](on-chain/lib/stream_payroll/mint.test.ak#L332-L361) |
| 11 | **Unauthorized mint via `CloseStream` redeemer** (passing `+1` quantity to the burn-only redeemer) | Any | [`mint.ak#L87-L94`](on-chain/lib/stream_payroll/mint.ak#L87-L94) | [`close_stream_fails_when_attempting_to_mint`](on-chain/lib/stream_payroll/mint.test.ak#L363-L372) |

### 4.2 Spending Validator Attacks — `Claim` (8 attacks)

| # | Attack Vector | Adversary | On-Chain Enforcement | Verification Test |
|---|---|---|---|---|
| 12 | **Over-withdrawal by 1 unit at 50% vested** (leaving 499 instead of 500 in continuation UTxO) | Beneficiary | [`spend.ak#L52-L59`](on-chain/lib/stream_payroll/spend.ak#L52-L59) & [`spend.ak#L76-L80`](on-chain/lib/stream_payroll/spend.ak#L76-L80) | [`claim_fails_over_withdraw_by_1_at_50_percent`](on-chain/lib/stream_payroll/spend.test.ak#L98-L123) |
| 13 | **Premature withdrawal before `start_time`** (stealing 1 unit at `now = 999 < start_time = 1000`) | Beneficiary | [`spend.ak#L52-L59`](on-chain/lib/stream_payroll/spend.ak#L52-L59) & [`spend.ak#L76-L80`](on-chain/lib/stream_payroll/spend.ak#L76-L80) | [`claim_fails_withdrawing_1_before_start_time`](on-chain/lib/stream_payroll/spend.test.ak#L125-L141) |
| 14 | **Final claim omitting receipt NFT burn** (retaining the receipt NFT after draining 100% of principal) | Beneficiary | [`spend.ak#L81-L83`](on-chain/lib/stream_payroll/spend.ak#L81-L83) | [`claim_fails_when_final_claim_omits_receipt_burn`](on-chain/lib/stream_payroll/spend.test.ak#L143-L166) |
| 15 | **Unauthorized `Claim` by employer** (employer signing a `Claim` tx instead of beneficiary) | Employer / 3rd Party | [`spend.ak#L41-L46`](on-chain/lib/stream_payroll/spend.ak#L41-L46) | [`claim_fails_when_employer_tries_to_claim`](on-chain/lib/stream_payroll/spend.test.ak#L168-L184) |
| 16 | **Inline datum tampering on partial claim** (shortening `end_time` in continuation output to unlock funds early) | Beneficiary | [`spend.ak#L64-L75`](on-chain/lib/stream_payroll/spend.ak#L64-L75) | [`claim_fails_on_datum_tampering`](on-chain/lib/stream_payroll/spend.test.ak#L186-L205) |
| 17 | **Script stake-credential hijacking on partial claim** (redirecting continuing stream UTxO's stake key) | Beneficiary | [`spend.ak#L64-L75`](on-chain/lib/stream_payroll/spend.ak#L64-L75) | [`claim_fails_on_stake_credential_hijack`](on-chain/lib/stream_payroll/spend.test.ak#L207-L230) |
| 18 | **Receipt NFT theft on partial claim** (leaving principal in script output while extracting receipt NFT) | Beneficiary | [`spend.ak#L68-L75`](on-chain/lib/stream_payroll/spend.ak#L68-L75) | [`claim_fails_on_receipt_nft_theft`](on-chain/lib/stream_payroll/spend.test.ak#L232-L255) |
| 19 | **Unbounded `lower_bound` (`NegativeInfinity`) clock manipulation** | Beneficiary | [`spend.ak#L49`](on-chain/lib/stream_payroll/spend.ak#L49) & [`utils.ak#L32-L37`](on-chain/lib/stream_payroll/utils.ak#L32-L37) | [`claim_fails_with_unbounded_lower_time`](on-chain/lib/stream_payroll/spend.test.ak#L257-L273) |

### 4.3 Spending Validator Attacks — `Cancel` (8 attacks)

| # | Attack Vector | Adversary | On-Chain Enforcement | Verification Test |
|---|---|---|---|---|
| 20 | **Post-expiration theft on `Cancel`** (cancelling after `end_time` and stealing 1 unit from remaining 600 owed) | Employer | [`spend.ak#L115-L133`](on-chain/lib/stream_payroll/spend.ak#L115-L133) | [`cancel_after_end_time_must_pay_100_percent_to_beneficiary`](on-chain/lib/stream_payroll/spend.test.ak#L373-L414) |
| 21 | **Mid-stream beneficiary underpayment by 1 unit** (paying 399 instead of 400 at 40% vested) | Employer | [`spend.ak#L115-L133`](on-chain/lib/stream_payroll/spend.ak#L115-L133) | [`cancel_fails_when_underpaying_beneficiary_by_1`](on-chain/lib/stream_payroll/spend.test.ak#L449-L480) |
| 22 | **Cross-stream double-satisfaction** (spending 2 stream UTxOs in one tx while sending only 1 payout of 400) | Employer | [`spend.ak#L103-L109`](on-chain/lib/stream_payroll/spend.ak#L103-L109) | [`cancel_fails_on_double_satisfaction_two_script_inputs`](on-chain/lib/stream_payroll/spend.test.ak#L482-L521) |
| 23 | **Unbounded `upper_bound` (`PositiveInfinity`) clock manipulation** | Employer | [`spend.ak#L112`](on-chain/lib/stream_payroll/spend.ak#L112) & [`utils.ak#L41-L46`](on-chain/lib/stream_payroll/utils.ak#L41-L46) | [`cancel_fails_with_unbounded_upper_time`](on-chain/lib/stream_payroll/spend.test.ak#L523-L547) |
| 24 | **Unauthorized `Cancel` by beneficiary** (beneficiary attempting to cancel and burn stream receipt) | Beneficiary / 3rd Party | [`spend.ak#L95-L100`](on-chain/lib/stream_payroll/spend.ak#L95-L100) | [`cancel_fails_when_beneficiary_tries_to_cancel`](on-chain/lib/stream_payroll/spend.test.ak#L549-L573) |
| 25 | **Cancel omitting receipt NFT burn** (retaining the receipt NFT after closing the stream) | Employer | [`spend.ak#L136-L137`](on-chain/lib/stream_payroll/spend.ak#L136-L137) | [`cancel_fails_without_receipt_burn`](on-chain/lib/stream_payroll/spend.test.ak#L575-L598) |
| 26 | **Stripping beneficiary's stake credential on `Cancel`** (paying enterprise address instead of stored Base Address) | Employer | [`spend.ak#L127-L133`](on-chain/lib/stream_payroll/spend.ak#L127-L133) & [`utils.ak#L71-L88`](on-chain/lib/stream_payroll/utils.ak#L71-L88) | [`cancel_fails_when_stripping_beneficiary_stake_credential`](on-chain/lib/stream_payroll/spend.test.ak#L632-L664) |
| 27 | **Hijacking beneficiary's stake credential on `Cancel`** (paying beneficiary's payment key paired with attacker's stake key) | Employer | [`spend.ak#L127-L133`](on-chain/lib/stream_payroll/spend.ak#L127-L133) & [`utils.ak#L71-L88`](on-chain/lib/stream_payroll/utils.ak#L71-L88) | [`cancel_fails_on_beneficiary_stake_credential_hijack`](on-chain/lib/stream_payroll/spend.test.ak#L666-L702) |

---

## 5. Additional Positive & Boundary Verification

Beyond the 27 attack rejections above, the test suite verifies all legitimate lifecycle and authorization paths:

- **11 Aiken positive & boundary checks:** ADA and native token (`tUSDM`) creation, `CloseStream` burn, 50% partial claim, final claim with receipt burn, `Script` credential withdraw-0 authorization for both `Claim` and `Cancel` (Smart Wallets / Multisigs / DAOs), pre-start full refund cancel, 40% fair-split cancel, cancel after prior partial claim, post-end 100% beneficiary cancel, and enterprise-address beneficiary cancel.
- **5 MeshJS unit tests ([`off-chain/src/contract.test.ts`](off-chain/src/contract.test.ts)):** ceiling fee parity, linear vesting boundary parity, deterministic `streamId` hashing, Plutus CBOR datum round-trip for both Base and Enterprise addresses, and blueprint script derivation.
- **2 Yaci DevKit end-to-end integration tests ([`off-chain/src/contract.integration.test.ts`](off-chain/src/contract.integration.test.ts)):** live node execution of (1) `createStream` + 1% treasury fee + partial `claimStream` + final `claimStream`/burn, and (2) mid-stream `cancelStream` reconstructing the beneficiary's full Base Address directly from the inline datum with no off-chain override.

---

## 6. Operational Assumptions & Residual Considerations

1. **Min-UTxO floor on ADA streams:** Because a stream UTxO carries both the 32-byte receipt NFT and the inline `StreamDatum`, Cardano's `coinsPerUTxOByte` requires ~1.75 ADA minimum in the stream UTxO (and 1 ADA minimum in the treasury fee output for ADA streams). For native-asset streams (e.g., `USDM` / `tUSDM`), the off-chain SDK attaches a dedicated `2_000_000` lovelace min-UTxO deposit separate from the streamed token principal.
2. **Validity window anchoring:** Off-chain `Claim` and `Cancel` transactions anchor their validity intervals to the chain's latest consensus block timestamp (`blocks/latest`) rather than the client's local wall clock, preventing `OutsideValidityIntervalUTxO` rejections due to client clock skew.
3. **Integer rounding direction:** `contracts_library/vesting/linear.vested_quantity` uses integer floor division, ensuring the beneficiary can never claim fractional units ahead of time. `utils.calculate_fee` uses integer ceiling division, ensuring dust streams always pay at least `1` base unit when `fee_bps > 0`.
4. **Unauthenticated UTxOs at script address:** Anyone on Cardano can send funds to any script address without invoking the minting policy. Such UTxOs lack a valid receipt NFT under `own_policy`; the off-chain indexer ignores them ([`queries.ts#L19-L32`](off-chain/src/queries.ts#L19-L32)) and `validate_spend` rejects spending them via `has_receipt` ([`spend.ak#L25-L26`](on-chain/lib/stream_payroll/spend.ak#L25-L26)).

---

## 7. Reproducing the Security Verification

```bash
# Run all 38 Aiken unit & exploit tests
just test-on-chain

# Run all 5 MeshJS unit tests
just test-off-chain

# Run the complete stack: blueprint build + 38 Aiken tests + 5 off-chain tests + 2 Yaci DevKit E2E tests
just test
```
