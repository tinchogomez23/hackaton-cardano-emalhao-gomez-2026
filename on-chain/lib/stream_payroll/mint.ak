//// Minting validation logic for stream receipt NFTs.
//// Enforces one-shot stream uniqueness, valid initial datum, locked principal,
//// and on-chain protocol fee payment to treasury. See `spec/stream_payroll.md` §4.5.

use aiken/collection/dict
use aiken/collection/list
use cardano/address.{Script}
use cardano/assets.{PolicyId}
use cardano/transaction.{InlineDatum, Transaction}
use stream_payroll/types.{
  CloseStream, CreateStream, StreamDatum, StreamMintRedeemer, StreamParams,
}
use stream_payroll/utils

/// Top-level mint handler for `stream_payroll`.
pub fn validate_mint(
  params: StreamParams,
  redeemer: StreamMintRedeemer,
  own_policy: PolicyId,
  tx: Transaction,
) -> Bool {
  when redeemer is {
    CreateStream { seed_utxo } ->
      validate_create_stream(params, seed_utxo, own_policy, tx)
    CloseStream -> validate_close_stream(own_policy, tx)
  }
}

fn validate_create_stream(
  params: StreamParams,
  seed_utxo,
  own_policy: PolicyId,
  tx: Transaction,
) -> Bool {
  // 1. One-shot uniqueness: the seed UTxO must be consumed in this transaction.
  let seed_consumed =
    list.any(tx.inputs, fn(input) { input.output_reference == seed_utxo })

  // 2. Mint strictly +1 of the derived receipt NFT under own_policy.
  let stream_id = utils.derive_stream_id(seed_utxo)
  let minted_tokens = tx.mint |> assets.tokens(own_policy) |> dict.to_pairs
  let single_receipt_minted = minted_tokens == [Pair(stream_id, 1)]

  // 3. Exactly one output at own_script carrying the receipt NFT.
  let script_outputs =
    list.filter(
      tx.outputs,
      fn(output) {
        output.address.payment_credential == Script(own_policy) && assets.quantity_of(
          output.value,
          own_policy,
          stream_id,
        ) == 1
      },
    )

  expect [stream_output] = script_outputs
  let no_ref_script = stream_output.reference_script == None

  // 4. Validate inline datum integrity and initial locked principal.
  expect InlineDatum(raw_datum) = stream_output.datum
  expect datum: StreamDatum = raw_datum

  let valid_datum =
    datum.stream_id == stream_id && datum.asset_policy != own_policy && datum.total_amount > 0 && datum.start_time < datum.end_time

  let principal_locked =
    assets.quantity_of(
      stream_output.value,
      datum.asset_policy,
      datum.asset_name,
    ) >= datum.total_amount

  // 5. Enforce on-chain protocol fee payment to treasury.
  let fee = utils.calculate_fee(datum.total_amount, params.fee_bps)
  let fee_paid =
    fee <= 0 || utils.paid_to_credential(
      tx.outputs,
      params.treasury,
      datum.asset_policy,
      datum.asset_name,
    ) >= fee

  seed_consumed && single_receipt_minted && no_ref_script && valid_datum && principal_locked && fee_paid
}

fn validate_close_stream(own_policy: PolicyId, tx: Transaction) -> Bool {
  let minted_tokens = tx.mint |> assets.tokens(own_policy) |> dict.to_pairs
  // CloseStream only permits burning (strictly negative quantities).
  minted_tokens != [] && list.all(
    minted_tokens,
    fn(Pair(_, qty)) { qty < 0 },
  )
}
