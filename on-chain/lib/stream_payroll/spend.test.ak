//// Rigorous unit, border & exploit tests for `stream_payroll/spend` (`Claim` and `Cancel`).

use aiken/interval
use cardano/address.{Address, Inline, Script, VerificationKey}
use cardano/assets
use cardano/transaction.{InlineDatum, Input, Output, Transaction}
use stream_payroll/spend
use stream_payroll/test_helpers as h
use stream_payroll/types.{Cancel, Claim, StreamDatum}
use stream_payroll/utils

// ---------------------------------------------------------------------------
// Claim — happy paths & exact boundaries
// ---------------------------------------------------------------------------

test claim_partial_at_50_percent_succeeds() {
  let datum = h.usdm_datum(1_000, 1_000, 2_000)
  let input =
    Input {
      output_reference: h.stream_utxo_ref,
      output: h.stream_output(datum, 1_000),
    }
  let tx =
    Transaction {
      ..h.base_tx(interval.between(1_500, 1_600)),
      inputs: [input],
      outputs: [
        h.stream_output(datum, 500),
        h.payment_output(
          VerificationKey(h.beneficiary_pkh),
          h.usdm_policy,
          h.usdm_name,
          500,
        ),
      ],
      extra_signatories: [h.beneficiary_pkh],
    }

  spend.validate_spend(datum, Claim, h.stream_utxo_ref, tx)
}

test claim_final_at_end_time_burns_receipt_and_succeeds() {
  let datum = h.usdm_datum(1_000, 1_000, 2_000)
  let input =
    Input {
      output_reference: h.stream_utxo_ref,
      output: h.stream_output(datum, 500),
    }
  let tx =
    Transaction {
      ..h.base_tx(interval.between(2_000, 2_100)),
      inputs: [input],
      outputs: [
        h.payment_output(
          VerificationKey(h.beneficiary_pkh),
          h.usdm_policy,
          h.usdm_name,
          500,
        ),
      ],
      mint: assets.from_asset(h.own_policy, datum.stream_id, -1),
      extra_signatories: [h.beneficiary_pkh],
    }

  spend.validate_spend(datum, Claim, h.stream_utxo_ref, tx)
}

test claim_with_script_credential_withdraw_zero_succeeds() {
  let smart_cred = Script(h.smart_wallet_hash)
  let datum =
    StreamDatum {
      ..h.usdm_datum(1_000, 1_000, 2_000),
      beneficiary_address: h.cred_address(smart_cred),
    }
  let input =
    Input {
      output_reference: h.stream_utxo_ref,
      output: h.stream_output(datum, 1_000),
    }
  let tx =
    Transaction {
      ..h.base_tx(interval.between(1_500, 1_600)),
      inputs: [input],
      outputs: [
        h.stream_output(datum, 500),
        h.payment_output(smart_cred, h.usdm_policy, h.usdm_name, 500),
      ],
      withdrawals: [Pair(smart_cred, 0)],
    }

  spend.validate_spend(datum, Claim, h.stream_utxo_ref, tx)
}

// ---------------------------------------------------------------------------
// Claim — border & exploit rejections
// ---------------------------------------------------------------------------

test claim_fails_over_withdraw_by_1_at_50_percent() {
  let datum = h.usdm_datum(1_000, 1_000, 2_000)
  let input =
    Input {
      output_reference: h.stream_utxo_ref,
      output: h.stream_output(datum, 1_000),
    }
  // At 50%, required remainder is 500; attacker leaves 499 (stealing 1 unit).
  let tx =
    Transaction {
      ..h.base_tx(interval.between(1_500, 1_600)),
      inputs: [input],
      outputs: [
        h.stream_output(datum, 499),
        h.payment_output(
          VerificationKey(h.beneficiary_pkh),
          h.usdm_policy,
          h.usdm_name,
          501,
        ),
      ],
      extra_signatories: [h.beneficiary_pkh],
    }

  !spend.validate_spend(datum, Claim, h.stream_utxo_ref, tx)
}

test claim_fails_withdrawing_1_before_start_time() {
  let datum = h.usdm_datum(1_000, 1_000, 2_000)
  let input =
    Input {
      output_reference: h.stream_utxo_ref,
      output: h.stream_output(datum, 1_000),
    }
  let tx =
    Transaction {
      ..h.base_tx(interval.between(999, 1_050)),
      inputs: [input],
      outputs: [h.stream_output(datum, 999)],
      extra_signatories: [h.beneficiary_pkh],
    }

  !spend.validate_spend(datum, Claim, h.stream_utxo_ref, tx)
}

