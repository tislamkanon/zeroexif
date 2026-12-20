// Bundles the Firebase SDK wrapper (src/auth/auth.js) into public/assets/auth/auth.js
// Run: npm run build:auth   (only needed when src/auth/auth.js changes)
import { build } from "esbuild";
import { rm } from "node:fs/promises";

await rm("public/assets/auth", { recursive: true, force: true });
await build({
  entryPoints: { auth: "src/auth/auth.js" },
  outdir: "public/assets/auth",
  bundle: true,
  format: "esm",
  target: "es2020",
  minify: true,
  legalComments: "none",
});
