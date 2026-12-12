import { BlockfrostProvider } from "@meshsdk/core";
import {
  addressToCredential,
  deriveStreamPayrollScripts,
  hasBundledBlueprint,
  StreamParams,
} from "hackaton-cardano-2026-off-chain";

/** Provisional product brand name — kept in one place for effortless renaming. */
export const APP_NAME = "ChronoStream";

export type SupportedNetwork = "preprod" | "preview" | "mainnet";

const rawNetwork = (
  import.meta.env.CARDANO_NETWORK ??
  import.meta.env.VITE_CARDANO_NETWORK ??
  "preprod"
).trim();

export const NETWORK: SupportedNetwork =
  rawNetwork === "preview" || rawNetwork === "mainnet" ? rawNetwork : "preprod";

export const NETWORK_ID: 0 | 1 = NETWORK === "mainnet" ? 1 : 0;

/** Default preprod treasury address (overridable via root `.env`). */
export const TREASURY_ADDRESS = (
  import.meta.env.TREASURY_ADDRESS ??
  import.meta.env.VITE_TREASURY_ADDRESS ??
  "addr_test1qpnaux5ypnpl6pnsat6gvday2kad78wyjjzp6czja0fz8jtazxf0y43cnk4f69ce83gwk9f7srqm8pp36uhgndum7d8sjzrtzt"
).trim();

const parsedBps = Number(
  import.meta.env.FEE_BPS ?? import.meta.env.VITE_FEE_BPS ?? "100",
);
export const FEE_BPS = Number.isFinite(parsedBps) && parsedBps >= 0 ? parsedBps : 100;

export const DEMETER_API_KEY = (
  import.meta.env.DEMETER_API_KEY ??
  import.meta.env.VITE_DEMETER_API_KEY ??
  ""
).trim();

export const DEMETER_ENDPOINT = (
  import.meta.env.DEMETER_ENDPOINT ??
  import.meta.env.VITE_DEMETER_ENDPOINT ??
  `https://cardano-${NETWORK}.blockfrost-m1.dmtr.host`
).trim();

export const BLOCKFROST_PROJECT_ID = (
  import.meta.env.BLOCKFROST_PROJECT_ID ??
  import.meta.env.VITE_BLOCKFROST_PROJECT_ID ??
  ""
).trim();

export function hasProviderKey(): boolean {
  return DEMETER_API_KEY.length > 0 || BLOCKFROST_PROJECT_ID.length > 0;
}

/** Build a Demeter host-authenticated Blockfrost URL from endpoint + API key. */
function buildDemeterUrl(endpoint: string, apiKey: string): string {
  const parsed = new URL(endpoint);
  const host = parsed.host.startsWith(`${apiKey}.`)
    ? parsed.host
    : `${apiKey}.${parsed.host}`;
  return `${parsed.protocol}//${host}/api/v0`;
}

/** Build a Blockfrost-compatible provider from Demeter or Blockfrost key. */
export function createBrowserProvider(): BlockfrostProvider | null {
  if (DEMETER_API_KEY) {
    return new BlockfrostProvider(buildDemeterUrl(DEMETER_ENDPOINT, DEMETER_API_KEY));
  }
  if (BLOCKFROST_PROJECT_ID) {
    return new BlockfrostProvider(BLOCKFROST_PROJECT_ID);
  }
  return null;
}

export function getProtocolParams(): StreamParams {
  return {
    treasury: addressToCredential(TREASURY_ADDRESS),
    feeBps: FEE_BPS,
  };
}

export function getProtocolScripts() {
  if (!hasBundledBlueprint()) return null;
  try {
    return deriveStreamPayrollScripts(getProtocolParams(), NETWORK);
  } catch (err) {
    console.error("Failed to derive protocol scripts:", err);
    return null;
  }
}

export function explorerTxUrl(txHash: string): string {
  const host =
    NETWORK === "mainnet"
      ? "https://cardanoscan.io"
      : `https://${NETWORK}.cardanoscan.io`;
  return `${host}/transaction/${txHash}`;
}

export function explorerAddressUrl(address: string): string {
  const host =
    NETWORK === "mainnet"
      ? "https://cardanoscan.io"
      : `https://${NETWORK}.cardanoscan.io`;
  return `${host}/address/${address}`;
}