test claim_fails_when_final_claim_omits_receipt_burn() {
  let datum = h.usdm_datum(1_000, 1_000, 2_000)
  let input =
    Input {
      output_reference: h.stream_utxo_ref,
      output: h.stream_output(datum, 500),
    }
  let tx =
    Transaction {
      ..h.base_tx(interval.between(2_000, 2_100)),
      inputs: [input],
      outputs: [
        h.payment_output(
          VerificationKey(h.beneficiary_pkh),
          h.usdm_policy,
          h.usdm_name,
          500,
        ),
      ],
      extra_signatories: [h.beneficiary_pkh],
    }

  !spend.validate_spend(datum, Claim, h.stream_utxo_ref, tx)
}

test claim_fails_when_employer_tries_to_claim() {
  let datum = h.usdm_datum(1_000, 1_000, 2_000)
  let input =
    Input {
      output_reference: h.stream_utxo_ref,
      output: h.stream_output(datum, 1_000),
    }
  let tx =
    Transaction {
      ..h.base_tx(interval.between(1_500, 1_600)),
      inputs: [input],
      outputs: [h.stream_output(datum, 500)],
      extra_signatories: [h.employer_pkh],
    }

  !spend.validate_spend(datum, Claim, h.stream_utxo_ref, tx)
}

test claim_fails_on_datum_tampering() fail {
  let datum = h.usdm_datum(1_000, 1_000, 2_000)
  let tampered = StreamDatum { ..datum, end_time: 1_500 }
  let input =
    Input {
      output_reference: h.stream_utxo_ref,
      output: h.stream_output(datum, 1_000),
    }
  let tampered_output =
    Output { ..h.stream_output(datum, 500), datum: InlineDatum(tampered) }
  let tx =
    Transaction {
      ..h.base_tx(interval.between(1_500, 1_600)),
      inputs: [input],
      outputs: [tampered_output],
      extra_signatories: [h.beneficiary_pkh],
    }

  spend.validate_spend(datum, Claim, h.stream_utxo_ref, tx)
}

test claim_fails_on_stake_credential_hijack() fail {
  let datum = h.usdm_datum(1_000, 1_000, 2_000)
  let input =
    Input {
      output_reference: h.stream_utxo_ref,
      output: h.stream_output(datum, 1_000),
    }
  let hijacked_addr =
    Address {
      payment_credential: Script(h.own_policy),
      stake_credential: Some(Inline(VerificationKey(h.stake_key_b))),
    }
  let hijacked_output =
    Output { ..h.stream_output(datum, 500), address: hijacked_addr }
  let tx =
    Transaction {
      ..h.base_tx(interval.between(1_500, 1_600)),
      inputs: [input],
      outputs: [hijacked_output],
      extra_signatories: [h.beneficiary_pkh],
    }

  spend.validate_spend(datum, Claim, h.stream_utxo_ref, tx)
}

test claim_fails_on_receipt_nft_theft() fail {
  let datum = h.usdm_datum(1_000, 1_000, 2_000)
  let input =
    Input {
      output_reference: h.stream_utxo_ref,
      output: h.stream_output(datum, 1_000),
    }
  // Continuing output has 500 tUSDM, but receipt NFT is stolen to beneficiary.
  let cont_without_receipt =
    Output {
      ..h.stream_output(datum, 500),
      value: assets.from_lovelace(2_000_000)
        |> assets.merge(assets.from_asset(h.usdm_policy, h.usdm_name, 500)),
    }
  let tx =
    Transaction {
      ..h.base_tx(interval.between(1_500, 1_600)),
      inputs: [input],
      outputs: [cont_without_receipt],
      extra_signatories: [h.beneficiary_pkh],
    }

  spend.validate_spend(datum, Claim, h.stream_utxo_ref, tx)
}

test claim_fails_with_unbounded_lower_time() fail {
  let datum = h.usdm_datum(1_000, 1_000, 2_000)
  let input =
    Input {
      output_reference: h.stream_utxo_ref,
      output: h.stream_output(datum, 1_000),
    }
  let tx =
    Transaction {
      ..h.base_tx(interval.entirely_before(1_500)),
      inputs: [input],
      outputs: [h.stream_output(datum, 500)],
      extra_signatories: [h.beneficiary_pkh],
    }

  spend.validate_spend(datum, Claim, h.stream_utxo_ref, tx)
}

