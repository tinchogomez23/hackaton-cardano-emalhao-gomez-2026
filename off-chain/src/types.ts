import {
  builtinByteString,
  BuiltinByteString,
  ConStr,
  conStr0,
  credential,
  deserializeAddress,
  deserializeDatum,
  Integer,
  integer,
  mConStr0,
  mConStr1,
  mCredential,
  mOutputReference,
  mPubKeyAddress,
  mScriptAddress,
  outputReference,
  pubKeyAddress,
  resolveDataHash,
  scriptAddress,
  serializeAddressObj,
} from "@meshsdk/core";

/** Basis-points denominator matching `on-chain/lib/stream_payroll/utils.ak`. */
export const BPS_DENOMINATOR = 10_000n;

/** Cardano payment or staking credential (verification key or script hash). */
export type StreamCredential = {
  type: "key" | "script";
  hash: string;
};

/** Full Cardano address stored on-chain (payment credential + optional inline stake credential). */
export type StreamAddress = {
  payment: StreamCredential;
  stake?: StreamCredential;
};

/** Compile-time parameters for the `stream_payroll` multi-purpose validator. */
export type StreamParams = {
  treasury: StreamCredential;
  /** Protocol fee in basis points (e.g., 100 = 1%). */
  feeBps: number;
};

/** On-chain immutable datum attached inline to every active stream UTxO. */
export type StreamDatum = {
  /** 32-byte hex receipt NFT asset name (`blake2b_256(cbor.serialise(seed_utxo))`). */
  streamId: string;
  employer: StreamCredential;
  /** Full beneficiary address (payment credential authorizes `Claim`; full address receives `Cancel` payouts). */
  beneficiaryAddress: StreamAddress;
  /** Streamed asset policy ID ("" for ADA). */
  assetPolicy: string;
  /** Streamed asset name in hex ("" for ADA). */
  assetName: string;
  /** Original total principal locked (in base units: lovelace or token atoms). */
  totalAmount: bigint;
  /** Vesting start timestamp in POSIX milliseconds. */
  startTime: number;
  /** Vesting end timestamp in POSIX milliseconds. */
  endTime: number;
};

/** Input for creating a new payment stream. */
export type CreateStreamInput = {
  /** Bech32 address of the beneficiary receiving the stream. */
  beneficiaryAddress: string;
  /** Streamed asset policy ID ("" for ADA). */
  assetPolicy?: string;
  /** Streamed asset name in hex ("" for ADA). */
  assetName?: string;
  /** Total principal to lock (in base units, e.g. lovelace). */
  totalAmount: bigint;
  /** Vesting start timestamp in POSIX milliseconds. */
  startTime: number;
  /** Vesting end timestamp in POSIX milliseconds. */
  endTime: number;
};

/** Live computed view of an active on-chain stream. */
export type StreamView = {
  txHash: string;
  outputIndex: number;
  datum: StreamDatum;
  /** Current remaining balance of the streamed asset in the UTxO. */
  currentBalance: bigint;
  /** Total vested amount at `asOfMs`. */
  vestedAmount: bigint;
  /** Amount already withdrawn by the beneficiary (`totalAmount - currentBalance`). */
  claimedAmount: bigint;
  /** Amount currently claimable (`max(0, currentBalance - unvestedAmount)`). */
  claimableAmount: bigint;
  /** Unvested remainder (`totalAmount - vestedAmount`). */
  unvestedAmount: bigint;
  /** Vesting progress percentage in [0, 100]. */
  progressPct: number;
};

/** Extract the payment credential from a Cardano bech32 address. */
export function addressToCredential(address: string): StreamCredential {
  const { pubKeyHash, scriptHash } = deserializeAddress(address);
  if (pubKeyHash) return { type: "key", hash: pubKeyHash };
  if (scriptHash) return { type: "script", hash: scriptHash };
  throw new Error(`Address has no payment credential: ${address}`);
}

/** Parse a Cardano bech32 address into its payment + optional inline stake credentials. */
export function addressToStreamAddress(address: string): StreamAddress {
  const {
    pubKeyHash,
    scriptHash,
    stakeCredentialHash,
    stakeScriptCredentialHash,
  } = deserializeAddress(address);

  let payment: StreamCredential;
  if (pubKeyHash) {
    payment = { type: "key", hash: pubKeyHash };
  } else if (scriptHash) {
    payment = { type: "script", hash: scriptHash };
  } else {
    throw new Error(`Address has no payment credential: ${address}`);
  }

  let stake: StreamCredential | undefined;
  if (stakeCredentialHash) {
    stake = { type: "key", hash: stakeCredentialHash };
  } else if (stakeScriptCredentialHash) {
    stake = { type: "script", hash: stakeScriptCredentialHash };
  }

  return stake ? { payment, stake } : { payment };
}

/** Serialize a `StreamAddress` back to a Cardano bech32 address for `networkId`. */
export function streamAddressToBech32(
  addr: StreamAddress,
  networkId: 0 | 1,
): string {
  const stakeHash = addr.stake?.hash;
  const isScriptStake = addr.stake?.type === "script";
  const addrObj =
    addr.payment.type === "key"
      ? pubKeyAddress(addr.payment.hash, stakeHash, isScriptStake)
      : scriptAddress(addr.payment.hash, stakeHash, isScriptStake);
  return serializeAddressObj(addrObj, networkId);
}

/**
 * Derive the 32-byte hex `streamId` matching Aiken's
 * `seed_utxo |> cbor.serialise |> blake2b_256`.
 */
