import { build } from "esbuild";
await build({
  entryPoints: ["backend/src/server.ts", "backend/src/lambda.ts"],
  outdir: "backend/dist",
  bundle: true,
  platform: "node",
  format: "cjs",
  target: "node22",
  outExtension: { ".js": ".cjs" },
  minify: true,
});
