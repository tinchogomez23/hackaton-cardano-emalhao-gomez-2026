import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { BlockfrostProvider, UTxO } from "@meshsdk/core";
import {
  addressToCredential,
  computeStreamView,
  fetchActiveStreams,
  filterByBeneficiary,
  filterByEmployer,
  StreamDatum,
  StreamView,
} from "hackaton-cardano-2026-off-chain";

export type LiveStreamItem = {
  utxo: UTxO;
  view: StreamView;
};

type RawStream = { utxo: UTxO; datum: StreamDatum };

/** Automatic chain polling interval (ms). */
const CHAIN_POLL_INTERVAL_MS = 4_000;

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

  const refresh = useCallback(async () => {
    if (!provider || !scriptAddress || !policyId || inFlightRef.current) return;
    inFlightRef.current = true;
    setLoading(true);
    try {
      const active = await fetchActiveStreams(provider, scriptAddress, policyId);
      setRawStreams(active.map((a) => ({ utxo: a.utxo, datum: a.view.datum })));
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

  return { outgoing, incoming, nowMs, loading, error, refresh };
}
