import { useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  CheckCircle2,
  ExternalLink,
  RefreshCw,
  Shield,
  Timer,
  Wallet,
  X,
} from "lucide-react";
import {
  CreateStreamInput,
  StreamPayrollContract,
  utxoAssetQuantity,
} from "hackaton-cardano-2026-off-chain";

import { CreateStreamForm } from "./components/CreateStreamForm";
import { Header } from "./components/Header";
import { StreamCard } from "./components/StreamCard";
import {
  APP_NAME,
  createBrowserProvider,
  explorerAddressUrl,
  explorerTxUrl,
  FEE_BPS,
  getProtocolParams,
  getProtocolScripts,
  hasProviderKey,
  NETWORK,
  NETWORK_ID,
  TREASURY_ADDRESS,
} from "./config";
import { assetLabel, formatAmount, truncateMiddle } from "./format";
import { LiveStreamItem, useStreams } from "./hooks/useStreams";
import { useWallet } from "./hooks/useWallet";

type Tab = "outgoing" | "incoming";

type TxNotice =
  | { kind: "pending"; message: string; txHash: string }
  | { kind: "success"; message: string; txHash: string }
  | { kind: "error"; message: string };

/** Unwrap nested MeshJS / Blockfrost error causes so the real ledger reason is visible. */
function formatTxError(err: unknown, fallback: string): string {
  console.error("[StreamPayroll tx error]", err);
  const parts: string[] = [];
  let cur: unknown = err;
  for (let depth = 0; depth < 5 && cur; depth++) {
    if (cur instanceof Error) {
      if (cur.message && !parts.includes(cur.message)) parts.push(cur.message);
      const anyErr = cur as unknown as Record<string, unknown>;
      if (typeof anyErr.details === "string") parts.push(anyErr.details);
      if (typeof anyErr.data === "string") parts.push(anyErr.data);
      cur = anyErr.cause;
    } else if (typeof cur === "string") {
      if (!parts.includes(cur)) parts.push(cur);
      break;
    } else if (typeof cur === "object") {
      try {
        const s = JSON.stringify(cur);
        if (s && s !== "{}" && !parts.includes(s)) parts.push(s);
      } catch {
        // ignore
      }
      break;
    } else {
      break;
    }
  }
  return parts.length > 0 ? parts.join(" — ") : fallback;
}