// ---------------------------------------------------------------------------
// Cancel — happy paths & exact boundaries
// ---------------------------------------------------------------------------

test cancel_before_start_time_refunds_full_principal() {
  let datum = h.usdm_datum(1_000, 1_000, 2_000)
  let input =
    Input {
      output_reference: h.stream_utxo_ref,
      output: h.stream_output(datum, 1_000),
    }
  // upper_bound = 999 <= start_time (1000) => owed = 0, employer recovers 1000.
  let tx =
    Transaction {
      ..h.base_tx(interval.between(900, 999)),
      inputs: [input],
      outputs: [
        h.payment_output(
          VerificationKey(h.employer_pkh),
          h.usdm_policy,
          h.usdm_name,
          1_000,
        ),
      ],
      mint: assets.from_asset(h.own_policy, datum.stream_id, -1),
      extra_signatories: [h.employer_pkh],
    }

  spend.validate_spend(datum, Cancel, h.stream_utxo_ref, tx)
}

test cancel_at_40_percent_fair_split_succeeds() {
  let datum = h.usdm_datum(1_000, 1_000, 2_000)
  let input =
    Input {
      output_reference: h.stream_utxo_ref,
      output: h.stream_output(datum, 1_000),
    }
  // upper_bound = 1400 (40%) => beneficiary gets 400, employer recovers 600.
  let tx =
    Transaction {
      ..h.base_tx(interval.between(1_300, 1_400)),
      inputs: [input],
      outputs: [
        h.payment_output_to_address(
          h.beneficiary_address(),
          h.usdm_policy,
          h.usdm_name,
          400,
        ),
        h.payment_output(
          VerificationKey(h.employer_pkh),
          h.usdm_policy,
          h.usdm_name,
          600,
        ),
      ],
      mint: assets.from_asset(h.own_policy, datum.stream_id, -1),
      extra_signatories: [h.employer_pkh],
    }

  spend.validate_spend(datum, Cancel, h.stream_utxo_ref, tx)
}

test cancel_after_partial_claim_pays_only_remaining_accrued() {
  let datum = h.usdm_datum(1_000, 1_000, 2_000)
  // Beneficiary already claimed 300, so 700 remains in the UTxO.
  // Employer cancels at 50% (upper_bound = 1500): unvested = 500, owed = 700 - 500 = 200.
  let input =
    Input {
      output_reference: h.stream_utxo_ref,
      output: h.stream_output(datum, 700),
    }
  let tx =
    Transaction {
      ..h.base_tx(interval.between(1_450, 1_500)),
      inputs: [input],
      outputs: [
        h.payment_output_to_address(
          h.beneficiary_address(),
          h.usdm_policy,
          h.usdm_name,
          200,
        ),
        h.payment_output(
          VerificationKey(h.employer_pkh),
          h.usdm_policy,
          h.usdm_name,
          500,
        ),
      ],
      mint: assets.from_asset(h.own_policy, datum.stream_id, -1),
      extra_signatories: [h.employer_pkh],
    }

  spend.validate_spend(datum, Cancel, h.stream_utxo_ref, tx)
}

test cancel_after_end_time_must_pay_100_percent_to_beneficiary() {
  let datum = h.usdm_datum(1_000, 1_000, 2_000)
  let input =
    Input {
      output_reference: h.stream_utxo_ref,
      output: h.stream_output(datum, 600),
    }
  let tx_fair =
    Transaction {
      ..h.base_tx(interval.between(2_100, 2_200)),
      inputs: [input],
      outputs: [
        h.payment_output_to_address(
          h.beneficiary_address(),
          h.usdm_policy,
          h.usdm_name,
          600,
        ),
      ],
      mint: assets.from_asset(h.own_policy, datum.stream_id, -1),
      extra_signatories: [h.employer_pkh],
    }
  let tx_steal_1 =
    Transaction {
      ..tx_fair,
      outputs: [
        h.payment_output_to_address(
          h.beneficiary_address(),
          h.usdm_policy,
          h.usdm_name,
          599,
        ),
      ],
    }

  spend.validate_spend(datum, Cancel, h.stream_utxo_ref, tx_fair) && !spend.validate_spend(
    datum,
    Cancel,
    h.stream_utxo_ref,
    tx_steal_1,
  )
}

