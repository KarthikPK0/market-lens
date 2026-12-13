import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

const projectRoot = resolve(fileURLToPath(new URL(".", import.meta.url)));

// Browser app only. Provider credentials must stay in the server process and
// must never be exposed through VITE_* variables.
export default defineConfig({
  resolve: {
    alias: {
      "@market-lens/shared": resolve(projectRoot, "../../packages/shared/src/index.ts"),
      "@market-lens/chart-core": resolve(projectRoot, "../../packages/chart-core/src/index.ts"),
      "@market-lens/chart-renderer": resolve(projectRoot, "../../packages/chart-renderer/src/index.ts"),
    },
  },
  server: {
    port: 5173,
    proxy: { "/api": "http://127.0.0.1:8787" },
  },
  build: {
    outDir: "dist",
    sourcemap: true,
  },
});
