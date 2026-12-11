//// Thin multi-purpose validator entry point (`mint` + `spend`) for stream payroll.
//// All validation logic lives in `lib/stream_payroll/`. See `spec/stream_payroll.md`.

use cardano/assets.{PolicyId}
use cardano/transaction.{OutputReference, Transaction}
use stream_payroll/mint
use stream_payroll/spend
use stream_payroll/types.{
  StreamDatum, StreamMintRedeemer, StreamParams, StreamSpendRedeemer,
}

validator stream_payroll(params: StreamParams) {
  mint(redeemer: StreamMintRedeemer, policy_id: PolicyId, self: Transaction) {
    mint.validate_mint(params, redeemer, policy_id, self)
  }

  spend(
    datum: Option<StreamDatum>,
    redeemer: StreamSpendRedeemer,
    own_ref: OutputReference,
    self: Transaction,
  ) {
    expect Some(stream_datum) = datum
    spend.validate_spend(stream_datum, redeemer, own_ref, self)
  }

  else(_) {
    fail
  }
}
