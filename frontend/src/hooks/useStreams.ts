import { useCallback, useEffect, useMemo, useState } from "react";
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

/**
 * Queries authenticated streams from chain and recomputes live vesting views
 * every second in memory without hitting the indexer on every tick.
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

  const refresh = useCallback(async () => {
    if (!provider || !scriptAddress || !policyId) return;
    setLoading(true);
    setError(null);
    try {
      const active = await fetchActiveStreams(provider, scriptAddress, policyId);
      setRawStreams(active.map((a) => ({ utxo: a.utxo, datum: a.view.datum })));
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to load on-chain streams",
      );
    } finally {
      setLoading(false);
    }
  }, [provider, scriptAddress, policyId]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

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