test cancel_with_script_credential_withdraw_zero_succeeds() {
  let smart_cred = Script(h.smart_wallet_hash)
  let datum =
    StreamDatum { ..h.usdm_datum(1_000, 1_000, 2_000), employer: smart_cred }
  let input =
    Input {
      output_reference: h.stream_utxo_ref,
      output: h.stream_output(datum, 1_000),
    }
  let tx =
    Transaction {
      ..h.base_tx(interval.between(1_300, 1_400)),
      inputs: [input],
      outputs: [
        h.payment_output_to_address(
          h.beneficiary_address(),
          h.usdm_policy,
          h.usdm_name,
          400,
        ),
        h.payment_output(smart_cred, h.usdm_policy, h.usdm_name, 600),
      ],
      mint: assets.from_asset(h.own_policy, datum.stream_id, -1),
      withdrawals: [Pair(smart_cred, 0)],
    }

  spend.validate_spend(datum, Cancel, h.stream_utxo_ref, tx)
}

// ---------------------------------------------------------------------------
// Cancel — exploit rejections
// ---------------------------------------------------------------------------

test cancel_fails_when_underpaying_beneficiary_by_1() {
  let datum = h.usdm_datum(1_000, 1_000, 2_000)
  let input =
    Input {
      output_reference: h.stream_utxo_ref,
      output: h.stream_output(datum, 1_000),
    }
  // At 40%, owed is 400; employer pays 399.
  let tx =
    Transaction {
      ..h.base_tx(interval.between(1_300, 1_400)),
      inputs: [input],
      outputs: [
        h.payment_output_to_address(
          h.beneficiary_address(),
          h.usdm_policy,
          h.usdm_name,
          399,
        ),
        h.payment_output(
          VerificationKey(h.employer_pkh),
          h.usdm_policy,
          h.usdm_name,
          601,
        ),
      ],
      mint: assets.from_asset(h.own_policy, datum.stream_id, -1),
      extra_signatories: [h.employer_pkh],
    }

  !spend.validate_spend(datum, Cancel, h.stream_utxo_ref, tx)
}

test cancel_fails_on_double_satisfaction_two_script_inputs() {
  let datum_1 = h.usdm_datum(1_000, 1_000, 2_000)
  let datum_2 =
    StreamDatum { ..datum_1, stream_id: utils.derive_stream_id(h.seed_ref_2) }
  let input_1 =
    Input {
      output_reference: h.stream_utxo_ref,
      output: h.stream_output(datum_1, 1_000),
    }
  let input_2 =
    Input {
      output_reference: h.stream_utxo_ref_2,
      output: h.stream_output(datum_2, 1_000),
    }
  // Attacker tries to cancel both streams with only ONE 400 payout.
  let tx =
    Transaction {
      ..h.base_tx(interval.between(1_300, 1_400)),
      inputs: [input_1, input_2],
      outputs: [
        h.payment_output_to_address(
          h.beneficiary_address(),
          h.usdm_policy,
          h.usdm_name,
          400,
        ),
        h.payment_output(
          VerificationKey(h.employer_pkh),
          h.usdm_policy,
          h.usdm_name,
          1_600,
        ),
      ],
      mint: assets.from_asset(h.own_policy, datum_1.stream_id, -1)
        |> assets.merge(assets.from_asset(h.own_policy, datum_2.stream_id, -1)),
      extra_signatories: [h.employer_pkh],
    }

  !spend.validate_spend(datum_1, Cancel, h.stream_utxo_ref, tx)
}

test cancel_fails_with_unbounded_upper_time() fail {
  let datum = h.usdm_datum(1_000, 1_000, 2_000)
  let input =
    Input {
      output_reference: h.stream_utxo_ref,
      output: h.stream_output(datum, 1_000),
    }
  let tx =
    Transaction {
      ..h.base_tx(interval.entirely_after(1_300)),
      inputs: [input],
      outputs: [
        h.payment_output_to_address(
          h.beneficiary_address(),
          h.usdm_policy,
          h.usdm_name,
          400,
        ),
      ],
      mint: assets.from_asset(h.own_policy, datum.stream_id, -1),
      extra_signatories: [h.employer_pkh],
    }

  spend.validate_spend(datum, Cancel, h.stream_utxo_ref, tx)
}

