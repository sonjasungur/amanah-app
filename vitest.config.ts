import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import path from "path";

export default defineConfig({
  plugins: [react()],
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: ["./src/__tests__/setup.ts"],
    exclude: ["**/node_modules/**", "**/e2e/**", "**/e2e-flags/**", "**/e2e-mobile/**", "**/.next/**", "**/.next-e2e-flags/**"],
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
      // Next.js resolves the "server-only" marker itself (installing the package is optional, see
      // node_modules/next/dist/docs/01-app/01-getting-started/05-server-and-client-components.md); tests use Next's empty stub.
      "server-only": path.resolve(__dirname, "./node_modules/next/dist/compiled/server-only/empty.js"),
    },
  },
});
