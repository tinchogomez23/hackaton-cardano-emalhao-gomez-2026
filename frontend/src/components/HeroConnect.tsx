import { ArrowRight } from "lucide-react";

import { APP_NAME, FEE_BPS, NETWORK } from "../config";
import type { WalletState } from "../hooks/useWallet";

type HeroConnectProps = {
  walletState: WalletState;
};

export function HeroConnect({ walletState }: HeroConnectProps) {
  return (
    <section className="mx-auto max-w-4xl py-12">
      <div className="border border-border bg-card">
        <div className="border-b border-border px-6 py-4 sm:px-8">
          <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[11px] uppercase tracking-[0.14em] text-fg-muted">
            <span>Cardano · Plutus V3</span>
            <span className="text-primary">ContractsLibrary</span>
          </div>
        </div>

        <div className="p-6 sm:p-10">
          <h1 className="max-w-2xl font-display text-3xl font-semibold leading-tight tracking-tight text-fg sm:text-4xl">
            Continuous on-chain payroll with atomic fair cancellation.
          </h1>
          <p className="mt-4 max-w-2xl text-sm leading-relaxed text-fg-muted sm:text-base">
            {APP_NAME} locks contract budgets in a verified Cardano validator.
            Contributors withdraw accrued earnings at any second; employers can
            cancel early and split remaining funds deterministically.
          </p>

          <div className="mt-8 flex flex-wrap items-center gap-3">
            {walletState.installed.length > 0 ? (
              walletState.installed.map((w) => (
                <button
                  key={w.id}
                  type="button"
                  onClick={() => void walletState.connect(w.id)}
                  disabled={walletState.connecting}
                  className="inline-flex cursor-pointer items-center gap-2.5 bg-primary px-5 py-2.5 text-xs font-semibold uppercase tracking-wider text-[#090B0E] transition-colors duration-150 hover:bg-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                >
                  {w.icon && (
                    <img src={w.icon} alt="" className="h-4 w-4" />
                  )}
                  <span>Connect {w.name}</span>
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              ))
            ) : (
              <p className="font-mono text-xs text-fg-muted">
                Install a CIP-30 wallet extension (Lace, Eternl, or Vespr)
                switched to <strong className="text-fg">{NETWORK}</strong> to
                continue.
              </p>
            )}
          </div>
        </div>

        {/* Hairline Swiss specification strip */}
        <div className="grid divide-y divide-border border-t border-border sm:grid-cols-3 sm:divide-x sm:divide-y-0">
          <div className="p-5 sm:p-6">
            <span className="font-mono text-[10px] tracking-[0.14em] text-primary">
              01 / SCHEDULE
            </span>
            <h2 className="mt-2 font-display text-sm font-semibold text-fg">
              Linear Vesting
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-fg-muted">
              Immutable datum composed directly from ContractsLibrary&apos;s
              linear vesting primitive.
            </p>
          </div>
          <div className="p-5 sm:p-6">
            <span className="font-mono text-[10px] tracking-[0.14em] text-primary">
              02 / SETTLEMENT
            </span>
            <h2 className="mt-2 font-display text-sm font-semibold text-fg">
              Fair Split Cancel
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-fg-muted">
              Symmetric ledger clock bounds prevent either party from
              manipulating accrued wages.
            </p>
          </div>
          <div className="p-5 sm:p-6">
            <span className="font-mono text-[10px] tracking-[0.14em] text-primary">
              03 / PROTOCOL FEE
            </span>
            <h2 className="mt-2 font-display text-sm font-semibold text-fg">
              {(FEE_BPS / 100).toFixed(1)}% Enforced On-Chain
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-fg-muted">
              One-shot receipt NFT minting policy validates schedule integrity
              and treasury fee at creation.
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}
