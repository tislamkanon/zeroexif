// Compiles engine-src/ (TypeScript parsers + pdf-lib + jszip) into plain browser JS in ./engine
// Only needed if you change engine-src/. Run: npm install && npm run build:engine
import { build } from "esbuild";
import { rm } from "node:fs/promises";

await rm("engine", { recursive: true, force: true });
await build({
  entryPoints: { engine: "engine-src/entry.js", inspect: "engine-src/inspect.js" },
  outdir: "engine",
  bundle: true,
  splitting: true,
  format: "esm",
  target: "es2020",
  minify: true,
  legalComments: "none",
});
