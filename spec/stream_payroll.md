# ChronoStream — Continuous On-Chain Payroll & Vesting Protocol

**ChronoStream** is a continuous payment streaming (payroll-with-vesting) protocol on Cardano. An employer deposits a contract budget once—in ADA or any native asset such as a USD stablecoin (`USDM` / `tUSDM`)—and funds unlock linearly second by second for the beneficiary. The beneficiary can withdraw accrued earnings at any time, and if the engagement ends early, the employer can cancel the stream with an atomic, fair split down to the second.

The protocol composes directly with [`contracts-library-aiken`](https://github.com/input-output-hk/contracts-library-aiken) (`vesting/linear` and `authorization`), adding on-chain stream validation, fair mid-stream cancellation, and protocol fee enforcement.

---

## 1. Business Model

- **Target customers:** Web3 startups, DAOs, Project Catalyst-funded teams, and remote employers paying contractors or grants in Cardano native assets (`USDM`, `ADA`, project tokens).
- **Value proposition:**
  - *For beneficiaries:* Mathematical guarantee that funds are locked on-chain and withdrawable continuously—no end-of-month payment risk.
  - *For employers:* No upfront lump-sum risk; if a collaboration stops, unvested funds are recovered immediately while earned wages are paid fairly.
- **Revenue model:** A configurable protocol fee (default **1%**, `fee_bps = 100`) enforced on-chain at stream creation and routed directly to the protocol treasury.

---

## 2. Actors

All roles are represented as Cardano `Credential` values and authorized via `contracts_library/authorization.is_authorized`. Both verification-key wallets and script credentials (multisigs, Smart Wallets, DAOs via withdraw-0) are supported natively.

| Actor | Role | Capabilities |
|---|---|---|
| **Employer** | `employer: Credential` | Funds a stream (paying the principal + protocol fee) and may execute `Cancel` at any time. |
| **Beneficiary** | `beneficiary_address: Address` | May execute `Claim` at any time (authorized via `payment_credential`) to withdraw accrued funds (partially or in full), and receives `Cancel` payouts at this full address (preserving any stake credential). |
| **Protocol Treasury** | `treasury: Credential` (validator parameter) | Receives the on-chain protocol fee (`fee_bps`) whenever a new stream is created. |

---

## 3. Assets

1. **Streamed Asset (`asset_policy`, `asset_name`):**
   - ADA (`policy_id = #""`, `asset_name = #""`) or any Cardano native token (e.g., `tUSDM` on `preprod`, `USDM` on `mainnet`).
2. **Stream Receipt NFT (`own_policy`, `stream_id`):**
   - A unique state-thread NFT minted (`+1`) by the multi-purpose validator when a stream is created and burned (`-1`) when the stream is fully claimed or cancelled.
   - Its `AssetName` (`stream_id`) is derived deterministically as `blake2b_256(cbor.serialise(seed_utxo))`, guaranteeing global uniqueness via one-shot consumption of `seed_utxo`.
   - Every valid ChronoStream UTxO carries its matching receipt NFT; the off-chain SDK and frontend only recognize UTxOs authenticated by this policy.

---

## 4. On-Chain Validator (`stream_payroll.ak`)

Implemented as a single **multi-purpose Aiken validator** (`mint` + `spend`) so the policy ID and script hash are identical.

### 4.1 Parameters

```aiken
pub type StreamParams {
  /// Payment credential of the protocol treasury receiving creation fees.
  treasury: Credential,
  /// Protocol fee in basis points (e.g., 100 = 1%, denominator = 10_000).
  fee_bps: Int,
}
```

### 4.2 Immutable Datum

The datum is stored **inline** (CIP-32) and never mutates during the lifetime of a stream. Remaining principal is derived directly from the UTxO's current asset balance, matching the immutable-datum pattern of `contracts_library/vesting/linear`.

```aiken
pub type StreamDatum {
  /// Unique receipt NFT asset name (blake2b_256 of the seed OutputReference).
  stream_id: AssetName,
  /// Party that funded the stream and may cancel it.
  employer: Credential,
  /// Full Cardano address of the party that accrues funds, may `Claim`, and receives `Cancel` payouts.
  beneficiary_address: Address,
  /// Policy ID of the streamed asset (#"" for ADA).
  asset_policy: PolicyId,
  /// Asset name of the streamed asset (#"" for ADA).
  asset_name: AssetName,
  /// Original total principal locked over [start_time, end_time].
  total_amount: Int,
  /// Vesting start timestamp (POSIX milliseconds).
  start_time: Int,
  /// Vesting end timestamp (POSIX milliseconds).
  end_time: Int,
}
```

### 4.3 Redeemers

```aiken
pub type StreamMintRedeemer {
  /// Mint +1 receipt NFT, validate initial datum, lock principal, and enforce fee.
  CreateStream { seed_utxo: OutputReference }
  /// Burn receipt NFT(s) when closing or cancelling a stream.
  CloseStream
}

pub type StreamSpendRedeemer {
  /// Beneficiary withdraws up to the currently vested amount.
  Claim
  /// Employer terminates the stream with an atomic fair split.
  Cancel
}
```

### 4.4 Linear Vesting Formula

Uses `contracts_library/vesting/linear.vested_quantity(total_amount, start_time, end_time, now)`:

- If `now <= start_time` → `0`
- If `now >= end_time` → `total_amount`
- Otherwise → `total_amount * (now - start_time) / (end_time - start_time)`

### 4.5 Validation Rules

#### `mint` — `CreateStream { seed_utxo }`
1. **One-shot uniqueness:** `seed_utxo` must be present in `tx.inputs`.
2. **Receipt mint:** `stream_id = blake2b_256(cbor.serialise(seed_utxo))`. The transaction must mint **only** `(own_policy, stream_id, +1)` under `own_policy`.
3. **Stream output:** Exactly one output to `own_script` carrying `(own_policy, stream_id, 1)`, no `reference_script`, and an inline `StreamDatum` where:
   - `datum.stream_id == stream_id`
   - `datum.asset_policy != own_policy` (receipt NFT cannot be used as the streamed asset)
   - `datum.total_amount > 0`
   - `datum.start_time < datum.end_time`
   - The output contains at least `datum.total_amount` of `(datum.asset_policy, datum.asset_name)`.
4. **On-chain protocol fee:** Let `fee = ceil(datum.total_amount * params.fee_bps / 10_000)` when `fee_bps > 0` (ceiling division prevents dust-split fee evasion). If `fee > 0`, the total quantity of `(datum.asset_policy, datum.asset_name)` paid to outputs with `address.payment_credential == params.treasury` must be `>= fee`.

#### `mint` — `CloseStream`
1. **Burn only:** Every minted entry under `own_policy` must have a strictly negative quantity (`< 0`).

#### `spend` — `Claim`
1. **Authorization:** `is_authorized(datum.beneficiary_address.payment_credential, tx.extra_signatories, tx.withdrawals)` must be `True`.
2. **Receipt authenticity:** The spent UTxO must contain `(own_policy, datum.stream_id, 1)`.
3. **Safe timestamp:** `tx.validity_range.lower_bound.bound_type` must be `Finite(now)`. Using the lower bound guarantees `now <= ledger_time`, so the beneficiary can never advance the clock to over-claim.
4. **Remainder calculation:**
   - `vested = vested_quantity(datum.total_amount, datum.start_time, datum.end_time, now)`
   - `required_remainder = datum.total_amount - vested`
5. **Continuation vs. full close:**
   - If `required_remainder > 0`:
     - There must be exactly one continuing output at the exact same address (`own_input.address`) with the **exact same inline datum** (`own_input.datum`), no `reference_script`, carrying `(own_policy, datum.stream_id, 1)`, and holding at least `required_remainder` of `(datum.asset_policy, datum.asset_name)`.
   - If `required_remainder == 0`:
     - The stream completes and closes: `(own_policy, datum.stream_id, -1)` must be burned in `tx.mint`.

#### `spend` — `Cancel`
1. **Authorization:** `is_authorized(datum.employer, tx.extra_signatories, tx.withdrawals)` must be `True`.
2. **Receipt authenticity:** The spent UTxO must contain `(own_policy, datum.stream_id, 1)`.
3. **Single-stream cancellation (anti-double-satisfaction):** Exactly one input from `own_script` is spent in the transaction, eliminating cross-stream payout double-counting.
4. **Safe timestamp:** `tx.validity_range.upper_bound.bound_type` must be `Finite(now)`. Using the upper bound guarantees `ledger_time <= now`, so the employer can never backdate the clock to underpay the beneficiary.
5. **Fair split:**
   - `vested = vested_quantity(datum.total_amount, datum.start_time, datum.end_time, now)`
   - `unvested = datum.total_amount - vested`
   - `current_balance = quantity_of(own_input.value, datum.asset_policy, datum.asset_name)`
   - `owed_to_beneficiary = max(0, current_balance - unvested)`
   - If `owed_to_beneficiary > 0`, the total quantity of `(datum.asset_policy, datum.asset_name)` paid to outputs with `address == datum.beneficiary_address` must be `>= owed_to_beneficiary` (enforcing exact address equality so the beneficiary's stake credential cannot be stripped or hijacked).
6. **Close & burn:** `(own_policy, datum.stream_id, -1)` must be burned in `tx.mint`.

---

## 5. Off-Chain Transactions (MeshJS)

| Operation | Inputs | Outputs | Mint | Validity Range |
|---|---|---|---|---|
| `createStream` | Employer UTxOs (including `seed_utxo`) | 1) Stream UTxO at script with `total_amount` + receipt NFT + inline `StreamDatum`<br>2) Fee UTxO to `treasury` with `1%` fee | `+1` receipt NFT | Optional |
| `claimStream` | Stream UTxO (`Claim`) + Beneficiary fee UTxO | 1) Beneficiary payout<br>2) If `now < end_time`: continuing stream UTxO with unchanged datum, receipt NFT, and `required_remainder` | `0` (partial) or `-1` (final) | `[now - 1m, now + 5m]` |
| `cancelStream` | Stream UTxO (`Cancel`) + Employer fee UTxO | 1) If `owed > 0`: Beneficiary UTxO with `owed_to_beneficiary`<br>2) Remainder to Employer | `-1` receipt NFT | `[now - 1m, now + 5m]` |

