import { FormEvent, useMemo, useState } from "react";
import { ArrowRight, ChevronDown, ChevronUp, Clock, ShieldCheck } from "lucide-react";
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
  const numericDuration = Number(durationValue);
  const canDecrementDuration =
    Number.isFinite(numericDuration) && numericDuration > 1;

  const stepDuration = (delta: number) => {
    const base =
      Number.isFinite(numericDuration) && numericDuration >= 1
        ? Math.floor(numericDuration)
        : 1;
    setDurationValue(String(Math.max(1, base + delta)));
  };

  const inputClassName =
    "w-full border border-border bg-surface px-3 py-2 font-mono text-xs text-fg placeholder:text-fg-muted/50 transition-all duration-200 hover:border-primary/60 hover:bg-muted/60 hover:shadow-[0_0_0_1px_rgba(229,169,59,0.18)] focus:border-primary focus:bg-muted/40 focus:shadow-[0_0_0_1px_rgba(229,169,59,0.35)] focus:outline-none";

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
      className="border border-border bg-card"
    >
      <div className="border-b border-border px-5 py-4">
        <h2 className="font-display text-sm font-semibold uppercase tracking-wider text-fg">
          New Payment Stream
        </h2>
        <p className="mt-1 text-xs text-fg-muted">
          Funds unlock linearly every second and remain cancelable with a fair
          split.
        </p>
      </div>

      <div className="p-5">
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label
              htmlFor="beneficiary-address"
              className="mb-1.5 block font-mono text-[11px] uppercase tracking-[0.12em] text-fg-muted"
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
              className={inputClassName}
            />
          </div>

          <div>
            <span className="mb-1.5 block font-mono text-[11px] uppercase tracking-[0.12em] text-fg-muted">
              Asset
            </span>
            <div className="grid grid-cols-2 border border-border bg-surface">
              {(["ada", "native"] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setAssetMode(mode)}
                  className={`cursor-pointer px-3 py-2 font-mono text-xs font-medium transition-colors duration-150 ${
                    assetMode === mode
                      ? "bg-muted text-primary"
                      : "text-fg-muted hover:text-fg"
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
              className="mb-1.5 block font-mono text-[11px] uppercase tracking-[0.12em] text-fg-muted"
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
              className={`${inputClassName} tabular-nums`}
            />
          </div>

          {assetMode === "native" && (
            <>
              <div>
                <label
                  htmlFor="asset-policy"
                  className="mb-1.5 block font-mono text-[11px] uppercase tracking-[0.12em] text-fg-muted"
                >
                  Token Policy ID (hex)
                </label>
                <input
                  id="asset-policy"
                  type="text"
                  placeholder="56 hex chars"
                  value={assetPolicy}
                  onChange={(e) => setAssetPolicy(e.target.value)}
                  className={inputClassName}
                />
              </div>
              <div>
                <label
                  htmlFor="asset-name"
                  className="mb-1.5 block font-mono text-[11px] uppercase tracking-[0.12em] text-fg-muted"
                >
                  Asset Name (hex)
                </label>
                <input
                  id="asset-name"
                  type="text"
                  placeholder="e.g. 745553444d"
                  value={assetNameHex}
                  onChange={(e) => setAssetNameHex(e.target.value)}
                  className={inputClassName}
                />
              </div>
            </>
          )}

          <div className="sm:col-span-2">
            <label
              htmlFor="stream-duration"
              className="mb-1.5 flex items-center gap-1.5 font-mono text-[11px] uppercase tracking-[0.12em] text-fg-muted"
            >
              <Clock className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Duration (starts immediately)</span>
            </label>
            <div className="flex gap-2">
              <div className="flex w-28 items-stretch border border-border bg-surface transition-all duration-200 hover:border-primary/60 hover:bg-muted/60 hover:shadow-[0_0_0_1px_rgba(229,169,59,0.18)] focus-within:border-primary focus-within:bg-muted/40 focus-within:shadow-[0_0_0_1px_rgba(229,169,59,0.35)]">
                <input
                  id="stream-duration"
                  type="number"
                  min="1"
                  step="1"
                  required
                  value={durationValue}
                  onChange={(e) => setDurationValue(e.target.value)}
                  className="no-spinner w-full min-w-0 bg-transparent px-3 py-2 font-mono text-xs tabular-nums text-fg focus:outline-none"
                />
                <div className="flex w-7 shrink-0 flex-col border-l border-border">
                  <button
                    type="button"
                    onClick={() => stepDuration(1)}
                    aria-label="Increase duration"
                    className="flex flex-1 cursor-pointer items-center justify-center border-b border-border text-fg-muted transition-colors duration-150 hover:bg-muted hover:text-primary active:bg-muted/80"
                  >
                    <ChevronUp className="h-3 w-3" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => stepDuration(-1)}
                    disabled={!canDecrementDuration}
                    aria-label="Decrease duration"
                    className="flex flex-1 cursor-pointer items-center justify-center text-fg-muted transition-colors duration-150 hover:bg-muted hover:text-primary active:bg-muted/80 disabled:cursor-not-allowed disabled:opacity-35 disabled:hover:bg-transparent disabled:hover:text-fg-muted"
                  >
                    <ChevronDown className="h-3 w-3" aria-hidden="true" />
                  </button>
                </div>
              </div>
              <div className="grid flex-1 grid-cols-3 border border-border bg-surface">
                {(["minutes", "hours", "days"] as const).map((unit) => (
                  <button
                    key={unit}
                    type="button"
                    onClick={() => setDurationUnit(unit)}
                    className={`cursor-pointer px-2 py-2 font-mono text-xs capitalize transition-colors duration-150 ${
                      durationUnit === unit
                        ? "bg-muted text-primary"
                        : "text-fg-muted hover:text-fg"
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
        <div className="mt-5 border border-border bg-surface p-4">
          <div className="mb-2.5 flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.14em] text-fg-muted">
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
            <div className="flex justify-between border-t border-border pt-2 text-xs font-semibold text-primary">
              <span>Total Outflow</span>
              <span>
                {formatAmount(totalCost, isAda)} {unitSymbol}
              </span>
            </div>
          </div>
        </div>

        {formError && (
          <p className="mt-3 font-mono text-xs text-danger" role="alert">
            {formError}
          </p>
        )}

        <button
          type="submit"
          disabled={disabled || submitting}
          className="mt-5 flex w-full cursor-pointer items-center justify-center gap-2 bg-primary px-4 py-2.5 text-xs font-semibold uppercase tracking-wider text-[#090B0E] transition-colors duration-150 hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
        >
          <span>
            {submitting ? "Awaiting Wallet Signature..." : "Lock & Start Stream"}
          </span>
          <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </div>
    </form>
  );
}
