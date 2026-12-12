import { useState } from "react";
import type { BlockfrostProvider } from "@meshsdk/core";
import {
  CreateStreamInput,
  StreamPayrollContract,
  utxoAssetQuantity,
} from "hackaton-cardano-2026-off-chain";

import { formatTxError } from "../utils/errors";
import type { LiveStreamItem } from "./useStreams";

export type TxNotice =
  | { kind: "pending"; message: string; txHash: string }
  | { kind: "success"; message: string; txHash: string }
  | { kind: "error"; message: string };

type UseStreamActionsInput = {
  contract: StreamPayrollContract | null;
  provider: BlockfrostProvider | null;
  policyId: string | null;
  refresh: () => Promise<void>;
  freezeStream: (streamId: string, atMs?: number) => void;
  unfreezeStream: (streamId: string) => void;
  markStreamClosed: (streamId: string) => void;
};

/** Encapsulates Create, Claim, and Cancel transactions with confirmation polling. */
export function useStreamActions({
  contract,
  provider,
  policyId,
  refresh,
  freezeStream,
  unfreezeStream,
  markStreamClosed,
}: UseStreamActionsInput) {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState<TxNotice | null>(null);

  const waitForConfirmation = async (
    txHash: string,
    confirmedMsg: string,
    opts?: { closedStreamId?: string; checkClosedStreamId?: string },
  ) => {
    if (!provider) return;
    for (let i = 0; i < 25; i++) {
      await new Promise((r) => window.setTimeout(r, 4000));
      try {
        const utxos = await provider.fetchUTxOs(txHash);
        if (utxos.length > 0) {
          if (opts?.closedStreamId) {
            markStreamClosed(opts.closedStreamId);
          } else if (opts?.checkClosedStreamId && policyId) {
            const receiptUnit = policyId + opts.checkClosedStreamId;
            const stillOpen = utxos.some(
              (u) => utxoAssetQuantity(u, receiptUnit) === 1n,
            );
            if (!stillOpen) markStreamClosed(opts.checkClosedStreamId);
          }
          setNotice({ kind: "success", message: confirmedMsg, txHash });
          await refresh();
          return;
        }
      } catch {
        // Not indexed yet — keep polling
      }
    }
    if (opts?.closedStreamId) unfreezeStream(opts.closedStreamId);
    await refresh();
  };

  const handleCreate = async (input: CreateStreamInput) => {
    if (!contract) return;
    setBusyId("create");
    setNotice(null);
    try {
      const { tx } = await contract.createStream(input);
      await tx.sign();
      await tx.submit();
      setNotice({
        kind: "pending",
        message: "Stream submitted — confirming on Cardano (~20s)...",
        txHash: tx.txHash,
      });
      void waitForConfirmation(tx.txHash, "Stream confirmed on-chain!");
    } catch (err) {
      setNotice({
        kind: "error",
        message: formatTxError(err, "Create stream failed"),
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleClaim = async (item: LiveStreamItem) => {
    if (!contract) return;
    setBusyId(item.view.txHash);
    setNotice(null);
    try {
      const tx = await contract.claimStream(item.utxo);
      await tx.sign();
      await tx.submit();
      setNotice({
        kind: "pending",
        message: "Claim submitted — confirming on Cardano (~20s)...",
        txHash: tx.txHash,
      });
      void waitForConfirmation(tx.txHash, "Claim confirmed on-chain!", {
        checkClosedStreamId: item.view.datum.streamId,
      });
    } catch (err) {
      setNotice({
        kind: "error",
        message: formatTxError(err, "Claim failed"),
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleCancel = async (item: LiveStreamItem) => {
    if (!contract) return;
    const streamId = item.view.datum.streamId;
    setBusyId(item.view.txHash);
    setNotice(null);
    try {
      const tx = await contract.cancelStream(item.utxo);
      await tx.sign();
      await tx.submit();
      freezeStream(streamId);
      setNotice({
        kind: "pending",
        message: "Cancel submitted — confirming on Cardano (~20s)...",
        txHash: tx.txHash,
      });
      void waitForConfirmation(tx.txHash, "Stream cancelled on-chain!", {
        closedStreamId: streamId,
      });
    } catch (err) {
      setNotice({
        kind: "error",
        message: formatTxError(err, "Cancel failed"),
      });
    } finally {
      setBusyId(null);
    }
  };

  return { busyId, notice, handleCreate, handleClaim, handleCancel };
}
