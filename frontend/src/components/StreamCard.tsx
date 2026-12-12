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
    <article className="border border-border bg-card transition-colors duration-150 hover:border-border-strong">
      {/* Header row */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-3">
        <div className="flex items-center gap-3">
          <span className="border border-border bg-muted px-2 py-0.5 font-mono text-[11px] font-semibold text-fg">
            {symbol}
          </span>
          <span className="font-mono text-xs text-fg-muted">
            {role === "employer" ? "TO " : "FROM "}
            <span className="text-fg">{truncateMiddle(counterparty, 12, 8)}</span>
          </span>
        </div>

        <div className="flex items-center gap-3 font-mono text-xs">
          <span
            className={
              isCancelling ? "font-medium text-danger" : "text-fg-muted"
            }
          >
            {isCancelling
              ? "CANCELLING"
              : formatTimeRemaining(datum.endTime, effectiveNowMs)}
          </span>
          <a
            href={explorerTxUrl(view.txHash)}
            target="_blank"
            rel="noreferrer"
            className="inline-flex cursor-pointer items-center gap-1 text-fg-muted transition-colors hover:text-primary"
          >
            <span>{truncateMiddle(view.txHash, 8, 6)}</span>
            <ExternalLink className="h-3 w-3" aria-hidden="true" />
          </a>
        </div>
      </div>

      {/* Linear progress bar */}
      <div className="px-5 pt-4 pb-3">
        <div className="mb-2 flex items-baseline justify-between font-mono text-xs tabular-nums">
          <span className="text-fg-muted">
            VESTED{" "}
            <strong className="ml-1 text-sm text-fg">
              {formatAmount(view.vestedAmount, isAda)}
            </strong>{" "}
            / {formatAmount(datum.totalAmount, isAda)} {symbol}
          </span>
          <span className="font-semibold text-primary">
            {vestedPct.toFixed(1)}%
          </span>
        </div>
        <div className="relative h-1.5 w-full overflow-hidden bg-surface">
          <div
            className="absolute inset-y-0 left-0 bg-primary transition-[width] duration-300"
            style={{ width: `${vestedPct}%` }}
          />
          {claimedPct > 0 && (
            <div
              className="absolute inset-y-0 left-0 bg-success transition-[width] duration-300"
              style={{ width: `${claimedPct}%` }}
            />
          )}
        </div>
      </div>

      {/* Synced 3-column metrics + action */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-t border-border px-5 py-3.5">
        <div className="grid grid-cols-3 gap-6 font-mono text-xs tabular-nums">
          <div>
            <span className="block text-[10px] uppercase tracking-[0.12em] text-fg-muted">
              Claimed
            </span>
            <span className="mt-0.5 block text-sm font-medium text-fg">
              {formatAmount(view.claimedAmount, isAda)}
            </span>
          </div>
          <div>
            <span className="block text-[10px] uppercase tracking-[0.12em] text-fg-muted">
              Claimable
            </span>
            <span className="mt-0.5 block text-sm font-semibold text-success">
              {formatAmount(view.claimableAmount, isAda)}
            </span>
          </div>
          <div>
            <span className="block text-[10px] uppercase tracking-[0.12em] text-fg-muted">
              Locked
            </span>
            <span className="mt-0.5 block text-sm font-medium text-fg">
              {formatAmount(view.currentBalance, isAda)}
            </span>
          </div>
        </div>

        {role === "beneficiary" ? (
          <button
            type="button"
            disabled={busy || !canClaim}
            onClick={() => void onAction(item)}
            className="inline-flex cursor-pointer items-center gap-2 bg-primary px-4 py-2 text-xs font-semibold uppercase tracking-wider text-[#090B0E] transition-colors duration-150 hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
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
            className="inline-flex cursor-pointer items-center gap-2 border border-danger/50 bg-danger/10 px-4 py-2 text-xs font-semibold uppercase tracking-wider text-danger transition-colors duration-150 hover:bg-danger/20 disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-danger"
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