export function App() {
  const walletState = useWallet();
  const [tab, setTab] = useState<Tab>("outgoing");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState<TxNotice | null>(null);

  const provider = useMemo(() => createBrowserProvider(), []);
  const scripts = useMemo(() => getProtocolScripts(), []);

  const contract = useMemo(() => {
    if (!provider || !walletState.wallet) return null;
    return new StreamPayrollContract({
      provider,
      network: NETWORK,
      wallet: walletState.wallet,
      params: getProtocolParams(),
      treasuryAddress: TREASURY_ADDRESS,
      networkId: NETWORK_ID,
    });
  }, [provider, walletState.wallet]);

  const {
    outgoing,
    incoming,
    cancelledIncoming,
    nowMs,
    error,
    refresh,
    freezeStream,
    unfreezeStream,
    markStreamClosed,
    dismissCancelledAlert,
  } = useStreams(
    provider,
    scripts?.scriptAddress ?? null,
    scripts?.policyId ?? null,
    walletState.address,
  );

  const handleTabChange = (nextTab: Tab) => {
    setTab(nextTab);
    void refresh();
  };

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
          } else if (opts?.checkClosedStreamId && scripts?.policyId) {
            const receiptUnit = scripts.policyId + opts.checkClosedStreamId;
            const stillOpen = utxos.some(
              (u) => utxoAssetQuantity(u, receiptUnit) === 1n,
            );
            if (!stillOpen) {
              markStreamClosed(opts.checkClosedStreamId);
            }
          }
          setNotice({ kind: "success", message: confirmedMsg, txHash });
          await refresh();
          return;
        }
      } catch {
        // Not indexed yet — keep polling
      }
    }
    if (opts?.closedStreamId) {
      unfreezeStream(opts.closedStreamId);
    }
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

  return (
    <div className="min-h-screen bg-bg text-fg">
      <Header walletState={walletState} />

      <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
        {/* Missing preprod provider key warning */}
        {!hasProviderKey() && (
          <div className="mb-6 flex items-start gap-3 rounded-xl border border-primary/40 bg-primary/10 p-4 text-sm text-fg">
            <AlertTriangle
              className="mt-0.5 h-5 w-5 shrink-0 text-primary"
              aria-hidden="true"
            />
            <div>
              <p className="font-semibold">Preprod provider key not configured</p>
              <p className="mt-0.5 text-fg-muted">
                Copy <code className="font-mono text-fg">.env.example</code> to{" "}
                <code className="font-mono text-fg">.env.local</code> and set{" "}
                <code className="font-mono text-fg">DEMETER_API_KEY</code> or{" "}
                <code className="font-mono text-fg">BLOCKFROST_PROJECT_ID</code>{" "}
                for <code className="font-mono text-fg">{NETWORK}</code>, then
                restart <code className="font-mono text-fg">just frontend</code>.
              </p>
            </div>
          </div>
        )}

        {/* Wallet / tx status notices */}
        {(walletState.error ||
          error ||
          notice ||
          cancelledIncoming.length > 0) && (
          <div className="mb-6 space-y-2">
            {(walletState.error || error) && (
              <div className="rounded-xl border border-danger/40 bg-danger/10 p-4 text-sm text-danger">
                {walletState.error ?? error}
              </div>
            )}
            {cancelledIncoming.map((alert) => {
              const isAda = alert.assetPolicy === "";
              const symbol = assetLabel(alert.assetPolicy, alert.assetName);
              return (
                <div
                  key={alert.streamId}
                  role="status"
                  className="flex items-start justify-between gap-3 rounded-xl border border-primary/50 bg-primary/10 p-4 text-sm text-fg"
                >
                  <div className="flex items-start gap-2.5">
                    <AlertTriangle
                      className="mt-0.5 h-4 w-4 shrink-0 text-primary"
                      aria-hidden="true"
                    />
                    <div>
                      <p className="font-semibold text-primary">
                        Payment stream cancelled by employer
                      </p>
                      <p className="mt-0.5 text-xs text-fg-muted">
                        Your employer (
                        <span className="font-mono text-fg">
                          {truncateMiddle(alert.employerHash, 10, 6)}
                        </span>
                        ) cancelled the{" "}
                        <span className="font-mono text-fg">
                          {formatAmount(alert.totalAmount, isAda)} {symbol}
                        </span>{" "}
                        stream. Any accrued balance up to cancellation was
                        automatically sent to your wallet.
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => dismissCancelledAlert(alert.streamId)}
                    aria-label="Dismiss cancellation notice"
                    className="cursor-pointer rounded-md p-1 text-fg-muted transition-colors hover:bg-bg/50 hover:text-fg"
                  >
                    <X className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
              );
            })}
            {notice && (
              <div
                className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border p-4 text-sm ${
                  notice.kind === "success"
                    ? "border-success/40 bg-success/10 text-success"
                    : notice.kind === "pending"
                      ? "border-primary/40 bg-primary/10 text-primary"
                      : "border-danger/40 bg-danger/10 text-danger"
                }`}
              >
                <div className="flex items-center gap-2 break-all">
                  {notice.kind === "pending" ? (
                    <RefreshCw
                      className="h-4 w-4 shrink-0 animate-spin"
                      aria-hidden="true"
                    />
                  ) : (
                    <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                  )}
                  <span>{notice.message}</span>
                </div>
                {(notice.kind === "success" || notice.kind === "pending") && (
                  <a
                    href={explorerTxUrl(notice.txHash)}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 font-mono text-xs underline"
                  >
                    <span>View on Cardanoscan</span>
                    <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                  </a>
                )}
              </div>
            )}
          </div>
        )}

        {!walletState.address ? (
          /* Disconnected Hero View */
          <section className="mx-auto max-w-3xl py-10">
            <div className="rounded-3xl border border-border bg-card p-8 sm:p-10">
              <span className="inline-flex items-center gap-2 rounded-full border border-primary/30 bg-primary/10 px-3 py-1 font-mono text-xs text-primary">
                Cardano Plutus V3 · ContractsLibrary Powered
              </span>
              <h1 className="mt-5 font-display text-3xl font-bold tracking-tight text-fg sm:text-4xl">
                Continuous on-chain payroll with atomic fair cancellation.
              </h1>
              <p className="mt-4 text-base leading-relaxed text-fg-muted">
                {APP_NAME} locks contract budgets in a verified Cardano
                validator. Contributors withdraw accrued earnings any second;
                employers can cancel early and split funds down to the second.
              </p>

              <div className="mt-8 grid gap-4 sm:grid-cols-3">
                <div className="rounded-xl border border-border bg-bg p-4">
                  <Timer className="h-5 w-5 text-primary" aria-hidden="true" />
                  <h2 className="mt-3 text-sm font-semibold text-fg">
                    Linear Vesting
                  </h2>
                  <p className="mt-1 text-xs text-fg-muted">
                    Composed directly from ContractsLibrary&apos;s immutable
                    linear vesting formula.
                  </p>
                </div>
                <div className="rounded-xl border border-border bg-bg p-4">
                  <Shield className="h-5 w-5 text-primary" aria-hidden="true" />
                  <h2 className="mt-3 text-sm font-semibold text-fg">
                    Fair Split Cancel
                  </h2>
                  <p className="mt-1 text-xs text-fg-muted">
                    Symmetric clock bounds guarantee neither side can manipulate
                    accrued wages.
                  </p>
                </div>
                <div className="rounded-xl border border-border bg-bg p-4">
                  <Wallet className="h-5 w-5 text-primary" aria-hidden="true" />
                  <h2 className="mt-3 text-sm font-semibold text-fg">
                    {(FEE_BPS / 100).toFixed(1)}% On-Chain Fee
                  </h2>
                  <p className="mt-1 text-xs text-fg-muted">
                    Enforced by a one-shot receipt NFT minting policy at stream
                    creation.
                  </p>
                </div>
              </div>

              <div className="mt-8 flex flex-wrap items-center gap-3">
                {walletState.installed.length > 0 ? (
                  walletState.installed.map((w) => (
                    <button
                      key={w.id}
                      type="button"
                      onClick={() => void walletState.connect(w.id)}
                      disabled={walletState.connecting}
                      className="inline-flex cursor-pointer items-center gap-2.5 rounded-xl bg-primary px-5 py-3 text-sm font-semibold text-[#0F172A] transition-colors duration-200 hover:bg-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                    >
                      {w.icon && (
                        <img src={w.icon} alt="" className="h-4 w-4 rounded" />
                      )}
                      <span>Connect {w.name}</span>
                    </button>
                  ))
                ) : (
                  <p className="text-sm text-fg-muted">
                    Install a CIP-30 wallet extension (Lace, Eternl, or Vespr)
                    switched to <strong className="text-fg">{NETWORK}</strong>{" "}
                    to get started.
                  </p>
                )}
              </div>
            </div>
          </section>
        ) : (
          /* Connected Two-Tab Dashboard */
          <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="inline-flex rounded-xl border border-border bg-card p-1">
                <button
                  type="button"
                  onClick={() => handleTabChange("outgoing")}
                  className={`inline-flex cursor-pointer items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium transition-colors ${
                    tab === "outgoing"
                      ? "bg-primary text-[#0F172A]"
                      : "text-fg-muted hover:text-fg"
                  }`}
                >
                  <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
                  <span>Outgoing Streams ({outgoing.length})</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleTabChange("incoming")}
                  className={`inline-flex cursor-pointer items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium transition-colors ${
                    tab === "incoming"
                      ? "bg-primary text-[#0F172A]"
                      : "text-fg-muted hover:text-fg"
                  }`}
                >
                  <ArrowDownLeft className="h-4 w-4" aria-hidden="true" />
                  <span>Incoming Streams ({incoming.length})</span>
                </button>
              </div>
            </div>

            {tab === "outgoing" ? (
              <div className="grid gap-6 lg:grid-cols-12">
                <div className="lg:col-span-5">
                  <CreateStreamForm
                    disabled={!contract}
                    submitting={busyId === "create"}
                    onCreate={handleCreate}
                  />
                </div>
                <div className="space-y-4 lg:col-span-7">
                  <h2 className="font-display text-base font-semibold text-fg">
                    Active Outgoing Streams
                  </h2>
                  {outgoing.length === 0 ? (
                    <div className="rounded-2xl border border-dashed border-border bg-card/50 p-10 text-center text-sm text-fg-muted">
                      No active outgoing streams yet. Create your first payment
                      stream on the left.
                    </div>
                  ) : (
                    outgoing.map((item) => (
                      <StreamCard
                        key={`${item.view.txHash}#${item.view.outputIndex}`}
                        item={item}
                        role="employer"
                        nowMs={nowMs}
                        busy={busyId === item.view.txHash}
                        onAction={handleCancel}
                      />
                    ))
                  )}
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                <h2 className="font-display text-base font-semibold text-fg">
                  Incoming Payment Streams
                </h2>
                {incoming.length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-border bg-card/50 p-10 text-center text-sm text-fg-muted">
                    No incoming streams found for your connected address yet.
                    Copy your address from the top bar and share it with your
                    employer.
                  </div>
                ) : (
                  <div className="grid gap-4 md:grid-cols-2">
                    {incoming.map((item) => (
                      <StreamCard
                        key={`${item.view.txHash}#${item.view.outputIndex}`}
                        item={item}
                        role="beneficiary"
                        nowMs={nowMs}
                        busy={busyId === item.view.txHash}
                        onAction={handleClaim}
                      />
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* Transparent on-chain contract metadata footer */}
        {scripts && (
          <footer className="mt-12 flex flex-wrap items-center justify-between gap-3 border-t border-border pt-6 font-mono text-xs text-fg-muted">
            <div className="flex flex-wrap items-center gap-4">
              <span>
                Policy:{" "}
                <strong className="text-fg">
                  {truncateMiddle(scripts.policyId, 10, 8)}
                </strong>
              </span>
              <a
                href={explorerAddressUrl(scripts.scriptAddress)}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 hover:text-primary"
              >
                <span>
                  Script: {truncateMiddle(scripts.scriptAddress, 12, 8)}
                </span>
                <ExternalLink className="h-3 w-3" aria-hidden="true" />
              </a>
            </div>
            <span>
              Treasury: {truncateMiddle(TREASURY_ADDRESS, 10, 6)} ({FEE_BPS / 100}%)
            </span>
          </footer>
        )}
      </main>
    </div>
  );
}
