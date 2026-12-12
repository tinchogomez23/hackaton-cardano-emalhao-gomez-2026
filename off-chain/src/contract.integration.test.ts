import { existsSync } from "node:fs";

import { config as loadDotenv } from "dotenv";
import { MeshWallet, YaciProvider } from "@meshsdk/core";
import { describe, expect, it } from "vitest";

import { hasBundledBlueprint } from "./blueprint.js";
import { resolveNetwork } from "./node.js";
import { utxoAssetQuantity } from "./queries.js";
import { StreamPayrollContract } from "./transactions.js";
import { addressToCredential } from "./types.js";

for (const path of ["../.env", ".env.local", ".env"]) {
  if (existsSync(path)) loadDotenv({ path, override: false });
}

const indexerUrl = (process.env.INDEXER_URL ?? "").trim();
const adminUrl = (process.env.YACI_ADMIN_URL ?? "http://localhost:10000").trim();
const canRun = indexerUrl !== "" && hasBundledBlueprint();

const requireDevnet =
  (process.env.CARDANO_INIT_REQUIRE_DEVNET ?? "").trim() !== "";

if (requireDevnet && indexerUrl !== "" && !hasBundledBlueprint()) {
  describe("stream_payroll E2E on Yaci devnet", () => {
    it("must run under CARDANO_INIT_REQUIRE_DEVNET (devnet is live)", () => {
      throw new Error(
        "Devnet is live but no bundled blueprint — build the on-chain component first.",
      );
    });
  });
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function poll<T>(
  fn: () => Promise<T>,
  ok: (v: T) => boolean,
  tries = 60,
  ms = 1000,
): Promise<T> {
  let last!: T;
  for (let i = 0; i < tries; i++) {
    last = await fn();
    if (ok(last)) return last;
    await wait(ms);
  }
  throw new Error("timed out waiting for devnet state");
}

async function confirmed(
  provider: YaciProvider,
  txHash: string,
  tries = 60,
  ms = 1000,
): Promise<void> {
  for (let i = 0; i < tries; i++) {
    try {
      const utxos = await provider.fetchUTxOs(txHash);
      if (utxos.length > 0) return;
    } catch {
      // not indexed yet
    }
    await wait(ms);
  }
  throw new Error(`tx ${txHash} was not confirmed on the devnet in time`);
}

async function createFundedWallet(
  provider: YaciProvider,
  topupAda: string[],
): Promise<{ wallet: MeshWallet; address: string }> {
  const brewed = MeshWallet.brew();
  const words = Array.isArray(brewed) ? brewed : String(brewed).split(" ");
  const wallet = new MeshWallet({
    networkId: 0,
    fetcher: provider,
    submitter: provider,
    key: { type: "mnemonic", words },
  });
  await wallet.init();
  const address = await wallet.getChangeAddress();

  for (const amount of topupAda) {
    await provider.addressTopup(address, amount);
  }
  if (topupAda.length > 0) {
    await poll(
      () => provider.fetchAddressUTxOs(address),
      (utxos) => utxos.length >= topupAda.length,
    );
  }
  return { wallet, address };
}

async function totalLovelace(
  provider: YaciProvider,
  address: string,
): Promise<bigint> {
  const utxos = await provider.fetchAddressUTxOs(address);
  return utxos.reduce((sum, u) => sum + utxoAssetQuantity(u, "lovelace"), 0n);
}

async function devnetNowMs(provider: YaciProvider): Promise<number> {
  const block = await provider.get("blocks/latest");
  return Number(block.time) * 1000;
}

(canRun ? describe : describe.skip)("stream_payroll E2E on Yaci devnet", () => {
  it(
    "creates a stream with 1% treasury fee, executes a partial claim, then closes on final claim",
    async () => {
      const provider = new YaciProvider(indexerUrl, adminUrl);
      const employer = await createFundedWallet(provider, ["10", "5000"]);
      const beneficiary = await createFundedWallet(provider, ["10", "500"]);
      const treasury = await createFundedWallet(provider, []);

      const network = await resolveNetwork(
        {
          network: "preprod",
          provider: { kind: "yaci", url: indexerUrl, adminUrl },
        },
        provider,
      );

      const params = {
        treasury: addressToCredential(treasury.address),
        feeBps: 100, // 1%
      };

      const employerContract = new StreamPayrollContract({
        provider,
        network,
        wallet: employer.wallet,
        params,
        treasuryAddress: treasury.address,
        networkId: 0,
      });

      const beneficiaryContract = new StreamPayrollContract({
        provider,
        network,
        wallet: beneficiary.wallet,
        params,
        treasuryAddress: treasury.address,
        networkId: 0,
      });

      const now = await devnetNowMs(provider);
      // 200 ADA stream over [now - 60s, now + 18s]: already ~75% vested on creation,
      // and reaches 100% shortly after the partial claim.
      const totalAmount = 200_000_000n;
      const startTime = now - 60_000;
      const endTime = now + 18_000;

      // 1. Create stream (mints receipt NFT + pays 2 ADA protocol fee to treasury).
      const { tx: createTx, fee } = await employerContract.createStream({
        beneficiaryAddress: beneficiary.address,
        totalAmount,
        startTime,
        endTime,
      });
      expect(fee).toBe(2_000_000n);
      await createTx.sign();
      await createTx.submit();
      await confirmed(provider, createTx.txHash);

      const treasuryBalance = await totalLovelace(provider, treasury.address);
      expect(treasuryBalance).toBeGreaterThanOrEqual(2_000_000n);

      const created = await employerContract.getStreamUtxoByTxHash(
        createTx.txHash,
      );
      expect(created, "created stream UTxO should be indexed").toBeDefined();

      // 2. Partial claim (before endTime).
      const claimNow = await devnetNowMs(provider);
      const partialTx = await beneficiaryContract.claimStream(created!.utxo, {
        nowMs: claimNow,
        validityBackMs: 10_000,
      });
      await partialTx.sign();
      await partialTx.submit();
      await confirmed(provider, partialTx.txHash);

      const continued = await beneficiaryContract.getStreamUtxoByTxHash(
        partialTx.txHash,
      );
      expect(continued, "partial claim must leave a continuing stream UTxO").toBeDefined();
      expect(continued!.view.currentBalance).toBeLessThan(totalAmount);

      // 3. Wait until chain time passes endTime + 12s (so fromMs >= endTime), then final claim.
      await poll(
        () => devnetNowMs(provider),
        (t) => t >= endTime + 12_000,
        45,
        1000,
      );

      const finalNow = await devnetNowMs(provider);
      const finalTx = await beneficiaryContract.claimStream(continued!.utxo, {
        nowMs: finalNow,
        validityBackMs: 10_000,
      });
      await finalTx.sign();
      await finalTx.submit();
      await confirmed(provider, finalTx.txHash);

      const afterFinal = await beneficiaryContract.getStreamUtxoByTxHash(
        finalTx.txHash,
      );
      expect(afterFinal).toBeUndefined();
    },
    180_000,
  );

  it(
    "cancels an active stream mid-way with an atomic fair split to beneficiary and employer",
    async () => {
      const provider = new YaciProvider(indexerUrl, adminUrl);
      const employer = await createFundedWallet(provider, ["10", "5000"]);
      const beneficiary = await createFundedWallet(provider, ["10"]);
      const treasury = await createFundedWallet(provider, []);

      const network = await resolveNetwork(
        {
          network: "preprod",
          provider: { kind: "yaci", url: indexerUrl, adminUrl },
        },
        provider,
      );

      const params = {
        treasury: addressToCredential(treasury.address),
        feeBps: 100,
      };

      const employerContract = new StreamPayrollContract({
        provider,
        network,
        wallet: employer.wallet,
        params,
        treasuryAddress: treasury.address,
        networkId: 0,
      });

      const now = await devnetNowMs(provider);
      // 200 ADA stream over [now - 60s, now + 300s]: cancel upper_bound (~now + 120s)
      // sits at ~50%, so both beneficiary payout and employer refund are non-zero.
      const totalAmount = 200_000_000n;
      const { tx: createTx } = await employerContract.createStream({
        beneficiaryAddress: beneficiary.address,
        totalAmount,
        startTime: now - 60_000,
        endTime: now + 300_000,
      });
      await createTx.sign();
      await createTx.submit();
      await confirmed(provider, createTx.txHash);

      const created = await employerContract.getStreamUtxoByTxHash(
        createTx.txHash,
      );
      expect(created).toBeDefined();

      const benBefore = await totalLovelace(provider, beneficiary.address);

      const cancelNow = await devnetNowMs(provider);
      // Do NOT pass beneficiaryAddress override: proves cancelStream automatically
      // reconstructs the beneficiary's full Base Address (payment + stake) from datum.
      const cancelTx = await employerContract.cancelStream(created!.utxo, {
        nowMs: cancelNow,
      });
      await cancelTx.sign();
      await cancelTx.submit();
      await confirmed(provider, cancelTx.txHash);

      const benAfter = await totalLovelace(provider, beneficiary.address);
      // Beneficiary must receive the accrued portion (~100 ADA), strictly > 0 and < 200 ADA.
      const payout = benAfter - benBefore;
      expect(payout).toBeGreaterThan(50_000_000n);
      expect(payout).toBeLessThan(totalAmount);

      // Stream must be closed and receipt NFT burned.
      const afterCancel = await employerContract.getStreamUtxoByTxHash(
        cancelTx.txHash,
      );
      expect(afterCancel).toBeUndefined();
    },
    180_000,
  );
});
