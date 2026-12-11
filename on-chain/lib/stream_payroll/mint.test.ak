//// Rigorous unit & attack tests for `stream_payroll/mint`.

use aiken/interval
use cardano/address.{VerificationKey}
use cardano/assets
use cardano/transaction.{Output, Transaction}
use stream_payroll/mint
use stream_payroll/test_helpers as h
use stream_payroll/types.{CloseStream, CreateStream, StreamDatum}
use stream_payroll/utils

// ---------------------------------------------------------------------------
// Happy paths
// ---------------------------------------------------------------------------

test create_stream_usdm_succeeds() {
  let datum = h.usdm_datum(1_000, 1_000, 2_000)
  let fee = utils.calculate_fee(1_000, 100)
  let tx =
    Transaction {
      ..h.base_tx(interval.everything),
      inputs: [h.seed_input(h.seed_ref_1)],
      outputs: [
        h.stream_output(datum, 1_000),
        h.payment_output(
          VerificationKey(h.treasury_pkh),
          h.usdm_policy,
          h.usdm_name,
          fee,
        ),
      ],
      mint: assets.from_asset(h.own_policy, datum.stream_id, 1),
    }

  mint.validate_mint(
    h.default_params(),
    CreateStream { seed_utxo: h.seed_ref_1 },
    h.own_policy,
    tx,
  )
}

test create_stream_ada_succeeds() {
  let datum = h.ada_datum(10_000_000, 1_000, 2_000)
  let fee = utils.calculate_fee(10_000_000, 100)
  let tx =
    Transaction {
      ..h.base_tx(interval.everything),
      inputs: [h.seed_input(h.seed_ref_1)],
      outputs: [
        h.stream_output(datum, 10_000_000),
        h.payment_output(
          VerificationKey(h.treasury_pkh),
          assets.ada_policy_id,
          assets.ada_asset_name,
          fee,
        ),
      ],
      mint: assets.from_asset(h.own_policy, datum.stream_id, 1),
    }

  mint.validate_mint(
    h.default_params(),
    CreateStream { seed_utxo: h.seed_ref_1 },
    h.own_policy,
    tx,
  )
}

test close_stream_burn_succeeds() {
  let stream_id = utils.derive_stream_id(h.seed_ref_1)
  let tx =
    Transaction {
      ..h.base_tx(interval.everything),
      mint: assets.from_asset(h.own_policy, stream_id, -1),
    }

  mint.validate_mint(h.default_params(), CloseStream, h.own_policy, tx)
}

// ---------------------------------------------------------------------------
// Fee rounding (dust split) & fee bypass attacks
// ---------------------------------------------------------------------------

test create_stream_dust_amount_requires_ceiling_fee_of_1() {
  // 50 * 100 / 10_000 would floor to 0, but ceiling division requires 1.
  let datum = h.usdm_datum(50, 1_000, 2_000)
  let tx_zero_fee =
    Transaction {
      ..h.base_tx(interval.everything),
      inputs: [h.seed_input(h.seed_ref_1)],
      outputs: [h.stream_output(datum, 50)],
      mint: assets.from_asset(h.own_policy, datum.stream_id, 1),
    }
  let tx_one_fee =
    Transaction {
      ..tx_zero_fee,
      outputs: [
        h.stream_output(datum, 50),
        h.payment_output(
          VerificationKey(h.treasury_pkh),
          h.usdm_policy,
          h.usdm_name,
          1,
        ),
      ],
    }

  !mint.validate_mint(
    h.default_params(),
    CreateStream { seed_utxo: h.seed_ref_1 },
    h.own_policy,
    tx_zero_fee,
  ) && mint.validate_mint(
    h.default_params(),
    CreateStream { seed_utxo: h.seed_ref_1 },
    h.own_policy,
    tx_one_fee,
  )
}

test create_stream_fails_when_fee_underpaid_by_1() {
  let datum = h.usdm_datum(1_000, 1_000, 2_000)
  // Expected fee is 10; attacker pays 9.
  let tx =
    Transaction {
      ..h.base_tx(interval.everything),
      inputs: [h.seed_input(h.seed_ref_1)],
      outputs: [
        h.stream_output(datum, 1_000),
        h.payment_output(
          VerificationKey(h.treasury_pkh),
          h.usdm_policy,
          h.usdm_name,
          9,
        ),
      ],
      mint: assets.from_asset(h.own_policy, datum.stream_id, 1),
    }

  !mint.validate_mint(
    h.default_params(),
    CreateStream { seed_utxo: h.seed_ref_1 },
    h.own_policy,
    tx,
  )
}

// ---------------------------------------------------------------------------
// Invalid datum & schedule border attacks
// ---------------------------------------------------------------------------

test create_stream_fails_when_start_equals_end() {
  let datum = h.usdm_datum(1_000, 2_000, 2_000)
  let tx =
    Transaction {
      ..h.base_tx(interval.everything),
      inputs: [h.seed_input(h.seed_ref_1)],
      outputs: [
        h.stream_output(datum, 1_000),
        h.payment_output(
          VerificationKey(h.treasury_pkh),
          h.usdm_policy,
          h.usdm_name,
          10,
        ),
      ],
      mint: assets.from_asset(h.own_policy, datum.stream_id, 1),
    }

  !mint.validate_mint(
    h.default_params(),
    CreateStream { seed_utxo: h.seed_ref_1 },
    h.own_policy,
    tx,
  )
}

