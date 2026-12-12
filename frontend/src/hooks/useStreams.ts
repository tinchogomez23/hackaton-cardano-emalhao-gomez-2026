import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { BlockfrostProvider, UTxO } from "@meshsdk/core";
import {
  addressToCredential,
  assetUnit,
  CANCEL_VALIDITY_FORWARD_MS,
  computeStreamView,
  fetchActiveStreams,
  filterByBeneficiary,
  filterByEmployer,
  StreamDatum,
  StreamView,
  utxoAssetQuantity,
} from "hackaton-cardano-2026-off-chain";

export type LiveStreamItem = {
  utxo: UTxO;
  view: StreamView;
  /** Non-null when the stream's clock is frozen (e.g. while a Cancel tx is confirming). */
  frozenAtMs: number | null;
};

export type StreamEventAlert =
  | {
      id: string;
      kind: "cancelled";
      streamId: string;
      counterparty: string;
      assetPolicy: string;
      assetName: string;
      totalAmount: bigint;
      payoutAmount: bigint;
      previouslyClaimed: bigint;
      employerRefund: bigint;
      detectedAtMs: number;
    }
  | {
      id: string;
      kind: "partial_claim";
      streamId: string;
      counterparty: string;
      assetPolicy: string;
      assetName: string;
      claimedDelta: bigint;
      remainingBalance: bigint;
      detectedAtMs: number;
    }
  | {
      id: string;
      kind: "completed_claim";
      streamId: string;
      counterparty: string;
      assetPolicy: string;
      assetName: string;
      finalPayout: bigint;
      totalAmount: bigint;
      detectedAtMs: number;
    };

type RawStream = { utxo: UTxO; datum: StreamDatum };
type MissingEntry = { count: number; firstMissedAt: number };

/** Automatic chain polling interval (ms) — balanced for ~20s Cardano blocks & Demeter quota. */
const CHAIN_POLL_INTERVAL_MS = 10_000;

/** Require a stream to be absent across 2 polls spanning >= 8s before treating it as closed. */
const MISSING_POLLS_THRESHOLD = 2;
const MISSING_GRACE_MS = 8_000;

function streamBalance(stream: RawStream): bigint {
  const unit = assetUnit(stream.datum.assetPolicy, stream.datum.assetName);
  return utxoAssetQuantity(stream.utxo, unit);
}

async function fetchChainTipMs(
  provider: BlockfrostProvider,
): Promise<number | null> {
  try {
    const block = await provider.get("blocks/latest");
    const sec = Number(block?.time);
    return Number.isFinite(sec) && sec > 0 ? sec * 1000 : null;
  } catch {
    return null;
  }
}

/**
 * Look up the exact on-chain payout and refund from the closing/cancel tx of a
 * receipt NFT (`policyId + streamId`), falling back to null if unavailable.
 */
async function fetchExactCloseSplit(
  provider: BlockfrostProvider,
  policyId: string,
  datum: StreamDatum,
): Promise<{ payout: bigint; refund: bigint } | null> {
  try {
    const receiptUnit = policyId + datum.streamId;
    const txs = (await provider.get(
      `assets/${receiptUnit}/transactions?order=desc&count=1`,
    )) as { tx_hash?: string }[];
    const closeTxHash = txs?.[0]?.tx_hash;
    if (!closeTxHash) return null;

    const utxos = await provider.fetchUTxOs(closeTxHash);
    const unit = assetUnit(datum.assetPolicy, datum.assetName);
    let payout = 0n;
    let refund = 0n;

    for (const u of utxos) {
      try {
        const cred = addressToCredential(u.output.address);
        const qty = utxoAssetQuantity(u, unit);
        if (
          cred.type === datum.beneficiaryAddress.payment.type &&
          cred.hash === datum.beneficiaryAddress.payment.hash
        ) {
          payout += qty;
        } else if (
          cred.type === datum.employer.type &&
          cred.hash === datum.employer.hash
        ) {
          refund += qty;
        }
      } catch {
        // Ignore non-standard outputs
      }
    }
    return { payout, refund };
  } catch {
    return null;
  }
}

/**
 * Queries authenticated streams from chain on a 10s interval (paused when the
 * tab is hidden), aligns the UI clock to Cardano's consensus tip time so both
 * employer and beneficiary see identical numbers, and emits bidirectional
 * alerts for partial claims, final claims, and cancellations.
 */
