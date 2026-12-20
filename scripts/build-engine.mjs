// Compiles engine-src/ (TypeScript parsers + pdf-lib + jszip) into plain browser JS in src/engine/
// Only needed if you change public/assets/engine/. Run: npm install && npm run build:engine
import { build } from "esbuild";
import { rm } from "node:fs/promises";

await rm("public/assets/engine", { recursive: true, force: true });
await build({
  entryPoints: { engine: "src/engine/entry.js", inspect: "src/engine/inspect.js" },
  outdir: "public/assets/engine",
  bundle: true,
  splitting: true,
  format: "esm",
  target: "es2020",
  minify: true,
  legalComments: "none",
});
