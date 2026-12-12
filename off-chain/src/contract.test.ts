import { describe, expect, it } from "vitest";
import { serializeData } from "@meshsdk/core";

import {
  deriveStreamPayrollScripts,
  getStreamPayrollCompiledCode,
  hasBundledBlueprint,
} from "./blueprint.js";
import {
  addressToStreamAddress,
  calculateFee,
  decodeStreamDatum,
  deriveStreamId,
  encodeStreamDatum,
  streamAddressToBech32,
  StreamDatum,
  StreamParams,
  vestedQuantity,
} from "./types.js";

const bundled = hasBundledBlueprint();

const SAMPLE_PARAMS: StreamParams = {
  treasury: {
    type: "key",
    hash: "33333333333333333333333333333333333333333333333333333333",
  },
  feeBps: 100,
};

describe("stream_payroll off-chain unit tests", () => {
  it("computes protocol fee with ceiling division (no dust bypass)", () => {
    expect(calculateFee(1_000n, 100)).toBe(10n);
    expect(calculateFee(50n, 100)).toBe(1n);
    expect(calculateFee(1n, 100)).toBe(1n);
    expect(calculateFee(10_000_000n, 100)).toBe(100_000n);
    expect(calculateFee(1_000n, 0)).toBe(0n);
  });

  it("computes linear vesting accurately across boundaries", () => {
    expect(vestedQuantity(1_000n, 1_000, 2_000, 500)).toBe(0n);
    expect(vestedQuantity(1_000n, 1_000, 2_000, 1_000)).toBe(0n);
    expect(vestedQuantity(1_000n, 1_000, 2_000, 1_400)).toBe(400n);
    expect(vestedQuantity(1_000n, 1_000, 2_000, 1_500)).toBe(500n);
    expect(vestedQuantity(1_000n, 1_000, 2_000, 2_000)).toBe(1_000n);
    expect(vestedQuantity(1_000n, 1_000, 2_000, 5_000)).toBe(1_000n);
  });

  it("derives deterministic 32-byte hex streamId from seed OutputReference", () => {
    const id1 = deriveStreamId(
      "0000000000000000000000000000000000000000000000000000000000000001",
      0,
    );
    const id2 = deriveStreamId(
      "0000000000000000000000000000000000000000000000000000000000000001",
      1,
    );
    expect(id1).toMatch(/^[0-9a-f]{64}$/);
    expect(id2).toMatch(/^[0-9a-f]{64}$/);
    expect(id1).not.toBe(id2);
  });

  it("round-trips StreamDatum through Plutus CBOR serialization (base & enterprise addresses)", () => {
    const baseDatum: StreamDatum = {
      streamId: deriveStreamId("aa".repeat(32), 0),
      employer: { type: "key", hash: "11".repeat(28) },
      beneficiaryAddress: {
        payment: { type: "key", hash: "22".repeat(28) },
        stake: { type: "key", hash: "66".repeat(28) },
      },
      assetPolicy: "bb".repeat(28),
      assetName: "745553444d",
      totalAmount: 5_000_000n,
      startTime: 1_700_000_000_000,
      endTime: 1_700_003_600_000,
    };

    const baseCbor = serializeData(encodeStreamDatum(baseDatum));
    expect(decodeStreamDatum(baseCbor)).toEqual(baseDatum);

    // Reconstruct bech32 base address and parse back identically.
    const bech32Base = streamAddressToBech32(baseDatum.beneficiaryAddress, 0);
    expect(bech32Base.startsWith("addr_test1q")).toBe(true);
    expect(addressToStreamAddress(bech32Base)).toEqual(
      baseDatum.beneficiaryAddress,
    );

    const enterpriseDatum: StreamDatum = {
      ...baseDatum,
      beneficiaryAddress: {
        payment: { type: "script", hash: "22".repeat(28) },
      },
    };
    const entCbor = serializeData(encodeStreamDatum(enterpriseDatum));
    expect(decodeStreamDatum(entCbor)).toEqual(enterpriseDatum);

    const bech32Ent = streamAddressToBech32(
      enterpriseDatum.beneficiaryAddress,
      0,
    );
    expect(bech32Ent.startsWith("addr_test1w")).toBe(true);
    expect(addressToStreamAddress(bech32Ent)).toEqual(
      enterpriseDatum.beneficiaryAddress,
    );
  });

  it.runIf(bundled)(
    "loads stream_payroll from bundled blueprint and derives preprod script address",
    () => {
      const code = getStreamPayrollCompiledCode();
      expect(code.length).toBeGreaterThan(0);

      const scripts = deriveStreamPayrollScripts(SAMPLE_PARAMS, "preprod");
      expect(scripts.policyId).toMatch(/^[0-9a-f]{56}$/);
      expect(scripts.scriptAddress.startsWith("addr_test")).toBe(true);
    },
  );
});
