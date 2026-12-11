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
  outputReference,
  resolveDataHash,
} from "@meshsdk/core";

/** Basis-points denominator matching `on-chain/lib/stream_payroll/utils.ak`. */
export const BPS_DENOMINATOR = 10_000n;

/** Cardano payment credential (verification key or script hash). */
export type StreamCredential = {
  type: "key" | "script";
  hash: string;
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
  beneficiary: StreamCredential;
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

/** Encode `StreamDatum` in Mesh data format for inline datums. */
export function encodeStreamDatum(datum: StreamDatum) {
  return mConStr0([
    datum.streamId,
    mCredential(datum.employer.hash, datum.employer.type === "script"),
    mCredential(datum.beneficiary.hash, datum.beneficiary.type === "script"),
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

/** Decode an inline Plutus CBOR datum hex string into a `StreamDatum`. */
export function decodeStreamDatum(plutusDataCbor: string): StreamDatum {
  const parsed = deserializeDatum<ConStr>(plutusDataCbor);
  if (Number(parsed.constructor) !== 0 || parsed.fields.length !== 8) {
    throw new Error("Invalid StreamDatum structure");
  }
  const [
    streamId,
    employer,
    beneficiary,
    assetPolicy,
    assetName,
    totalAmount,
    startTime,
    endTime,
  ] = parsed.fields;

  return {
    streamId: (streamId as BuiltinByteString).bytes,
    employer: decodeCredential(employer as ConStr),
    beneficiary: decodeCredential(beneficiary as ConStr),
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
