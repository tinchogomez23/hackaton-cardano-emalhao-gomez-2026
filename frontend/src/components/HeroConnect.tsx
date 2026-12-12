import { Shield, Timer, Wallet } from "lucide-react";

import { APP_NAME, FEE_BPS, NETWORK } from "../config";
import type { WalletState } from "../hooks/useWallet";

type HeroConnectProps = {
  walletState: WalletState;
};

export function HeroConnect({ walletState }: HeroConnectProps) {
  return (
    <section className="mx-auto max-w-3xl py-10">
      <div className="rounded-3xl border border-border bg-card p-8 sm:p-10">
        <span className="inline-flex items-center gap-2 rounded-full border border-primary/30 bg-primary/10 px-3 py-1 font-mono text-xs text-primary">
          Cardano Plutus V3 · ContractsLibrary Powered
        </span>
        <h1 className="mt-5 font-display text-3xl font-bold tracking-tight text-fg sm:text-4xl">
          Continuous on-chain payroll with atomic fair cancellation.
        </h1>
        <p className="mt-4 text-base leading-relaxed text-fg-muted">
          {APP_NAME} locks contract budgets in a verified Cardano validator.
          Contributors withdraw accrued earnings any second; employers can
          cancel early and split funds down to the second.
        </p>

        <div className="mt-8 grid gap-4 sm:grid-cols-3">
          <div className="rounded-xl border border-border bg-bg p-4">
            <Timer className="h-5 w-5 text-primary" aria-hidden="true" />
            <h2 className="mt-3 text-sm font-semibold text-fg">
              Linear Vesting
            </h2>
            <p className="mt-1 text-xs text-fg-muted">
              Composed directly from ContractsLibrary&apos;s immutable linear
              vesting formula.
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
              switched to <strong className="text-fg">{NETWORK}</strong> to get
              started.
            </p>
          )}
        </div>
      </div>
    </section>
  );
}
