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
import os from "node:os";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import { bundle } from "@remotion/bundler";
import { renderMedia, renderStill, selectComposition } from "@remotion/renderer";
import type { RenderJob, TimelineProject } from "@studio/schema";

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

fs.mkdirSync(LOCAL_RENDERS_DIR, { recursive: true });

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
    const serveUrl = await ensureBundle();
    await reportProgress(job.id, 10);

    const inputProps = {
      project,
      assetBaseUrl: STUDIO_URL,
    };

    const composition = await selectComposition({
      serveUrl,
      id: "AgentVideoMain",
      inputProps,
    });

    if (job.kind === "mp4") {
      const filename = `${project.id}-${project.meta.width}x${project.meta.height}-${job.id}.mp4`;
      const localPath = path.join(projDir, filename);
      let lastReported = 10;

      await renderMedia({
        composition,
        serveUrl,
        codec: "h264",
        crf: 18, // crisp 4K/1080p mastering quality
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

      console.log(`[worker] Local MP4 ready: ${localPath}`);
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
