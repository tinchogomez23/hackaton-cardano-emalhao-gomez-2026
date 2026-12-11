import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import wasm from "vite-plugin-wasm";
import { nodePolyfills } from "vite-plugin-node-polyfills";

const here = dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  // Read shared root `.env` so `DEMETER_API_KEY` / `BLOCKFROST_PROJECT_ID` /
  // `TREASURY_ADDRESS` / `FEE_BPS` / `CARDANO_NETWORK` work without duplication.
  envDir: "..",
  envPrefix: ["VITE_", "CARDANO_", "DEMETER_", "BLOCKFROST_", "TREASURY_", "FEE_"],
  resolve: {
    dedupe: ["@meshsdk/core"],
    alias: {
      "@meshsdk/core": resolve(here, "node_modules/@meshsdk/core"),
    },
  },
  plugins: [
    react(),
    tailwindcss(),
    wasm(),
    nodePolyfills({
      globals: { Buffer: true, global: true, process: true },
    }),
  ],
  server: {
    port: 5173,
  },
  build: {
    target: "esnext",
  },
});
