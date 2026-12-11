import {
  bundledBlueprint,
  hasBundledBlueprint,
} from "./blueprint.js";
import { createStreamPayrollContractFromEnv, loadEnv } from "./node.js";

async function main() {
  console.log("stream_payroll off-chain CLI");
  console.log(
    `Blueprint: ${
      hasBundledBlueprint()
        ? `loaded (${bundledBlueprint!.validators.length} validator entries)`
        : "missing (run `just build-on-chain` first)"
    }`,
  );

  const envRes = loadEnv();
  if (!envRes.ok) {
    console.log(`Environment incomplete. Missing: ${envRes.missing.join(", ")}`);
    return;
  }

  const { contract, wallet } = await createStreamPayrollContractFromEnv({
    env: envRes.env,
  });
  console.log(`Network:        ${envRes.env.network}`);
  console.log(`Wallet:         ${await wallet.getChangeAddress()}`);
  console.log(`Policy ID:      ${contract.scripts.policyId}`);
  console.log(`Script Address: ${contract.scripts.scriptAddress}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
