import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import react from "@vitejs/plugin-react";
import { build, type Plugin, type ResolvedConfig } from "vite";
import { mermaidSvg } from "./vite-plugin-mermaid-svg";

interface DocsSsgPage {
  path: string;
  title: string;
}

interface DocsSsrModule {
  pages: DocsSsgPage[];
  render: (path: string) => string;
}

const ROOT_CONTAINER = '<div id="root"></div>';

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function outputFile(outDir: string, routePath: string): string {
  const clean = routePath.replace(/^\/+|\/+$/g, "");
  return clean ? join(outDir, clean, "index.html") : join(outDir, "index.html");
}

/**
 * Pre-renders every documentation route into nested `index.html` files after
 * the client build. The SSR bundle is built in a temp cache directory and
 * removed once all pages have been written.
 */
export function docsSsg(): Plugin {
  let config: ResolvedConfig;

  return {
    name: "sibita-docs-ssg",
    apply: "build",
    configResolved(resolved) {
      config = resolved;
    },
    async closeBundle() {
      const outDir = resolve(config.root, config.build.outDir);
      const templatePath = join(outDir, "index-docs.html");
      const template = await readFile(templatePath, "utf8");

      if (!template.includes(ROOT_CONTAINER)) {
        throw new Error(`docs-ssg: could not find ${ROOT_CONTAINER} in ${templatePath}`);
      }

      const ssrOutDir = resolve(config.root, "node_modules/.cache/sibita-docs-ssr");

      await rm(ssrOutDir, { recursive: true, force: true });

      try {
        await build({
          configFile: false,
          root: config.root,
          base: config.base,
          mode: config.mode,
          logLevel: "warn",
          plugins: [mermaidSvg(), react()],
          resolve: {
            alias: {
              "@": resolve(config.root, "src"),
            },
          },
          build: {
            ssr: "src/docs-ssr.tsx",
            outDir: ssrOutDir,
            emptyOutDir: true,
            copyPublicDir: false,
            minify: false,
            reportCompressedSize: false,
            rollupOptions: {
              output: { entryFileNames: "docs-ssr.js" },
            },
          },
        });

        const ssrEntry = join(ssrOutDir, "docs-ssr.js");
        const mod = (await import(pathToFileURL(ssrEntry).href)) as DocsSsrModule;

        for (const page of mod.pages) {
          const markup = mod.render(page.path);
          const html = template
            .replace(
              /<title>[\s\S]*?<\/title>/i,
              () => `<title>${escapeHtml(page.title)}</title>`,
            )
            .replace(ROOT_CONTAINER, () => `<div id="root">${markup}</div>`);
          const filePath = outputFile(outDir, page.path);

          await mkdir(dirname(filePath), { recursive: true });
          await writeFile(filePath, html, "utf8");
        }
      } finally {
        await rm(ssrOutDir, { recursive: true, force: true });
      }

      await rm(templatePath, { force: true });
    },
  };
}
