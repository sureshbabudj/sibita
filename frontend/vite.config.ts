/// <reference types="vitest" />
import { cwd } from "node:process";
import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import tsconfigPaths from "vite-tsconfig-paths";
import { docsSsg } from "./scripts/vite-plugin-docs-ssg";
import { mermaidSvg } from "./scripts/vite-plugin-mermaid-svg";

function normalizeBase(value: string): string {
  const trimmed = value.trim();
  if (!trimmed || trimmed === "/") return "/";
  const path = trimmed.replace(/^\/+|\/+$/g, "");
  return path ? `/${path}/` : "/";
}

export default defineConfig(({ mode }) => {
  const docs = mode === "docs";
  const docsBase = docs
    ? normalizeBase(loadEnv(mode, cwd(), "VITE_").VITE_DOCS_BASE || "/sibita/")
    : "/";

  return {
    base: docs ? docsBase : "/",
    plugins: [
      mermaidSvg(),
      react(),
      tailwindcss(),
      tsconfigPaths(),
      ...(docs ? [docsSsg()] : []),
    ],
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