test create_stream_fails_when_start_after_end() {
  let datum = h.usdm_datum(1_000, 3_000, 2_000)
  let tx =
    Transaction {
      ..h.base_tx(interval.everything),
      inputs: [h.seed_input(h.seed_ref_1)],
      outputs: [
        h.stream_output(datum, 1_000),
        h.payment_output(
          VerificationKey(h.treasury_pkh),
          h.usdm_policy,
          h.usdm_name,
          10,
        ),
      ],
      mint: assets.from_asset(h.own_policy, datum.stream_id, 1),
    }

  !mint.validate_mint(
    h.default_params(),
    CreateStream { seed_utxo: h.seed_ref_1 },
    h.own_policy,
    tx,
  )
}

test create_stream_fails_when_total_amount_zero() {
  let datum = h.usdm_datum(0, 1_000, 2_000)
  let tx =
    Transaction {
      ..h.base_tx(interval.everything),
      inputs: [h.seed_input(h.seed_ref_1)],
      outputs: [h.stream_output(datum, 0)],
      mint: assets.from_asset(h.own_policy, datum.stream_id, 1),
    }

  !mint.validate_mint(
    h.default_params(),
    CreateStream { seed_utxo: h.seed_ref_1 },
    h.own_policy,
    tx,
  )
}

test create_stream_fails_when_principal_underfunded_by_1() {
  let datum = h.usdm_datum(1_000, 1_000, 2_000)
  let tx =
    Transaction {
      ..h.base_tx(interval.everything),
      inputs: [h.seed_input(h.seed_ref_1)],
      outputs: [
        h.stream_output(datum, 999),
        h.payment_output(
          VerificationKey(h.treasury_pkh),
          h.usdm_policy,
          h.usdm_name,
          10,
        ),
      ],
      mint: assets.from_asset(h.own_policy, datum.stream_id, 1),
    }

  !mint.validate_mint(
    h.default_params(),
    CreateStream { seed_utxo: h.seed_ref_1 },
    h.own_policy,
    tx,
  )
}

test create_stream_fails_when_asset_policy_is_own_policy() {
  let datum =
    StreamDatum { ..h.usdm_datum(1, 1_000, 2_000), asset_policy: h.own_policy }
  let tx =
    Transaction {
      ..h.base_tx(interval.everything),
      inputs: [h.seed_input(h.seed_ref_1)],
      outputs: [
        h.stream_output(datum, 1),
        h.payment_output(
          VerificationKey(h.treasury_pkh),
          h.own_policy,
          h.usdm_name,
          1,
        ),
      ],
      mint: assets.from_asset(h.own_policy, datum.stream_id, 1),
    }

  !mint.validate_mint(
    h.default_params(),
    CreateStream { seed_utxo: h.seed_ref_1 },
    h.own_policy,
    tx,
  )
}

// ---------------------------------------------------------------------------
// Minting / uniqueness / reference-script attacks
// ---------------------------------------------------------------------------

test create_stream_fails_when_seed_utxo_not_consumed() {
  let datum = h.usdm_datum(1_000, 1_000, 2_000)
  let tx =
    Transaction {
      ..h.base_tx(interval.everything),
      inputs: [h.seed_input(h.seed_ref_2)],
      outputs: [
        h.stream_output(datum, 1_000),
        h.payment_output(
          VerificationKey(h.treasury_pkh),
          h.usdm_policy,
          h.usdm_name,
          10,
        ),
      ],
      mint: assets.from_asset(h.own_policy, datum.stream_id, 1),
    }

  !mint.validate_mint(
    h.default_params(),
    CreateStream { seed_utxo: h.seed_ref_1 },
    h.own_policy,
    tx,
  )
}

test create_stream_fails_on_double_mint() {
  let datum = h.usdm_datum(1_000, 1_000, 2_000)
  let tx =
    Transaction {
      ..h.base_tx(interval.everything),
      inputs: [h.seed_input(h.seed_ref_1)],
      outputs: [
        h.stream_output(datum, 1_000),
        h.payment_output(
          VerificationKey(h.treasury_pkh),
          h.usdm_policy,
          h.usdm_name,
          10,
        ),
      ],
      mint: assets.from_asset(h.own_policy, datum.stream_id, 2),
    }

  !mint.validate_mint(
    h.default_params(),
    CreateStream { seed_utxo: h.seed_ref_1 },
    h.own_policy,
    tx,
  )
}

test create_stream_fails_with_injected_reference_script() {
  let datum = h.usdm_datum(1_000, 1_000, 2_000)
  let polluted_output =
    Output {
      ..h.stream_output(datum, 1_000),
      reference_script: Some(h.own_policy),
    }
  let tx =
    Transaction {
      ..h.base_tx(interval.everything),
      inputs: [h.seed_input(h.seed_ref_1)],
      outputs: [
        polluted_output,
        h.payment_output(
          VerificationKey(h.treasury_pkh),
          h.usdm_policy,
          h.usdm_name,
          10,
        ),
      ],
      mint: assets.from_asset(h.own_policy, datum.stream_id, 1),
    }

  !mint.validate_mint(
    h.default_params(),
    CreateStream { seed_utxo: h.seed_ref_1 },
    h.own_policy,
    tx,
  )
}

test close_stream_fails_when_attempting_to_mint() {
  let stream_id = utils.derive_stream_id(h.seed_ref_1)
  let tx =
    Transaction {
      ..h.base_tx(interval.everything),
      mint: assets.from_asset(h.own_policy, stream_id, 1),
    }

  !mint.validate_mint(h.default_params(), CloseStream, h.own_policy, tx)
}
