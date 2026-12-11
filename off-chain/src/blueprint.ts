import {
  applyParamsToScript,
  NetworkInput,
  resolveScriptHash,
  TxBuilder,
} from "@meshsdk/core";

import { bundledBlueprint } from "./blueprint.generated.js";
import { encodeStreamParamsJson, StreamParams } from "./types.js";

/** Plutus language version our Aiken validators compile to. */
export const LANGUAGE_VERSION = "V3" as const;

/** CIP-57 Plutus blueprint shape produced by `aiken build`. */
export type Blueprint = {
  validators: { title: string; compiledCode: string; [key: string]: unknown }[];
  [key: string]: unknown;
};

/** Parameterised multi-purpose script identifiers for one protocol deployment. */
export type StreamPayrollScripts = {
  /** Compiled CBOR of the parameterised multi-purpose validator (`mint` + `spend`). */
  scriptCbor: string;
  /** Policy ID and script hash (identical for a multi-purpose validator). */
  policyId: string;
  /** Bech32 script address for the configured network. */
  scriptAddress: string;
};

export { bundledBlueprint };

/** Whether a compiled blueprint was bundled at build time. */
export function hasBundledBlueprint(): boolean {
  return bundledBlueprint !== null;
}

/** Locate a validator by `<validator>.<purpose>` suffix in a CIP-57 blueprint. */
export function findValidator(blueprint: Blueprint, suffix: string): string {
  const validator = blueprint.validators.find(
    (v) => v.title === suffix || v.title.endsWith(`.${suffix}`),
  );
  if (!validator) {
    const known = blueprint.validators.map((v) => v.title).join(", ");
    throw new Error(
      `Validator "${suffix}" not found in blueprint. Available: ${known}`,
    );
  }
  return validator.compiledCode;
}

/** Read the unparameterised `stream_payroll` compiled code from a blueprint. */
export function getStreamPayrollCompiledCode(
  blueprint: Blueprint | null = bundledBlueprint,
): string {
  if (blueprint === null) {
    throw new Error(
      "No blueprint was bundled into this build. Run `just build-on-chain` " +
        "to generate ../blueprint/plutus.json, then run `just build-off-chain`.",
    );
  }
  // Both `stream_payroll.mint` and `stream_payroll.spend` share identical
  // compiledCode in a multi-purpose Aiken validator.
  return findValidator(blueprint, "stream_payroll.spend");
}

/**
 * Apply `StreamParams` to the compiled `stream_payroll` validator and derive
 * its policy ID and script address for `network`. Pure (no network/wallet I/O).
 */
export function deriveStreamPayrollScripts(
  params: StreamParams,
  network: NetworkInput,
  compiledCode: string = getStreamPayrollCompiledCode(),
): StreamPayrollScripts {
  const scriptCbor = applyParamsToScript(
    compiledCode,
    [encodeStreamParamsJson(params)],
    "JSON",
  );
  const policyId = resolveScriptHash(scriptCbor, LANGUAGE_VERSION);
  const builder = new TxBuilder({ network });
  const scriptAddress = builder.scriptAddress({
    code: scriptCbor,
    version: LANGUAGE_VERSION,
  });

  return { scriptCbor, policyId, scriptAddress };
}
