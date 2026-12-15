#!/usr/bin/env node
/**
 * Local PC 4K HyperFrames + FFmpeg Render Worker for Agent Video Studio v2.0.
 *
 * Connects outbound to your remote 2C16G Studio server (Cloudflare Tunnel friendly),
 * claims queued 1080p / 2K / 4K HyperFrames MP4, still, contact-sheet & JianYing direct-write jobs,
 * caches remote media locally in ./local-renders/.asset-cache/, renders deterministically via
 * headless Chromium + independent FFmpeg audio mixing (-14 LUFS), saves outputs locally on disk,
 * and uploads them back to the server in 10MB chunks.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { spawn, execFile } from "node:child_process";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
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

const PRIMARY_STUDIO_URL = (
  process.env.STUDIO_URL ||
  process.env.PUBLIC_BASE_URL ||
  "http://localhost:3000"
).replace(/\/$/, "");
const FALLBACK_STUDIO_URL = (process.env.STUDIO_FALLBACK_URL || "")
  .trim()
  .replace(/\/$/, "");
const PRIMARY_PROBE_TIMEOUT_MS = Math.max(
  800,
  Math.min(8000, Number(process.env.STUDIO_PROBE_TIMEOUT_MS || 2500)),
);
const PRIMARY_RECHECK_INTERVAL_MS = 60_000;
const API_TOKEN = (process.env.STUDIO_API_TOKEN || process.env.API_TOKEN || "").trim();
const WORKER_NAME = process.env.WORKER_NAME || `${os.hostname()} (${os.cpus().length}c)`;
const LOCAL_RENDERS_DIR = path.resolve(
  REPO_ROOT,
  process.env.LOCAL_RENDERS_DIR || "./local-renders",
);
const POLL_INTERVAL_MS = Math.max(1000, Number(process.env.POLL_INTERVAL_MS || 2500));
const RENDER_CONCURRENCY = Math.max(
  1,
  Math.min(
    4,
    Math.round(Number(process.env.RENDER_CONCURRENCY || 2)) || 2,
  ),
);
const RENDER_MIN_FREE_MEM_GB = Math.max(
  1.5,
  Number(process.env.RENDER_MIN_FREE_MEM_GB || 3.5) || 3.5,
);
const RENDER_ENCODER_MODE = ((): "auto" | "nvenc" | "cpu" => {
  const raw = (process.env.RENDER_ENCODER || "auto").trim().toLowerCase();
  if (raw === "nvenc" || raw === "cpu") return raw;
  return "auto";
})();
const RENDER_SKIP_RAF_MODE = ((): "always" | "never" | "auto" => {
  const raw = (process.env.RENDER_SKIP_RAF ?? "auto").trim().toLowerCase();
  if (raw === "1" || raw === "true" || raw === "always") return "always";
  if (raw === "0" || raw === "false" || raw === "never") return "never";
  return "auto";
})();
const PARALLEL_MIN_FRAMES = 240;
const ASSET_CACHE_DIR = path.join(LOCAL_RENDERS_DIR, ".asset-cache");
const JIANYING_DRAFTS_ENV = (process.env.JIANYING_DRAFTS_DIR || "").trim();

const nvencProbeCache = new Map<string, boolean>();

async function probeNvencEncoder(
  ffmpeg: string,
  codec: "h264" | "h265",
  isTenBit: boolean,
): Promise<boolean> {
  const enc = codec === "h265" ? "hevc_nvenc" : "h264_nvenc";
  const cacheKey = `${enc}:${isTenBit ? "10" : "8"}`;
  if (nvencProbeCache.has(cacheKey)) return nvencProbeCache.get(cacheKey)!;
  const pixFmt = codec === "h265" && isTenBit ? "p010le" : "yuv420p";
  try {
    await execFileAsync(
      ffmpeg,
      [
        "-hide_banner",
        "-loglevel",
        "error",
        "-f",
        "lavfi",
        "-i",
        "color=c=black:s=256x256:r=30:d=0.1",
        "-vf",
        `scale=out_color_matrix=bt709:out_range=tv,format=${pixFmt}`,
        "-c:v",
        enc,
        "-pix_fmt",
        pixFmt,
        ...(codec === "h265" && isTenBit ? ["-profile:v", "main10"] : []),
        "-preset",
        "p5",
        "-rc",
        "vbr",
        "-cq",
        "20",
        "-b:v",
        "0",
        "-color_range",
        "tv",
        "-colorspace",
        "bt709",
        "-color_primaries",
        "bt709",
        "-color_trc",
        "bt709",
        "-f",
        "null",
        "-",
      ],
      { timeout: 10_000 },
    );
    nvencProbeCache.set(cacheKey, true);
    return true;
  } catch {
    nvencProbeCache.set(cacheKey, false);
    return false;
  }
}

fs.mkdirSync(LOCAL_RENDERS_DIR, { recursive: true });
fs.mkdirSync(ASSET_CACHE_DIR, { recursive: true });

async function resolveFfmpegBin(): Promise<string> {
  try {
    const mod = (await import("ffmpeg-static")) as unknown as { default?: string | null };
    if (typeof mod.default === "string" && mod.default && fs.existsSync(mod.default)) {
      return mod.default;
    }
  } catch {}
  return "ffmpeg";
}

function resolveChromiumBin(): string | undefined {
  const candidates = [
    process.env.CHROME_EXECUTABLE_PATH,
    process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
    "/usr/bin/google-chrome",
  ].filter(Boolean) as string[];
  return candidates.find((c) => fs.existsSync(c));
}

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

function authHeaders(extra?: Record<string, string>): Record<string, string> {
  const headers: Record<string, string> = { ...(extra ?? {}) };
  if (API_TOKEN) headers.Authorization = `Bearer ${API_TOKEN}`;
  return headers;
}

let activeStudioUrl = PRIMARY_STUDIO_URL;
let routeResolvedAt = 0;
let routeProbePromise: Promise<string> | null = null;

function hasFallbackRoute(): boolean {
  return Boolean(FALLBACK_STUDIO_URL && FALLBACK_STUDIO_URL !== PRIMARY_STUDIO_URL);
}

function getOtherStudioUrl(current: string): string | null {
  if (!hasFallbackRoute()) return null;
  return current === PRIMARY_STUDIO_URL ? FALLBACK_STUDIO_URL : PRIMARY_STUDIO_URL;
}

function routeLabel(url: string): string {
  if (!hasFallbackRoute()) return "single";
  return url === PRIMARY_STUDIO_URL ? "LAN/primary" : "public fallback";
}

async function probeStudioUrl(url: string): Promise<boolean> {
  try {
    const res = await fetch(`${url}/api/v1/server-info`, {
      headers: authHeaders(),
      signal: AbortSignal.timeout(PRIMARY_PROBE_TIMEOUT_MS),
    });
    return res.ok;
  } catch {
    return false;
  }
}

async function resolveActiveStudioUrl(forceProbe = false): Promise<string> {
  if (!hasFallbackRoute()) {
    activeStudioUrl = PRIMARY_STUDIO_URL;
    return activeStudioUrl;
  }
  const now = Date.now();
  const shouldProbe =
    forceProbe ||
    routeResolvedAt === 0 ||
    (activeStudioUrl === FALLBACK_STUDIO_URL && now - routeResolvedAt >= PRIMARY_RECHECK_INTERVAL_MS);
  if (!shouldProbe) return activeStudioUrl;
  if (routeProbePromise) return routeProbePromise;

  routeProbePromise = (async () => {
    const primaryOk = await probeStudioUrl(PRIMARY_STUDIO_URL);
    routeResolvedAt = Date.now();
    const nextUrl = primaryOk ? PRIMARY_STUDIO_URL : FALLBACK_STUDIO_URL;
    if (nextUrl !== activeStudioUrl) {
      activeStudioUrl = nextUrl;
      console.log(
        `[worker] Route switched -> ${activeStudioUrl} (${routeLabel(activeStudioUrl)})`,
      );
    }
    return activeStudioUrl;
  })().finally(() => {
    routeProbePromise = null;
  });

  return routeProbePromise;
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit = {},
  timeoutMs = 30_000,
): Promise<Response> {
  return fetch(url, {
    ...init,
    signal: AbortSignal.timeout(timeoutMs),
  });
}

async function fetchStudio(
  urlPath: string,
  init: RequestInit = {},
  timeoutMs = 30_000,
): Promise<Response> {
  const base = await resolveActiveStudioUrl();
  try {
    const res = await fetchWithTimeout(`${base}${urlPath}`, init, timeoutMs);
    if (res.status >= 502 && res.status <= 504) {
      const alt = getOtherStudioUrl(base);
      if (alt) {
        console.warn(
          `[worker] ${base} returned HTTP ${res.status} on ${urlPath}, failing over -> ${alt} (${routeLabel(alt)})`,
        );
        activeStudioUrl = alt;
        routeResolvedAt = Date.now();
        return await fetchWithTimeout(`${alt}${urlPath}`, init, timeoutMs);
      }
    }
    return res;
  } catch (err) {
    const alt = getOtherStudioUrl(base);
    if (!alt) throw err;
    const reason = err instanceof Error ? err.message : String(err);
    console.warn(
      `[worker] ${base} unreachable on ${urlPath} (${reason}), failing over -> ${alt} (${routeLabel(alt)})`,
    );
    activeStudioUrl = alt;
    routeResolvedAt = Date.now();
    return await fetchWithTimeout(`${alt}${urlPath}`, init, timeoutMs);
  }
}

async function apiJson<T>(urlPath: string, body?: unknown, timeoutMs = 25_000): Promise<T> {
  const res = await fetchStudio(
    urlPath,
    {
      method: "POST",
      headers: authHeaders({ "Content-Type": "application/json" }),
      body: JSON.stringify(body ?? {}),
    },
    timeoutMs,
  );
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} on ${urlPath}: ${await res.text()}`);
  }
  return res.json() as Promise<T>;
}

interface UploadChunkConfig {
  chunkThresholdKb: number;
  chunkSizeKb: number;
}

let activeUploadConfig: UploadChunkConfig = {
  chunkThresholdKb: Math.max(256, Math.min(20480, Math.round(Number(process.env.UPLOAD_CHUNK_THRESHOLD_KB || 1024)))),
  chunkSizeKb: Math.max(256, Math.min(10240, Math.round(Number(process.env.UPLOAD_CHUNK_SIZE_KB || 1024)))),
};

function syncUploadConfig(incoming?: Partial<UploadChunkConfig> | null) {
  if (!incoming) return;
  if (typeof incoming.chunkThresholdKb === "number" && Number.isFinite(incoming.chunkThresholdKb)) {
    activeUploadConfig.chunkThresholdKb = Math.max(256, Math.min(20480, Math.round(incoming.chunkThresholdKb)));
  }
  if (typeof incoming.chunkSizeKb === "number" && Number.isFinite(incoming.chunkSizeKb)) {
    activeUploadConfig.chunkSizeKb = Math.max(256, Math.min(10240, Math.round(incoming.chunkSizeKb)));
  }
}

class UploadInterruptedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UploadInterruptedError";
  }
}

async function reportProgress(
  jobId: string,
  progress: number,
  extra?: {
    phase?: "rendering" | "uploading";
    renderProgress?: number;
    renderedFrames?: number;
    totalFrames?: number;
    localPath?: string;
    filename?: string;
    totalBytes?: number;
    webglMode?: "hardware-gpu" | "software-gl";
    webglRenderer?: string;
  },
) {
  try {
    await apiJson(`/api/v1/worker/jobs/${encodeURIComponent(jobId)}/progress`, {
      progress,
      workerName: WORKER_NAME,
      ...(extra ?? {}),
    });
  } catch {}
}

/** Local 127.0.0.1 HTTP server serving cached assets & HyperFrames preview page at zero tunnel latency */
let currentPreviewHtml = "<!doctype html><html><body></body></html>";
let localProxyUrl: string | null = null;
let cachedThreeRuntimeBuf: Buffer | null = null;

