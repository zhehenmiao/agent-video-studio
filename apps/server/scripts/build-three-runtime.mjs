import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as esbuild from "esbuild";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const serverRoot = path.resolve(__dirname, "..");
const entryPoint = path.join(serverRoot, "src/vendor/hf-three-runtime.ts");
const outDir = path.join(serverRoot, "dist/vendor");
const outFile = path.join(outDir, "hf-three-runtime.js");

fs.mkdirSync(outDir, { recursive: true });

await esbuild.build({
  entryPoints: [entryPoint],
  outfile: outFile,
  bundle: true,
  minify: true,
  format: "iife",
  target: ["chrome114", "es2020"],
  platform: "browser",
  legalComments: "inline",
  banner: {
    js: "/* Agent Video Studio HyperFrames Three.js Runtime | Bundles three@0.170.0 + GLTFLoader + EffectComposer/RenderPass/UnrealBloomPass/OutputPass (MIT License) - Zero CDN */",
  },
});

const stat = fs.statSync(outFile);
console.log(
  `[build-three-runtime] Bundled ${path.relative(serverRoot, outFile)} (${(stat.size / 1024).toFixed(1)} KB)`,
);
