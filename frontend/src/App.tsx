import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { ArrowDownLeft, ArrowUpRight, ExternalLink } from "lucide-react";
import { StreamPayrollContract } from "hackaton-cardano-2026-off-chain";

import { CreateStreamForm } from "./components/CreateStreamForm";
import { Header } from "./components/Header";
import { HeroConnect } from "./components/HeroConnect";
import { StatusBanners } from "./components/StatusBanners";
import { StreamCard } from "./components/StreamCard";
import {
  createBrowserProvider,
  explorerAddressUrl,
  FEE_BPS,
  getProtocolParams,
  getProtocolScripts,
  NETWORK,
  NETWORK_ID,
  TREASURY_ADDRESS,
} from "./config";
import { truncateMiddle } from "./format";
import { useStreamActions } from "./hooks/useStreamActions";
import { useStreams } from "./hooks/useStreams";
import { useWallet } from "./hooks/useWallet";

type Tab = "outgoing" | "incoming";

export function App() {
  const walletState = useWallet();
  const [tab, setTab] = useState<Tab>("outgoing");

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
    alerts,
    nowMs,
    error,
    refresh,
    freezeStream,
    unfreezeStream,
    markStreamClosed,
    dismissAlert,
  } = useStreams(
    provider,
    scripts?.scriptAddress ?? null,
    scripts?.policyId ?? null,
    walletState.address,
  );

  const { busyId, notice, handleCreate, handleClaim, handleCancel } =
    useStreamActions({
      contract,
      provider,
      policyId: scripts?.policyId ?? null,
      refresh,
      freezeStream,
      unfreezeStream,
      markStreamClosed,
    });

  const outgoingTabRef = useRef<HTMLButtonElement | null>(null);
  const incomingTabRef = useRef<HTMLButtonElement | null>(null);
  const [tabIndicator, setTabIndicator] = useState<{
    left: number;
    width: number;
    ready: boolean;
  }>({ left: 0, width: 0, ready: false });

  useLayoutEffect(() => {
    const activeEl =
      tab === "outgoing" ? outgoingTabRef.current : incomingTabRef.current;
    if (!activeEl) return;

    const update = () => {
      setTabIndicator({
        left: activeEl.offsetLeft,
        width: activeEl.offsetWidth,
        ready: true,
      });
    };

    update();
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, [tab, walletState.address, outgoing.length, incoming.length]);

  const handleTabChange = (nextTab: Tab) => {
    setTab(nextTab);
    void refresh();
  };

  return (
    <div className="min-h-screen bg-bg text-fg">
      <Header walletState={walletState} />

      <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
        <StatusBanners
          walletError={walletState.error}
          streamsError={error}
          notice={notice}
          alerts={alerts}
          onDismissAlert={dismissAlert}
        />

        {!walletState.address ? (
          <HeroConnect walletState={walletState} />
        ) : (
          <div className="space-y-6">
            <div
              role="tablist"
              aria-label="Stream views"
              className="relative flex items-center gap-6 border-b border-border"
            >
              <button
                ref={outgoingTabRef}
                type="button"
                role="tab"
                aria-selected={tab === "outgoing"}
                onClick={() => handleTabChange("outgoing")}
                className={`inline-flex cursor-pointer items-center gap-2 pb-3 text-xs font-semibold uppercase tracking-wider transition-colors duration-200 ${
                  tab === "outgoing"
                    ? "text-primary"
                    : "text-fg-muted hover:text-fg"
                }`}
              >
                <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
                <span>Outgoing Streams ({outgoing.length})</span>
              </button>
              <button
                ref={incomingTabRef}
                type="button"
                role="tab"
                aria-selected={tab === "incoming"}
                onClick={() => handleTabChange("incoming")}
                className={`inline-flex cursor-pointer items-center gap-2 pb-3 text-xs font-semibold uppercase tracking-wider transition-colors duration-200 ${
                  tab === "incoming"
                    ? "text-primary"
                    : "text-fg-muted hover:text-fg"
                }`}
              >
                <ArrowDownLeft className="h-4 w-4" aria-hidden="true" />
                <span>Incoming Streams ({incoming.length})</span>
              </button>
              {tabIndicator.ready && (
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute -bottom-px left-0 h-0.5 bg-primary transition-[transform,width] duration-300 ease-out"
                  style={{
                    transform: `translateX(${tabIndicator.left}px)`,
                    width: `${tabIndicator.width}px`,
                  }}
                />
              )}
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
                <div className="space-y-3 lg:col-span-7">
                  <h2 className="font-mono text-xs font-semibold uppercase tracking-[0.14em] text-fg-muted">
                    Active Outgoing Streams
                  </h2>
                  {outgoing.length === 0 ? (
                    <div className="border border-dashed border-border bg-card/50 p-10 text-center font-mono text-xs text-fg-muted">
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
              <div className="space-y-3">
                <h2 className="font-mono text-xs font-semibold uppercase tracking-[0.14em] text-fg-muted">
                  Incoming Payment Streams
                </h2>
                {incoming.length === 0 ? (
                  <div className="border border-dashed border-border bg-card/50 p-10 text-center font-mono text-xs text-fg-muted">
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
