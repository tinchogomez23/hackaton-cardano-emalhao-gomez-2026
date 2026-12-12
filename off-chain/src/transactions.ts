import {
  BuiltTx,
  guard,
  IFetcher,
  ISubmitter,
  mint,
  NetworkInput,
  output,
  pubKeyAddress,
  scriptAddress,
  serializeAddressObj,
  spend,
  TxBuilder,
  TxWallet,
  UTxO,
  validity,
} from "@meshsdk/core";

import {
  deriveStreamPayrollScripts,
  LANGUAGE_VERSION,
  StreamPayrollScripts,
} from "./blueprint.js";
import {
  computeStreamView,
  fetchActiveStreams,
  parseAuthenticatedStream,
  utxoAssetQuantity,
} from "./queries.js";
import {
  addressToCredential,
  assetUnit,
  calculateFee,
  CreateStreamInput,
  deriveStreamId,
  encodeCancelRedeemer,
  encodeClaimRedeemer,
  encodeCloseStreamRedeemer,
  encodeCreateStreamRedeemer,
  encodeStreamDatum,
  StreamCredential,
  StreamDatum,
  StreamParams,
  StreamView,
  vestedQuantity,
} from "./types.js";

/** Minimum lovelace attached to native-token outputs (covers min-UTxO safely). */
const TOKEN_OUTPUT_MIN_LOVELACE = 2_000_000n;

/** Default validity window margins relative to the chain's consensus tip time. */
const DEFAULT_VALIDITY_BACK_MS = 30_000;
const DEFAULT_VALIDITY_FORWARD_MS = 180_000;

type TxPartEntry = Extract<
  Parameters<TxBuilder["build"]>[0],
  readonly unknown[]
>[number];

export type StreamPayrollProvider = IFetcher & ISubmitter;

export type StreamPayrollContractInput = {
  provider: StreamPayrollProvider;
  network: NetworkInput;
  /** Wallet for signing/paying; optional for read-only / script-derivation mode. */
  wallet: TxWallet;
  /** Protocol deployment parameters (`treasury` and `feeBps`). */
  params: StreamParams;
  /** Treasury bech32 address (must match `params.treasury`). */
  treasuryAddress: string;
  /** Network ID (0 = testnet/devnet, 1 = mainnet) for reconstructing addresses. */
  networkId?: 0 | 1;
};

/**
 * Browser-safe SDK for building and querying continuous payroll streams.
 * All transaction methods return an unsigned `BuiltTx`: call `await tx.sign()`
 * then `await tx.submit()`.
 */
export class StreamPayrollContract {
  readonly provider: StreamPayrollProvider;
  readonly wallet: TxWallet;
  readonly params: StreamParams;
  readonly treasuryAddress: string;
  readonly networkId: 0 | 1;
  readonly scripts: StreamPayrollScripts;
  private readonly builder: TxBuilder;

  constructor(input: StreamPayrollContractInput) {
    this.provider = input.provider;
    this.wallet = input.wallet;
    this.params = input.params;
    this.treasuryAddress = input.treasuryAddress;
    this.networkId = input.networkId ?? (input.network === "mainnet" ? 1 : 0);
    this.builder = new TxBuilder({
      network: input.network,
      provider: input.provider,
    });
    this.scripts = deriveStreamPayrollScripts(input.params, input.network);
  }

  /**
   * Read the chain's latest consensus block timestamp (POSIX ms) from the
   * provider instead of trusting the client's local wall clock.
   */
  private async resolveChainTimeMs(): Promise<number> {
    const maybeGet = (
      this.provider as unknown as {
        get?: (path: string) => Promise<{ time?: number }>;
      }
    ).get;
    if (typeof maybeGet === "function") {
      try {
        const block = await maybeGet.call(this.provider, "blocks/latest");
        const timeSec = Number(block?.time);
        if (Number.isFinite(timeSec) && timeSec > 0) {
          return timeSec * 1000;
        }
      } catch {
        // Fall through to local clock only if the tip endpoint is unavailable.
      }
    }
    return Date.now();
  }

