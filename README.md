# ChronoStream

Continuous on-chain payroll and linear vesting protocol on Cardano — built for the **Cardano DevX Hackathon 2026** with [`cardano-init`](https://github.com/input-output-hk/cardano-init) and [`ContractsLibrary`](https://github.com/input-output-hk/contracts-library).

An employer deposits a contract budget once (in `ADA` or any Cardano native asset such as `USDM` / `tUSDM`), and funds unlock linearly every second for the beneficiary. Contributors can withdraw accrued wages at any time (`Claim`), and if an engagement ends early, the employer can terminate the stream with an atomic, fair split down to the second (`Cancel`). A configurable protocol fee (default **1%**, `100 bps`) is enforced on-chain at stream creation and routed directly to the protocol treasury.

See [`spec/stream_payroll.md`](spec/stream_payroll.md) for the complete protocol specification and [`SECURITY.md`](SECURITY.md) for the threat model and audit-level attack rejection matrix.

---

## Team — Las Fuerzas del Cielo

- **Lautaro Emalhao**
- **Martín Gomez**

---

## Preprod Deployment

The multi-purpose `stream_payroll` Plutus V3 validator (`mint` + `spend`) is live and verified on **Cardano Preprod** with `fee_bps = 100` (1%):

| Artifact | Value | Explorer |
|---|---|---|
| **Network** | `preprod` (Plutus V3) | — |
| **Policy ID / Script Hash** | `791abfe61b326bfe6dcc344387823a9ae85a266ea21e3072c1f9597d` | [View Policy](https://preprod.cardanoscan.io/tokenPolicy/791abfe61b326bfe6dcc344387823a9ae85a266ea21e3072c1f9597d) |
| **Script Address** | `addr_test1wpu340lxrvexhlndes6y8puz82dwsk3xd63puvrjc8u4jlgv9hc6e` | [View Contract](https://preprod.cardanoscan.io/address/addr_test1wpu340lxrvexhlndes6y8puz82dwsk3xd63puvrjc8u4jlgv9hc6e) |
| **Treasury Address (1% fee)** | `addr_test1qpnaux5ypnpl6pnsat6gvday2kad78wyjjzp6czja0fz8jtazxf0y43cnk4f69ce83gwk9f7srqm8pp36uhgndum7d8sjzrtzt` | [View Treasury](https://preprod.cardanoscan.io/address/addr_test1qpnaux5ypnpl6pnsat6gvday2kad78wyjjzp6czja0fz8jtazxf0y43cnk4f69ce83gwk9f7srqm8pp36uhgndum7d8sjzrtzt) |

### Verified Preprod Transactions

- **Create Stream (principal lock + receipt NFT mint + 1% treasury fee):** [`962a2d5d...837c51e`](https://preprod.cardanoscan.io/transaction/962a2d5d6cc86e52b933baffce11b07181af0ebd996d905c5fa8ff1dd837c51e)
- **Partial Claim (linear vested withdrawal + immutable continuation):** [`5cea1248...60167c`](https://preprod.cardanoscan.io/transaction/5cea1248d0321712cd6f4be0f2e3e8694208fb4328ebcff36980be984760167c)
- **Fair Split Cancel (atomic accrued payout to beneficiary + unvested refund + receipt NFT burn):** [`dc4caaad...9bae5d7`](https://preprod.cardanoscan.io/transaction/dc4caaad3ba35cdab71ad6787adf38f6eedf7827def85ab26fe9d2e449bae5d7)

---

## Architecture & `ContractsLibrary` Composition

```text
hackaton-cardano-emalhao-gomez-2026/
├── Justfile                    # Top-level orchestration (build / test / frontend / clean)
├── .env / .env.example         # Shared connection seam & preprod provider template
├── spec/                       # Protocol specification (stream_payroll.md)
├── SECURITY.md                 # Threat model & 27 verified on-chain attack rejections
├── on-chain/                   # Aiken Plutus V3 validator composing contracts-library-aiken
│   ├── validators/stream_payroll.ak
│   └── lib/stream_payroll/     # types, utils, mint, spend, and 38 unit/exploit tests
├── blueprint/                  # CIP-57 Plutus blueprint (plutus.json)
├── off-chain/                  # Browser-safe MeshJS v2 TypeScript SDK + E2E tests
├── devnet/                     # Local Yaci DevKit for self-contained E2E integration tests
└── frontend/                   # React + Vite + Tailwind CIP-30 dApp targeting preprod
```

- **On-chain composition:** Directly imports [`input-output-hk/contracts-library-aiken`](https://github.com/input-output-hk/contracts-library-aiken) (`v0.2.0`):
  - `contracts_library/vesting/linear.vested_quantity` for audited linear vesting math with an immutable inline datum.
  - `contracts_library/authorization.is_authorized` for pluggable `Credential` authorization (supports personal wallets, multisigs, Smart Wallets, and DAOs via withdraw-0).
- **Security highlights:**
  - Symmetric ledger clock bounds (`Finite` `lower_bound` on `Claim`, `Finite` `upper_bound` on `Cancel`).
  - One-shot receipt NFT (`blake2b_256(cbor.serialise(seed_utxo))`) enforcing valid initial schedule, principal lock, and ceiling-rounded on-chain protocol fee (prevents dust-split fee evasion).
  - Single-script-input enforcement on `Cancel` (eliminates cross-stream double-satisfaction).
  - Full `beneficiary_address` stored on-chain so cancelled payouts settle directly to the beneficiary's base address (including stake credential).

---

## Quick Start

### Prerequisites

- [`just`](https://just.systems), [`aiken`](https://aiken-lang.org) (`v1.1.24`), Node.js (`v22+`), and [`@bloxbean/yaci-devkit`](https://devkit.yaci.xyz) (for local devnet integration tests).

### Build & Test (On-Chain + Off-Chain + Devnet E2E)

```bash
just build    # Compiles Aiken blueprint, MeshJS SDK, and Vite frontend
just test     # Runs 38 Aiken tests + 5 MeshJS unit tests + 2 Yaci DevKit E2E tests
just clean    # Removes all build artifacts
```

### Run Frontend Against Preprod

1. Copy `.env.example` to `.env.local` (gitignored) and add your **Cardano Preprod** provider key (e.g., a free Demeter Blockfrost port at [demeter.run](https://demeter.run)):

   ```bash
   cp .env.example .env.local
   # Edit .env.local and set DEMETER_API_KEY=<your_preprod_key>
   ```

2. Start the frontend with one command:

   ```bash
   just frontend
   ```

3. Open **`http://localhost:5173`** and connect any CIP-30 wallet switched to **Preprod** (Lace, Eternl, Vespr, or Cardano Dev Wallet).

---

## Test Coverage

- **On-chain (`on-chain/lib/stream_payroll/*.test.ak`, `just test-on-chain`):** 38 tests (11 positive/boundary + 27 concrete attack rejections — see [`SECURITY.md`](SECURITY.md)) covering ADA and native token (`tUSDM`) creation, ceiling fee rounding (dust attack), fee underpayment, invalid schedules, double minting, reference script injection, over-withdrawal by 1 unit, datum tampering, stake credential hijacking/stripping, receipt NFT theft, infinite clock bounds, partial/final claims, fair-split cancellations, double-satisfaction rejection, and Smart Wallet (`Script` credential withdraw-0) authorization.
- **Off-chain unit (`off-chain/src/contract.test.ts`, `just test-off-chain`):** 5 tests covering fee ceiling math, linear vesting boundaries, deterministic `streamId` derivation, Plutus CBOR datum round-trip, and blueprint script derivation.
- **Devnet E2E (`off-chain/src/contract.integration.test.ts`, `just test-integration`):** 2 full end-to-end tests on an ephemeral local Yaci DevKit node verifying (1) stream creation + 1% treasury fee + partial claim + final claim/burn, and (2) mid-stream fair cancellation split.
