//// On-chain data types for the continuous payroll & vesting protocol.
//// See `spec/stream_payroll.md` §4.

use cardano/address.{Address, Credential}
use cardano/assets.{AssetName, PolicyId}
use cardano/transaction.{OutputReference}

/// Compile-time parameters of the multi-purpose `stream_payroll` validator.
pub type StreamParams {
  /// Payment credential of the protocol treasury receiving creation fees.
  treasury: Credential,
  /// Protocol fee in basis points (e.g., 100 = 1%, denominator = 10_000).
  fee_bps: Int,
}

/// Immutable inline datum stored on every active stream UTxO.
/// Remaining principal is inferred from the UTxO's current asset balance.
pub type StreamDatum {
  /// Unique receipt NFT asset name (`blake2b_256(cbor.serialise(seed_utxo))`).
  stream_id: AssetName,
  /// Party that funded the stream and may execute `Cancel`.
  employer: Credential,
  /// Full Cardano address of the party that accrues funds, may `Claim`, and receives `Cancel` payouts.
  beneficiary_address: Address,
  /// Policy ID of the streamed asset (`#""` for ADA).
  asset_policy: PolicyId,
  /// Asset name of the streamed asset (`#""` for ADA).
  asset_name: AssetName,
  /// Original total principal locked over `[start_time, end_time]`.
  total_amount: Int,
  /// Vesting start timestamp in POSIX milliseconds.
  start_time: Int,
  /// Vesting end timestamp in POSIX milliseconds.
  end_time: Int,
}

/// Minting redeemer for creating and closing stream receipt NFTs.
pub type StreamMintRedeemer {
  /// Mint +1 receipt NFT, validate initial datum, lock principal, and pay fee.
  CreateStream { seed_utxo: OutputReference }
  /// Burn receipt NFT(s) when a stream completes or is cancelled.
  CloseStream
}

/// Spending redeemer for interacting with a locked stream UTxO.
pub type StreamSpendRedeemer {
  /// Beneficiary withdraws up to the currently vested amount.
  Claim
  /// Employer terminates the stream with an atomic fair split.
  Cancel
}
