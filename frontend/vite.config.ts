/// <reference types="vitest" />
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import tsconfigPaths from "vite-tsconfig-paths";

export default defineConfig(({ mode }) => {
  const docs = mode === "docs";

  return {
    base: docs ? "./" : "/",
    plugins: [react(), tailwindcss(), tsconfigPaths()],
    build: {
      outDir: docs ? "docs-build" : "build",
      emptyOutDir: true,
      rollupOptions: {
        input: docs ? "index-docs.html" : "index.html",
      },
    },
    server: {
      proxy: {
        "/api": "http://localhost:8080",
        "/ingest": "http://localhost:8080",
      },
    },
  };
});
