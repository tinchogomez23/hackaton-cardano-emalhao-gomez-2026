import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { BlockfrostProvider, UTxO } from "@meshsdk/core";
import {
  addressToCredential,
  assetUnit,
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

export type CancelledStreamAlert = {
  streamId: string;
  employerHash: string;
  assetPolicy: string;
  assetName: string;
  totalAmount: bigint;
  detectedAtMs: number;
};

type RawStream = { utxo: UTxO; datum: StreamDatum };

type MissingEntry = { count: number; firstMissedAt: number };

/** Automatic chain polling interval (ms). */
const CHAIN_POLL_INTERVAL_MS = 4_000;

/**
 * Require a previously seen stream to be absent across at least 2 polls spanning
 * >= 3.5s before removing it from the UI. This prevents flicker caused by
 * load-balanced Blockfrost/Demeter replicas lagging 1 block behind or by
 * MeshJS's `BlockfrostProvider.fetchAddressUTxOs` returning `[]` on transient
 * HTTP errors (404/429/5xx).
 */
const MISSING_POLLS_THRESHOLD = 2;
const MISSING_GRACE_MS = 3_500;

function streamBalance(stream: RawStream): bigint {
  const unit = assetUnit(stream.datum.assetPolicy, stream.datum.assetName);
  return utxoAssetQuantity(stream.utxo, unit);
}

/**
 * Queries authenticated streams from chain every 4 seconds (and on demand,
 * e.g. on tab switches) and recomputes live vesting views every second in memory.
 */
export function useStreams(
  provider: BlockfrostProvider | null,
  scriptAddress: string | null,
  policyId: string | null,
  walletAddress: string | null,
) {
  const [rawStreams, setRawStreams] = useState<RawStream[]>([]);
  const [frozenAtById, setFrozenAtById] = useState<Record<string, number>>({});
  const [cancelledIncoming, setCancelledIncoming] = useState<
    CancelledStreamAlert[]
  >([]);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const inFlightRef = useRef(false);
  const rawStreamsRef = useRef<RawStream[]>([]);
  const missingRef = useRef<Map<string, MissingEntry>>(new Map());
  const closedIdsRef = useRef<Set<string>>(new Set());
  const walletAddressRef = useRef<string | null>(walletAddress);

  useEffect(() => {
    walletAddressRef.current = walletAddress;
    setCancelledIncoming([]);
  }, [walletAddress]);

  /** Freeze a stream's live clock/progress immediately (e.g. when Cancel is submitted). */
  const freezeStream = useCallback((streamId: string, atMs: number = Date.now()) => {
    setFrozenAtById((prev) =>
      streamId in prev ? prev : { ...prev, [streamId]: atMs },
    );
  }, []);

  /** Unfreeze a stream's clock (e.g. if a pending Cancel tx times out). */
  const unfreezeStream = useCallback((streamId: string) => {
    setFrozenAtById((prev) => {
      if (!(streamId in prev)) return prev;
      const copy = { ...prev };
      delete copy[streamId];
      return copy;
    });
  }, []);

  /** Dismiss a beneficiary cancellation notification banner. */
  const dismissCancelledAlert = useCallback((streamId: string) => {
    setCancelledIncoming((prev) =>
      prev.filter((alert) => alert.streamId !== streamId),
    );
  }, []);

  /**
   * Immediately remove a stream whose close/cancel tx was confirmed on-chain,
   * and ignore stale UTxOs for it if a lagging indexer replica returns it later.
   * Safe permanently because `streamId` is one-shot unique per seed UTxO.
   */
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
      const active = await fetchActiveStreams(provider, scriptAddress, policyId);
      const fetchedById = new Map<string, RawStream>();
      for (const item of active) {
        const id = item.view.datum.streamId;
        if (closedIdsRef.current.has(id)) continue;
        fetchedById.set(id, { utxo: item.utxo, datum: item.view.datum });
      }

      // Compute the merged list outside `setRawStreams` so React StrictMode's
      // double-invoked state updaters never double-mutate `missingRef`.
      const now = Date.now();
      const prev = rawStreamsRef.current;
      const next: RawStream[] = [];
      const seen = new Set<string>();
      const externallyClosed: RawStream[] = [];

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
          // Stream balance can only decrease on-chain (claims never add funds);
          // ignore a stale pre-claim UTxO returned by a lagging replica.
          const keepExisting =
            streamBalance(incoming) > streamBalance(existing);
          next.push(keepExisting ? existing : incoming);
        } else {
          const miss = missingRef.current.get(id);
          const count = (miss?.count ?? 0) + 1;
          const firstMissedAt = miss?.firstMissedAt ?? now;
          if (
            count >= MISSING_POLLS_THRESHOLD &&
            now - firstMissedAt >= MISSING_GRACE_MS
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

        // Notify the connected beneficiary when an incoming stream disappears
        // on-chain without being closed by this user (i.e. cancelled by employer).
        const currentWallet = walletAddressRef.current;
        if (currentWallet) {
          try {
            const cred = addressToCredential(currentWallet);
            const newAlerts: CancelledStreamAlert[] = externallyClosed
              .filter(
                (item) =>
                  item.datum.beneficiaryAddress.payment.type === cred.type &&
                  item.datum.beneficiaryAddress.payment.hash === cred.hash,
              )
              .map((item) => ({
                streamId: item.datum.streamId,
                employerHash: item.datum.employer.hash,
                assetPolicy: item.datum.assetPolicy,
                assetName: item.datum.assetName,
                totalAmount: item.datum.totalAmount,
                detectedAtMs: now,
              }));

            if (newAlerts.length > 0) {
              setCancelledIncoming((prevAlerts) => {
                const existingIds = new Set(prevAlerts.map((a) => a.streamId));
                const deduped = newAlerts.filter(
                  (a) => !existingIds.has(a.streamId),
                );
                return deduped.length > 0
                  ? [...deduped, ...prevAlerts]
                  : prevAlerts;
              });
            }
          } catch {
            // Ignore malformed wallet address
          }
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
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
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
    cancelledIncoming,
    nowMs,
    loading,
    error,
    refresh,
    freezeStream,
    unfreezeStream,
    markStreamClosed,
    dismissCancelledAlert,
  };
}
