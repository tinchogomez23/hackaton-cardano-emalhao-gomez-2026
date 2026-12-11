import { FormEvent, useMemo, useState } from "react";
import { ArrowRight, Clock, Coins, ShieldCheck } from "lucide-react";
import {
  calculateFee,
  CreateStreamInput,
} from "hackaton-cardano-2026-off-chain";

import { FEE_BPS } from "../config";
import { formatAmount, parseAdaToLovelace } from "../format";

type DurationUnit = "minutes" | "hours" | "days";

const UNIT_MS: Record<DurationUnit, number> = {
  minutes: 60_000,
  hours: 3_600_000,
  days: 86_400_000,
};

type CreateStreamFormProps = {
  disabled: boolean;
  submitting: boolean;
  onCreate: (input: CreateStreamInput) => Promise<void>;
};

export function CreateStreamForm({
  disabled,
  submitting,
  onCreate,
}: CreateStreamFormProps) {
  const [beneficiaryAddress, setBeneficiaryAddress] = useState("");
  const [assetMode, setAssetMode] = useState<"ada" | "native">("ada");
  const [assetPolicy, setAssetPolicy] = useState("");
  const [assetNameHex, setAssetNameHex] = useState("");
  const [amountInput, setAmountInput] = useState("20");
  const [durationValue, setDurationValue] = useState("10");
  const [durationUnit, setDurationUnit] = useState<DurationUnit>("minutes");
  const [formError, setFormError] = useState<string | null>(null);

  const parsedAmount = useMemo<bigint | null>(() => {
    if (assetMode === "ada") return parseAdaToLovelace(amountInput);
    const trimmed = amountInput.trim();
    return /^\d+$/.test(trimmed) ? BigInt(trimmed) : null;
  }, [assetMode, amountInput]);

  const fee = useMemo(
    () => (parsedAmount && parsedAmount > 0n ? calculateFee(parsedAmount, FEE_BPS) : 0n),
    [parsedAmount],
  );

  const totalCost = parsedAmount ? parsedAmount + fee : 0n;
  const isAda = assetMode === "ada";
  const unitSymbol = isAda ? "tADA" : "tokens";

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (!beneficiaryAddress.trim().startsWith("addr")) {
      setFormError("Enter a valid Cardano bech32 beneficiary address.");
      return;
    }
    if (!parsedAmount || parsedAmount <= 0n) {
      setFormError("Enter a valid positive amount.");
      return;
    }
    const durNum = Number(durationValue);
    if (!Number.isFinite(durNum) || durNum <= 0) {
      setFormError("Duration must be greater than zero.");
      return;
    }
    if (!isAda && !/^[0-9a-fA-F]{56}$/.test(assetPolicy.trim())) {
      setFormError("Native asset policy ID must be 56 hex characters.");
      return;
    }

    const startTime = Date.now();
    const endTime = startTime + Math.round(durNum * UNIT_MS[durationUnit]);

    await onCreate({
      beneficiaryAddress: beneficiaryAddress.trim(),
      assetPolicy: isAda ? "" : assetPolicy.trim().toLowerCase(),
      assetName: isAda ? "" : assetNameHex.trim().toLowerCase(),
      totalAmount: parsedAmount,
      startTime,
      endTime,
    });
  };

  return (
    <form
      onSubmit={handleSubmit}
      className="rounded-2xl border border-border bg-card p-6"
    >
      <div className="mb-5 flex items-center justify-between">
        <div>
          <h2 className="font-display text-lg font-semibold text-fg">
            Create Payment Stream
          </h2>
          <p className="mt-0.5 text-sm text-fg-muted">
            Funds unlock linearly every second and remain cancelable with a fair
            split.
          </p>
        </div>
        <Coins className="h-5 w-5 text-primary" aria-hidden="true" />
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <label
            htmlFor="beneficiary-address"
            className="mb-1.5 block text-xs font-medium uppercase tracking-wider text-fg-muted"
          >
            Beneficiary Address
          </label>
          <input
            id="beneficiary-address"
            type="text"
            required
            placeholder="addr_test1..."
            value={beneficiaryAddress}
            onChange={(e) => setBeneficiaryAddress(e.target.value)}
            className="w-full rounded-lg border border-border bg-bg px-3.5 py-2.5 font-mono text-sm text-fg placeholder:text-fg-muted/50 focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary"
          />
        </div>

        <div>
          <span className="mb-1.5 block text-xs font-medium uppercase tracking-wider text-fg-muted">
            Asset
          </span>
          <div className="grid grid-cols-2 gap-2">
            {(["ada", "native"] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => setAssetMode(mode)}
                className={`cursor-pointer rounded-lg border px-3 py-2 text-sm font-medium transition-colors duration-150 ${
                  assetMode === mode
                    ? "border-primary bg-primary/15 text-primary"
                    : "border-border bg-bg text-fg-muted hover:text-fg"
                }`}
              >
                {mode === "ada" ? "tADA" : "Native Token"}
              </button>
            ))}
          </div>
        </div>

        <div>
          <label
            htmlFor="stream-amount"
            className="mb-1.5 block text-xs font-medium uppercase tracking-wider text-fg-muted"
          >
            Principal ({isAda ? "tADA" : "Base units"})
          </label>
          <input
            id="stream-amount"
            type="text"
            inputMode="decimal"
            required
            value={amountInput}
            onChange={(e) => setAmountInput(e.target.value)}
            className="w-full rounded-lg border border-border bg-bg px-3.5 py-2.5 font-mono text-sm tabular-nums text-fg focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary"
          />
        </div>

        {assetMode === "native" && (
          <>
            <div>
              <label
                htmlFor="asset-policy"
                className="mb-1.5 block text-xs font-medium uppercase tracking-wider text-fg-muted"
              >
                Token Policy ID (hex)
              </label>
              <input
                id="asset-policy"
                type="text"
                placeholder="56 hex chars (e.g. tUSDM policy)"
                value={assetPolicy}
                onChange={(e) => setAssetPolicy(e.target.value)}
                className="w-full rounded-lg border border-border bg-bg px-3.5 py-2.5 font-mono text-xs text-fg focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary"
              />
            </div>
            <div>
              <label
                htmlFor="asset-name"
                className="mb-1.5 block text-xs font-medium uppercase tracking-wider text-fg-muted"
              >
                Asset Name (hex)
              </label>
              <input
                id="asset-name"
                type="text"
                placeholder="e.g. 745553444d (tUSDM)"
                value={assetNameHex}
                onChange={(e) => setAssetNameHex(e.target.value)}
                className="w-full rounded-lg border border-border bg-bg px-3.5 py-2.5 font-mono text-xs text-fg focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary"
              />
            </div>
          </>
        )}

        <div className="sm:col-span-2">
          <label
            htmlFor="stream-duration"
            className="mb-1.5 flex items-center gap-1.5 text-xs font-medium uppercase tracking-wider text-fg-muted"
          >
            <Clock className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Duration (starts immediately)</span>
          </label>
          <div className="flex gap-2">
            <input
              id="stream-duration"
              type="number"
              min="1"
              step="1"
              required
              value={durationValue}
              onChange={(e) => setDurationValue(e.target.value)}
              className="w-32 rounded-lg border border-border bg-bg px-3.5 py-2.5 font-mono text-sm tabular-nums text-fg focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary"
            />
            <div className="flex flex-1 gap-2">
              {(["minutes", "hours", "days"] as const).map((unit) => (
                <button
                  key={unit}
                  type="button"
                  onClick={() => setDurationUnit(unit)}
                  className={`flex-1 cursor-pointer rounded-lg border px-3 py-2 text-sm font-medium capitalize transition-colors duration-150 ${
                    durationUnit === unit
                      ? "border-primary bg-primary/15 text-primary"
                      : "border-border bg-bg text-fg-muted hover:text-fg"
                  }`}
                >
                  {unit}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Transparent on-chain fee breakdown */}
      <div className="mt-5 rounded-xl border border-border bg-bg/80 p-4">
        <div className="mb-2 flex items-center gap-1.5 text-xs font-medium text-fg-muted">
          <ShieldCheck className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
          <span>On-Chain Fee Breakdown</span>
        </div>
        <div className="space-y-1.5 font-mono text-xs tabular-nums">
          <div className="flex justify-between text-fg-muted">
            <span>Locked Principal</span>
            <span className="text-fg">
              {parsedAmount ? formatAmount(parsedAmount, isAda) : "0.00"}{" "}
              {unitSymbol}
            </span>
          </div>
          <div className="flex justify-between text-fg-muted">
            <span>Protocol Fee ({(FEE_BPS / 100).toFixed(2)}%)</span>
            <span className="text-fg">
              {formatAmount(fee, isAda)} {unitSymbol}
            </span>
          </div>
          <div className="flex justify-between border-t border-border pt-2 text-sm font-semibold text-primary">
            <span>Total Outflow</span>
            <span>
              {formatAmount(totalCost, isAda)} {unitSymbol}
            </span>
          </div>
        </div>
      </div>

      {formError && (
        <p className="mt-3 text-sm text-danger" role="alert">
          {formError}
        </p>
      )}

      <button
        type="submit"
        disabled={disabled || submitting}
        className="mt-5 flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-primary px-4 py-3 text-sm font-semibold text-[#0F172A] transition-colors duration-200 hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
      >
        <span>{submitting ? "Awaiting Wallet Signature..." : "Lock & Start Stream"}</span>
        <ArrowRight className="h-4 w-4" aria-hidden="true" />
      </button>
    </form>
  );
}