---

## 6. Security Invariants

1. **No over-claiming:** A beneficiary can never withdraw more than `vested_quantity(..., lower_bound)`.
2. **No underpayment on cancellation:** An employer can never pay less than `current_balance - (total_amount - vested_quantity(..., upper_bound))` when cancelling.
3. **Immutable schedule:** Neither party can alter `start_time`, `end_time`, `total_amount`, `employer`, or `beneficiary_address` after creation.
4. **No fee bypass:** No authenticated stream (with receipt NFT) can be created without paying `fee_bps` to `treasury` and satisfying `start_time < end_time` and `total_amount > 0`.
5. **No double-satisfaction:** Each `Cancel` spends at most one stream UTxO, ensuring the beneficiary payout cannot satisfy two cancellations simultaneously.
6. **Strict role separation:** Only `beneficiary_address.payment_credential` may `Claim`; only `employer` may `Cancel`.
7. **Full-address payout integrity:** `Cancel` enforces payout to the exact `datum.beneficiary_address` (both payment and stake credentials), ensuring funds credit the beneficiary's main wallet account and remain staked.

---

## 7. Frontend Scope (`frontend/`)

Runs against `preprod` with a single command (`just frontend`) using a CIP-30 browser wallet (Eternl / Lace) and a `.env.example` accepting a `preprod` provider key (e.g., Demeter).

