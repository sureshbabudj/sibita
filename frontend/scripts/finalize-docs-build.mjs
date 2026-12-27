import { rename, rm } from "node:fs/promises";
import { resolve } from "node:path";

const outDir = resolve("docs-build");
await rm(resolve(outDir, "index.html"), { force: true });
await rename(resolve(outDir, "index-docs.html"), resolve(outDir, "index.html"));