  /**
   * Create a new payment stream: mints a unique receipt NFT, locks `totalAmount`
   * with an inline `StreamDatum`, and pays the on-chain protocol fee to treasury.
   */
  createStream = async (
    input: CreateStreamInput,
  ): Promise<{ tx: BuiltTx; streamId: string; fee: bigint }> => {
    if (input.totalAmount <= 0n) {
      throw new Error("totalAmount must be strictly positive");
    }
    if (input.startTime >= input.endTime) {
      throw new Error("startTime must be strictly before endTime");
    }

    const { utxos, changeAddress: employerAddress } =
      await this.builder.readPayer(this.wallet);
    const seed = utxos[0];
    if (!seed) throw new Error("No UTxOs available in employer wallet");

    const assetPolicy = input.assetPolicy ?? "";
    const assetName = input.assetName ?? "";
    const streamId = deriveStreamId(seed.txHash, seed.outputIndex);
    const receiptUnit = this.scripts.policyId + streamId;
    const unit = assetUnit(assetPolicy, assetName);
    const fee = calculateFee(input.totalAmount, this.params.feeBps);

    const datum: StreamDatum = {
      streamId,
      employer: addressToCredential(employerAddress),
      beneficiary: addressToCredential(input.beneficiaryAddress),
      assetPolicy,
      assetName,
      totalAmount: input.totalAmount,
      startTime: input.startTime,
      endTime: input.endTime,
    };

    const streamValue: Record<string, bigint> =
      unit === "lovelace"
        ? { lovelace: input.totalAmount, [receiptUnit]: 1n }
        : {
            lovelace: TOKEN_OUTPUT_MIN_LOVELACE,
            [unit]: input.totalAmount,
            [receiptUnit]: 1n,
          };

    const parts: TxPartEntry[] = [
      spend.pubKey({ utxo: seed, label: "seed" }),
      mint.plutus({
        script: { code: this.scripts.scriptCbor, version: LANGUAGE_VERSION },
        redeemer: {
          data: encodeCreateStreamRedeemer(seed.txHash, seed.outputIndex),
        },
        assets: { [streamId]: 1n },
      }),
      output({
        address: this.scripts.scriptAddress,
        value: streamValue,
        datum: { type: "inline", data: encodeStreamDatum(datum) },
        label: "stream",
      }),
    ];

    if (fee > 0n) {
      const feeValue: Record<string, bigint> =
        unit === "lovelace"
          ? { lovelace: fee > 1_000_000n ? fee : 1_000_000n }
          : { lovelace: TOKEN_OUTPUT_MIN_LOVELACE, [unit]: fee };
      parts.push(
        output({
          address: this.treasuryAddress,
          value: feeValue,
          label: "protocolFee",
        }),
      );
    }

    const tx = await this.builder.build(parts, { payer: this.wallet });
    return { tx, streamId, fee };
  };

  /**
   * Claim currently vested funds from an active stream UTxO.
   * Uses a finite `from` (lower bound) so the validator enforces `now <= ledger_time`.
   * If `from >= endTime`, closes the stream and burns the receipt NFT.
   */
  claimStream = async (
    streamUtxo: UTxO,
    options?: { nowMs?: number; validityBackMs?: number },
  ): Promise<BuiltTx> => {
    const parsed = parseAuthenticatedStream(streamUtxo, this.scripts.policyId);
    if (!parsed) throw new Error("UTxO is not an authenticated stream");

    const { datum } = parsed;
    const nowMs = options?.nowMs ?? (await this.resolveChainTimeMs());
    const backMs = options?.validityBackMs ?? DEFAULT_VALIDITY_BACK_MS;
    // Floor to whole seconds so slot conversion never drifts `lower_bound` earlier.
    const fromMs = Math.floor((nowMs - backMs) / 1000) * 1000;
    const untilMs =
      Math.ceil((nowMs + DEFAULT_VALIDITY_FORWARD_MS) / 1000) * 1000;

    const vested = vestedQuantity(
      datum.totalAmount,
      datum.startTime,
      datum.endTime,
      fromMs,
    );
    const requiredRemainder = datum.totalAmount - vested;
    const unit = assetUnit(datum.assetPolicy, datum.assetName);
    const receiptUnit = this.scripts.policyId + datum.streamId;

    const parts: TxPartEntry[] = [
      spend.plutus({
        utxo: streamUtxo,
        script: { code: this.scripts.scriptCbor, version: LANGUAGE_VERSION },
        redeemer: { data: encodeClaimRedeemer() },
        label: "stream",
      }),
      validity({ from: fromMs, until: untilMs }),
    ];

    if (datum.beneficiary.type === "key") {
      parts.push(guard.pubKey({ keyHash: datum.beneficiary.hash }));
    }

    if (requiredRemainder > 0n) {
      const contValue: Record<string, bigint> =
        unit === "lovelace"
          ? {
              lovelace:
                requiredRemainder > TOKEN_OUTPUT_MIN_LOVELACE
                  ? requiredRemainder
                  : TOKEN_OUTPUT_MIN_LOVELACE,
              [receiptUnit]: 1n,
            }
          : {
              lovelace: TOKEN_OUTPUT_MIN_LOVELACE,
              [unit]: requiredRemainder,
              [receiptUnit]: 1n,
            };

      parts.push(
        output({
          address: streamUtxo.output.address,
          value: contValue,
          datum: { type: "inline", data: encodeStreamDatum(datum) },
          label: "streamContinuation",
        }),
      );
    } else {
      parts.push(
        mint.plutus({
          script: { code: this.scripts.scriptCbor, version: LANGUAGE_VERSION },
          redeemer: { data: encodeCloseStreamRedeemer() },
          assets: { [datum.streamId]: -1n },
        }),
      );
    }

    return this.builder.build(parts, { payer: this.wallet });
  };