1. **Connect & Dashboard:** Connect CIP-30 wallet on `preprod`; automatically indexes authenticated ChronoStream UTxOs into two tabs: **"Outgoing Streams" (Employer)** and **"Incoming Streams" (Beneficiary)**. Includes a `tUSDM` test-token faucet button on `preprod` for instant demoing.
2. **Employer View:** Create stream form (beneficiary address, asset `tADA` or `tUSDM`, total amount, start time, duration supporting minutes for live demos) with transparent breakdown (`Principal + 1% Protocol Fee = Total`), active stream table with live progress bar, and one-click **"Cancel Stream"**.
3. **Beneficiary View:** Incoming stream cards with live real-time accrued balance counter (`accrued / total`) and one-click **"Claim Available"**.

---

## 8. Test Suite

### On-Chain Unit Tests (`on-chain/`, `aiken check`)
1. `create_stream_succeeds`: Valid creation with 1% fee to treasury and valid inline datum.
2. `create_stream_fails_without_fee`: Missing or underpaid treasury fee is rejected.
3. `create_stream_fails_invalid_dates`: `start_time >= end_time` or `total_amount <= 0` is rejected.
4. `claim_partial_and_final_succeeds`: 50% partial claim keeps remainder + immutable datum; 100% claim burns receipt NFT.
5. `claim_fails_over_withdraw`: Claiming 600 at 50% of 1000 is rejected.
6. `claim_fails_wrong_signer`: Employer or third party attempting `Claim` is rejected.
7. `claim_fails_unbounded_lower_time`: NegativeInfinity lower bound is rejected.
8. `cancel_fair_split_succeeds`: At 40% elapsed, beneficiary receives 400 and employer recovers 600, burning receipt NFT.
9. `cancel_after_partial_claim_succeeds`: Beneficiary already claimed 300; employer cancels at 50% → beneficiary receives remaining 200, employer recovers 500.
10. `cancel_fails_stealing_accrued`: Employer attempts `Cancel` at 40% without paying beneficiary → rejected.
11. `cancel_fails_unbounded_upper_time`: PositiveInfinity upper bound is rejected.
12. `cancel_fails_wrong_signer`: Beneficiary or third party attempting `Cancel` is rejected.

### End-to-End Integration Tests (`off-chain/` + `devnet/`, `just test`)
1. Full round-trip on local Yaci DevKit: create stream (verifying 1% fee lands in treasury) → partial claim → final claim.
2. Mid-stream fair cancellation on local Yaci DevKit: create stream → cancel mid-way → verify exact beneficiary payout and employer refund.
