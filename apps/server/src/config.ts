import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = path.resolve(__dirname, "../../..");

function loadDotEnv() {
  const envPath = path.join(REPO_ROOT, ".env");
  if (!fs.existsSync(envPath)) return;
  const content = fs.readFileSync(envPath, "utf8");
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim();
    let val = line.slice(eq + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (process.env[key] === undefined) {
      process.env[key] = val;
    }
  }
}

loadDotEnv();

const dataDir = path.resolve(
  REPO_ROOT,
  process.env.DATA_DIR || "./workspace-data",
);

export const config = {
  port: Number(process.env.PORT || 3000),
  host: process.env.HOST || "0.0.0.0",
  publicBaseUrl: (process.env.PUBLIC_BASE_URL || `http://localhost:${process.env.PORT || 3000}`).replace(
    /\/$/,
    "",
  ),
  apiToken: (process.env.API_TOKEN || "").trim(),
  dataDir,
  dbPath: path.join(dataDir, "studio.sqlite"),
  assetsDir: path.join(dataDir, "assets"),
  rendersDir: path.join(dataDir, "renders"),
  qaDir: path.join(dataDir, "qa"),
  chunksDir: path.join(dataDir, "chunks"),
  renderConcurrency: Math.max(1, Number(process.env.RENDER_CONCURRENCY || 1)),
  remotionConcurrency: Math.max(1, Number(process.env.REMOTION_CONCURRENCY || 2)),
  /**
   * local       = render directly on this server (default for all-in-one local dev)
   * remote-only = never render on server; wait for local PC render-worker to claim jobs (recommended for 2C16G + 4K)
   * hybrid      = prefer online local worker, fallback to server if no worker is connected
   */
  renderMode: (process.env.RENDER_MODE || "local") as "local" | "remote-only" | "hybrid",
  webDistDir: path.join(REPO_ROOT, "apps/web/dist"),
  remotionEntryPath: path.join(REPO_ROOT, "packages/remotion/src/entry.ts"),
};

for (const dir of [
  config.dataDir,
  config.assetsDir,
  config.rendersDir,
  config.qaDir,
  config.chunksDir,
]) {
  fs.mkdirSync(dir, { recursive: true });
}
