//// Spending validation logic for active stream UTxOs (`Claim` and `Cancel`).
//// Composes `contracts_library/authorization` and `contracts_library/vesting/linear`.
//// See `spec/stream_payroll.md` §4.5.

use aiken/collection/list
use cardano/address.{Script}
use cardano/assets.{PolicyId}
use cardano/transaction.{Output, OutputReference, Transaction}
use contracts_library/authorization
use contracts_library/vesting/linear
use stream_payroll/types.{Cancel, Claim, StreamDatum, StreamSpendRedeemer}
use stream_payroll/utils

/// Top-level spend handler for `stream_payroll`.
pub fn validate_spend(
  datum: StreamDatum,
  redeemer: StreamSpendRedeemer,
  own_ref: OutputReference,
  tx: Transaction,
) -> Bool {
  expect Some(own_input) = transaction.find_input(tx.inputs, own_ref)
  expect Script(own_policy) = own_input.output.address.payment_credential

  // Only authenticated streams carrying their matching receipt NFT can be spent.
  let has_receipt =
    assets.quantity_of(own_input.output.value, own_policy, datum.stream_id) == 1

  has_receipt && when redeemer is {
    Claim -> validate_claim(datum, own_input.output, own_policy, tx)
    Cancel -> validate_cancel(datum, own_input.output, own_policy, tx)
  }
}

fn validate_claim(
  datum: StreamDatum,
  own_output: Output,
  own_policy: PolicyId,
  tx: Transaction,
) -> Bool {
  // 1. Authorized by beneficiary's payment credential (key signature or withdraw-0 script).
  let authorized =
    authorization.is_authorized(
      datum.beneficiary_address.payment_credential,
      tx.extra_signatories,
      tx.withdrawals,
    )

  // 2. Finite lower bound prevents beneficiary from advancing the clock.
  expect Some(now) = utils.finite_lower_bound(tx.validity_range)

  // 3. Compute vested amount via ContractsLibrary's linear vesting formula.
  let vested =
    linear.vested_quantity(
      datum.total_amount,
      datum.start_time,
      datum.end_time,
      now,
    )
  let required_remainder = datum.total_amount - vested

  // 4. Partial claim preserves immutable datum & remainder; final claim burns receipt.
  let settlement_valid =
    if required_remainder > 0 {
      let continuations =
        list.filter(
          tx.outputs,
          fn(output) {
            output.address == own_output.address && output.datum == own_output.datum && assets.quantity_of(
              output.value,
              own_policy,
              datum.stream_id,
            ) == 1
          },
        )
      expect [cont] = continuations
      cont.reference_script == None && assets.quantity_of(
        cont.value,
        datum.asset_policy,
        datum.asset_name,
      ) >= required_remainder
    } else {
      assets.quantity_of(tx.mint, own_policy, datum.stream_id) == -1
    }

  authorized && settlement_valid
}

fn validate_cancel(
  datum: StreamDatum,
  own_output: Output,
  own_policy: PolicyId,
  tx: Transaction,
) -> Bool {
  // 1. Authorized by employer (key signature or withdraw-0 script).
  let authorized =
    authorization.is_authorized(
      datum.employer,
      tx.extra_signatories,
      tx.withdrawals,
    )

  // 2. Single-stream cancellation prevents cross-stream payout double-satisfaction.
  let single_script_input =
    list.count(
      tx.inputs,
      fn(input) {
        input.output.address.payment_credential == Script(own_policy)
      },
    ) == 1

  // 3. Finite upper bound prevents employer from backdating the clock.
  expect Some(now) = utils.finite_upper_bound(tx.validity_range)

  // 4. Atomic fair split: beneficiary gets accrued-but-unclaimed balance.
  let vested =
    linear.vested_quantity(
      datum.total_amount,
      datum.start_time,
      datum.end_time,
      now,
    )
  let unvested = datum.total_amount - vested
  let current_balance =
    assets.quantity_of(own_output.value, datum.asset_policy, datum.asset_name)
  let owed_to_beneficiary = current_balance - unvested

  let beneficiary_paid =
    owed_to_beneficiary <= 0 || utils.paid_to_address(
      tx.outputs,
      datum.beneficiary_address,
      datum.asset_policy,
      datum.asset_name,
    ) >= owed_to_beneficiary

  // 5. Burn the stream receipt NFT on close.
  let receipt_burned =
    assets.quantity_of(tx.mint, own_policy, datum.stream_id) == -1

  authorized && single_script_input && beneficiary_paid && receipt_burned
}
