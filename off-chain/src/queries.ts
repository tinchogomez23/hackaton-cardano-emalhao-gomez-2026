import { IFetcher, UTxO } from "@meshsdk/core";

import {
  assetUnit,
  decodeStreamDatum,
  StreamCredential,
  StreamDatum,
  StreamView,
  vestedQuantity,
} from "./types.js";

/** Read the quantity of a specific asset unit from a Mesh UTxO. */
export function utxoAssetQuantity(utxo: UTxO, unit: string): bigint {
  const found = utxo.output.amount.find((a) => a.unit === unit);
  return found ? BigInt(found.quantity) : 0n;
}

/** Check whether a UTxO carries a valid ChronoStream receipt NFT and datum. */
export function parseAuthenticatedStream(
  utxo: UTxO,
  policyId: string,
): { utxo: UTxO; datum: StreamDatum } | null {
  if (!utxo.output.plutusData) return null;
  try {
    const datum = decodeStreamDatum(utxo.output.plutusData);
    const receiptUnit = policyId + datum.streamId;
    if (utxoAssetQuantity(utxo, receiptUnit) !== 1n) return null;
    return { utxo, datum };
  } catch {
    return null;
  }
}

/** Compute the live progress and claimable balance of a stream at `asOfMs`. */
export function computeStreamView(
  utxo: UTxO,
  datum: StreamDatum,
  asOfMs: number = Date.now(),
): StreamView {
  const unit = assetUnit(datum.assetPolicy, datum.assetName);
  const currentBalance = utxoAssetQuantity(utxo, unit);
  const vestedAmount = vestedQuantity(
    datum.totalAmount,
    datum.startTime,
    datum.endTime,
    asOfMs,
  );
  const unvestedAmount = datum.totalAmount - vestedAmount;
  const claimedAmount =
    datum.totalAmount > currentBalance ? datum.totalAmount - currentBalance : 0n;
  const rawClaimable = currentBalance - unvestedAmount;
  const claimableAmount = rawClaimable > 0n ? rawClaimable : 0n;
  const progressPct =
    datum.totalAmount > 0n
      ? Number((vestedAmount * 10_000n) / datum.totalAmount) / 100
      : 100;

  return {
    txHash: utxo.input.txHash,
    outputIndex: utxo.input.outputIndex,
    datum,
    currentBalance,
    vestedAmount,
    claimedAmount,
    claimableAmount,
    unvestedAmount,
    progressPct,
  };
}

/** Fetch all authenticated active streams locked at `scriptAddress`. */
export async function fetchActiveStreams(
  provider: IFetcher,
  scriptAddress: string,
  policyId: string,
  asOfMs: number = Date.now(),
): Promise<{ utxo: UTxO; view: StreamView }[]> {
  const utxos = await provider.fetchAddressUTxOs(scriptAddress);
  const results: { utxo: UTxO; view: StreamView }[] = [];
  for (const utxo of utxos) {
    const parsed = parseAuthenticatedStream(utxo, policyId);
    if (parsed) {
      results.push({
        utxo: parsed.utxo,
        view: computeStreamView(parsed.utxo, parsed.datum, asOfMs),
      });
    }
  }
  return results;
}

/** Filter streams by employer credential. */
export function filterByEmployer(
  streams: { utxo: UTxO; view: StreamView }[],
  employer: StreamCredential,
) {
  return streams.filter(
    ({ view }) =>
      view.datum.employer.type === employer.type &&
      view.datum.employer.hash === employer.hash,
  );
}

/** Filter streams by beneficiary payment credential. */
export function filterByBeneficiary(
  streams: { utxo: UTxO; view: StreamView }[],
  beneficiary: StreamCredential,
) {
  return streams.filter(
    ({ view }) =>
      view.datum.beneficiaryAddress.payment.type === beneficiary.type &&
      view.datum.beneficiaryAddress.payment.hash === beneficiary.hash,
  );
}
