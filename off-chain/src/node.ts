import { existsSync } from "node:fs";

import { config as loadDotenv } from "dotenv";
import {
  BlockfrostProvider,
  customNetwork,
  MeshWallet,
  NetworkInput,
  YaciProvider,
} from "@meshsdk/core";

import { StreamPayrollContract } from "./transactions.js";
import { addressToCredential } from "./types.js";

const NETWORK_IDS = { preview: 0, preprod: 0, mainnet: 1 } as const;
export type Network = keyof typeof NETWORK_IDS;

const demeterUrl = (network: Network, apiKey: string, endpoint?: string) => {
  const base = (endpoint ?? "").trim() || `https://cardano-${network}.blockfrost-m1.dmtr.host`;
  const parsed = new URL(base);
  const host = parsed.host.startsWith(`${apiKey}.`)
    ? parsed.host
    : `${apiKey}.${parsed.host}`;
  return `${parsed.protocol}//${host}/api/v0`;
};

export type ChainProvider = BlockfrostProvider | YaciProvider;

export type ProviderConfig =
  | { kind: "yaci"; url: string; adminUrl?: string }
  | { kind: "blockfrost"; url: string };

export type StreamPayrollEnv = {
  network: Network;
  networkId: 0 | 1;
  provider: ProviderConfig;
  mnemonic: string[];
  treasuryAddress?: string;
  feeBps: number;
};

export type EnvResult =
  | { ok: true; env: StreamPayrollEnv }
  | { ok: false; missing: string[] };

/**
 * Load environment configuration following the `.env` connection seam.
 * Local devnet (`INDEXER_URL`) takes precedence over Demeter (`DEMETER_API_KEY`).
 */
export function loadEnv(
  envFiles = ["../.env.local", "../.env", ".env.local", ".env"],
): EnvResult {
  for (const path of envFiles) {
    if (existsSync(path)) loadDotenv({ path, override: false });
  }

  const network = (process.env.CARDANO_NETWORK ?? "preprod") as Network;
  const mnemonicRaw = process.env.MNEMONIC ?? "";
  const indexerUrl = (process.env.INDEXER_URL ?? "").trim();
  const treasuryAddress = (process.env.TREASURY_ADDRESS ?? "").trim() || undefined;
  const feeBps = Number(process.env.FEE_BPS ?? "100");

  const missing: string[] = [];
  if (!(network in NETWORK_IDS))
    missing.push("CARDANO_NETWORK (one of preview|preprod|mainnet)");

  let provider: ProviderConfig;
  if (indexerUrl) {
    const adminUrl = (process.env.YACI_ADMIN_URL ?? "").trim();
    provider = {
      kind: "yaci",
      url: indexerUrl,
      adminUrl: adminUrl || undefined,
    };
  } else {
    const apiKey = (process.env.DEMETER_API_KEY ?? "").trim();
    if (!apiKey)
      missing.push("DEMETER_API_KEY (or start a local devnet: INDEXER_URL)");
    provider = {
      kind: "blockfrost",
      url: demeterUrl(
        network in NETWORK_IDS ? network : "preprod",
        apiKey,
        process.env.DEMETER_ENDPOINT,
      ),
    };
  }

  if (!mnemonicRaw.trim()) missing.push("MNEMONIC");
  if (missing.length > 0) return { ok: false, missing };

  return {
    ok: true,
    env: {
      network,
      networkId: NETWORK_IDS[network],
      provider,
      mnemonic: mnemonicRaw.trim().split(/\s+/),
      treasuryAddress,
      feeBps: Number.isFinite(feeBps) ? feeBps : 100,
    },
  };
}

export function createProvider(config: ProviderConfig): ChainProvider {
  if (config.kind === "yaci") {
    return config.adminUrl
      ? new YaciProvider(config.url, config.adminUrl)
      : new YaciProvider(config.url);
  }
  return new BlockfrostProvider(config.url);
}

/**
 * Resolve `NetworkInput` for Mesh `TxBuilder`. For a local Yaci devnet, reads
 * the latest block to derive its live `systemStart` and slot clock.
 */
export async function resolveNetwork(
  env: Pick<StreamPayrollEnv, "network" | "provider">,
  provider: ChainProvider,
): Promise<NetworkInput> {
  if (env.provider.kind !== "yaci") return env.network;

  let slotLengthMs = 1000;
  let epochLength = 432000;
  let magic: number | undefined;
  try {
    const genesis = await provider.get("genesis");
    if (Number(genesis?.slot_length) > 0)
      slotLengthMs = Number(genesis.slot_length) * 1000;
    if (Number(genesis?.epoch_length) > 0)
      epochLength = Number(genesis.epoch_length);
    if (Number.isSafeInteger(genesis?.network_magic))
      magic = genesis.network_magic;
  } catch {
    // Keep devnet default of 1 s slots.
  }
  const block = await provider.get("blocks/latest");
  const slot = Number(block?.slot);
  const time = Number(block?.time);
  if (!Number.isFinite(slot) || !Number.isFinite(time)) {
    throw new Error(
      "The devnet returned no latest block to derive its slot timing",
    );
  }
  return customNetwork({
    name: "devnet",
    magic,
    systemStart: time * 1000 - slot * slotLengthMs,
    slotLengthMs,
    epochLength,
  });
}

export async function createStreamPayrollContractFromEnv(options: {
  env: StreamPayrollEnv;
}): Promise<{
  contract: StreamPayrollContract;
  wallet: MeshWallet;
  provider: ChainProvider;
}> {
  const { env } = options;
  const provider = createProvider(env.provider);
  const wallet = new MeshWallet({
    networkId: env.networkId,
    fetcher: provider,
    submitter: provider,
    key: { type: "mnemonic", words: env.mnemonic },
  });
  await wallet.init();

  const treasuryAddress =
    env.treasuryAddress ?? (await wallet.getChangeAddress());
  const contract = new StreamPayrollContract({
    provider,
    network: await resolveNetwork(env, provider),
    wallet,
    params: {
      treasury: addressToCredential(treasuryAddress),
      feeBps: env.feeBps,
    },
    treasuryAddress,
    networkId: env.networkId,
  });

  return { contract, wallet, provider };
}

export async function topupOnDevnet(
  provider: ChainProvider,
  address: string,
  ada: string,
): Promise<boolean> {
  if (provider instanceof YaciProvider) {
    await provider.addressTopup(address, ada);
    return true;
  }
  return false;
}
