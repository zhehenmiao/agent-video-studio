#!/usr/bin/env node
/**
 * Local PC 4K Render Worker for Agent Video Studio.
 *
 * Connects outbound to your remote 2C16G Studio server (Cloudflare Tunnel friendly),
 * claims queued MP4 / still / contact-sheet jobs, renders at full local CPU speed
 * (including 4K 3840x2160), saves outputs locally so your local Agent can inspect
 * them directly on disk, and uploads them back to the server in 10MB chunks.
 *
 * Env:
 *   STUDIO_URL           e.g. https://video.your-domain.com (default http://localhost:3000)
 *   STUDIO_API_TOKEN     Bearer token matching server API_TOKEN
 *   WORKER_NAME          Optional display name (default os.hostname())
 *   LOCAL_RENDERS_DIR    Where finished videos/stills stay locally (default ./local-renders)
 *   REMOTION_CONCURRENCY CPU concurrency (default auto: max(2, cpus - 2))
 *   POLL_INTERVAL_MS     Poll interval in ms (default 2500)
 */
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import { bundle } from "@remotion/bundler";
import { renderMedia, renderStill, selectComposition } from "@remotion/renderer";
import {
  buildJianyingDraft,
  type RenderJob,
  type TimelineProject,
} from "@studio/schema";

const execFileAsync = promisify(execFile);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "../../..");

function loadDotEnv() {
  const envPath = path.join(REPO_ROOT, ".env");
  if (!fs.existsSync(envPath)) return;
  for (const rawLine of fs.readFileSync(envPath, "utf8").split(/\r?\n/)) {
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
    if (process.env[key] === undefined) process.env[key] = val;
  }
}

loadDotEnv();

const STUDIO_URL = (
  process.env.STUDIO_URL ||
  process.env.PUBLIC_BASE_URL ||
  "http://localhost:3000"
).replace(/\/$/, "");
const API_TOKEN = (process.env.STUDIO_API_TOKEN || process.env.API_TOKEN || "").trim();
const WORKER_NAME = process.env.WORKER_NAME || `${os.hostname()} (${os.cpus().length}c)`;
const LOCAL_RENDERS_DIR = path.resolve(
  REPO_ROOT,
  process.env.LOCAL_RENDERS_DIR || "./local-renders",
);
const REMOTION_CONCURRENCY = Number(
  process.env.REMOTION_CONCURRENCY ||
    Math.min(8, Math.max(2, Math.floor(os.cpus().length / 2))),
);
const POLL_INTERVAL_MS = Math.max(1000, Number(process.env.POLL_INTERVAL_MS || 2500));
const REMOTION_ENTRY = path.join(REPO_ROOT, "packages/remotion/src/entry.ts");
const ASSET_CACHE_DIR = path.join(LOCAL_RENDERS_DIR, ".asset-cache");
const JIANYING_DRAFTS_ENV = (process.env.JIANYING_DRAFTS_DIR || "").trim();

fs.mkdirSync(LOCAL_RENDERS_DIR, { recursive: true });
fs.mkdirSync(ASSET_CACHE_DIR, { recursive: true });

/** Detect Windows JianYing Pro draft root or fallback to ./local-renders/jianying-drafts */
function resolveJianyingDraftsDir(overrideDir?: string): { dir: string; isNativeJianying: boolean } {
  const candidates = [
    overrideDir?.trim(),
    JIANYING_DRAFTS_ENV,
    process.env.LOCALAPPDATA
      ? path.join(
          process.env.LOCALAPPDATA,
          "JianyingPro",
          "User Data",
          "Projects",
          "com.lveditor.draft",
        )
      : "",
    path.join(os.homedir(), "JianyingPro Drafts"),
  ].filter(Boolean) as string[];

  for (const c of candidates) {
    if (fs.existsSync(c) && fs.statSync(c).isDirectory()) {
      return { dir: c, isNativeJianying: true };
    }
  }
  const fallback = path.join(LOCAL_RENDERS_DIR, "jianying-drafts");
  fs.mkdirSync(fallback, { recursive: true });
  return { dir: fallback, isNativeJianying: false };
}