test cancel_fails_when_beneficiary_tries_to_cancel() {
  let datum = h.usdm_datum(1_000, 1_000, 2_000)
  let input =
    Input {
      output_reference: h.stream_utxo_ref,
      output: h.stream_output(datum, 1_000),
    }
  let tx =
    Transaction {
      ..h.base_tx(interval.between(1_300, 1_400)),
      inputs: [input],
      outputs: [
        h.payment_output_to_address(
          h.beneficiary_address(),
          h.usdm_policy,
          h.usdm_name,
          400,
        ),
      ],
      mint: assets.from_asset(h.own_policy, datum.stream_id, -1),
      extra_signatories: [h.beneficiary_pkh],
    }

  !spend.validate_spend(datum, Cancel, h.stream_utxo_ref, tx)
}

test cancel_fails_without_receipt_burn() {
  let datum = h.usdm_datum(1_000, 1_000, 2_000)
  let input =
    Input {
      output_reference: h.stream_utxo_ref,
      output: h.stream_output(datum, 1_000),
    }
  let tx =
    Transaction {
      ..h.base_tx(interval.between(1_300, 1_400)),
      inputs: [input],
      outputs: [
        h.payment_output_to_address(
          h.beneficiary_address(),
          h.usdm_policy,
          h.usdm_name,
          400,
        ),
      ],
      extra_signatories: [h.employer_pkh],
    }

  !spend.validate_spend(datum, Cancel, h.stream_utxo_ref, tx)
}

test cancel_with_enterprise_beneficiary_address_succeeds() {
  let ent_addr = h.cred_address(VerificationKey(h.beneficiary_pkh))
  let datum =
    StreamDatum {
      ..h.usdm_datum(1_000, 1_000, 2_000),
      beneficiary_address: ent_addr,
    }
  let input =
    Input {
      output_reference: h.stream_utxo_ref,
      output: h.stream_output(datum, 1_000),
    }
  let tx =
    Transaction {
      ..h.base_tx(interval.between(1_300, 1_400)),
      inputs: [input],
      outputs: [
        h.payment_output_to_address(ent_addr, h.usdm_policy, h.usdm_name, 400),
        h.payment_output(
          VerificationKey(h.employer_pkh),
          h.usdm_policy,
          h.usdm_name,
          600,
        ),
      ],
      mint: assets.from_asset(h.own_policy, datum.stream_id, -1),
      extra_signatories: [h.employer_pkh],
    }

  spend.validate_spend(datum, Cancel, h.stream_utxo_ref, tx)
}

test cancel_fails_when_stripping_beneficiary_stake_credential() {
  // Datum stores a full Base Address (with stake_key_b), but employer pays the
  // enterprise address (stake_credential: None) instead — must be rejected.
  let datum = h.usdm_datum(1_000, 1_000, 2_000)
  let input =
    Input {
      output_reference: h.stream_utxo_ref,
      output: h.stream_output(datum, 1_000),
    }
  let tx =
    Transaction {
      ..h.base_tx(interval.between(1_300, 1_400)),
      inputs: [input],
      outputs: [
        h.payment_output(
          VerificationKey(h.beneficiary_pkh),
          h.usdm_policy,
          h.usdm_name,
          400,
        ),
        h.payment_output(
          VerificationKey(h.employer_pkh),
          h.usdm_policy,
          h.usdm_name,
          600,
        ),
      ],
      mint: assets.from_asset(h.own_policy, datum.stream_id, -1),
      extra_signatories: [h.employer_pkh],
    }

  !spend.validate_spend(datum, Cancel, h.stream_utxo_ref, tx)
}

test cancel_fails_on_beneficiary_stake_credential_hijack() {
  // Employer pays beneficiary's payment key paired with attacker's stake key — must be rejected.
  let datum = h.usdm_datum(1_000, 1_000, 2_000)
  let hijacked_addr =
    Address {
      payment_credential: VerificationKey(h.beneficiary_pkh),
      stake_credential: Some(Inline(VerificationKey(h.stake_key_a))),
    }
  let input =
    Input {
      output_reference: h.stream_utxo_ref,
      output: h.stream_output(datum, 1_000),
    }
  let tx =
    Transaction {
      ..h.base_tx(interval.between(1_300, 1_400)),
      inputs: [input],
      outputs: [
        h.payment_output_to_address(
          hijacked_addr,
          h.usdm_policy,
          h.usdm_name,
          400,
        ),
        h.payment_output(
          VerificationKey(h.employer_pkh),
          h.usdm_policy,
          h.usdm_name,
          600,
        ),
      ],
      mint: assets.from_asset(h.own_policy, datum.stream_id, -1),
      extra_signatories: [h.employer_pkh],
    }

  !spend.validate_spend(datum, Cancel, h.stream_utxo_ref, tx)
}
