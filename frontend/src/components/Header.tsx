import { useState } from "react";
import { Check, Copy, LogOut, Wallet } from "lucide-react";

import { APP_NAME, NETWORK } from "../config";
import { truncateMiddle } from "../format";
import type { WalletState } from "../hooks/useWallet";

/** Custom geometric timepiece + flow-arc mark (sharp Swiss aesthetic). */
function BrandMark() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      className="h-5 w-5"
      aria-hidden="true"
    >
      {/* Chamfered octagonal dial frame */}
      <polygon
        points="7,2 17,2 22,7 22,17 17,22 7,22 2,17 2,7"
        stroke="currentColor"
        strokeWidth="1.5"
      />
      {/* Precision quarter ticks */}
      <path
        d="M12 4.5V6M12 18V19.5M4.5 12H6M18 12H19.5"
        stroke="currentColor"
        strokeWidth="1.25"
        opacity="0.55"
      />
      {/* Stream-flow hands (12 -> center -> 4 o'clock) */}
      <path
        d="M12 7.5V12L15.5 14"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="square"
      />
      <rect x="11.25" y="11.25" width="1.5" height="1.5" fill="currentColor" />
    </svg>
  );
}

type HeaderProps = {
  walletState: WalletState;
};

export function Header({ walletState }: HeaderProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    if (!walletState.address) return;
    await navigator.clipboard.writeText(walletState.address);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  return (
    <header className="sticky top-0 z-30 border-b border-border bg-bg/95 backdrop-blur-sm">
      <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-3 sm:px-6">
        <div className="flex items-center gap-3">
          <div className="flex h-8 w-8 items-center justify-center border border-primary/50 bg-primary/10 text-primary">
            <BrandMark />
          </div>
          <span className="font-display text-base font-semibold tracking-tight text-fg">
            {APP_NAME}
          </span>
        </div>

        <div className="relative flex items-center gap-2">
          {walletState.address ? (
            <>
              <button
                type="button"
                onClick={handleCopy}
                className="flex cursor-pointer items-center gap-2 border border-border bg-card px-3 py-1.5 font-mono text-xs text-fg transition-colors duration-150 hover:border-border-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                title="Copy wallet address"
              >
                <span className="h-1.5 w-1.5 bg-success" aria-hidden="true" />
                <span>{truncateMiddle(walletState.address, 10, 6)}</span>
                {copied ? (
                  <Check className="h-3.5 w-3.5 text-success" aria-hidden="true" />
                ) : (
                  <Copy className="h-3.5 w-3.5 text-fg-muted" aria-hidden="true" />
                )}
              </button>
              <button
                type="button"
                onClick={walletState.disconnect}
                aria-label="Disconnect wallet"
                className="flex cursor-pointer items-center justify-center border border-border bg-card p-1.5 text-fg-muted transition-colors duration-150 hover:border-danger/60 hover:text-danger focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
              >
                <LogOut className="h-4 w-4" aria-hidden="true" />
              </button>
            </>
          ) : (
            <div className="relative">
              <button
                type="button"
                onClick={() => setMenuOpen((o) => !o)}
                disabled={walletState.connecting}
                className="flex cursor-pointer items-center gap-2 bg-primary px-3.5 py-1.5 text-xs font-semibold uppercase tracking-wider text-[#090B0E] transition-colors duration-150 hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
              >
                <Wallet className="h-3.5 w-3.5" aria-hidden="true" />
                <span>
                  {walletState.connecting ? "Connecting..." : "Connect Wallet"}
                </span>
              </button>

              {menuOpen && (
                <div className="absolute right-0 mt-1.5 w-60 border border-border-strong bg-card p-1.5 shadow-2xl">
                  {walletState.installed.length === 0 ? (
                    <p className="px-3 py-2 text-xs text-fg-muted">
                      No CIP-30 wallet detected. Install Lace, Eternl, or Vespr
                      for {NETWORK}.
                    </p>
                  ) : (
                    walletState.installed.map((w) => (
                      <button
                        key={w.id}
                        type="button"
                        onClick={() => {
                          setMenuOpen(false);
                          void walletState.connect(w.id);
                        }}
                        className="flex w-full cursor-pointer items-center gap-3 px-3 py-2 text-left text-xs font-medium text-fg transition-colors duration-150 hover:bg-muted focus-visible:outline-2 focus-visible:outline-primary"
                      >
                        {w.icon && (
                          <img src={w.icon} alt="" className="h-4 w-4" />
                        )}
                        <span className="capitalize">{w.name}</span>
                      </button>
                    ))
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