async function ensureThreeRuntimeBuffer(): Promise<Buffer | null> {
  if (cachedThreeRuntimeBuf) return cachedThreeRuntimeBuf;
  const localCandidates = [
    path.join(REPO_ROOT, "apps/server/dist/vendor/hf-three-runtime.js"),
    path.join(ASSET_CACHE_DIR, "vendor/hf-three-runtime.js"),
  ];
  for (const p of localCandidates) {
    if (fs.existsSync(p)) {
      cachedThreeRuntimeBuf = fs.readFileSync(p);
      return cachedThreeRuntimeBuf;
    }
  }
  try {
    const res = await fetchStudio(
      `/vendor/hf-three-runtime.js`,
      { headers: authHeaders() },
      30_000,
    );
    if (res.ok) {
      const buf = Buffer.from(await res.arrayBuffer());
      const cachePath = path.join(ASSET_CACHE_DIR, "vendor/hf-three-runtime.js");
      fs.mkdirSync(path.dirname(cachePath), { recursive: true });
      fs.writeFileSync(cachePath, buf);
      cachedThreeRuntimeBuf = buf;
      return buf;
    }
  } catch {}
  return null;
}

async function ensureLocalProxyServer(): Promise<string> {
  if (localProxyUrl) return localProxyUrl;
  const gsapCandidates = [
    path.join(REPO_ROOT, "node_modules/gsap/dist/gsap.min.js"),
    path.join(REPO_ROOT, "apps/server/node_modules/gsap/dist/gsap.min.js"),
  ];
  const gsapFile = gsapCandidates.find((p) => fs.existsSync(p));
  await ensureThreeRuntimeBuffer();

  const server = http.createServer((req, res) => {
    const reqPath = decodeURIComponent((req.url || "/").split("?")[0]);
    if (reqPath === "/__preview.html") {
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      res.end(currentPreviewHtml);
      return;
    }
    if (reqPath === "/vendor/gsap.min.js" && gsapFile) {
      res.writeHead(200, { "Content-Type": "application/javascript; charset=utf-8" });
      fs.createReadStream(gsapFile).pipe(res);
      return;
    }
    if (reqPath === "/vendor/hf-three-runtime.js" && cachedThreeRuntimeBuf) {
      res.writeHead(200, { "Content-Type": "application/javascript; charset=utf-8" });
      res.end(cachedThreeRuntimeBuf);
      return;
    }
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
    res.writeHead(200, { "Content-Length": stat.size, "Accept-Ranges": "bytes" });
    fs.createReadStream(localFile).pipe(res);
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  server.unref();
  const addr = server.address();
  const port = typeof addr === "object" && addr ? addr.port : 0;
  localProxyUrl = `http://127.0.0.1:${port}`;
  console.log(`[worker] Local HyperFrames cache proxy ready at ${localProxyUrl}`);
  return localProxyUrl;
}

async function warmProjectAssetCache(project: TimelineProject): Promise<Map<string, string>> {
  const localFileMap = new Map<string, string>();
  for (const asset of Object.values(project.assets)) {
    if (!asset.url.startsWith("/media/")) continue;
    const rel = asset.url.replace(/^\/+/, "");
    const cacheFile = path.join(ASSET_CACHE_DIR, rel);
    fs.mkdirSync(path.dirname(cacheFile), { recursive: true });
    if (!fs.existsSync(cacheFile) || fs.statSync(cacheFile).size === 0) {
      const res = await fetchStudio(
        asset.url,
        { headers: authHeaders() },
        60_000,
      );
      if (!res.ok) continue;
      const buf = Buffer.from(await res.arrayBuffer());
      fs.writeFileSync(cacheFile, buf);
      console.log(`[worker] Cached asset locally: ${asset.name} (${Math.round(buf.length / 1024)} KB)`);
    }
    localFileMap.set(asset.id, cacheFile);
  }
  return localFileMap;
}

async function mixLocalAudio(
  project: TimelineProject,
  cachedFiles: Map<string, string>,
  outputWav: string,
): Promise<boolean> {
  const active = (project.audioTracks ?? []).filter((t) => !t.muted && cachedFiles.has(t.assetId));
  if (active.length === 0) return false;
  const totalSec = Math.max(1, project.meta.durationInFrames / Math.max(1, project.meta.fps));
  const ffmpeg = await resolveFfmpegBin();

  const inputs: string[] = [];
  const chains: string[] = [];
  const labels: string[] = [];

  active.forEach((tr, idx) => {
    const fp = cachedFiles.get(tr.assetId)!;
    inputs.push("-i", fp);
    const maxDur = Math.max(0.1, totalSec - tr.startSec);
    const dur = tr.durationSec ? Math.min(tr.durationSec, maxDur) : maxDur;
    const fIn = Math.min(Math.max(0.03, tr.fadeInSec ?? 0.03), dur * 0.4);
    const fOut = Math.min(Math.max(0.03, tr.fadeOutSec ?? 0.03), dur * 0.4);
    const delayMs = Math.round(tr.startSec * 1000);
    const parts = [
      `atrim=start=${(tr.trimStartSec ?? 0).toFixed(3)}:duration=${dur.toFixed(3)}`,
      `asetpts=PTS-STARTPTS`,
      `aresample=48000`,
      `aformat=channel_layouts=stereo`,
      `volume=${(tr.volume ?? 1).toFixed(3)}`,
      `afade=t=in:st=0:d=${fIn.toFixed(3)}`,
      `afade=t=out:st=${Math.max(0, dur - fOut).toFixed(3)}:d=${fOut.toFixed(3)}`,
    ];
    if (delayMs > 0) parts.push(`adelay=${delayMs}|${delayMs}`);
    chains.push(`[${idx}:a]${parts.join(",")}[a${idx}]`);
    labels.push(`[a${idx}]`);
  });

  const mix =
    labels.length === 1
      ? `${labels[0]}apad=whole_dur=${totalSec.toFixed(3)},atrim=0:${totalSec.toFixed(3)},loudnorm=I=-14:TP=-1.5:LRA=11[aout]`
      : `${labels.join("")}amix=inputs=${labels.length}:duration=longest:normalize=0:dropout_transition=0,apad=whole_dur=${totalSec.toFixed(3)},atrim=0:${totalSec.toFixed(3)},loudnorm=I=-14:TP=-1.5:LRA=11[aout]`;
  chains.push(mix);

  await execFileAsync(
    ffmpeg,
    ["-y", ...inputs, "-filter_complex", chains.join(";"), "-map", "[aout]", "-ar", "48000", "-ac", "2", "-c:a", "pcm_s16le", outputWav],
    { timeout: 60_000 },
  );
  return true;
}

async function uploadOutputChunked(jobId: string, filePath: string, filename: string) {
  const stat = fs.statSync(filePath);
  const totalBytes = stat.size;
  const thresholdBytes = activeUploadConfig.chunkThresholdKb * 1024;
  const chunkSizeBytes = totalBytes <= thresholdBytes ? Math.max(1, totalBytes) : activeUploadConfig.chunkSizeKb * 1024;
  const totalChunks = Math.max(1, Math.ceil(totalBytes / chunkSizeBytes));

  // Notify server that local render is 100% done and cloud chunked upload is beginning
  await reportProgress(jobId, 0, {
    phase: "uploading",
    renderProgress: 100,
    localPath: filePath,
    filename,
    totalBytes,
  });

  // Check already uploaded chunks for resumable upload
  const uploadedSet = new Set<number>();
  let alreadyUploadedBytes = 0;
  try {
    const statusRes = await fetchStudio(
      `/api/v1/renders/${encodeURIComponent(jobId)}/chunk/status`,
      { headers: authHeaders() },
      15_000,
    );
    if (statusRes.ok) {
      const data = (await statusRes.json()) as { uploadedIndices?: number[]; uploadedBytes?: number };
      for (const idx of data.uploadedIndices ?? []) uploadedSet.add(idx);
      alreadyUploadedBytes = Number(data.uploadedBytes || 0);
      if (uploadedSet.size > 0) {
        console.log(
          `[worker] Resuming upload for ${jobId}: ${uploadedSet.size}/${totalChunks} chunks already on server`,
        );
      }
    }
  } catch {}

  const sha256 = crypto.createHash("sha256");
  let uploadedBytes = alreadyUploadedBytes;
  let uploadedChunks = uploadedSet.size;
  let sessionSentBytes = 0;
  const uploadStartMs = Date.now();
  const fd = fs.openSync(filePath, "r");

  try {
    for (let i = 0; i < totalChunks; i++) {
      const start = i * chunkSizeBytes;
      const len = Math.min(chunkSizeBytes, totalBytes - start);
      const buf = Buffer.alloc(len);
      fs.readSync(fd, buf, 0, len, start);
      sha256.update(buf);

      if (uploadedSet.has(i)) continue;

      let uploaded = false;
      let lastErr: Error | null = null;
      const chunkStartMs = Date.now();
      for (let attempt = 1; attempt <= 5; attempt++) {
        try {
          const elapsedSec = Math.max(0.15, (Date.now() - uploadStartMs) / 1000);
          const projectedSent = sessionSentBytes + len;
          const speedBps = Math.round(projectedSent / elapsedSec);
          const nextUploadedBytes = Math.min(totalBytes, uploadedBytes + len);
          const remainingBytes = Math.max(0, totalBytes - nextUploadedBytes);
          const etaSec = speedBps > 0 ? Math.ceil(remainingBytes / speedBps) : 0;

          const qs = new URLSearchParams({
            index: String(i),
            totalChunks: String(totalChunks),
            totalBytes: String(totalBytes),
            uploadedBytes: String(nextUploadedBytes),
            speedBps: String(speedBps),
            etaSec: String(etaSec),
            filename,
            source: "worker",
            chunkSizeBytes: String(chunkSizeBytes),
          });
          const res = await fetchStudio(
            `/api/v1/renders/${encodeURIComponent(jobId)}/chunk?${qs.toString()}`,
            {
              method: "POST",
              headers: authHeaders({
                "Content-Type": "application/octet-stream",
                "X-Worker-Name": WORKER_NAME,
              }),
              body: buf,
            },
            60_000,
          );
          if (res.status === 409) {
            console.log(`[worker] Upload cancelled by user for ${jobId}, stopping cleanly.`);
            throw new UploadInterruptedError("已手动取消上传");
          }
          if (!res.ok) throw new Error(`Chunk ${i + 1}/${totalChunks} HTTP ${res.status}`);
          uploaded = true;
          sessionSentBytes += len;
          uploadedBytes = nextUploadedBytes;
          uploadedChunks += 1;
          const chunkMs = Math.max(1, Date.now() - chunkStartMs);
          if (totalChunks === 1 || uploadedChunks === totalChunks || uploadedChunks % 5 === 0) {
            const pct = Math.round((uploadedBytes / Math.max(1, totalBytes)) * 100);
            const mbps = (speedBps / (1024 * 1024)).toFixed(2);
            console.log(
              `[worker] Upload ${jobId}: ${pct}% (${uploadedChunks}/${totalChunks}, ${(uploadedBytes / (1024 * 1024)).toFixed(2)}/${(totalBytes / (1024 * 1024)).toFixed(2)} MB @ ${mbps} MB/s, chunk ${chunkMs}ms)`,
            );
          }
          break;
        } catch (err) {
          if (err instanceof UploadInterruptedError) throw err;
          lastErr = err instanceof Error ? err : new Error(String(err));
          if (attempt < 5) {
            const delay = Math.min(12_000, attempt * 1500);
            console.warn(
              `[worker] Chunk ${i + 1}/${totalChunks} failed (attempt ${attempt}/5): ${lastErr.message}, retrying in ${delay}ms...`,
            );
            await new Promise((r) => setTimeout(r, delay));
          }
        }
      }
      if (!uploaded) {
        const errMsg = lastErr?.message || `Chunk ${i + 1}/${totalChunks} upload failed after 5 attempts`;
        await apiJson(`/api/v1/renders/${encodeURIComponent(jobId)}/upload-fail`, {
          error: errMsg,
          localPath: filePath,
          filename,
          totalBytes,
          uploadedBytes,
          uploadedChunks,
          totalChunks,
        }).catch(() => {});
        throw new UploadInterruptedError(errMsg);
      }
    }
  } finally {
    fs.closeSync(fd);
  }

  try {
    await apiJson(
      `/api/v1/renders/${encodeURIComponent(jobId)}/chunk/complete`,
      {
        filename,
        totalBytes,
        totalChunks,
        sha256: sha256.digest("hex"),
      },
      120_000,
    );
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : String(err);
    await apiJson(`/api/v1/renders/${encodeURIComponent(jobId)}/upload-fail`, {
      error: `合片校验失败: ${errMsg}`,
      localPath: filePath,
      filename,
      totalBytes,
      uploadedBytes,
      uploadedChunks,
      totalChunks,
    }).catch(() => {});
    throw new UploadInterruptedError(errMsg);
  }
}

async function processJob(job: RenderJob, project: TimelineProject) {
  const projDir = path.join(LOCAL_RENDERS_DIR, project.id);
  fs.mkdirSync(projDir, { recursive: true });
  console.log(
    `\n[worker] Claimed ${job.kind.toUpperCase()} job ${job.id} (${project.meta.width}x${project.meta.height}@${project.meta.fps}fps)`,
  );

  try {
    // Fast-path: Resume interrupted upload without re-rendering when local file already exists!
    const existingLocalPath = typeof job.params.localPath === "string" ? job.params.localPath : "";
    if (job.params.retryUploadRequested && existingLocalPath && fs.existsSync(existingLocalPath)) {
      const resumeFilename =
        typeof job.params.filename === "string" && job.params.filename.trim()
          ? job.params.filename.trim()
          : path.basename(existingLocalPath);
      console.log(`[worker] Resume-only upload for ${job.id} from local file: ${existingLocalPath}`);
      await uploadOutputChunked(job.id, existingLocalPath, resumeFilename);
      console.log(`[worker] Resumed upload & completed ${job.id}`);
      return;
    }

    const cachedFiles = await warmProjectAssetCache(project);

    if (job.kind === "jianying-draft") {
      await reportProgress(job.id, 35);
      const { dir: draftsRoot } = resolveJianyingDraftsDir(
        typeof job.params.draftsDir === "string" ? job.params.draftsDir : undefined,
      );
      const customName =
        typeof job.params.draftName === "string" && job.params.draftName.trim()
          ? job.params.draftName.trim()
          : `${project.name}_v${project.version}`;
      const safeName = customName.replace(/[<>:"/\\|?*\x00-\x1f]/g, "_").trim().slice(0, 64) || `StudioDraft_${project.id}`;
      const targetDir = path.join(draftsRoot, safeName);
      const resDir = path.join(targetDir, "Resources");
      fs.mkdirSync(resDir, { recursive: true });

      const draft = buildJianyingDraft(project, {
        draftName: safeName,
        assetPathResolver: (_asset, bundledFilename) => path.join(resDir, bundledFilename),
      });
      for (const item of draft.bundledAssets) {
        const src = cachedFiles.get(item.asset.id);
        if (src && fs.existsSync(src)) fs.copyFileSync(src, path.join(resDir, item.bundledFilename));
      }
      const cJson = JSON.stringify(draft.draftContent);
      fs.writeFileSync(path.join(targetDir, "draft_content.json"), cJson, "utf8");
      fs.writeFileSync(path.join(targetDir, "draft_info.json"), cJson, "utf8");
      fs.writeFileSync(path.join(targetDir, "draft_meta_info.json"), JSON.stringify(draft.draftMetaInfo), "utf8");
      fs.writeFileSync(path.join(targetDir, "README-剪映导入说明.txt"), draft.readmeText, "utf8");

      console.log(`[worker] JianYing draft written directly to: ${targetDir}`);
      await apiJson(`/api/v1/worker/jobs/${encodeURIComponent(job.id)}/complete`, {
        localOnlyPath: targetDir,
        filename: safeName,
      });
      return;
    }

    // Fetch compiled HyperFrames preview HTML rewritten to our local cache proxy
    const proxyBase = await ensureLocalProxyServer();
    const previewRes = await fetchStudio(
      `/api/v1/projects/${encodeURIComponent(project.id)}/preview.html?render=1&assetBase=${encodeURIComponent(proxyBase)}`,
      { headers: authHeaders() },
      30_000,
    );
    if (!previewRes.ok) throw new Error(`Failed to fetch preview.html (${previewRes.status})`);
    currentPreviewHtml = await previewRes.text();

    const { chromium } = await import("playwright-core");
    const executablePath = resolveChromiumBin();
    const baseArgs = [
      "--no-sandbox",
      "--disable-setuid-sandbox",
      "--disable-dev-shm-usage",
      "--font-render-hinting=none",
      "--enable-webgl",
      "--ignore-gpu-blocklist",
    ];
    const swArgs = [
      ...baseArgs,
      "--use-gl=angle",
      "--use-angle=swiftshader",
      "--enable-unsafe-swiftshader",
    ];
    let launchedWithSoftwareGl =
      process.env.STUDIO_FORCE_SOFTWARE_GL === "1" || process.platform === "linux";
    let browser: Awaited<ReturnType<typeof chromium.launch>>;
    if (launchedWithSoftwareGl) {
      browser = await chromium.launch({
        headless: true,
        ...(executablePath ? { executablePath } : {}),
        args: swArgs,
      });
    } else {
      try {
        browser = await chromium.launch({
          headless: true,
          ...(executablePath ? { executablePath } : {}),
          args: baseArgs,
        });
      } catch {
        launchedWithSoftwareGl = true;
        browser = await chromium.launch({
          headless: true,
          ...(executablePath ? { executablePath } : {}),
          args: swArgs,
        });
      }
    }

    activeBrowser = browser;
    try {
      const width = project.meta.width || 1920;
      const height = project.meta.height || 1080;
      const fps = project.meta.fps || 30;
      const totalFrames = Math.max(1, project.meta.durationInFrames);

      const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 });
      await page.goto(`${proxyBase}/__preview.html`, { waitUntil: "networkidle", timeout: 30_000 }).catch(() => undefined);
      await page.evaluate(() => document.fonts?.ready).catch(() => undefined);

      const seekPageTo = async (
        targetPage: Awaited<ReturnType<typeof browser.newPage>>,
        f: number,
        skipRaf: boolean,
      ) => {
        await targetPage.evaluate(
          async ({ sec, noRaf }: { sec: number; noRaf: boolean }) => {
            const w = window as unknown as {
              __hfSeek?: (s: number) => void;
              __hfWaitMediaReady?: () => Promise<void>;
            };
            w.__hfSeek?.(sec);
            if (w.__hfWaitMediaReady) {
              await w.__hfWaitMediaReady();
            }
            if (!noRaf) {
              await new Promise<void>((r) => requestAnimationFrame(() => r()));
            }
          },
          { sec: f / fps, noRaf: skipRaf },
        );
      };
      const seekTo = (f: number) => seekPageTo(page, f, false);

      // Probe WebGL renderer + <video> presence on frame 0 and report GPU vs software-gl mode
      await seekTo(0);
      const probeInfo = (await page.evaluate(() => {
        const w = window as unknown as {
          __hfThreeStatus?: { webglRenderer?: string; softwareGl?: boolean };
        };
        return {
          glInfo: w.__hfThreeStatus ?? null,
          hasVideoElement: document.querySelectorAll("video").length > 0,
        };
      })) as {
        glInfo: { webglRenderer?: string; softwareGl?: boolean } | null;
        hasVideoElement: boolean;
      };
      const glInfo = probeInfo.glInfo;
      const shouldSkipRaf =
        RENDER_SKIP_RAF_MODE === "always"
          ? true
          : RENDER_SKIP_RAF_MODE === "never"
            ? false
            : !probeInfo.hasVideoElement;
      if (glInfo) {
        const webglMode =
          glInfo.softwareGl || launchedWithSoftwareGl ? "software-gl" : "hardware-gpu";
        console.log(
          `[worker] WebGL detected: ${webglMode} (${glInfo.webglRenderer || "default"})`,
        );
        await reportProgress(job.id, 6, {
          webglMode,
          webglRenderer: glInfo.webglRenderer || "",
        });
      }

      if (job.kind === "still") {
        const f = Math.max(0, Math.min(totalFrames - 1, Math.round(Number(job.params.frame ?? 0))));
        await reportProgress(job.id, 40, { phase: "rendering", renderProgress: 40 });
        await seekTo(f);
        const filename = `${project.id}-f${f}-${job.id}.png`;
        const localPath = path.join(projDir, filename);
        await page.screenshot({ path: localPath, type: "png" });
        await uploadOutputChunked(job.id, localPath, filename);
        console.log(`[worker] Local Still uploaded: ${localPath}`);
        return;
      }

      if (job.kind === "contact-sheet") {
        const count = Math.max(2, Math.min(8, Number(job.params.count ?? 8)));
        const maxF = Math.max(0, totalFrames - 1);
        const frames = Array.from({ length: count }, (_, idx) =>
          count === 1 ? 0 : Math.round((idx / (count - 1)) * maxF),
        );
        const tileDir = path.join(projDir, `_tiles_${job.id}`);
        fs.mkdirSync(tileDir, { recursive: true });
        try {
          const tiles: string[] = [];
          for (let i = 0; i < frames.length; i++) {
            await seekTo(frames[i]);
            const fp = path.join(tileDir, `t${i}.png`);
            await page.screenshot({ path: fp, type: "png" });
            tiles.push(fp);
            const rPct = Math.round(15 + ((i + 1) / frames.length) * 80);
            await reportProgress(job.id, rPct, {
              phase: "rendering",
              renderProgress: rPct,
              renderedFrames: i + 1,
              totalFrames: frames.length,
            });
          }
          const sheetName = `${project.id}-sheet-${job.id}.png`;
          const sheetPath = path.join(projDir, sheetName);
          const ffmpeg = await resolveFfmpegBin();
          const cols = Math.min(4, tiles.length);
          const rows = Math.ceil(tiles.length / cols);
          const inputs = tiles.flatMap((t) => ["-i", t]);
          const filter = `${tiles.map((_, i) => `[${i}:v]scale=480:-1[v${i}]`).join(";")};${tiles.map((_, i) => `[v${i}]`).join("")}concat=n=${tiles.length}:v=1:a=0,tile=${cols}x${rows}[out]`;
          await execFileAsync(ffmpeg, ["-y", ...inputs, "-filter_complex", filter, "-map", "[out]", "-frames:v", "1", sheetPath]);
          await uploadOutputChunked(job.id, sheetPath, sheetName);
          console.log(`[worker] Contact sheet uploaded: ${sheetPath}`);
        } finally {
          try {
            fs.rmSync(tileDir, { recursive: true, force: true });
          } catch {}
        }
        return;
      }

      // Full 1080p / 2K / 4K MP4 / WebM render
      const videoCodec = String(job.params.codec || "h264") as "h264" | "h265" | "vp9-alpha";
      const isAlpha = videoCodec === "vp9-alpha";
      const isTenBit = videoCodec === "h265" && Boolean(job.params.tenBit);
      const ext = isAlpha ? "webm" : "mp4";
      const crf = typeof job.params.crf === "number" ? job.params.crf : videoCodec === "h265" ? 20 : isAlpha ? 24 : 18;
      const parseBitrateMbps = (val: unknown): number | undefined => {
        if (typeof val === "number" && Number.isFinite(val) && val > 0) return val >= 500 ? val / 1000 : val;
        if (typeof val === "string") {
          const m = val.trim().match(/^(\d+(?:\.\d+)?)\s*([mMkK])?$/);
          if (m) {
            const num = Number(m[1]);
            const unit = (m[2] || "").toLowerCase();
            if (num > 0) return unit === "k" ? num / 1000 : unit === "m" ? num : num >= 500 ? num / 1000 : num;
          }
        }
        return undefined;
      };
      const rateControl = job.params.rateControl === "vbr" || job.params.rateControl === "crf" ? job.params.rateControl : undefined;
      const rawBitrateMbps =
        parseBitrateMbps(job.params.bitrateMbps) ??
        (typeof job.params.bitrateKbps === "number" && job.params.bitrateKbps > 0 ? job.params.bitrateKbps / 1000 : undefined) ??
        parseBitrateMbps(job.params.videoBitrate) ??
        (rateControl === "vbr" ? 25 : undefined);
      const rawMaxrateMbps = parseBitrateMbps(job.params.maxrateMbps);
      const useVbr = rateControl === "vbr" || (rateControl !== "crf" && rawBitrateMbps !== undefined);
      const gop = Math.max(24, Math.min(300, Math.round(fps * 2)));
      const trackTimescale = Math.max(1000, Math.round(fps * 1000));

      const buildVideoEncodeArgs = (useNvenc: boolean): { encoderName: string; args: string[] } => {
        if (isAlpha) {
          return {
            encoderName: "libvpx-vp9",
            args: [
              "-vf",
              "scale=trunc(iw/2)*2:trunc(ih/2)*2",
              "-c:v",
              "libvpx-vp9",
              "-pix_fmt",
              "yuva420p",
              "-crf",
              String(crf),
              "-b:v",
              "0",
            ],
          };
        }

        const buildRateArgs = (nvenc: boolean): string[] => {
          if (useVbr && rawBitrateMbps !== undefined) {
            const targetKbps = Math.round(Math.max(2, Math.min(120, rawBitrateMbps)) * 1000);
            const maxKbps = rawMaxrateMbps !== undefined
              ? Math.max(targetKbps, Math.round(Math.max(2, Math.min(180, rawMaxrateMbps)) * 1000))
              : Math.round(targetKbps * 1.25);
            return nvenc
              ? ["-preset", "p5", "-rc", "vbr", "-b:v", `${targetKbps}k`, "-maxrate", `${maxKbps}k`, "-bufsize", `${maxKbps * 2}k`, "-g", String(gop)]
              : ["-b:v", `${targetKbps}k`, "-maxrate", `${maxKbps}k`, "-bufsize", `${maxKbps * 2}k`, "-g", String(gop), "-preset", "medium"];
          }
          if (rawMaxrateMbps !== undefined) {
            const maxKbps = Math.round(Math.max(2, Math.min(180, rawMaxrateMbps)) * 1000);
            return nvenc
              ? ["-preset", "p5", "-rc", "vbr", "-cq", String(crf), "-b:v", "0", "-maxrate", `${maxKbps}k`, "-bufsize", `${maxKbps * 2}k`, "-g", String(gop)]
              : ["-crf", String(crf), "-maxrate", `${maxKbps}k`, "-bufsize", `${maxKbps * 2}k`, "-g", String(gop), "-preset", "medium"];
          }
          return nvenc
            ? ["-preset", "p5", "-rc", "vbr", "-cq", String(crf), "-b:v", "0", "-g", String(gop)]
            : ["-crf", String(crf), "-g", String(gop), "-preset", "medium"];
        };

        if (videoCodec === "h265") {
          const encoderName = useNvenc ? "hevc_nvenc" : "libx265";
          const pixFmt = isTenBit ? (useNvenc ? "p010le" : "yuv420p10le") : "yuv420p";
          return {
            encoderName,
            args: [
              "-vf",
              `scale=trunc(iw/2)*2:trunc(ih/2)*2,scale=out_color_matrix=bt709:out_range=tv,format=${pixFmt}`,
              "-c:v",
              encoderName,
              "-pix_fmt",
              pixFmt,
              ...(isTenBit ? ["-profile:v", "main10"] : []),
              "-color_range",
              "tv",
              "-colorspace",
              "bt709",
              "-color_primaries",
              "bt709",
              "-color_trc",
              "bt709",
              ...buildRateArgs(useNvenc),
              "-tag:v",
              "hvc1",
              "-video_track_timescale",
              String(trackTimescale),
              "-movflags",
              "+faststart",
            ],
          };
        }

        const encoderName = useNvenc ? "h264_nvenc" : "libx264";
        return {
          encoderName,
          args: [
            "-vf",
            "scale=trunc(iw/2)*2:trunc(ih/2)*2,scale=out_color_matrix=bt709:out_range=tv,format=yuv420p",
            "-c:v",
            encoderName,
            ...(useNvenc ? ["-profile:v", "high"] : []),
            "-pix_fmt",
            "yuv420p",
            "-color_range",
            "tv",
            "-colorspace",
            "bt709",
            "-color_primaries",
            "bt709",
            "-color_trc",
            "bt709",
            ...buildRateArgs(useNvenc),
            "-video_track_timescale",
            String(trackTimescale),
            "-movflags",
            "+faststart",
          ],
        };
      };

      const filename = `${project.id}-${width}x${height}-${videoCodec}-${job.id}.${ext}`;
      const localPath = path.join(projDir, filename);

      const mixedWav = path.join(projDir, `_audio_${job.id}.wav`);
      const hasAudio = await mixLocalAudio(project, cachedFiles, mixedWav);
      await reportProgress(job.id, 12);

      const ffmpeg = await resolveFfmpegBin();
      let useNvenc = false;
      if (!isAlpha && RENDER_ENCODER_MODE !== "cpu") {
        useNvenc = await probeNvencEncoder(ffmpeg, videoCodec as "h264" | "h265", isTenBit);
        if (!useNvenc && RENDER_ENCODER_MODE === "nvenc") {
          console.warn(
            `[worker] RENDER_ENCODER=nvenc requested, but ${videoCodec === "h265" ? "hevc_nvenc" : "h264_nvenc"} probe failed; falling back to CPU encoder.`,
          );
        }
      }

      const freeMemGb = os.freemem() / (1024 * 1024 * 1024);
      const is4KOrLarger = width * height >= 3840 * 2160;
      let parallelPages = 1;
      let parallelReason = "";
      if (isAlpha) {
        parallelReason = "vp9-alpha";
      } else if (totalFrames < PARALLEL_MIN_FRAMES) {
        parallelReason = `frames ${totalFrames} < ${PARALLEL_MIN_FRAMES}`;
      } else if (is4KOrLarger) {
        parallelReason = `4K+ resolution (${width}x${height}) memory-safe guard`;
      } else if (freeMemGb < RENDER_MIN_FREE_MEM_GB) {
        parallelReason = `free RAM ${freeMemGb.toFixed(2)}GB < ${RENDER_MIN_FREE_MEM_GB}GB memory-safe guard`;
      } else if (RENDER_CONCURRENCY > 1) {
        // On 16GB laptops, cap concurrency at 2 when free RAM is moderate (< 5.5GB) to prevent OOM / VRAM spill
        const memSafeCap = freeMemGb < 5.5 ? Math.min(2, RENDER_CONCURRENCY) : RENDER_CONCURRENCY;
        parallelPages = Math.min(memSafeCap, Math.max(1, Math.floor(totalFrames / 60)));
        parallelReason = `shared-browser ${parallelPages}p (free RAM ${freeMemGb.toFixed(2)}GB)`;
      } else {
        parallelReason = "RENDER_CONCURRENCY=1";
      }
      if (parallelPages === 1 && RENDER_CONCURRENCY > 1) {
        console.log(`[worker] Memory-safe single-page mode (${parallelReason})`);
      }

      const renderStartMs = Date.now();
      let finalEncoderName = isAlpha
        ? "libvpx-vp9"
        : buildVideoEncodeArgs(useNvenc).encoderName;

      const encodeRangeWithPage = async (
        targetPage: Awaited<ReturnType<typeof browser.newPage>>,
        startFrame: number,
        endFrame: number,
        outPath: string,
        videoArgs: string[],
        includeAudioPath: string | null,
        onFrameDone: () => void,
      ): Promise<void> => {
        const ffArgs: string[] = [
          "-y",
          "-f",
          "image2pipe",
          "-vcodec",
          isAlpha ? "png" : "mjpeg",
          "-framerate",
          String(fps),
          "-i",
          "pipe:0",
        ];
        if (includeAudioPath) ffArgs.push("-i", includeAudioPath);
        ffArgs.push(...videoArgs);
        if (includeAudioPath) {
          ffArgs.push("-c:a", isAlpha ? "libopus" : "aac", "-b:a", "192k", "-shortest");
        } else {
          ffArgs.push("-an");
        }
        ffArgs.push(outPath);

        const ffProc = spawn(ffmpeg, ffArgs, { stdio: ["pipe", "ignore", "pipe"] });
        let ffErr = "";
        ffProc.stderr.on("data", (d) => (ffErr += d.toString()));
        const ffDone = new Promise<void>((resolve, reject) => {
          ffProc.on("close", (c) =>
            c === 0
              ? resolve()
              : reject(new Error(`FFmpeg error ${c}: ${ffErr.slice(-400)}`)),
          );
          ffProc.on("error", reject);
        });

        const cdp = !isAlpha
          ? await targetPage.context().newCDPSession(targetPage).catch(() => null)
          : null;
        try {
          for (let f = startFrame; f < endFrame; f++) {
            await seekPageTo(targetPage, f, shouldSkipRaf);
            let buf: Buffer;
            if (cdp) {
              const shot = (await cdp.send("Page.captureScreenshot", {
                format: "jpeg",
                quality: 94,
                optimizeForSpeed: true,
              })) as { data: string };
              buf = Buffer.from(shot.data, "base64");
            } else {
              buf = await targetPage.screenshot({
                type: isAlpha ? "png" : "jpeg",
                ...(isAlpha ? { omitBackground: true } : { quality: 94 }),
              });
            }
            if (!ffProc.stdin.write(buf)) {
              await new Promise<void>((r) => ffProc.stdin.once("drain", r));
            }
            onFrameDone();
          }
          ffProc.stdin.end();
          await ffDone;
        } catch (err) {
          try {
            ffProc.kill("SIGKILL");
          } catch {}
          throw err;
        } finally {
          await cdp?.detach().catch(() => {});
        }
      };

      const runFullRenderPass = async (tryNvenc: boolean): Promise<void> => {
        const { encoderName, args: videoArgs } = buildVideoEncodeArgs(tryNvenc);
        finalEncoderName = encoderName;
        console.log(
          `[worker] Rendering ${totalFrames} frames (${width}x${height}@${fps}fps) | encoder=${encoderName} | pages=${parallelPages} | skipRaf=${shouldSkipRaf}`,
        );

        let completedFrames = 0;
        let lastPct = 12;
        let lastReportAt = Date.now();
        const maxRenderPct = parallelPages > 1 ? 95 : 99;
        const onFrameDone = () => {
          completedFrames += 1;
          const pct = Math.min(
            maxRenderPct,
            Math.round(12 + (completedFrames / totalFrames) * (maxRenderPct - 12)),
          );
          const now = Date.now();
          if (pct >= lastPct + 2 || now - lastReportAt >= 2000 || completedFrames === totalFrames) {
            lastPct = pct;
            lastReportAt = now;
            void reportProgress(job.id, pct, {
              phase: "rendering",
              renderProgress: pct,
              renderedFrames: completedFrames,
              totalFrames,
            });
          }
        };

        if (parallelPages <= 1) {
          const singlePage = page.isClosed()
            ? await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 })
            : page;
          if (singlePage !== page) {
            await singlePage.goto(`${proxyBase}/__preview.html`, { waitUntil: "networkidle", timeout: 30_000 }).catch(() => undefined);
            await singlePage.evaluate(() => document.fonts?.ready).catch(() => undefined);
          }
          try {
            await encodeRangeWithPage(
              singlePage,
              0,
              totalFrames,
              localPath,
              videoArgs,
              hasAudio ? mixedWav : null,
              onFrameDone,
            );
          } finally {
            if (singlePage !== page) {
              await singlePage.close().catch(() => {});
            }
          }
          return;
        }

        // Lightweight Shared-Browser Chunked Parallel Pages (default 2p, max 4p):
        // All chunks share the single Chromium browser instance; each chunk closes its Page immediately upon finish to reclaim RAM & VRAM.
        if (!page.isClosed()) {
          await page.close().catch(() => {});
        }
        const segDir = path.join(projDir, `_segs_${job.id}`);
        fs.mkdirSync(segDir, { recursive: true });
        const chunks: Array<{ index: number; startFrame: number; endFrame: number; segPath: string }> = [];
        for (let i = 0; i < parallelPages; i++) {
          const startFrame = Math.floor((i * totalFrames) / parallelPages);
          const endFrame = Math.floor(((i + 1) * totalFrames) / parallelPages);
          if (endFrame > startFrame) {
            chunks.push({
              index: i,
              startFrame,
              endFrame,
              segPath: path.join(segDir, `seg_${i}.mp4`),
            });
          }
        }

        const openPages: Array<Awaited<ReturnType<typeof browser.newPage>>> = [];
        try {
          await Promise.all(
            chunks.map(async (c) => {
              const segPage = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 });
              openPages.push(segPage);
              try {
                await segPage
                  .goto(`${proxyBase}/__preview.html`, { waitUntil: "networkidle", timeout: 30_000 })
                  .catch(() => undefined);
                await segPage.evaluate(() => document.fonts?.ready).catch(() => undefined);
                await encodeRangeWithPage(
                  segPage,
                  c.startFrame,
                  c.endFrame,
                  c.segPath,
                  videoArgs,
                  null,
                  onFrameDone,
                );
              } finally {
                // Reclaim renderer RAM & WebGL VRAM immediately as soon as this chunk completes
                await segPage.close().catch(() => {});
              }
            }),
          );

          // Concat all segments losslessly (-c:v copy) and mux mixedWav audio
          void reportProgress(job.id, 97, {
            phase: "rendering",
            renderProgress: 97,
            renderedFrames: totalFrames,
            totalFrames,
          });
          const concatListPath = path.join(segDir, "concat.txt");
          const concatLines = chunks
            .map((c) => `file '${c.segPath.replace(/\\/g, "/").replace(/'/g, "'\\''")}'`)
            .join("\n");
          fs.writeFileSync(concatListPath, concatLines, "utf8");

          const concatArgs: string[] = [
            "-y",
            "-f",
            "concat",
            "-safe",
            "0",
            "-i",
            concatListPath,
          ];
          if (hasAudio) {
            concatArgs.push("-i", mixedWav, "-map", "0:v:0", "-map", "1:a:0", "-c:v", "copy", "-c:a", "aac", "-b:a", "192k", "-shortest");
          } else {
            concatArgs.push("-c:v", "copy", "-an");
          }
          concatArgs.push("-movflags", "+faststart", localPath);
          await execFileAsync(ffmpeg, concatArgs, { timeout: 120_000 });
        } finally {
          await Promise.all(openPages.map((p) => (p.isClosed() ? Promise.resolve() : p.close().catch(() => {}))));
          try {
            fs.rmSync(segDir, { recursive: true, force: true });
          } catch {}
        }
      };

      try {
        try {
          await runFullRenderPass(useNvenc);
        } catch (err) {
          if (useNvenc && !isAlpha) {
            const msg = err instanceof Error ? err.message : String(err);
            console.warn(
              `[worker] NVENC render failed (${msg}), falling back seamlessly to CPU encoder (${videoCodec === "h265" ? "libx265" : "libx264"})...`,
            );
            nvencProbeCache.set(`${videoCodec === "h265" ? "hevc_nvenc" : "h264_nvenc"}:${isTenBit ? "10" : "8"}`, false);
            await runFullRenderPass(false);
          } else {
            throw err;
          }
        }
      } finally {
        if (fs.existsSync(mixedWav)) {
          try {
            fs.rmSync(mixedWav, { force: true });
          } catch {}
        }
      }

      const elapsedSec = Math.max(0.01, (Date.now() - renderStartMs) / 1000);
      const effectiveFps = (totalFrames / elapsedSec).toFixed(1);
      console.log(
        `[worker] Local HyperFrames ${ext.toUpperCase()} ready: ${localPath} (encoder=${finalEncoderName}, pages=${parallelPages}, skipRaf=${shouldSkipRaf}, frames=${totalFrames}, elapsed=${elapsedSec.toFixed(2)}s, ${effectiveFps} fps)`,
      );
      await uploadOutputChunked(job.id, localPath, filename);
      console.log(`[worker] Uploaded & completed ${job.id}`);
    } finally {
      activeBrowser = null;
      await browser.close().catch(() => {});
    }
  } catch (err) {
    if (err instanceof UploadInterruptedError) {
      console.error(`[worker] Job ${job.id} local render succeeded, upload interrupted: ${err.message}`);
      return;
    }
    const msg = err instanceof Error ? err.message : String(err);
    console.error(`[worker] Job ${job.id} failed:`, msg);
    await apiJson(`/api/v1/worker/jobs/${encodeURIComponent(job.id)}/fail`, { error: msg }).catch(() => {});
  }
}

