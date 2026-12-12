//// Pure helper functions for the continuous payroll & vesting protocol.
//// See `spec/stream_payroll.md` §3–§4.

use aiken/cbor
use aiken/collection/list
use aiken/crypto.{blake2b_256}
use aiken/interval.{Finite}
use cardano/address.{Address, Credential}
use cardano/assets.{AssetName, PolicyId}
use cardano/transaction.{Output, OutputReference, ValidityRange}

/// Basis-points denominator (10_000 bps = 100%).
pub const bps_denominator: Int = 10_000

/// Derive a globally unique 32-byte receipt NFT name from a consumed seed UTxO.
pub fn derive_stream_id(seed_utxo: OutputReference) -> AssetName {
  seed_utxo |> cbor.serialise |> blake2b_256
}

/// Compute the protocol fee for a stream of `total_amount` at `fee_bps` using
/// ceiling division so dust streams cannot round the fee down to zero.
pub fn calculate_fee(total_amount: Int, fee_bps: Int) -> Int {
  if fee_bps <= 0 || total_amount <= 0 {
    0
  } else {
    ( total_amount * fee_bps + bps_denominator - 1 ) / bps_denominator
  }
}

/// Extract a finite lower bound from `validity_range` (used by `Claim` so the
/// beneficiary can never advance the clock to over-claim).
pub fn finite_lower_bound(range: ValidityRange) -> Option<Int> {
  when range.lower_bound.bound_type is {
    Finite(t) -> Some(t)
    _ -> None
  }
}

/// Extract a finite upper bound from `validity_range` (used by `Cancel` so the
/// employer can never backdate the clock to underpay the beneficiary).
pub fn finite_upper_bound(range: ValidityRange) -> Option<Int> {
  when range.upper_bound.bound_type is {
    Finite(t) -> Some(t)
    _ -> None
  }
}

/// Sum the quantity of `(policy, name)` paid to any output whose payment
/// credential matches `recipient`.
pub fn paid_to_credential(
  outputs: List<Output>,
  recipient: Credential,
  policy: PolicyId,
  name: AssetName,
) -> Int {
  list.foldl(
    outputs,
    0,
    fn(output, acc) {
      if output.address.payment_credential == recipient {
        acc + assets.quantity_of(output.value, policy, name)
      } else {
        acc
      }
    },
  )
}

/// Sum the quantity of `(policy, name)` paid to any output whose full address
/// (both payment and stake credentials) matches `recipient`.
pub fn paid_to_address(
  outputs: List<Output>,
  recipient: Address,
  policy: PolicyId,
  name: AssetName,
) -> Int {
  list.foldl(
    outputs,
    0,
    fn(output, acc) {
      if output.address == recipient {
        acc + assets.quantity_of(output.value, policy, name)
      } else {
        acc
      }
    },
  )
}