export function useStreams(
  provider: BlockfrostProvider | null,
  scriptAddress: string | null,
  policyId: string | null,
  walletAddress: string | null,
) {
  const [rawStreams, setRawStreams] = useState<RawStream[]>([]);
  const [frozenAtById, setFrozenAtById] = useState<Record<string, number>>({});
  const [alerts, setAlerts] = useState<StreamEventAlert[]>([]);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const inFlightRef = useRef(false);
  const rawStreamsRef = useRef<RawStream[]>([]);
  const missingRef = useRef<Map<string, MissingEntry>>(new Map());
  const closedIdsRef = useRef<Set<string>>(new Set());
  const clockOffsetRef = useRef(0);
  const lastTipMsRef = useRef(0);
  const walletAddressRef = useRef<string | null>(walletAddress);

  useEffect(() => {
    walletAddressRef.current = walletAddress;
    setAlerts([]);
  }, [walletAddress]);

  const freezeStream = useCallback((streamId: string, atMs?: number) => {
    const frozenTime = atMs ?? Date.now() + clockOffsetRef.current;
    setFrozenAtById((prev) =>
      streamId in prev ? prev : { ...prev, [streamId]: frozenTime },
    );
  }, []);

  const unfreezeStream = useCallback((streamId: string) => {
    setFrozenAtById((prev) => {
      if (!(streamId in prev)) return prev;
      const copy = { ...prev };
      delete copy[streamId];
      return copy;
    });
  }, []);

  const dismissAlert = useCallback((alertId: string) => {
    setAlerts((prev) => prev.filter((a) => a.id !== alertId));
  }, []);

  const markStreamClosed = useCallback((streamId: string) => {
    closedIdsRef.current.add(streamId);
    missingRef.current.delete(streamId);
    setFrozenAtById((prev) => {
      if (!(streamId in prev)) return prev;
      const copy = { ...prev };
      delete copy[streamId];
      return copy;
    });
    const next = rawStreamsRef.current.filter(
      (item) => item.datum.streamId !== streamId,
    );
    rawStreamsRef.current = next;
    setRawStreams(next);
  }, []);

  const refresh = useCallback(async () => {
    if (!provider || !scriptAddress || !policyId || inFlightRef.current) return;
    inFlightRef.current = true;
    setLoading(true);
    try {
      const [active, tipMs] = await Promise.all([
        fetchActiveStreams(provider, scriptAddress, policyId),
        fetchChainTipMs(provider),
      ]);

      const wallNow = Date.now();
      if (tipMs !== null && tipMs > lastTipMsRef.current) {
        // Only recalibrate when a newer Cardano block arrives, so polling the
        // same ~20s block never pulls the UI clock backward.
        lastTipMsRef.current = tipMs;
        clockOffsetRef.current = tipMs - wallNow;
      }
      const syncedNow = wallNow + clockOffsetRef.current;
      setNowMs((prevNow) => Math.max(prevNow, syncedNow));

      const fetchedById = new Map<string, RawStream>();
      for (const item of active) {
        const id = item.view.datum.streamId;
        if (closedIdsRef.current.has(id)) continue;
        fetchedById.set(id, { utxo: item.utxo, datum: item.view.datum });
      }

      const prev = rawStreamsRef.current;
      const next: RawStream[] = [];
      const seen = new Set<string>();
      const externallyClosed: RawStream[] = [];
      const balanceDrops: { prev: RawStream; next: RawStream; delta: bigint }[] =
        [];

      for (const existing of prev) {
        const id = existing.datum.streamId;
        if (closedIdsRef.current.has(id)) {
          missingRef.current.delete(id);
          continue;
        }

        const incoming = fetchedById.get(id);
        if (incoming) {
          missingRef.current.delete(id);
          seen.add(id);
          const prevBal = streamBalance(existing);
          const nextBal = streamBalance(incoming);
          if (nextBal > prevBal) {
            // Ignore stale pre-claim UTxO from a lagging replica.
            next.push(existing);
          } else {
            if (nextBal < prevBal) {
              balanceDrops.push({
                prev: existing,
                next: incoming,
                delta: prevBal - nextBal,
              });
            }
            next.push(incoming);
          }
        } else {
          const miss = missingRef.current.get(id);
          const count = (miss?.count ?? 0) + 1;
          const firstMissedAt = miss?.firstMissedAt ?? wallNow;
          if (
            count >= MISSING_POLLS_THRESHOLD &&
            wallNow - firstMissedAt >= MISSING_GRACE_MS
          ) {
            missingRef.current.delete(id);
            closedIdsRef.current.add(id);
            externallyClosed.push(existing);
          } else {
            missingRef.current.set(id, { count, firstMissedAt });
            seen.add(id);
            next.push(existing);
          }
        }
      }

      for (const [id, incoming] of fetchedById) {
        if (!seen.has(id)) {
          missingRef.current.delete(id);
          next.push(incoming);
        }
      }

      rawStreamsRef.current = next;
      setRawStreams(next);

      if (externallyClosed.length > 0) {
        setFrozenAtById((prevFrozen) => {
          let changed = false;
          const copy = { ...prevFrozen };
          for (const removed of externallyClosed) {
            if (removed.datum.streamId in copy) {
              delete copy[removed.datum.streamId];
              changed = true;
            }
          }
          return changed ? copy : prevFrozen;
        });
      }

      // Build bidirectional alerts for the connected wallet.
      const currentWallet = walletAddressRef.current;
      if (
        currentWallet &&
        (externallyClosed.length > 0 || balanceDrops.length > 0)
      ) {
        try {
          const cred = addressToCredential(currentWallet);
          const newAlerts: StreamEventAlert[] = [];

          // 1. Notify employer when beneficiary makes a partial claim.
          for (const drop of balanceDrops) {
            const d = drop.next.datum;
            const isEmployer =
              d.employer.type === cred.type && d.employer.hash === cred.hash;
            if (isEmployer) {
              newAlerts.push({
                id: `claim:${d.streamId}:${drop.next.utxo.input.txHash}`,
                kind: "partial_claim",
                streamId: d.streamId,
                counterparty: d.beneficiaryAddress.payment.hash,
                assetPolicy: d.assetPolicy,
                assetName: d.assetName,
                claimedDelta: drop.delta,
                remainingBalance: streamBalance(drop.next),
                detectedAtMs: syncedNow,
              });
            }
          }

          // 2. Notify beneficiary on external cancellation, and employer on final claim.
          for (const item of externallyClosed) {
            const d = item.datum;
            const viewAtClose = computeStreamView(item.utxo, d, syncedNow);
            const isBeneficiary =
              d.beneficiaryAddress.payment.type === cred.type &&
              d.beneficiaryAddress.payment.hash === cred.hash;
            const isEmployer =
              d.employer.type === cred.type && d.employer.hash === cred.hash;

            if (isBeneficiary) {
              const exact = await fetchExactCloseSplit(provider, policyId, d);
              const fallbackView = computeStreamView(
                item.utxo,
                d,
                syncedNow + CANCEL_VALIDITY_FORWARD_MS,
              );
              newAlerts.push({
                id: `cancel:${d.streamId}`,
                kind: "cancelled",
                streamId: d.streamId,
                counterparty: d.employer.hash,
                assetPolicy: d.assetPolicy,
                assetName: d.assetName,
                totalAmount: d.totalAmount,
                payoutAmount: exact?.payout ?? fallbackView.claimableAmount,
                previouslyClaimed: viewAtClose.claimedAmount,
                employerRefund: exact?.refund ?? fallbackView.unvestedAmount,
                detectedAtMs: syncedNow,
              });
            } else if (isEmployer) {
              newAlerts.push({
                id: `complete:${d.streamId}`,
                kind: "completed_claim",
                streamId: d.streamId,
                counterparty: d.beneficiaryAddress.payment.hash,
                assetPolicy: d.assetPolicy,
                assetName: d.assetName,
                finalPayout: viewAtClose.currentBalance,
                totalAmount: d.totalAmount,
                detectedAtMs: syncedNow,
              });
            }
          }

          if (newAlerts.length > 0) {
            setAlerts((prevAlerts) => {
              const existingIds = new Set(prevAlerts.map((a) => a.id));
              const deduped = newAlerts.filter((a) => !existingIds.has(a.id));
              return deduped.length > 0
                ? [...deduped, ...prevAlerts]
                : prevAlerts;
            });
          }
        } catch {
          // Ignore malformed wallet address
        }
      }

      setError(null);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to load on-chain streams",
      );
    } finally {
      inFlightRef.current = false;
      setLoading(false);
    }
  }, [provider, scriptAddress, policyId]);

  useEffect(() => {
    if (!walletAddress) return;
    void refresh();
    const id = window.setInterval(() => {
      if (!document.hidden) void refresh();
    }, CHAIN_POLL_INTERVAL_MS);
    const onVisibilityChange = () => {
      if (!document.hidden) void refresh();
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [refresh, walletAddress]);

  const hasTickingStream = useMemo(
    () => rawStreams.some((item) => !(item.datum.streamId in frozenAtById)),
    [rawStreams, frozenAtById],
  );

  useEffect(() => {
    if (!hasTickingStream) return;
    const id = window.setInterval(
      () =>
        setNowMs((prevNow) =>
          Math.max(prevNow, Date.now() + clockOffsetRef.current),
        ),
      1000,
    );
    return () => window.clearInterval(id);
  }, [hasTickingStream]);

  const liveStreams = useMemo<LiveStreamItem[]>(
    () =>
      rawStreams.map((item) => {
        const frozenAtMs = frozenAtById[item.datum.streamId] ?? null;
        const effectiveNowMs = frozenAtMs ?? nowMs;
        return {
          utxo: item.utxo,
          view: computeStreamView(item.utxo, item.datum, effectiveNowMs),
          frozenAtMs,
        };
      }),
    [rawStreams, frozenAtById, nowMs],
  );

  const { outgoing, incoming } = useMemo<{
    outgoing: LiveStreamItem[];
    incoming: LiveStreamItem[];
  }>(() => {
    if (!walletAddress) return { outgoing: [], incoming: [] };
    try {
      const cred = addressToCredential(walletAddress);
      return {
        outgoing: filterByEmployer(liveStreams, cred) as LiveStreamItem[],
        incoming: filterByBeneficiary(liveStreams, cred) as LiveStreamItem[],
      };
    } catch {
      return { outgoing: [], incoming: [] };
    }
  }, [liveStreams, walletAddress]);

  return {
    outgoing,
    incoming,
    alerts,
    nowMs,
    loading,
    error,
    refresh,
    freezeStream,
    unfreezeStream,
    markStreamClosed,
    dismissAlert,
  };
}
