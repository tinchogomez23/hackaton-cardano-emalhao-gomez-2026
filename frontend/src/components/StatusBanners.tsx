import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  RefreshCw,
  X,
} from "lucide-react";

import { explorerTxUrl, hasProviderKey, NETWORK } from "../config";
import { assetLabel, formatAmount, truncateMiddle } from "../format";
import type { TxNotice } from "../hooks/useStreamActions";
import type { StreamEventAlert } from "../hooks/useStreams";

type StatusBannersProps = {
  walletError: string | null;
  streamsError: string | null;
  notice: TxNotice | null;
  alerts: StreamEventAlert[];
  onDismissAlert: (alertId: string) => void;
};

export function StatusBanners({
  walletError,
  streamsError,
  notice,
  alerts,
  onDismissAlert,
}: StatusBannersProps) {
  const showMissingKey = !hasProviderKey();
  const hasAny =
    showMissingKey ||
    Boolean(walletError) ||
    Boolean(streamsError) ||
    Boolean(notice) ||
    alerts.length > 0;

  if (!hasAny) return null;

  return (
    <div className="mb-6 space-y-2">
      {showMissingKey && (
        <div className="flex items-start gap-3 border border-primary/40 border-l-2 border-l-primary bg-card p-4 text-sm text-fg">
          <AlertTriangle
            className="mt-0.5 h-4 w-4 shrink-0 text-primary"
            aria-hidden="true"
          />
          <div>
            <p className="font-mono text-xs font-semibold uppercase tracking-wider text-primary">
              Preprod provider key not configured
            </p>
            <p className="mt-1 text-xs text-fg-muted">
              Copy <code className="font-mono text-fg">.env.example</code> to{" "}
              <code className="font-mono text-fg">.env.local</code> and set{" "}
              <code className="font-mono text-fg">DEMETER_API_KEY</code> for{" "}
              <code className="font-mono text-fg">{NETWORK}</code>, then restart{" "}
              <code className="font-mono text-fg">just frontend</code>.
            </p>
          </div>
        </div>
      )}

      {(walletError || streamsError) && (
        <div className="border border-danger/40 border-l-2 border-l-danger bg-card p-4 font-mono text-xs text-danger">
          {walletError ?? streamsError}
        </div>
      )}

      {alerts.map((alert) => {
        const isAda = alert.assetPolicy === "";
        const symbol = assetLabel(alert.assetPolicy, alert.assetName);

        if (alert.kind === "cancelled") {
          return (
            <div
              key={alert.id}
              role="status"
              className="flex items-start justify-between gap-3 border border-border border-l-2 border-l-primary bg-card p-4 text-sm text-fg"
            >
              <div className="flex items-start gap-2.5">
                <AlertTriangle
                  className="mt-0.5 h-4 w-4 shrink-0 text-primary"
                  aria-hidden="true"
                />
                <div>
                  <p className="font-mono text-xs font-semibold uppercase tracking-wider text-primary">
                    Stream cancelled by employer
                  </p>
                  <p className="mt-1 text-xs leading-relaxed text-fg-muted">
                    Employer{" "}
                    <span className="font-mono text-fg">
                      {truncateMiddle(alert.counterparty, 10, 6)}
                    </span>{" "}
                    cancelled the{" "}
                    <span className="font-mono text-fg">
                      {formatAmount(alert.totalAmount, isAda)} {symbol}
                    </span>{" "}
                    stream. Final payout sent to your wallet:{" "}
                    <strong className="font-mono text-success">
                      {formatAmount(alert.payoutAmount, isAda)} {symbol}
                    </strong>
                    {alert.previouslyClaimed > 0n && (
                      <>
                        {" "}
                        (previously claimed:{" "}
                        <span className="font-mono text-fg">
                          {formatAmount(alert.previouslyClaimed, isAda)} {symbol}
                        </span>
                        )
                      </>
                    )}
                    . Unvested refund to employer:{" "}
                    <span className="font-mono text-fg">
                      {formatAmount(alert.employerRefund, isAda)} {symbol}
                    </span>
                    .
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => onDismissAlert(alert.id)}
                aria-label="Dismiss alert"
                className="cursor-pointer p-1 text-fg-muted transition-colors hover:text-fg"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          );
        }

        if (alert.kind === "partial_claim") {
          return (
            <div
              key={alert.id}
              role="status"
              className="flex items-start justify-between gap-3 border border-border border-l-2 border-l-success bg-card p-4 text-sm text-fg"
            >
              <div className="flex items-start gap-2.5">
                <CheckCircle2
                  className="mt-0.5 h-4 w-4 shrink-0 text-success"
                  aria-hidden="true"
                />
                <div>
                  <p className="font-mono text-xs font-semibold uppercase tracking-wider text-success">
                    Beneficiary claimed funds
                  </p>
                  <p className="mt-1 text-xs text-fg-muted">
                    Beneficiary{" "}
                    <span className="font-mono text-fg">
                      {truncateMiddle(alert.counterparty, 10, 6)}
                    </span>{" "}
                    withdrew{" "}
                    <strong className="font-mono text-fg">
                      {formatAmount(alert.claimedDelta, isAda)} {symbol}
                    </strong>
                    . Remaining locked:{" "}
                    <span className="font-mono text-fg">
                      {formatAmount(alert.remainingBalance, isAda)} {symbol}
                    </span>
                    .
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => onDismissAlert(alert.id)}
                aria-label="Dismiss alert"
                className="cursor-pointer p-1 text-fg-muted transition-colors hover:text-fg"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          );
        }

        return (
          <div
            key={alert.id}
            role="status"
            className="flex items-start justify-between gap-3 border border-border border-l-2 border-l-success bg-card p-4 text-sm text-fg"
          >
            <div className="flex items-start gap-2.5">
              <CheckCircle2
                className="mt-0.5 h-4 w-4 shrink-0 text-success"
                aria-hidden="true"
              />
              <div>
                <p className="font-mono text-xs font-semibold uppercase tracking-wider text-success">
                  Stream completed &amp; fully claimed
                </p>
                <p className="mt-1 text-xs text-fg-muted">
                  Beneficiary{" "}
                  <span className="font-mono text-fg">
                    {truncateMiddle(alert.counterparty, 10, 6)}
                  </span>{" "}
                  completed the final claim (
                  <strong className="font-mono text-fg">
                    {formatAmount(alert.finalPayout, isAda)} {symbol}
                  </strong>
                  ) of the{" "}
                  <span className="font-mono text-fg">
                    {formatAmount(alert.totalAmount, isAda)} {symbol}
                  </span>{" "}
                  stream.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => onDismissAlert(alert.id)}
              aria-label="Dismiss alert"
              className="cursor-pointer p-1 text-fg-muted transition-colors hover:text-fg"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        );
      })}

      {notice && (
        <div
          className={`flex flex-wrap items-center justify-between gap-2 border border-border border-l-2 bg-card p-4 text-xs ${
            notice.kind === "success"
              ? "border-l-success text-success"
              : notice.kind === "pending"
                ? "border-l-primary text-primary"
                : "border-l-danger text-danger"
          }`}
        >
          <div className="flex items-center gap-2 break-all font-mono">
            {notice.kind === "pending" ? (
              <RefreshCw
                className="h-3.5 w-3.5 shrink-0 animate-spin"
                aria-hidden="true"
              />
            ) : (
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            )}
            <span>{notice.message}</span>
          </div>
          {(notice.kind === "success" || notice.kind === "pending") && (
            <a
              href={explorerTxUrl(notice.txHash)}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 font-mono text-xs underline underline-offset-4"
            >
              <span>Cardanoscan</span>
              <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
            </a>
          )}
        </div>
      )}
    </div>
  );
}
