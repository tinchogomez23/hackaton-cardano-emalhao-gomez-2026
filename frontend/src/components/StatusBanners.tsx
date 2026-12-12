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
    <div className="mb-6 space-y-2.5">
      {showMissingKey && (
        <div className="flex items-start gap-3 rounded-xl border border-primary/40 bg-primary/10 p-4 text-sm text-fg">
          <AlertTriangle
            className="mt-0.5 h-5 w-5 shrink-0 text-primary"
            aria-hidden="true"
          />
          <div>
            <p className="font-semibold">Preprod provider key not configured</p>
            <p className="mt-0.5 text-fg-muted">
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
        <div className="rounded-xl border border-danger/40 bg-danger/10 p-4 text-sm text-danger">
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
              className="flex items-start justify-between gap-3 rounded-xl border border-primary/50 bg-primary/10 p-4 text-sm text-fg"
            >
              <div className="flex items-start gap-2.5">
                <AlertTriangle
                  className="mt-0.5 h-4 w-4 shrink-0 text-primary"
                  aria-hidden="true"
                />
                <div>
                  <p className="font-semibold text-primary">
                    Stream cancelled by employer
                  </p>
                  <p className="mt-0.5 text-xs text-fg-muted">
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
                      ~{formatAmount(alert.payoutAmount, isAda)} {symbol}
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
                      ~{formatAmount(alert.employerRefund, isAda)} {symbol}
                    </span>
                    .
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => onDismissAlert(alert.id)}
                aria-label="Dismiss alert"
                className="cursor-pointer rounded-md p-1 text-fg-muted transition-colors hover:bg-bg/50 hover:text-fg"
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
              className="flex items-start justify-between gap-3 rounded-xl border border-success/40 bg-success/10 p-4 text-sm text-fg"
            >
              <div className="flex items-start gap-2.5">
                <CheckCircle2
                  className="mt-0.5 h-4 w-4 shrink-0 text-success"
                  aria-hidden="true"
                />
                <div>
                  <p className="font-semibold text-success">
                    Beneficiary claimed funds
                  </p>
                  <p className="mt-0.5 text-xs text-fg-muted">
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
                className="cursor-pointer rounded-md p-1 text-fg-muted transition-colors hover:bg-bg/50 hover:text-fg"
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
            className="flex items-start justify-between gap-3 rounded-xl border border-success/40 bg-success/10 p-4 text-sm text-fg"
          >
            <div className="flex items-start gap-2.5">
              <CheckCircle2
                className="mt-0.5 h-4 w-4 shrink-0 text-success"
                aria-hidden="true"
              />
              <div>
                <p className="font-semibold text-success">
                  Stream completed &amp; fully claimed
                </p>
                <p className="mt-0.5 text-xs text-fg-muted">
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
  );
}
