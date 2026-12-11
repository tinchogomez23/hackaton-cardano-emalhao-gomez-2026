/** Truncate long bech32 addresses or hex hashes for readable display. */
export function truncateMiddle(value: string, head = 10, tail = 6): string {
  if (value.length <= head + tail + 3) return value;
  return `${value.slice(0, head)}...${value.slice(-tail)}`;
}

/** Convert hex-encoded Cardano asset name to printable ASCII when possible. */
export function assetLabel(assetPolicy: string, assetNameHex: string): string {
  if (assetPolicy === "") return "tADA";
  if (!assetNameHex) return truncateMiddle(assetPolicy, 6, 4);
  try {
    const bytes = assetNameHex.match(/.{1,2}/g) ?? [];
    const decoded = bytes.map((b) => String.fromCharCode(parseInt(b, 16))).join("");
    if (/^[\x20-\x7E]+$/.test(decoded)) return decoded;
  } catch {
    // Fallback to truncated hex
  }
  return truncateMiddle(assetNameHex, 6, 4);
}

/** Format base-unit bigint amount (lovelace = 6 decimals, native token = 0 or 6). */
export function formatAmount(amount: bigint, isAda: boolean): string {
  if (!isAda) return amount.toLocaleString("en-US");
  const whole = amount / 1_000_000n;
  const frac = (amount % 1_000_000n).toString().padStart(6, "0").slice(0, 2);
  return `${whole.toLocaleString("en-US")}.${frac}`;
}

/** Human-readable remaining duration until `endTime` (POSIX ms). */
export function formatTimeRemaining(endTimeMs: number, nowMs: number): string {
  const diffSec = Math.max(0, Math.floor((endTimeMs - nowMs) / 1000));
  if (diffSec === 0) return "Completed";
  const days = Math.floor(diffSec / 86_400);
  const hours = Math.floor((diffSec % 86_400) / 3_600);
  const mins = Math.floor((diffSec % 3_600) / 60);
  const secs = diffSec % 60;
  if (days > 0) return `${days}d ${hours}h left`;
  if (hours > 0) return `${hours}h ${mins}m left`;
  if (mins > 0) return `${mins}m ${secs}s left`;
  return `${secs}s left`;
}

/** Parse decimal ADA input into lovelace bigint (returns null if invalid). */
export function parseAdaToLovelace(raw: string): bigint | null {
  const trimmed = raw.trim();
  if (!/^\d+(\.\d{1,6})?$/.test(trimmed)) return null;
  const [whole, frac = ""] = trimmed.split(".");
  return BigInt(whole) * 1_000_000n + BigInt(frac.padEnd(6, "0"));
}
