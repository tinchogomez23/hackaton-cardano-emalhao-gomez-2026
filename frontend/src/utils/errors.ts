/** Unwrap nested MeshJS / Blockfrost error causes so the real ledger reason is visible. */
export function formatTxError(err: unknown, fallback: string): string {
  console.error("[StreamPayroll tx error]", err);
  const parts: string[] = [];
  let cur: unknown = err;

  for (let depth = 0; depth < 5 && cur; depth++) {
    if (cur instanceof Error) {
      if (cur.message && !parts.includes(cur.message)) parts.push(cur.message);
      const anyErr = cur as unknown as Record<string, unknown>;
      if (typeof anyErr.details === "string") parts.push(anyErr.details);
      if (typeof anyErr.data === "string") parts.push(anyErr.data);
      cur = anyErr.cause;
    } else if (typeof cur === "string") {
      if (!parts.includes(cur)) parts.push(cur);
      break;
    } else if (typeof cur === "object") {
      try {
        const s = JSON.stringify(cur);
        if (s && s !== "{}" && !parts.includes(s)) parts.push(s);
      } catch {
        // ignore serialization failures
      }
      break;
    } else {
      break;
    }
  }

  return parts.length > 0 ? parts.join(" — ") : fallback;
}