  /**
   * Cancel an active stream with an atomic fair split: pays the beneficiary
   * everything accrued up to `until` (upper bound), burns the receipt NFT, and
   * returns the unvested remainder to the employer as change.
   */
  cancelStream = async (
    streamUtxo: UTxO,
    options?: {
      nowMs?: number;
      validityBackMs?: number;
      /** Explicit beneficiary bech32 address (defaults to enterprise address from datum). */
      beneficiaryAddress?: string;
    },
  ): Promise<BuiltTx> => {
    const parsed = parseAuthenticatedStream(streamUtxo, this.scripts.policyId);
    if (!parsed) throw new Error("UTxO is not an authenticated stream");

    const { datum } = parsed;
    const nowMs = options?.nowMs ?? (await this.resolveChainTimeMs());
    const backMs = options?.validityBackMs ?? DEFAULT_VALIDITY_BACK_MS;
    // Ceil `until` to whole seconds so slot conversion never drifts `upper_bound` later.
    const fromMs = Math.floor((nowMs - backMs) / 1000) * 1000;
    const untilMs =
      Math.ceil((nowMs + DEFAULT_VALIDITY_FORWARD_MS) / 1000) * 1000;

    const vested = vestedQuantity(
      datum.totalAmount,
      datum.startTime,
      datum.endTime,
      untilMs,
    );
    const unvested = datum.totalAmount - vested;
    const unit = assetUnit(datum.assetPolicy, datum.assetName);
    const currentBalance = utxoAssetQuantity(streamUtxo, unit);
    const owed = currentBalance - unvested;

    const parts: TxPartEntry[] = [
      spend.plutus({
        utxo: streamUtxo,
        script: { code: this.scripts.scriptCbor, version: LANGUAGE_VERSION },
        redeemer: { data: encodeCancelRedeemer() },
        label: "stream",
      }),
      mint.plutus({
        script: { code: this.scripts.scriptCbor, version: LANGUAGE_VERSION },
        redeemer: { data: encodeCloseStreamRedeemer() },
        assets: { [datum.streamId]: -1n },
      }),
      validity({ from: fromMs, until: untilMs }),
    ];

    if (datum.employer.type === "key") {
      parts.push(guard.pubKey({ keyHash: datum.employer.hash }));
    }

    if (owed > 0n) {
      const beneficiaryAddr =
        options?.beneficiaryAddress ??
        credentialToEnterpriseAddress(datum.beneficiary, this.networkId);
      const payoutValue: Record<string, bigint> =
        unit === "lovelace"
          ? {
              lovelace:
                owed > TOKEN_OUTPUT_MIN_LOVELACE
                  ? owed
                  : TOKEN_OUTPUT_MIN_LOVELACE,
            }
          : { lovelace: TOKEN_OUTPUT_MIN_LOVELACE, [unit]: owed };

      parts.push(
        output({
          address: beneficiaryAddr,
          value: payoutValue,
          label: "beneficiaryPayout",
        }),
      );
    }

    return this.builder.build(parts, { payer: this.wallet });
  };

  /** Find the stream UTxO produced by a specific transaction hash. */
  getStreamUtxoByTxHash = async (
    txHash: string,
  ): Promise<{ utxo: UTxO; view: StreamView } | undefined> => {
    const utxos = await this.provider.fetchUTxOs(txHash);
    for (const utxo of utxos) {
      const parsed = parseAuthenticatedStream(utxo, this.scripts.policyId);
      if (parsed) {
        return {
          utxo: parsed.utxo,
          view: computeStreamView(parsed.utxo, parsed.datum),
        };
      }
    }
    return undefined;
  };

  /** Fetch all active authenticated streams for this protocol deployment. */
  getActiveStreams = async (asOfMs?: number) =>
    fetchActiveStreams(
      this.provider,
      this.scripts.scriptAddress,
      this.scripts.policyId,
      asOfMs,
    );
}

function credentialToEnterpriseAddress(
  cred: StreamCredential,
  networkId: 0 | 1,
): string {
  const addrObj =
    cred.type === "key"
      ? pubKeyAddress(cred.hash)
      : scriptAddress(cred.hash);
  return serializeAddressObj(addrObj, networkId);
}