let activeBrowser: { close: () => Promise<void> } | null = null;
let shuttingDown = false;

async function shutdownWorker(signal: string) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`\n[worker] Received ${signal}, shutting down cleanly...`);
  if (activeBrowser) {
    try {
      await activeBrowser.close();
    } catch {}
    activeBrowser = null;
  }
  process.exit(0);
}

process.on("SIGINT", () => void shutdownWorker("SIGINT"));
process.on("SIGTERM", () => void shutdownWorker("SIGTERM"));

async function loop() {
  const initialRoute = await resolveActiveStudioUrl(true);
  console.log(`==========================================================`);
  console.log(` Agent Video Studio v2.5 — HyperFrames + FFmpeg 4K Worker`);
  console.log(` Primary:     ${PRIMARY_STUDIO_URL}`);
  if (hasFallbackRoute()) {
    console.log(` Fallback:    ${FALLBACK_STUDIO_URL}`);
  }
  console.log(` Active:      ${initialRoute} (${routeLabel(initialRoute)})`);
  console.log(` Worker:      ${WORKER_NAME}`);
  console.log(` Parallel:    ${RENDER_CONCURRENCY} pages (max 4, min ${PARALLEL_MIN_FRAMES}f, auto-1p if <${RENDER_MIN_FREE_MEM_GB}GB free or >=4K) | Encoder: ${RENDER_ENCODER_MODE} | Skip-rAF: ${RENDER_SKIP_RAF_MODE}`);
  console.log(` Local Out:   ${LOCAL_RENDERS_DIR}`);
  console.log(`==========================================================`);

  const once = process.argv.includes("--once");
  // Background 15s keep-alive heartbeat so heavy 4K renders / large uploads never look offline
  const heartbeatTimer = once
    ? null
    : setInterval(() => {
        if (shuttingDown) return;
        void apiJson<{ upload?: Partial<UploadChunkConfig> }>(
          "/api/v1/worker/heartbeat",
          { workerName: WORKER_NAME },
          10_000,
        )
          .then((r) => syncUploadConfig(r.upload))
          .catch(() => {});
      }, 15_000);
  heartbeatTimer?.unref();

  try {
    while (!shuttingDown) {
      try {
        const res = await apiJson<{
          job: RenderJob | null;
          project?: TimelineProject;
          upload?: Partial<UploadChunkConfig>;
        }>(
          "/api/v1/worker/claim",
          { workerName: WORKER_NAME },
          15_000,
        );
        syncUploadConfig(res.upload);
        if (res.job && res.project) {
          await processJob(res.job, res.project);
          if (once) break;
          continue;
        }
      } catch (err) {
        console.error(`[worker] Poll error: ${err instanceof Error ? err.message : String(err)}`);
      }
      if (once) break;
      await new Promise((r) => setTimeout(r, POLL_INTERVAL_MS));
    }
  } finally {
    if (heartbeatTimer) clearInterval(heartbeatTimer);
  }
}

void loop();
