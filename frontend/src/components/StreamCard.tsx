import { ArrowDownToLine, ExternalLink, XCircle } from "lucide-react";
import { streamAddressToBech32 } from "hackaton-cardano-2026-off-chain";

import { explorerTxUrl, NETWORK_ID } from "../config";
import {
  assetLabel,
  formatAmount,
  formatTimeRemaining,
  truncateMiddle,
} from "../format";
import type { LiveStreamItem } from "../hooks/useStreams";

type StreamCardProps = {
  item: LiveStreamItem;
  role: "employer" | "beneficiary";
  nowMs: number;
  busy: boolean;
  onAction: (item: LiveStreamItem) => Promise<void>;
};

export function StreamCard({
  item,
  role,
  nowMs,
  busy,
  onAction,
}: StreamCardProps) {
  const { view } = item;
  const { datum } = view;
  const isAda = datum.assetPolicy === "";
  const symbol = assetLabel(datum.assetPolicy, datum.assetName);
  const counterparty =
    role === "employer"
      ? streamAddressToBech32(datum.beneficiaryAddress, NETWORK_ID)
      : datum.employer.hash;
  const isCancelling = item.frozenAtMs !== null;
  const effectiveNowMs = item.frozenAtMs ?? nowMs;
  const canClaim =
    role === "beneficiary" && !isCancelling && view.claimableAmount > 0n;

  const claimedPct =
    datum.totalAmount > 0n
      ? Math.min(
          100,
          Number((view.claimedAmount * 10_000n) / datum.totalAmount) / 100,
        )
      : 0;
  const vestedPct = Math.min(100, Math.max(0, view.progressPct));

  return (
    <article className="rounded-2xl border border-border bg-card p-5 transition-colors duration-200 hover:border-border/80">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <span className="rounded-md bg-muted px-2 py-0.5 font-mono text-xs font-medium text-fg">
              {symbol}
            </span>
            <span
              className={`text-xs ${
                isCancelling ? "font-medium text-danger" : "text-fg-muted"
              }`}
            >
              {isCancelling
                ? "Cancelling (clock paused)"
                : formatTimeRemaining(datum.endTime, effectiveNowMs)}
            </span>
          </div>
          <p className="mt-2 font-mono text-xs text-fg-muted">
            {role === "employer" ? "To: " : "From key: "}
            <span className="text-fg">{truncateMiddle(counterparty, 12, 8)}</span>
          </p>
        </div>

        <a
          href={explorerTxUrl(view.txHash)}
          target="_blank"
          rel="noreferrer"
          className="inline-flex cursor-pointer items-center gap-1 font-mono text-xs text-fg-muted transition-colors hover:text-primary"
        >
          <span>{truncateMiddle(view.txHash, 8, 6)}</span>
          <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
        </a>
      </div>

      {/* Dual progress bar: claimed (green) inside vested (amber) */}
      <div className="mt-4">
        <div className="mb-1.5 flex items-baseline justify-between font-mono text-xs tabular-nums">
          <span className="text-fg-muted">
            Vested:{" "}
            <strong className="text-fg">
              {formatAmount(view.vestedAmount, isAda)} /{" "}
              {formatAmount(datum.totalAmount, isAda)} {symbol}
            </strong>
          </span>
          <span className="font-semibold text-primary">
            {vestedPct.toFixed(1)}%
          </span>
        </div>
        <div className="relative h-2 w-full overflow-hidden rounded-full bg-bg">
          <div
            className="absolute inset-y-0 left-0 rounded-full bg-primary transition-[width] duration-300"
            style={{ width: `${vestedPct}%` }}
          />
          {claimedPct > 0 && (
            <div
              className="absolute inset-y-0 left-0 rounded-full bg-success transition-[width] duration-300"
              style={{ width: `${claimedPct}%` }}
            />
          )}
        </div>
      </div>

      {/* Synced metrics (identical on employer & beneficiary views) + action */}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
        <div className="flex flex-wrap gap-5 font-mono text-xs tabular-nums">
          <div>
            <span className="block text-fg-muted">Claimed</span>
            <span className="text-sm font-medium text-fg">
              {formatAmount(view.claimedAmount, isAda)} {symbol}
            </span>
          </div>
          <div>
            <span className="block text-fg-muted">Claimable</span>
            <span className="text-sm font-semibold text-success">
              {formatAmount(view.claimableAmount, isAda)} {symbol}
            </span>
          </div>
          <div>
            <span className="block text-fg-muted">Remaining Locked</span>
            <span className="text-sm font-medium text-fg">
              {formatAmount(view.currentBalance, isAda)} {symbol}
            </span>
          </div>
        </div>

        {role === "beneficiary" ? (
          <button
            type="button"
            disabled={busy || !canClaim}
            onClick={() => void onAction(item)}
            className="inline-flex cursor-pointer items-center gap-2 rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-[#0F172A] transition-colors duration-200 hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          >
            <ArrowDownToLine className="h-3.5 w-3.5" aria-hidden="true" />
            <span>
              {busy
                ? "Signing..."
                : view.unvestedAmount === 0n
                  ? "Claim Final & Close"
                  : "Claim Available"}
            </span>
          </button>
        ) : (
          <button
            type="button"
            disabled={busy || isCancelling}
            onClick={() => void onAction(item)}
            className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-danger/40 bg-danger/10 px-4 py-2 text-xs font-semibold text-danger transition-colors duration-200 hover:bg-danger/20 disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-danger"
          >
            <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
            <span>
              {busy
                ? "Signing..."
                : isCancelling
                  ? "Cancelling..."
                  : "Cancel Stream"}
            </span>
          </button>
        )}
      </div>
    </article>
  );
}
