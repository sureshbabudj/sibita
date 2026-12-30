import { readFile } from "node:fs/promises";
import { render } from "pele";
import type { Plugin } from "vite";

const MERMAID_FENCE = /```mermaid[ \t]*\r?\n([\s\S]*?)```/g;

/**
 * Replaces fenced `mermaid` blocks in raw Markdown imports with pre-rendered
 * SVG blocks (`mermaid-svg`). Pele runs only in Node during Vite's transform,
 * so no diagram renderer is shipped in the client bundle.
 */
export function mermaidSvg(): Plugin {
  return {
    name: "sibita-mermaid-svg",
    enforce: "pre",
    load: {
      order: "pre",
      async handler(id) {
        const queryIndex = id.indexOf("?");
        if (queryIndex === -1) return null;

        const filePath = id.slice(0, queryIndex);
        const params = new URLSearchParams(id.slice(queryIndex + 1));
        if (!filePath.endsWith(".md") || !params.has("raw")) return null;

        const source = await readFile(filePath, "utf8");
        if (!source.includes("```mermaid")) return null;
        this.addWatchFile(filePath);

        let rendered = 0;
        const transformed = source.replace(MERMAID_FENCE, (match, chart: string) => {
          try {
            const { svg } = render(chart.trim());
            rendered += 1;
            return `\`\`\`mermaid-svg\n${svg}\n\`\`\``;
          } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            this.warn(`failed to render Mermaid block in ${filePath}: ${message}`);
            return match;
          }
        });

        if (rendered === 0) return null;
        return `export default ${JSON.stringify(transformed)};`;
      },
    },
  };
}