/** Tiny local 127.0.0.1 HTTP server serving cached assets at zero tunnel latency during 4K renders */
let assetCacheServerUrl: string | null = null;
async function ensureAssetCacheServer(): Promise<string> {
  if (assetCacheServerUrl) return assetCacheServerUrl;
  const server = http.createServer((req, res) => {
    const reqPath = decodeURIComponent((req.url || "/").split("?")[0]);
    const cleanRel = reqPath.replace(/^\/+/, "");
    if (!cleanRel || cleanRel.includes("..")) {
      res.writeHead(400);
      res.end("Bad path");
      return;
    }
    const localFile = path.join(ASSET_CACHE_DIR, cleanRel);
    if (!fs.existsSync(localFile) || !fs.statSync(localFile).isFile()) {
      res.writeHead(404);
      res.end("Not cached");
      return;
    }
    const stat = fs.statSync(localFile);
    const range = req.headers.range;
    if (range) {
      const m = /^bytes=(\d*)-(\d*)$/.exec(range);
      if (m) {
        const start = m[1] ? Number(m[1]) : 0;
        const end = m[2] ? Math.min(stat.size - 1, Number(m[2])) : stat.size - 1;
        res.writeHead(206, {
          "Content-Range": `bytes ${start}-${end}/${stat.size}`,
          "Accept-Ranges": "bytes",
          "Content-Length": end - start + 1,
        });
        fs.createReadStream(localFile, { start, end }).pipe(res);
        return;
      }
    }
    res.writeHead(200, {
      "Content-Length": stat.size,
      "Accept-Ranges": "bytes",
    });
    fs.createReadStream(localFile).pipe(res);
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  const addr = server.address();
  const port = typeof addr === "object" && addr ? addr.port : 0;
  assetCacheServerUrl = `http://127.0.0.1:${port}`;
  console.log(`[worker] Local asset cache proxy ready at ${assetCacheServerUrl}`);
  return assetCacheServerUrl;
}

/** Pre-downloads any remote /media/* assets used by the project into local disk cache once */
async function warmProjectAssetCache(project: TimelineProject): Promise<Map<string, string>> {
  const localFileMap = new Map<string, string>();
  const assets = Object.values(project.assets);
  for (const asset of assets) {
    if (!asset.url.startsWith("/media/")) continue;
    const rel = asset.url.replace(/^\/+/, "");
    const cacheFile = path.join(ASSET_CACHE_DIR, rel);
    fs.mkdirSync(path.dirname(cacheFile), { recursive: true });
    if (!fs.existsSync(cacheFile) || fs.statSync(cacheFile).size === 0) {
      const remoteUrl = `${STUDIO_URL}${asset.url}`;
      const res = await fetch(remoteUrl, { headers: authHeaders() });
      if (!res.ok) {
        console.warn(`[worker] Failed to cache asset ${asset.name} (${res.status})`);
        continue;
      }
      const buf = Buffer.from(await res.arrayBuffer());
      fs.writeFileSync(cacheFile, buf);
      console.log(`[worker] Cached asset locally: ${asset.name} (${Math.round(buf.length / 1024)} KB)`);
    }
    localFileMap.set(asset.id, cacheFile);
  }
  return localFileMap;
}

let bundlePromise: Promise<string> | null = null;
async function ensureBundle(): Promise<string> {
  if (!bundlePromise) {
    console.log(`[worker] Bundling Remotion project from ${REMOTION_ENTRY}...`);
    bundlePromise = bundle({
      entryPoint: REMOTION_ENTRY,
      webpackOverride: (cfg) => ({
        ...cfg,
        resolve: {
          ...cfg.resolve,
          extensionAlias: {
            ...(cfg.resolve?.extensionAlias ?? {}),
            ".js": [".ts", ".tsx", ".js"],
            ".mjs": [".mts", ".mjs"],
          },
        },
      }),
    }).catch((err) => {
      bundlePromise = null;
      throw err;
    });
  }
  return bundlePromise;
}

function authHeaders(extra?: Record<string, string>): Record<string, string> {
  const headers: Record<string, string> = { ...(extra ?? {}) };
  if (API_TOKEN) headers.Authorization = `Bearer ${API_TOKEN}`;
  return headers;
}

async function apiJson<T>(urlPath: string, body?: unknown): Promise<T> {
  const res = await fetch(`${STUDIO_URL}${urlPath}`, {
    method: "POST",
    headers: authHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify(body ?? {}),
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} on ${urlPath}: ${await res.text()}`);
  }
  return res.json() as Promise<T>;
}

async function reportProgress(jobId: string, progress: number) {
  try {
    await apiJson(`/api/v1/worker/jobs/${encodeURIComponent(jobId)}/progress`, {
      progress,
      workerName: WORKER_NAME,
    });
  } catch {
    // non-fatal
  }
}

/** Upload finished 4K MP4 / PNG back to server in 10MB chunks (Cloudflare 100MB safe) */
async function uploadOutputChunked(jobId: string, filePath: string, filename: string) {
  const CHUNK_SIZE = 10 * 1024 * 1024;
  const stat = fs.statSync(filePath);
  const totalChunks = Math.max(1, Math.ceil(stat.size / CHUNK_SIZE));
  const fd = fs.openSync(filePath, "r");

  try {
    for (let i = 0; i < totalChunks; i++) {
      const start = i * CHUNK_SIZE;
      const len = Math.min(CHUNK_SIZE, stat.size - start);
      const buf = Buffer.alloc(len);
      fs.readSync(fd, buf, 0, len, start);

      const res = await fetch(
        `${STUDIO_URL}/api/v1/worker/jobs/${encodeURIComponent(jobId)}/chunk?index=${i}`,
        {
          method: "POST",
          headers: authHeaders({ "Content-Type": "application/octet-stream" }),
          body: buf,
        },
      );
      if (!res.ok) {
        throw new Error(`Chunk ${i} upload failed (${res.status}): ${await res.text()}`);
      }
    }
  } finally {
    fs.closeSync(fd);
  }

  await apiJson(`/api/v1/worker/jobs/${encodeURIComponent(jobId)}/complete`, { filename });
}

async function processJob(job: RenderJob, project: TimelineProject) {
  const projDir = path.join(LOCAL_RENDERS_DIR, project.id);
  fs.mkdirSync(projDir, { recursive: true });
  console.log(
    `\n[worker] Claimed ${job.kind.toUpperCase()} job ${job.id} (${project.meta.width}x${project.meta.height}@${project.meta.fps}fps)`,
  );

  try {
    // Handle Mode 2 Direct-to-Windows JianYing Pro draft write cleanly (no Remotion render needed)
    if (job.kind === "jianying-draft") {
      await reportProgress(job.id, 15);
      const cachedFiles = await warmProjectAssetCache(project);
      await reportProgress(job.id, 45);

      const { dir: draftsRoot, isNativeJianying } = resolveJianyingDraftsDir(
        typeof job.params.draftsDir === "string" ? job.params.draftsDir : undefined,
      );
      const customDraftName =
        typeof job.params.draftName === "string" && job.params.draftName.trim()
          ? job.params.draftName.trim()
          : `${project.name}_v${project.version}`;

      const safeDraftFolder =
        customDraftName.replace(/[<>:"/\\|?*\x00-\x1f]/g, "_").trim().slice(0, 64) ||
        `StudioDraft_${project.id}`;
      const targetDir = path.join(draftsRoot, safeDraftFolder);
      const resDir = path.join(targetDir, "Resources");
      fs.mkdirSync(resDir, { recursive: true });

      const draft = buildJianyingDraft(project, {
        draftName: safeDraftFolder,
        assetPathResolver: (_asset, bundledFilename) => path.join(resDir, bundledFilename),
      });

      // Copy cached media files into draft Resources/
      for (const item of draft.bundledAssets) {
        const src = cachedFiles.get(item.asset.id);
        if (src && fs.existsSync(src)) {
          fs.copyFileSync(src, path.join(resDir, item.bundledFilename));
        }
      }

      const contentJson = JSON.stringify(draft.draftContent);
      const metaJson = JSON.stringify(draft.draftMetaInfo);
      fs.writeFileSync(path.join(targetDir, "draft_content.json"), contentJson, "utf8");
      fs.writeFileSync(path.join(targetDir, "draft_info.json"), contentJson, "utf8");
      fs.writeFileSync(path.join(targetDir, "draft_meta_info.json"), metaJson, "utf8");
      fs.writeFileSync(path.join(targetDir, "README-剪映导入说明.txt"), draft.readmeText, "utf8");

      console.log(
        `[worker] JianYing draft written directly to: ${targetDir} (${isNativeJianying ? "Native JianYing Pro Dir" : "Local Fallback Dir"})`,
      );
      await apiJson(`/api/v1/worker/jobs/${encodeURIComponent(job.id)}/complete`, {
        localOnlyPath: targetDir,
        filename: safeDraftFolder,
      });
      return;
    }

    const serveUrl = await ensureBundle();
    await reportProgress(job.id, 10);

    // Pre-cache all remote server assets locally so 4K rendering never re-fetches over CF Tunnel
    const cacheBaseUrl = await ensureAssetCacheServer();
    await warmProjectAssetCache(project);

    const inputProps = {
      project,
      assetBaseUrl: cacheBaseUrl,
    };

    const composition = await selectComposition({
      serveUrl,
      id: "AgentVideoMain",
      inputProps,
    });

    if (job.kind === "mp4") {
      const videoCodec = String(job.params.codec || "h264") as "h264" | "h265" | "vp9-alpha";
      const isAlphaWebm = videoCodec === "vp9-alpha";
      const ext = isAlphaWebm ? "webm" : "mp4";
      const crf =
        typeof job.params.crf === "number"
          ? job.params.crf
          : videoCodec === "h265"
            ? 20
            : isAlphaWebm
              ? 24
              : 18;
      const filename = `${project.id}-${project.meta.width}x${project.meta.height}-${videoCodec}-${job.id}.${ext}`;
      const localPath = path.join(projDir, filename);
      let lastReported = 10;

      await renderMedia({
        composition,
        serveUrl,
        codec: isAlphaWebm ? "vp9" : videoCodec,
        crf,
        ...(isAlphaWebm ? { pixelFormat: "yuva420p" as const, imageFormat: "png" as const } : {}),
        outputLocation: localPath,
        inputProps,
        concurrency: REMOTION_CONCURRENCY,
        onProgress: ({ progress }) => {
          const pct = Math.min(92, Math.round(12 + progress * 80));
          if (pct >= lastReported + 3) {
            lastReported = pct;
            void reportProgress(job.id, pct);
          }
        },
      });

      console.log(`[worker] Local ${ext.toUpperCase()} (${videoCodec}) ready: ${localPath}`);
      await reportProgress(job.id, 95);
      await uploadOutputChunked(job.id, localPath, filename);
      console.log(`[worker] Uploaded & completed ${job.id}`);
      return;
    }

    if (job.kind === "still") {
      const frame = Math.max(
        0,
        Math.min(
          composition.durationInFrames - 1,
          Math.round(Number(job.params.frame ?? 0)),
        ),
      );
      const filename = `${project.id}-f${frame}-${job.id}.png`;
      const localPath = path.join(projDir, filename);

      await renderStill({
        composition,
        serveUrl,
        output: localPath,
        frame,
        imageFormat: "png",
        inputProps,
      });

      console.log(`[worker] Local Still ready: ${localPath}`);
      await uploadOutputChunked(job.id, localPath, filename);
      console.log(`[worker] Uploaded & completed ${job.id}`);
      return;
    }

    if (job.kind === "contact-sheet") {
      const count = Math.max(2, Math.min(8, Number(job.params.count ?? 8)));
      const maxFrame = Math.max(0, composition.durationInFrames - 1);
      const rawFrames = Array.isArray(job.params.frames)
        ? (job.params.frames as number[])
        : null;
      const frames =
        rawFrames && rawFrames.length > 0
          ? rawFrames
              .slice(0, 8)
              .map((f) => Math.max(0, Math.min(maxFrame, Math.round(Number(f)))))
          : Array.from({ length: count }, (_, idx) =>
              count === 1 ? 0 : Math.round((idx / (count - 1)) * maxFrame),
            );

      const jobDir = path.join(projDir, job.id);
      fs.mkdirSync(jobDir, { recursive: true });
      const frameFiles: string[] = [];

      for (let i = 0; i < frames.length; i++) {
        const f = frames[i];
        const outFile = path.join(jobDir, `tile_${String(i).padStart(2, "0")}_f${f}.png`);
        await renderStill({
          composition,
          serveUrl,
          output: outFile,
          frame: f,
          imageFormat: "png",
          scale: project.meta.width > 2000 ? 0.25 : 0.5,
          inputProps,
        });
        frameFiles.push(outFile);
        await reportProgress(job.id, Math.round(15 + ((i + 1) / frames.length) * 75));
      }

      const sheetName = `${project.id}-sheet-${job.id}.png`;
      const sheetPath = path.join(projDir, sheetName);
      let uploadPath = frameFiles[0];
      let uploadName = `${project.id}-f${frames[0]}-${job.id}.png`;

      try {
        const cols = Math.min(4, frames.length);
        const rows = Math.ceil(frames.length / cols);
        const inputs = frameFiles.flatMap((fp) => ["-i", fp]);
        const filter = `${frameFiles.map((_, idx) => `[${idx}:v]scale=480:-1[v${idx}]`).join(";")};${frameFiles
          .map((_, idx) => `[v${idx}]`)
          .join("")}concat=n=${frameFiles.length}:v=1:a=0,tile=${cols}x${rows}[out]`;

        await execFileAsync("ffmpeg", [
          "-y",
          ...inputs,
          "-filter_complex",
          filter,
          "-map",
          "[out]",
          "-frames:v",
          "1",
          sheetPath,
        ]);
        if (fs.existsSync(sheetPath)) {
          uploadPath = sheetPath;
          uploadName = sheetName;
        }
      } catch {
        // ffmpeg not installed locally — individual frames remain in jobDir for local Agent!
      }

      console.log(`[worker] Local QA frames saved in: ${jobDir}`);
      await uploadOutputChunked(job.id, uploadPath, uploadName);
      console.log(`[worker] Uploaded & completed ${job.id}`);
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error(`[worker] Job ${job.id} failed:`, msg);
    await apiJson(`/api/v1/worker/jobs/${encodeURIComponent(job.id)}/fail`, { error: msg }).catch(
      () => {},
    );
  }
}

async function loop() {
  console.log(`==========================================================`);
  console.log(` Agent Video Studio — Local 4K Render Worker`);
  console.log(` Server:      ${STUDIO_URL}`);
  console.log(` Worker:      ${WORKER_NAME} (concurrency=${REMOTION_CONCURRENCY})`);
  console.log(` Local Out:   ${LOCAL_RENDERS_DIR}`);
  console.log(`==========================================================`);

  const once = process.argv.includes("--once");

  while (true) {
    try {
      const res = await apiJson<{ job: RenderJob | null; project?: TimelineProject }>(
        "/api/v1/worker/claim",
        { workerName: WORKER_NAME },
      );
      if (res.job && res.project) {
        await processJob(res.job, res.project);
        if (once) break;
        continue;
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.error(`[worker] Poll error: ${msg}`);
    }
    if (once) break;
    await new Promise((r) => setTimeout(r, POLL_INTERVAL_MS));
  }
}

void loop();
