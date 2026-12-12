//// Shared test fixtures and transaction builders for `stream_payroll` unit tests.

use aiken/interval.{Interval}
use cardano/address.{Address, Credential, Inline, Script, VerificationKey}
use cardano/assets.{AssetName, Assets, PolicyId}
use cardano/transaction.{
  InlineDatum, Input, NoDatum, Output, OutputReference, Transaction, placeholder,
}
use stream_payroll/types.{StreamDatum, StreamParams}
use stream_payroll/utils

pub const own_policy: PolicyId =
  #"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"

pub const usdm_policy: PolicyId =
  #"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"

pub const usdm_name: AssetName = "tUSDM"

pub const employer_pkh: ByteArray =
  #"11111111111111111111111111111111111111111111111111111111"

pub const beneficiary_pkh: ByteArray =
  #"22222222222222222222222222222222222222222222222222222222"

pub const treasury_pkh: ByteArray =
  #"33333333333333333333333333333333333333333333333333333333"

pub const attacker_pkh: ByteArray =
  #"44444444444444444444444444444444444444444444444444444444"

pub const smart_wallet_hash: ByteArray =
  #"55555555555555555555555555555555555555555555555555555555"

pub const stake_key_a: ByteArray =
  #"66666666666666666666666666666666666666666666666666666666"

pub const stake_key_b: ByteArray =
  #"77777777777777777777777777777777777777777777777777777777"

pub const seed_ref_1: OutputReference =
  OutputReference {
    transaction_id: #"0000000000000000000000000000000000000000000000000000000000000001",
    output_index: 0,
  }

pub const seed_ref_2: OutputReference =
  OutputReference {
    transaction_id: #"0000000000000000000000000000000000000000000000000000000000000002",
    output_index: 1,
  }

pub const stream_utxo_ref: OutputReference =
  OutputReference {
    transaction_id: #"1000000000000000000000000000000000000000000000000000000000000001",
    output_index: 0,
  }

pub const stream_utxo_ref_2: OutputReference =
  OutputReference {
    transaction_id: #"1000000000000000000000000000000000000000000000000000000000000002",
    output_index: 0,
  }

pub fn default_params() -> StreamParams {
  StreamParams { treasury: VerificationKey(treasury_pkh), fee_bps: 100 }
}

pub fn script_address() -> Address {
  Address {
    payment_credential: Script(own_policy),
    stake_credential: Some(Inline(VerificationKey(stake_key_a))),
  }
}

pub fn cred_address(cred: Credential) -> Address {
  Address { payment_credential: cred, stake_credential: None }
}

pub fn beneficiary_address() -> Address {
  Address {
    payment_credential: VerificationKey(beneficiary_pkh),
    stake_credential: Some(Inline(VerificationKey(stake_key_b))),
  }
}

pub fn usdm_datum(total: Int, start: Int, end: Int) -> StreamDatum {
  StreamDatum {
    stream_id: utils.derive_stream_id(seed_ref_1),
    employer: VerificationKey(employer_pkh),
    beneficiary_address: beneficiary_address(),
    asset_policy: usdm_policy,
    asset_name: usdm_name,
    total_amount: total,
    start_time: start,
    end_time: end,
  }
}

pub fn ada_datum(total: Int, start: Int, end: Int) -> StreamDatum {
  StreamDatum {
    stream_id: utils.derive_stream_id(seed_ref_1),
    employer: VerificationKey(employer_pkh),
    beneficiary_address: beneficiary_address(),
    asset_policy: assets.ada_policy_id,
    asset_name: assets.ada_asset_name,
    total_amount: total,
    start_time: start,
    end_time: end,
  }
}

pub fn stream_value(
  policy: PolicyId,
  name: AssetName,
  amount: Int,
  stream_id: AssetName,
) -> Assets {
  let receipt = assets.from_asset(own_policy, stream_id, 1)
  if policy == assets.ada_policy_id {
    assets.from_lovelace(amount) |> assets.merge(receipt)
  } else {
    assets.from_lovelace(2_000_000)
      |> assets.merge(assets.from_asset(policy, name, amount))
      |> assets.merge(receipt)
  }
}

pub fn payment_output_to_address(
  recipient: Address,
  policy: PolicyId,
  name: AssetName,
  amount: Int,
) -> Output {
  let val =
    if policy == assets.ada_policy_id {
      assets.from_lovelace(amount)
    } else {
      assets.from_lovelace(2_000_000)
        |> assets.merge(assets.from_asset(policy, name, amount))
    }
  Output {
    address: recipient,
    value: val,
    datum: NoDatum,
    reference_script: None,
  }
}

pub fn payment_output(
  recipient: Credential,
  policy: PolicyId,
  name: AssetName,
  amount: Int,
) -> Output {
  payment_output_to_address(cred_address(recipient), policy, name, amount)
}

pub fn stream_output(datum: StreamDatum, balance: Int) -> Output {
  Output {
    address: script_address(),
    value: stream_value(
      datum.asset_policy,
      datum.asset_name,
      balance,
      datum.stream_id,
    ),
    datum: InlineDatum(datum),
    reference_script: None,
  }
}

pub fn seed_input(ref: OutputReference) -> Input {
  Input {
    output_reference: ref,
    output: Output {
      address: cred_address(VerificationKey(employer_pkh)),
      value: assets.from_lovelace(10_000_000),
      datum: NoDatum,
      reference_script: None,
    },
  }
}

pub fn base_tx(range: Interval) -> Transaction {
  Transaction { ..placeholder, validity_range: range }
}
