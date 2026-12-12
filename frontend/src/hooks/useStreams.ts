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
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inFlightRef = useRef(false);
  const missingRef = useRef<Map<string, MissingEntry>>(new Map());
  const closedIdsRef = useRef<Set<string>>(new Set());

  /**
   * Immediately remove a stream whose close/cancel tx was confirmed on-chain,
   * and ignore stale UTxOs for it if a lagging indexer replica returns it later.
   * Safe permanently because `streamId` is one-shot unique per seed UTxO.
   */
  const markStreamClosed = useCallback((streamId: string) => {
    closedIdsRef.current.add(streamId);
    missingRef.current.delete(streamId);
    setRawStreams((prev) =>
      prev.filter((item) => item.datum.streamId !== streamId),
    );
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

      const now = Date.now();
      setRawStreams((prev) => {
        const next: RawStream[] = [];
        const seen = new Set<string>();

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

        return next;
      });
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
    return () => window.clearInterval(id);
  }, [refresh, walletAddress]);

  useEffect(() => {
    if (rawStreams.length === 0) return;
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [rawStreams.length]);

  const liveStreams = useMemo<LiveStreamItem[]>(
    () =>
      rawStreams.map((item) => ({
        utxo: item.utxo,
        view: computeStreamView(item.utxo, item.datum, nowMs),
      })),
    [rawStreams, nowMs],
  );

  const { outgoing, incoming } = useMemo(() => {
    if (!walletAddress) return { outgoing: [], incoming: [] };
    try {
      const cred = addressToCredential(walletAddress);
      return {
        outgoing: filterByEmployer(liveStreams, cred),
        incoming: filterByBeneficiary(liveStreams, cred),
      };
    } catch {
      return { outgoing: [], incoming: [] };
    }
  }, [liveStreams, walletAddress]);

  return {
    outgoing,
    incoming,
    nowMs,
    loading,
    error,
    refresh,
    markStreamClosed,
  };
}