export function deriveStreamId(txHash: string, outputIndex: number): string {
  return resolveDataHash(outputReference(txHash, outputIndex), "JSON");
}

/**
 * Compute the protocol fee using ceiling division, matching
 * `on-chain/lib/stream_payroll/utils.ak::calculate_fee`.
 */
export function calculateFee(totalAmount: bigint, feeBps: number): bigint {
  if (feeBps <= 0 || totalAmount <= 0n) return 0n;
  return (totalAmount * BigInt(feeBps) + BPS_DENOMINATOR - 1n) / BPS_DENOMINATOR;
}

/**
 * Linear vesting formula matching `contracts_library/vesting/linear::vested_quantity`.
 */
export function vestedQuantity(
  totalAmount: bigint,
  startTime: number,
  endTime: number,
  nowMs: number,
): bigint {
  if (nowMs <= startTime) return 0n;
  if (nowMs >= endTime) return totalAmount;
  return (
    (totalAmount * BigInt(nowMs - startTime)) / BigInt(endTime - startTime)
  );
}

/** Encode `StreamParams` in Plutus JSON format for `applyParamsToScript`. */
export function encodeStreamParamsJson(params: StreamParams) {
  return conStr0([
    credential(params.treasury.hash, params.treasury.type === "script"),
    integer(params.feeBps),
  ]);
}

function encodeStreamAddress(addr: StreamAddress) {
  const stakeHash = addr.stake?.hash;
  const isScriptStake = addr.stake?.type === "script";
  return addr.payment.type === "key"
    ? mPubKeyAddress(addr.payment.hash, stakeHash, isScriptStake)
    : mScriptAddress(addr.payment.hash, stakeHash, isScriptStake);
}

/** Encode `StreamDatum` in Mesh data format for inline datums. */
export function encodeStreamDatum(datum: StreamDatum) {
  return mConStr0([
    datum.streamId,
    mCredential(datum.employer.hash, datum.employer.type === "script"),
    encodeStreamAddress(datum.beneficiaryAddress),
    datum.assetPolicy,
    datum.assetName,
    datum.totalAmount,
    datum.startTime,
    datum.endTime,
  ]);
}

/** Encode `StreamMintRedeemer::CreateStream { seed_utxo }`. */
export function encodeCreateStreamRedeemer(
  txHash: string,
  outputIndex: number,
) {
  return mConStr0([mOutputReference(txHash, outputIndex)]);
}

/** Encode `StreamMintRedeemer::CloseStream`. */
export function encodeCloseStreamRedeemer() {
  return mConStr1([]);
}

/** Encode `StreamSpendRedeemer::Claim`. */
export function encodeClaimRedeemer() {
  return mConStr0([]);
}

/** Encode `StreamSpendRedeemer::Cancel`. */
export function encodeCancelRedeemer() {
  return mConStr1([]);
}

function decodeCredential(raw: ConStr): StreamCredential {
  const hash = (raw.fields[0] as BuiltinByteString).bytes;
  const ctor = Number(raw.constructor);
  if (ctor === 0) return { type: "key", hash };
  if (ctor === 1) return { type: "script", hash };
  throw new Error(`Invalid Credential constructor: ${ctor}`);
}

function decodeStreamAddress(raw: ConStr): StreamAddress {
  if (Number(raw.constructor) !== 0 || raw.fields.length !== 2) {
    throw new Error("Invalid Address structure");
  }
  const payment = decodeCredential(raw.fields[0] as ConStr);
  const stakeOpt = raw.fields[1] as ConStr;
  const stakeOptCtor = Number(stakeOpt.constructor);
  if (stakeOptCtor === 1) {
    return { payment };
  }
  if (stakeOptCtor === 0 && stakeOpt.fields.length === 1) {
    const stakeCred = stakeOpt.fields[0] as ConStr;
    if (Number(stakeCred.constructor) === 0 && stakeCred.fields.length === 1) {
      const stake = decodeCredential(stakeCred.fields[0] as ConStr);
      return { payment, stake };
    }
    throw new Error("Unsupported non-inline StakeCredential in StreamDatum");
  }
  throw new Error(`Invalid Option<StakeCredential> constructor: ${stakeOptCtor}`);
}

/** Decode an inline Plutus CBOR datum hex string into a `StreamDatum`. */
export function decodeStreamDatum(plutusDataCbor: string): StreamDatum {
  const parsed = deserializeDatum<ConStr>(plutusDataCbor);
  if (Number(parsed.constructor) !== 0 || parsed.fields.length !== 8) {
    throw new Error("Invalid StreamDatum structure");
  }
  const [
    streamId,
    employer,
    beneficiaryAddress,
    assetPolicy,
    assetName,
    totalAmount,
    startTime,
    endTime,
  ] = parsed.fields;

  return {
    streamId: (streamId as BuiltinByteString).bytes,
    employer: decodeCredential(employer as ConStr),
    beneficiaryAddress: decodeStreamAddress(beneficiaryAddress as ConStr),
    assetPolicy: (assetPolicy as BuiltinByteString).bytes,
    assetName: (assetName as BuiltinByteString).bytes,
    totalAmount: BigInt((totalAmount as Integer).int),
    startTime: Number((startTime as Integer).int),
    endTime: Number((endTime as Integer).int),
  };
}

/** Format an asset unit key (`"lovelace"` for ADA, or `policyId + assetName`). */
export function assetUnit(assetPolicy: string, assetName: string): string {
  return assetPolicy === "" ? "lovelace" : assetPolicy + assetName;
}

/** Ensure `builtinByteString` stays available for custom JSON encodings if needed. */
export { builtinByteString };
