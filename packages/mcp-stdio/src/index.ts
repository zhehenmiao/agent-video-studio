#!/usr/bin/env node
/**
 * Local stdio-to-Streamable-HTTP MCP bridge for Agent Video Studio.
 *
 * Proxies all remote MCP tools from STUDIO_URL/mcp AND injects local-disk
 * direct-upload tool `asset_upload_local_file` so agents can upload local
 * images, videos, audio, and .glb/.gltf 3D models via multipart/form-data
 * (or 10MB chunked upload for files >40MB) WITHOUT passing file bytes
 * through the LLM context window.
 *
 * Flags:
 *   --local-only      Expose only local-disk tools (use if remote HTTP MCP is mounted separately)
 *
 * Env (auto-loaded from repo .env if present; explicit env vars take precedence):
 *   STUDIO_URL        e.g. https://video.cgzhm.top (default http://localhost:3000)
 *   STUDIO_API_TOKEN  or API_TOKEN — optional Bearer token
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";
import { fileURLToPath } from "node:url";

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

const primaryBaseUrl = (
  process.env.STUDIO_URL ||
  process.env.PUBLIC_BASE_URL ||
  "http://localhost:3000"
).replace(/\/$/, "");
const fallbackBaseUrl = (process.env.STUDIO_FALLBACK_URL || "")
  .trim()
  .replace(/\/$/, "");
const apiToken = (process.env.STUDIO_API_TOKEN || process.env.API_TOKEN || "").trim();
const localOnly = process.argv.includes("--local-only");

const PRIMARY_PROBE_TIMEOUT_MS = Math.max(
  800,
  Math.min(8000, Number(process.env.STUDIO_PROBE_TIMEOUT_MS || 2500)),
);
const PRIMARY_RECHECK_INTERVAL_MS = 60_000;

let activeBaseUrl = primaryBaseUrl;
let routeResolvedAt = 0;
let mcpSessionId: string | null = null;

async function probeStudioUrl(url: string): Promise<boolean> {
  try {
    const res = await fetch(`${url}/api/v1/server-info`, {
      headers: apiToken ? { Authorization: `Bearer ${apiToken}` } : undefined,
      signal: AbortSignal.timeout(PRIMARY_PROBE_TIMEOUT_MS),
    });
    return res.ok;
  } catch {
    return false;
  }
}

async function resolveActiveBaseUrl(forceProbe = false): Promise<string> {
  if (!fallbackBaseUrl || fallbackBaseUrl === primaryBaseUrl) {
    activeBaseUrl = primaryBaseUrl;
    return activeBaseUrl;
  }
  const now = Date.now();
  const shouldProbe =
    forceProbe ||
    routeResolvedAt === 0 ||
    (activeBaseUrl === fallbackBaseUrl && now - routeResolvedAt >= PRIMARY_RECHECK_INTERVAL_MS);
  if (!shouldProbe) return activeBaseUrl;

  const primaryOk = await probeStudioUrl(primaryBaseUrl);
  routeResolvedAt = Date.now();
  const nextUrl = primaryOk ? primaryBaseUrl : fallbackBaseUrl;
  if (nextUrl !== activeBaseUrl) {
    activeBaseUrl = nextUrl;
    mcpSessionId = null;
    process.stderr.write(
      `[mcp-stdio] switched route -> ${activeBaseUrl} (${primaryOk ? "LAN/primary" : "public fallback"})\n`,
    );
  }
  return activeBaseUrl;
}

function getOtherRoute(current: string): string | null {
  if (!fallbackBaseUrl || fallbackBaseUrl === primaryBaseUrl) return null;
  return current === primaryBaseUrl ? fallbackBaseUrl : primaryBaseUrl;
}

const DEFAULT_CHUNK_THRESHOLD_KB = Math.max(256, Math.min(20480, Math.round(Number(process.env.UPLOAD_CHUNK_THRESHOLD_KB || 1024))));
const DEFAULT_CHUNK_SIZE_KB = Math.max(256, Math.min(10240, Math.round(Number(process.env.UPLOAD_CHUNK_SIZE_KB || 1024))));

async function fetchUploadChunkConfig(
  targetBaseUrl: string,
  overrides?: {
    chunkThresholdKb?: number;
    chunkSizeKb?: number;
  },
): Promise<{ chunkThresholdBytes: number; chunkSizeBytes: number; chunkThresholdKb: number; chunkSizeKb: number }> {
  let thresholdKb = DEFAULT_CHUNK_THRESHOLD_KB;
  let sizeKb = DEFAULT_CHUNK_SIZE_KB;
  try {
    const res = await fetch(`${targetBaseUrl}/api/v1/renders/upload-config`, {
      headers: authHeaders(),
      signal: AbortSignal.timeout(8_000),
    });
    if (res.ok) {
      const cfg = (await res.json()) as { chunkThresholdKb?: number; chunkSizeKb?: number };
      if (typeof cfg.chunkThresholdKb === "number" && cfg.chunkThresholdKb >= 256) thresholdKb = cfg.chunkThresholdKb;
      if (typeof cfg.chunkSizeKb === "number" && cfg.chunkSizeKb >= 256) sizeKb = cfg.chunkSizeKb;
    }
  } catch {}
  if (typeof overrides?.chunkThresholdKb === "number" && Number.isFinite(overrides.chunkThresholdKb)) {
    thresholdKb = Math.max(256, Math.min(20480, Math.round(overrides.chunkThresholdKb)));
  }
  if (typeof overrides?.chunkSizeKb === "number" && Number.isFinite(overrides.chunkSizeKb)) {
    sizeKb = Math.max(256, Math.min(10240, Math.round(overrides.chunkSizeKb)));
  }
  return {
    chunkThresholdKb: thresholdKb,
    chunkSizeKb: sizeKb,
    chunkThresholdBytes: thresholdKb * 1024,
    chunkSizeBytes: sizeKb * 1024,
  };
}

const LOCAL_UPLOAD_TOOL_DEF = {
  name: "asset_upload_local_file",
  description:
    "Upload a local file (image, video, audio, or 3D .glb/.gltf model) directly from this machine's disk to Agent Video Studio (either a projectId OR a shared collectionId) using configurable resumable chunked upload (defaults to 1MB threshold & 1MB chunks from server settings) without passing any file bytes through the LLM context. Returns assetId and asset://<assetId> reference ready for composition_set or audio_upsert.",
  inputSchema: {
    type: "object",
    properties: {
      projectId: {
        type: "string",
        description: "Target project ID (provide either projectId or collectionId).",
      },
      collectionId: {
        type: "string",
        description: "Target collection ID to upload into the collection's shared asset library (accessible by all episodes in that collection).",
      },
      filePath: {
        type: "string",
        description:
          "Local path to the file on this machine (e.g. D:\\media\\demo.mp4 or /tmp/logo.png).",
      },
      name: {
        type: "string",
        description: "Optional display filename override (defaults to the local file's basename).",
      },
      chunkThresholdKb: {
        type: "number",
        description: "Optional override for chunked-upload threshold in KB (256-20480, defaults to server setting 1024).",
      },
      chunkSizeKb: {
        type: "number",
        description: "Optional override for chunk size in KB (256-10240, defaults to server setting 1024).",
      },
    },
    required: ["filePath"],
  },
};

const LOCAL_RENDER_UPLOAD_TOOL_DEF = {
  name: "render_upload_local_file",
  description:
    "Upload a local rendered video (MP4/WebM/MOV) or image (PNG/JPG/WebP) directly from this machine's disk into the cloud Render Output Vault (or resume an interrupted Worker render job via jobId) using resumable chunked upload. Streams live upload progress bar, speed (MB/s), and ETA to the cloud web UI.",
  inputSchema: {
    type: "object",
    properties: {
      projectId: {
        type: "string",
        description: "Target project ID (required when creating a new Render Vault entry; optional if resuming an existing jobId).",
      },
      jobId: {
        type: "string",
        description: "Optional existing render jobId whose automatic upload was interrupted and needs resumable re-upload.",
      },
      filePath: {
        type: "string",
        description: "Absolute local path to the rendered MP4/WebM/PNG file on this machine.",
      },
      kind: {
        type: "string",
        enum: ["auto", "mp4", "still", "contact-sheet"],
        description: "Output kind (default 'auto', inferred from extension).",
      },
      title: {
        type: "string",
        description: "Optional display title in the Render Output Vault.",
      },
      note: {
        type: "string",
        description: "Optional note in the Render Output Vault.",
      },
      chunkThresholdKb: {
        type: "number",
        description: "Optional override for chunked-upload threshold in KB (256-20480, defaults to server setting 1024).",
      },
      chunkSizeKb: {
        type: "number",
        description: "Optional override for chunk size in KB (256-10240, defaults to server setting 1024).",
      },
    },
    required: ["filePath"],
  },
};

const LOCAL_COMPOSITION_FROM_FILE_TOOL_DEF = {
  name: "composition_set_from_file",
  description:
    "Read a packed HyperFrames composition JSON file ({ html, css, script, durationSec?, durationInFrames?, variables?, themePreset?, captionStyle? }) directly from this machine's local disk and push it to POST /api/v1/projects/:id/composition WITHOUT passing 100KB+ source code through the LLM context. Optionally syncs meta.durationInFrames and runs Guardrail #1 runtime audit.",
  inputSchema: {
    type: "object",
    properties: {
      projectId: { type: "string", description: "Target project ID." },
      filePath: {
        type: "string",
        description: "Local path to packed composition JSON file (e.g. D:\\ep01\\packed.json).",
      },
      runRuntimeAudit: {
        type: "boolean",
        description: "Run Guardrail #1 headless Chromium runtime audit after saving (default true).",
      },
      themePreset: { type: "string", description: "Optional theme preset override." },
      captionStyle: { type: "string", description: "Optional caption style override." },
      updateMetaDuration: {
        type: "boolean",
        description:
          "If true (default), updates project meta.durationInFrames when JSON provides durationInFrames or durationSec.",
      },
    },
    required: ["projectId", "filePath"],
  },
};

const LOCAL_AUDIO_SYNC_FROM_FILE_TOOL_DEF = {
  name: "audio_sync_from_file",
  description:
    "Read a local audio_sync_plan.json / sfx_plan.json / track-list JSON directly from disk and sync all audio tracks (voice, bgm, sfx) in ONE atomic call via POST /api/v1/projects/:id/audio/batch without echoing full track JSON through the LLM context.",
  inputSchema: {
    type: "object",
    properties: {
      projectId: { type: "string", description: "Target project ID." },
      filePath: {
        type: "string",
        description: "Local path to audio_sync_plan.json or sfx_plan.json.",
      },
      voiceAssetId: {
        type: "string",
        description: "Optional assetId override for the voice track in the plan.",
      },
      bgmAssetId: {
        type: "string",
        description: "Optional assetId override for the bgm track in the plan.",
      },
      replaceMode: {
        type: "string",
        enum: ["replace", "merge"],
        description: "Track sync mode: 'replace' (default, removes stale tracks) or 'merge'.",
      },
    },
    required: ["projectId", "filePath"],
  },
};

const LOCAL_EPISODE_SYNC_TOOL_DEF = {
  name: "episode_sync_local",
  description:
    "All-in-one zero-token episode cloud sync macro executed locally in Node: reads audio_sync_plan.json + packed composition JSON from disk, uploads voice/bgm local files directly (optionally cleaning replaced old project audio assets), updates meta.durationInFrames, batch-replaces all audio tracks (voice + bgm + sfx), pushes composition HTML/CSS/JS, and runs Guardrail #1 runtime audit in ONE call.",
  inputSchema: {
    type: "object",
    properties: {
      projectId: { type: "string", description: "Target project ID." },
      packedPath: {
        type: "string",
        description: "Local path to packed composition JSON ({ html, css, script, durationInFrames?, durationSec?, variables? }).",
      },
      audioSyncPlanPath: {
        type: "string",
        description: "Local path to audio_sync_plan.json ({ durationInFrames?, voice: { localFile?, assetId?, ... }, bgm?: { localFile?, assetId?, ... }, sfx?: [...] }).",
      },
      runRuntimeAudit: {
        type: "boolean",
        description: "Run Guardrail #1 headless Chromium runtime audit (default true).",
      },
      cleanOldAudioAssets: {
        type: "boolean",
        description:
          "If true, automatically deletes replaced/unreferenced old project-scoped audio assets after syncing new voice/bgm tracks (never touches collection sharedAssets).",
      },
      themePreset: { type: "string", description: "Optional theme preset override." },
      captionStyle: { type: "string", description: "Optional caption style override." },
    },
    required: ["projectId", "packedPath", "audioSyncPlanPath"],
  },
};

const LOCAL_PUBLISH_BUNDLE_TOOL_DEF = {
  name: "publish_bundle_local",
  description:
    "All-in-one Stage 8 publishing macro: uploads all local cover images concurrently, attaches them to the project via POST /api/v1/projects/:id/covers, binds the primary cover to the latest completed MP4 render job (when bindPrimaryToLatestMp4 !== false), and saves publishTitle (<=30 chars) + publishBody in ONE call.",
  inputSchema: {
    type: "object",
    properties: {
      projectId: { type: "string", description: "Target project ID." },
      covers: {
        type: "array",
        description: "Local cover images to upload and mount.",
        items: {
          type: "object",
          properties: {
            filePath: { type: "string", description: "Local path to cover image file." },
            aspectRatio: {
              type: "string",
              enum: ["16:9", "3:4", "4:3", "9:16", "1:1", "custom"],
              description: "Cover aspect ratio (default '16:9').",
            },
            isPrimary: { type: "boolean", description: "Whether this cover is the primary cover." },
            label: { type: "string", description: "Optional display label for this cover." },
          },
          required: ["filePath"],
        },
      },
      bindPrimaryToLatestMp4: {
        type: "boolean",
        description: "Bind primary coverUrl to the latest completed MP4 render job (default true).",
      },
      publishTitle: {
        type: "string",
        description: "Optional publish title (max 30 characters).",
      },
      publishBody: {
        type: "string",
        description: "Optional publish body copy / description / hashtags.",
      },
    },
    required: ["projectId"],
  },
};

const LOCAL_ASSETS_UPLOAD_BATCH_TOOL_DEF = {
  name: "assets_upload_batch_local",
  description:
    "Concurrently upload multiple local files (images, videos, audio, or 3D models) from disk to a project or collection shared library in ONE call without passing bytes through LLM context.",
  inputSchema: {
    type: "object",
    properties: {
      projectId: {
        type: "string",
        description: "Target project ID (provide either projectId or collectionId).",
      },
      collectionId: {
        type: "string",
        description: "Target collection ID for shared library upload.",
      },
      files: {
        type: "array",
        description: "List of local files to upload concurrently.",
        items: {
          type: "object",
          properties: {
            filePath: { type: "string", description: "Local file path." },
            name: { type: "string", description: "Optional display filename override." },
          },
          required: ["filePath"],
        },
      },
      concurrency: {
        type: "number",
        description: "Concurrent uploads (1-8, default 4).",
      },
    },
    required: ["files"],
  },
};

const ALL_LOCAL_TOOLS = [
  LOCAL_UPLOAD_TOOL_DEF,
  LOCAL_RENDER_UPLOAD_TOOL_DEF,
  LOCAL_COMPOSITION_FROM_FILE_TOOL_DEF,
  LOCAL_AUDIO_SYNC_FROM_FILE_TOOL_DEF,
  LOCAL_EPISODE_SYNC_TOOL_DEF,
  LOCAL_PUBLISH_BUNDLE_TOOL_DEF,
  LOCAL_ASSETS_UPLOAD_BATCH_TOOL_DEF,
];

function inferMimeType(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  const map: Record<string, string> = {
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".webp": "image/webp",
    ".gif": "image/gif",
    ".svg": "image/svg+xml",
    ".avif": "image/avif",
    ".mp4": "video/mp4",
    ".mov": "video/quicktime",
    ".webm": "video/webm",
    ".mkv": "video/x-matroska",
    ".mp3": "audio/mpeg",
    ".wav": "audio/wav",
    ".m4a": "audio/mp4",
    ".aac": "audio/aac",
    ".ogg": "audio/ogg",
    ".flac": "audio/flac",
    ".glb": "model/gltf-binary",
    ".gltf": "model/gltf+json",
    ".json": "application/json",
    ".srt": "application/x-subrip",
    ".vtt": "text/vtt",
  };
  return map[ext] || "application/octet-stream";
}

function authHeaders(extra?: Record<string, string>): Record<string, string> {
  const headers: Record<string, string> = {
    "X-Studio-Actor": "agent",
    ...(extra ?? {}),
  };
  if (apiToken) headers.Authorization = `Bearer ${apiToken}`;
  return headers;
}

interface UploadedAssetResp {
  asset: {
    id: string;
    name: string;
    kind: string;
    url: string;
    mimeType: string;
    sizeBytes: number;
  };
}

async function uploadLocalFileDirect(params: {
  projectId?: string;
  collectionId?: string;
  filePath: string;
  name?: string;
  chunkThresholdKb?: number;
  chunkSizeKb?: number;
}): Promise<{
  ok: true;
  scope: "project" | "collection";
  uploadMode: "multipart" | "chunked";
  assetId: string;
  assetRef: string;
  name: string;
  kind: string;
  mimeType: string;
  sizeBytes: number;
  url: string;
}> {
  const projectId = String(params.projectId || "").trim();
  const collectionId = String(params.collectionId || "").trim();
  const rawPath = String(params.filePath || "").trim();
  if (!projectId && !collectionId) throw new Error("Either projectId or collectionId is required");
  if (!rawPath) throw new Error("filePath is required");
  const routeBase = await resolveActiveBaseUrl();
  const scope: "project" | "collection" = collectionId ? "collection" : "project";
  const endpointBase = collectionId
    ? `${routeBase}/api/v1/collections/${encodeURIComponent(collectionId)}/assets`
    : `${routeBase}/api/v1/projects/${encodeURIComponent(projectId)}/assets`;

  const resolved = path.resolve(rawPath);
  if (!fs.existsSync(resolved)) {
    throw new Error(`Local file not found: ${resolved}`);
  }
  const stat = fs.statSync(resolved);
  if (!stat.isFile()) {
    throw new Error(`Path is not a regular file: ${resolved}`);
  }

  const displayName = (params.name && String(params.name).trim()) || path.basename(resolved);
  const mimeType = inferMimeType(displayName.includes(".") ? displayName : resolved);
  const uploadCfg = await fetchUploadChunkConfig(routeBase, {
    chunkThresholdKb: params.chunkThresholdKb,
    chunkSizeKb: params.chunkSizeKb,
  });

  if (stat.size <= uploadCfg.chunkThresholdBytes) {
    const fileBuf = fs.readFileSync(resolved);
    let lastErr: Error | null = null;
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        const form = new FormData();
        form.append("file", new Blob([fileBuf], { type: mimeType }), displayName);

        const res = await fetch(
          endpointBase,
          {
            method: "POST",
            headers: authHeaders(),
            body: form,
            signal: AbortSignal.timeout(120_000),
          },
        );
        if (!res.ok) {
          const text = await res.text();
          // Don't retry client 4xx errors (400/401/403/404)
          if (res.status >= 400 && res.status < 500) {
            throw new Error(`Upload failed (HTTP ${res.status}): ${text}`);
          }
          throw new Error(`RETRYABLE: Upload failed (HTTP ${res.status}): ${text}`);
        }
        const data = (await res.json()) as UploadedAssetResp;
        return {
          ok: true,
          scope,
          uploadMode: "multipart",
          assetId: data.asset.id,
          assetRef: `asset://${data.asset.id}`,
          name: data.asset.name,
          kind: data.asset.kind,
          mimeType: data.asset.mimeType,
          sizeBytes: data.asset.sizeBytes,
          url: data.asset.url,
        };
      } catch (err) {
        const e = err instanceof Error ? err : new Error(String(err));
        const isClient4xx = e.message.startsWith("Upload failed (HTTP 4");
        if (isClient4xx || attempt === 3) {
          throw new Error(e.message.replace(/^RETRYABLE:\s*/, ""));
        }
        lastErr = e;
        await new Promise((r) => setTimeout(r, attempt * 1200));
      }
    }
    throw lastErr ?? new Error("Upload failed after 3 attempts");
  }

  // Configurable chunked upload (Cloudflare-Tunnel-safe, defaults to 1MB chunks with 5x retry)
  const uploadId = `mcp_${Date.now().toString(36)}_${crypto.randomBytes(4).toString("hex")}`;
  const chunkSizeBytes = uploadCfg.chunkSizeBytes;
  const totalChunks = Math.max(1, Math.ceil(stat.size / chunkSizeBytes));
  const fd = fs.openSync(resolved, "r");
  try {
    for (let i = 0; i < totalChunks; i++) {
      const start = i * chunkSizeBytes;
      const len = Math.min(chunkSizeBytes, stat.size - start);
      const buf = Buffer.alloc(len);
      fs.readSync(fd, buf, 0, len, start);

      let uploaded = false;
      let lastErr: Error | null = null;
      for (let attempt = 1; attempt <= 5; attempt++) {
        try {
          const res = await fetch(
            `${endpointBase}/chunk?uploadId=${encodeURIComponent(uploadId)}&index=${i}`,
            {
              method: "POST",
              headers: authHeaders({ "Content-Type": "application/octet-stream" }),
              body: buf,
              signal: AbortSignal.timeout(60_000),
            },
          );
          if (!res.ok) throw new Error(`Chunk ${i} HTTP ${res.status}: ${await res.text()}`);
          uploaded = true;
          break;
        } catch (err) {
          lastErr = err instanceof Error ? err : new Error(String(err));
          if (attempt < 5) {
            await new Promise((r) => setTimeout(r, Math.min(10_000, attempt * 1500)));
          }
        }
      }
      if (!uploaded) throw lastErr ?? new Error(`Chunk ${i} failed after 5 attempts`);
    }
  } finally {
    fs.closeSync(fd);
  }

  const completeRes = await fetch(
    `${endpointBase}/chunk/complete`,
    {
      method: "POST",
      headers: authHeaders({ "Content-Type": "application/json" }),
      body: JSON.stringify({
        uploadId,
        filename: displayName,
        mimeType,
        totalChunks,
      }),
      signal: AbortSignal.timeout(120_000),
    },
  );
  if (!completeRes.ok) {
    throw new Error(`Chunk finalize failed (HTTP ${completeRes.status}): ${await completeRes.text()}`);
  }
  const data = (await completeRes.json()) as UploadedAssetResp;
  return {
    ok: true,
    scope,
    uploadMode: "chunked",
    assetId: data.asset.id,
    assetRef: `asset://${data.asset.id}`,
    name: data.asset.name,
    kind: data.asset.kind,
    mimeType: data.asset.mimeType,
    sizeBytes: data.asset.sizeBytes,
    url: data.asset.url,
  };
}

async function uploadLocalRenderDirect(params: {
  projectId?: string;
  jobId?: string;
  filePath: string;
  kind?: "auto" | "mp4" | "still" | "contact-sheet";
  title?: string;
  note?: string;
  chunkThresholdKb?: number;
  chunkSizeKb?: number;
}): Promise<{
  ok: true;
  jobId: string;
  outputUrl: string | null;
  absoluteOutputUrl: string | null;
  sizeBytes: number;
  totalChunks: number;
  chunkSizeKb: number;
  avgSpeedMbps: number;
}> {
  const rawPath = String(params.filePath || "").trim();
  if (!rawPath) throw new Error("filePath is required.");
  const resolvedPath = path.resolve(rawPath);
  if (!fs.existsSync(resolvedPath)) throw new Error(`Local file not found: ${resolvedPath}`);
  const stat = fs.statSync(resolvedPath);
  if (!stat.isFile()) throw new Error(`Path is not a file: ${resolvedPath}`);

  const routeBase = await resolveActiveBaseUrl();
  const totalBytes = stat.size;
  const uploadCfg = await fetchUploadChunkConfig(routeBase, {
    chunkThresholdKb: params.chunkThresholdKb,
    chunkSizeKb: params.chunkSizeKb,
  });
  const chunkSizeBytes =
    totalBytes <= uploadCfg.chunkThresholdBytes ? Math.max(1, totalBytes) : uploadCfg.chunkSizeBytes;
  const totalChunks = Math.max(1, Math.ceil(totalBytes / chunkSizeBytes));
  const filename = path.basename(resolvedPath);

  let jobId = String(params.jobId || "").trim();
  let targetFilename = filename;
  if (!jobId) {
    const projectId = String(params.projectId || "").trim();
    if (!projectId) throw new Error("Provide either projectId (new Render Vault entry) or jobId (resume existing job).");
    const initRes = await fetch(`${routeBase}/api/v1/renders/manual/init`, {
      method: "POST",
      headers: authHeaders({ "Content-Type": "application/json" }),
      body: JSON.stringify({
        projectId,
        kind: params.kind && params.kind !== "auto" ? params.kind : undefined,
        filename,
        totalBytes,
        totalChunks,
        chunkSizeBytes,
        title: params.title,
        note: params.note,
        source: "agent",
      }),
      signal: AbortSignal.timeout(25_000),
    });
    if (!initRes.ok) {
      throw new Error(`Init render upload failed (HTTP ${initRes.status}): ${await initRes.text()}`);
    }
    const initData = (await initRes.json()) as { job: { id: string; params?: { filename?: string } } };
    jobId = initData.job.id;
    if (typeof initData.job.params?.filename === "string" && initData.job.params.filename) {
      targetFilename = initData.job.params.filename;
    }
  }

  // Resume check
  const uploadedSet = new Set<number>();
  let uploadedBytes = 0;
  try {
    const stRes = await fetch(`${routeBase}/api/v1/renders/${encodeURIComponent(jobId)}/chunk/status`, {
      headers: authHeaders(),
      signal: AbortSignal.timeout(15_000),
    });
    if (stRes.ok) {
      const stData = (await stRes.json()) as { uploadedIndices?: number[]; uploadedBytes?: number };
      for (const idx of stData.uploadedIndices ?? []) uploadedSet.add(idx);
      uploadedBytes = Number(stData.uploadedBytes || 0);
    }
  } catch {}

  const sha256 = crypto.createHash("sha256");
  const startMs = Date.now();
  let sessionSentBytes = 0;
  let uploadedChunks = uploadedSet.size;
  const fd = fs.openSync(resolvedPath, "r");

  try {
    for (let i = 0; i < totalChunks; i++) {
      const start = i * chunkSizeBytes;
      const len = Math.min(chunkSizeBytes, totalBytes - start);
      const buf = Buffer.alloc(len);
      fs.readSync(fd, buf, 0, len, start);
      sha256.update(buf);

      if (uploadedSet.has(i)) continue;

      let okChunk = false;
      let lastErr: Error | null = null;
      for (let attempt = 1; attempt <= 5; attempt++) {
        try {
          const elapsedSec = Math.max(0.15, (Date.now() - startMs) / 1000);
          const speedBps = Math.round((sessionSentBytes + len) / elapsedSec);
          const nextUploadedBytes = Math.min(totalBytes, uploadedBytes + len);
          const etaSec = speedBps > 0 ? Math.ceil(Math.max(0, totalBytes - nextUploadedBytes) / speedBps) : 0;

          const qs = new URLSearchParams({
            index: String(i),
            totalChunks: String(totalChunks),
            totalBytes: String(totalBytes),
            uploadedBytes: String(nextUploadedBytes),
            speedBps: String(speedBps),
            etaSec: String(etaSec),
            filename: targetFilename,
            source: "agent",
            chunkSizeBytes: String(chunkSizeBytes),
          });
          const res = await fetch(`${routeBase}/api/v1/renders/${encodeURIComponent(jobId)}/chunk?${qs.toString()}`, {
            method: "POST",
            headers: authHeaders({ "Content-Type": "application/octet-stream" }),
            body: buf,
            signal: AbortSignal.timeout(60_000),
          });
          if (res.status === 409) {
            throw new Error("UPLOAD_CANCELLED: Upload cancelled by user");
          }
          if (!res.ok) throw new Error(`Chunk ${i + 1}/${totalChunks} HTTP ${res.status}: ${await res.text()}`);
          okChunk = true;
          sessionSentBytes += len;
          uploadedBytes = nextUploadedBytes;
          uploadedChunks += 1;
          break;
        } catch (err) {
          lastErr = err instanceof Error ? err : new Error(String(err));
          if (lastErr.message.startsWith("UPLOAD_CANCELLED:")) {
            throw new Error("Upload cancelled by user");
          }
          if (attempt < 5) {
            await new Promise((r) => setTimeout(r, Math.min(10_000, attempt * 1500)));
          }
        }
      }
      if (!okChunk) {
        const errMsg = lastErr?.message || `Chunk ${i + 1}/${totalChunks} failed`;
        await fetch(`${routeBase}/api/v1/renders/${encodeURIComponent(jobId)}/upload-fail`, {
          method: "POST",
          headers: authHeaders({ "Content-Type": "application/json" }),
          body: JSON.stringify({
            error: errMsg,
            localPath: resolvedPath,
            filename: targetFilename,
            totalBytes,
            uploadedBytes,
            uploadedChunks,
            totalChunks,
          }),
        }).catch(() => {});
        throw new Error(errMsg);
      }
    }
  } finally {
    fs.closeSync(fd);
  }

  const compRes = await fetch(`${routeBase}/api/v1/renders/${encodeURIComponent(jobId)}/chunk/complete`, {
    method: "POST",
    headers: authHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify({
      filename: targetFilename,
      totalBytes,
      totalChunks,
      sha256: sha256.digest("hex"),
    }),
    signal: AbortSignal.timeout(120_000),
  });
  if (!compRes.ok) {
    throw new Error(`Complete render upload failed (HTTP ${compRes.status}): ${await compRes.text()}`);
  }
  const compData = (await compRes.json()) as { job: { id: string; outputUrl?: string | null } };
  const totalSec = Math.max(0.1, (Date.now() - startMs) / 1000);
  const avgSpeedMbps = Number(((sessionSentBytes / (1024 * 1024)) / totalSec).toFixed(2));
  const outputUrl = compData.job.outputUrl ?? null;
  return {
    ok: true,
    jobId: compData.job.id,
    outputUrl,
    absoluteOutputUrl: outputUrl ? `${routeBase}${outputUrl}` : null,
    sizeBytes: totalBytes,
    totalChunks,
    chunkSizeKb: Math.round(chunkSizeBytes / 1024),
    avgSpeedMbps,
  };
}

async function fetchStudioWithFailover(
  urlPath: string,
  init: RequestInit = {},
  timeoutMs = 120_000,
): Promise<{ res: Response; baseUrl: string }> {
  let base = await resolveActiveBaseUrl();
  const run = (targetBase: string) =>
    fetch(`${targetBase}${urlPath}`, {
      ...init,
      signal: AbortSignal.timeout(timeoutMs),
    });

  try {
    const res = await run(base);
    if (res.status >= 502 && res.status <= 504) {
      const alt = getOtherRoute(base);
      if (alt) {
        process.stderr.write(
          `[mcp-stdio] ${base} returned HTTP ${res.status} on ${urlPath}, failing over -> ${alt}\n`,
        );
        activeBaseUrl = alt;
        routeResolvedAt = Date.now();
        mcpSessionId = null;
        return { res: await run(alt), baseUrl: alt };
      }
    }
    return { res, baseUrl: base };
  } catch (err) {
    const alt = getOtherRoute(base);
    if (!alt) throw err;
    process.stderr.write(
      `[mcp-stdio] ${base} unreachable on ${urlPath} (${err instanceof Error ? err.message : String(err)}), failing over -> ${alt}\n`,
    );
    activeBaseUrl = alt;
    routeResolvedAt = Date.now();
    mcpSessionId = null;
    return { res: await run(alt), baseUrl: alt };
  }
}

function readLocalJsonFile<T = Record<string, unknown>>(filePath: string, label: string): {
  resolvedPath: string;
  data: T;
} {
  const raw = String(filePath || "").trim();
  if (!raw) throw new Error(`${label} is required`);
  const resolvedPath = path.resolve(raw);
  if (!fs.existsSync(resolvedPath)) {
    throw new Error(`${label} not found: ${resolvedPath}`);
  }
  const text = fs.readFileSync(resolvedPath, "utf8");
  try {
    return { resolvedPath, data: JSON.parse(text) as T };
  } catch (err) {
    throw new Error(
      `Invalid JSON in ${resolvedPath}: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
}

interface RawAudioPlanTrack {
  id?: string;
  name?: string;
  label?: string;
  kind?: "voice" | "bgm" | "sfx";
  assetId?: string;
  localFile?: string;
  filePath?: string;
  path?: string;
  localSha256?: string;
  sha256?: string;
  startSec?: number;
  timeSec?: number;
  atSec?: number;
  t?: number;
  durationSec?: number;
  duration?: number;
  trimStartSec?: number;
  trimStart?: number;
  volume?: number;
  gain?: number;
  fadeInSec?: number;
  fadeIn?: number;
  fadeOutSec?: number;
  fadeOut?: number;
  muted?: boolean;
}

interface NormalizedAudioTrackPayload {
  id: string;
  name: string;
  kind: "voice" | "bgm" | "sfx";
  assetId: string;
  startSec: number;
  durationSec?: number;
  trimStartSec: number;
  volume: number;
  fadeInSec: number;
  fadeOutSec: number;
  muted: boolean;
}

function isPlaceholderAssetId(val: unknown): boolean {
  if (typeof val !== "string") return true;
  const s = val.trim();
  if (!s) return true;
  return /^\$|\{\{.*\}\}|^<.*>$/.test(s);
}

function normalizeSingleTrack(
  raw: RawAudioPlanTrack,
  defaults: {
    id: string;
    name: string;
    kind: "voice" | "bgm" | "sfx";
    overrideAssetId?: string;
  },
): NormalizedAudioTrackPayload {
  const kind: "voice" | "bgm" | "sfx" =
    raw.kind === "voice" || raw.kind === "bgm" || raw.kind === "sfx"
      ? raw.kind
      : defaults.kind;
  const rawAssetId = typeof raw.assetId === "string" ? raw.assetId.trim() : "";
  const assetId =
    defaults.overrideAssetId && defaults.overrideAssetId.trim()
      ? defaults.overrideAssetId.trim()
      : !isPlaceholderAssetId(rawAssetId)
        ? rawAssetId
        : "";
  if (!assetId) {
    throw new Error(
      `Audio track "${raw.id || raw.name || defaults.id}" (kind=${kind}) is missing assetId.`,
    );
  }
  const startRaw = raw.startSec ?? raw.timeSec ?? raw.atSec ?? raw.t ?? 0;
  const startSec = Number.isFinite(Number(startRaw)) ? Math.max(0, Number(startRaw)) : 0;
  const durRaw = raw.durationSec ?? raw.duration;
  const durationSec =
    durRaw !== undefined && Number.isFinite(Number(durRaw)) && Number(durRaw) > 0
      ? Number(durRaw)
      : undefined;
  const trimRaw = raw.trimStartSec ?? raw.trimStart ?? 0;
  const trimStartSec = Number.isFinite(Number(trimRaw)) ? Math.max(0, Number(trimRaw)) : 0;
  const volRaw = raw.volume ?? raw.gain ?? 1;
  const volume = Number.isFinite(Number(volRaw)) ? Math.max(0, Math.min(2, Number(volRaw))) : 1;
  const fadeInRaw = raw.fadeInSec ?? raw.fadeIn ?? 0.03;
  const fadeInSec = Number.isFinite(Number(fadeInRaw))
    ? Math.max(0, Math.min(5, Number(fadeInRaw)))
    : 0.03;
  const fadeOutRaw = raw.fadeOutSec ?? raw.fadeOut ?? 0.03;
  const fadeOutSec = Number.isFinite(Number(fadeOutRaw))
    ? Math.max(0, Math.min(5, Number(fadeOutRaw)))
    : 0.03;

  return {
    id: (typeof raw.id === "string" && raw.id.trim()) || defaults.id,
    name:
      (typeof raw.name === "string" && raw.name.trim()) ||
      (typeof raw.label === "string" && raw.label.trim()) ||
      defaults.name,
    kind,
    assetId,
    startSec,
    ...(durationSec !== undefined ? { durationSec } : {}),
    trimStartSec,
    volume,
    fadeInSec,
    fadeOutSec,
    muted: Boolean(raw.muted),
  };
}

function extractTracksFromAudioPlan(
  plan: unknown,
  overrides: {
    voiceAssetId?: string;
    bgmAssetId?: string;
    sfxAssetIdByIndex?: Map<number, string>;
  } = {},
): NormalizedAudioTrackPayload[] {
  const tracks: NormalizedAudioTrackPayload[] = [];
  if (Array.isArray(plan)) {
    plan.forEach((item, idx) => {
      const raw = (item ?? {}) as RawAudioPlanTrack;
      const inferredKind =
        raw.kind === "voice" || raw.kind === "bgm" || raw.kind === "sfx" ? raw.kind : "sfx";
      const overrideAssetId =
        inferredKind === "voice"
          ? overrides.voiceAssetId
          : inferredKind === "bgm"
            ? overrides.bgmAssetId
            : overrides.sfxAssetIdByIndex?.get(idx);
      tracks.push(
        normalizeSingleTrack(raw, {
          id: `${inferredKind}_${String(idx + 1).padStart(2, "0")}`,
          name: `${inferredKind.toUpperCase()} #${idx + 1}`,
          kind: inferredKind,
          overrideAssetId,
        }),
      );
    });
    return tracks;
  }

  if (!plan || typeof plan !== "object") {
    throw new Error("Audio plan JSON must be an object or array of tracks.");
  }
  const obj = plan as Record<string, unknown>;

  if (obj.voice && typeof obj.voice === "object" && !Array.isArray(obj.voice)) {
    tracks.push(
      normalizeSingleTrack(obj.voice as RawAudioPlanTrack, {
        id: "voice_main",
        name: "主配音",
        kind: "voice",
        overrideAssetId: overrides.voiceAssetId,
      }),
    );
  }
  if (obj.bgm && typeof obj.bgm === "object" && !Array.isArray(obj.bgm)) {
    tracks.push(
      normalizeSingleTrack(obj.bgm as RawAudioPlanTrack, {
        id: "bgm_main",
        name: "背景音乐 BGM",
        kind: "bgm",
        overrideAssetId: overrides.bgmAssetId,
      }),
    );
  }

  const sfxList = Array.isArray(obj.sfx)
    ? obj.sfx
    : Array.isArray(obj.cues)
      ? obj.cues
      : Array.isArray(obj.items)
        ? obj.items
        : null;
  if (sfxList) {
    sfxList.forEach((item, idx) => {
      const raw = (item ?? {}) as RawAudioPlanTrack;
      tracks.push(
        normalizeSingleTrack(raw, {
          id: `sfx_${String(idx + 1).padStart(2, "0")}`,
          name: `SFX #${idx + 1}`,
          kind: "sfx",
          overrideAssetId: overrides.sfxAssetIdByIndex?.get(idx),
        }),
      );
    });
  }

  if (Array.isArray(obj.tracks)) {
    obj.tracks.forEach((item, idx) => {
      const raw = (item ?? {}) as RawAudioPlanTrack;
      const inferredKind =
        raw.kind === "voice" || raw.kind === "bgm" || raw.kind === "sfx" ? raw.kind : "sfx";
      const overrideAssetId =
        inferredKind === "voice" && overrides.voiceAssetId && isPlaceholderAssetId(raw.assetId)
          ? overrides.voiceAssetId
          : inferredKind === "bgm" && overrides.bgmAssetId && isPlaceholderAssetId(raw.assetId)
            ? overrides.bgmAssetId
            : undefined;
      tracks.push(
        normalizeSingleTrack(raw, {
          id: `${inferredKind}_${String(idx + 1).padStart(2, "0")}`,
          name: `${inferredKind.toUpperCase()} #${idx + 1}`,
          kind: inferredKind,
          overrideAssetId,
        }),
      );
    });
  }

  return tracks;
}

async function fetchProjectInfoDirect(projectId: string): Promise<{
  project: {
    id: string;
    version: number;
    meta: { width: number; height: number; fps: number; durationInFrames: number };
    assets: Record<string, { id: string; name: string; kind: string; url: string }>;
    audioTracks: Array<{ id: string; kind: string; assetId: string }>;
  };
  baseUrl: string;
}> {
  const { res, baseUrl } = await fetchStudioWithFailover(
    `/api/v1/projects/${encodeURIComponent(projectId)}`,
    { headers: authHeaders() },
    30_000,
  );
  if (!res.ok) {
    throw new Error(`GET project ${projectId} failed (HTTP ${res.status}): ${await res.text()}`);
  }
  const data = (await res.json()) as {
    project: {
      id: string;
      version: number;
      meta: { width: number; height: number; fps: number; durationInFrames: number };
      assets: Record<string, { id: string; name: string; kind: string; url: string }>;
      audioTracks: Array<{ id: string; kind: string; assetId: string }>;
    };
  };
  return { project: data.project, baseUrl };
}

async function updateProjectDurationDirect(
  projectId: string,
  durationInFrames: number,
  toolName: string,
): Promise<number> {
  const safeFrames = Math.max(1, Math.round(durationInFrames));
  const { res } = await fetchStudioWithFailover(
    `/api/v1/projects/${encodeURIComponent(projectId)}/operations`,
    {
      method: "POST",
      headers: authHeaders({ "Content-Type": "application/json" }),
      body: JSON.stringify({
        operation: {
          type: "project.updateMeta",
          meta: { durationInFrames: safeFrames },
        },
        toolName,
        actor: "agent",
      }),
    },
    30_000,
  );
  if (!res.ok) {
    throw new Error(`Update meta.durationInFrames failed (HTTP ${res.status}): ${await res.text()}`);
  }
  return safeFrames;
}

async function compositionSetFromFileDirect(params: {
  projectId: string;
  filePath: string;
  runRuntimeAudit?: boolean;
  themePreset?: string;
  captionStyle?: string;
  updateMetaDuration?: boolean;
}) {
  const projectId = String(params.projectId || "").trim();
  if (!projectId) throw new Error("projectId is required");
  const { data } = readLocalJsonFile<{
    html?: string;
    css?: string;
    script?: string;
    durationSec?: number;
    durationInFrames?: number;
    variables?: unknown[];
    themePreset?: string;
    captionStyle?: string;
  }>(params.filePath, "filePath");

  if (typeof data.html !== "string" || !data.html.trim()) {
    throw new Error("Composition JSON must contain a non-empty string field 'html'.");
  }

  let targetDurationFrames: number | undefined;
  if (params.updateMetaDuration !== false) {
    if (
      typeof data.durationInFrames === "number" &&
      Number.isFinite(data.durationInFrames) &&
      data.durationInFrames > 0
    ) {
      targetDurationFrames = Math.max(1, Math.round(data.durationInFrames));
    } else if (
      typeof data.durationSec === "number" &&
      Number.isFinite(data.durationSec) &&
      data.durationSec > 0
    ) {
      const info = await fetchProjectInfoDirect(projectId);
      const fps = Math.max(1, info.project.meta.fps || 30);
      targetDurationFrames = Math.max(1, Math.round(data.durationSec * fps));
    }
    if (targetDurationFrames !== undefined) {
      await updateProjectDurationDirect(projectId, targetDurationFrames, "composition_set_from_file");
    }
  }

  const runAudit = params.runRuntimeAudit !== false;
  const { res, baseUrl } = await fetchStudioWithFailover(
    `/api/v1/projects/${encodeURIComponent(projectId)}/composition`,
    {
      method: "POST",
      headers: authHeaders({ "Content-Type": "application/json" }),
      body: JSON.stringify({
        html: data.html,
        ...(typeof data.css === "string" ? { css: data.css } : {}),
        ...(typeof data.script === "string" ? { script: data.script } : {}),
        ...(Array.isArray(data.variables) ? { variables: data.variables } : {}),
        ...(params.themePreset || data.themePreset
          ? { themePreset: params.themePreset || data.themePreset }
          : {}),
        ...(params.captionStyle || data.captionStyle
          ? { captionStyle: params.captionStyle || data.captionStyle }
          : {}),
        runRuntimeAudit: runAudit,
        slim: true,
        actor: "agent",
      }),
    },
    120_000,
  );
  if (!res.ok) {
    throw new Error(`POST composition failed (HTTP ${res.status}): ${await res.text()}`);
  }
  const resp = (await res.json()) as {
    ok?: boolean;
    version?: number;
    durationInFrames?: number;
    previewUrl?: string;
    project?: { version: number; meta: { durationInFrames: number } };
    lint?: { ok: boolean; errors: string[]; warnings: string[]; checkedAt?: string };
    runtimeAudit?: unknown;
  };
  const version = resp.version ?? resp.project?.version ?? 0;
  const durationInFrames =
    resp.durationInFrames ?? resp.project?.meta?.durationInFrames ?? targetDurationFrames ?? 0;
  const lintOk = Boolean(resp.lint?.ok);
  const auditObj = resp.runtimeAudit as { ok?: boolean } | null | undefined;
  const okFlag = resp.ok !== undefined ? resp.ok : lintOk && (!auditObj || auditObj.ok !== false);
  return {
    ok: okFlag,
    version,
    previewUrl: resp.previewUrl || `${baseUrl}/api/v1/projects/${encodeURIComponent(projectId)}/preview.html`,
    durationInFrames,
    lint: resp.lint ?? null,
    runtimeAudit: resp.runtimeAudit ?? null,
  };
}

async function audioSyncFromFileDirect(params: {
  projectId: string;
  filePath: string;
  voiceAssetId?: string;
  bgmAssetId?: string;
  replaceMode?: "replace" | "merge";
}) {
  const projectId = String(params.projectId || "").trim();
  if (!projectId) throw new Error("projectId is required");
  const { data } = readLocalJsonFile<unknown>(params.filePath, "filePath");
  const planObj =
    data && typeof data === "object" && !Array.isArray(data)
      ? (data as Record<string, unknown>)
      : null;
  const replaceMode: "replace" | "merge" =
    params.replaceMode === "merge"
      ? "merge"
      : params.replaceMode === "replace"
        ? "replace"
        : planObj?.replaceMode === "merge"
          ? "merge"
          : "replace";

  const tracks = extractTracksFromAudioPlan(data, {
    voiceAssetId: params.voiceAssetId,
    bgmAssetId: params.bgmAssetId,
  });

  const { res } = await fetchStudioWithFailover(
    `/api/v1/projects/${encodeURIComponent(projectId)}/audio/batch`,
    {
      method: "POST",
      headers: authHeaders({ "Content-Type": "application/json" }),
      body: JSON.stringify({
        tracks,
        replaceMode,
        actor: "agent",
      }),
    },
    60_000,
  );
  if (!res.ok) {
    throw new Error(`POST audio/batch failed (HTTP ${res.status}): ${await res.text()}`);
  }
  return (await res.json()) as {
    ok: boolean;
    version: number;
    trackCount: number;
    replaceMode: "replace" | "merge";
    upsertedIds: string[];
    removedIds: string[];
    summary: string;
  };
}

async function episodeSyncLocalDirect(params: {
  projectId: string;
  packedPath: string;
  audioSyncPlanPath: string;
  runRuntimeAudit?: boolean;
  cleanOldAudioAssets?: boolean;
  themePreset?: string;
  captionStyle?: string;
}) {
  const projectId = String(params.projectId || "").trim();
  if (!projectId) throw new Error("projectId is required");

  // 1. Validate & load both JSON files up front before uploading anything
  const { resolvedPath: resolvedPlanPath, data: audioPlan } = readLocalJsonFile<{
    durationInFrames?: number;
    durationSec?: number;
    voice?: RawAudioPlanTrack;
    bgm?: RawAudioPlanTrack;
    sfx?: RawAudioPlanTrack[];
    cues?: RawAudioPlanTrack[];
    items?: RawAudioPlanTrack[];
    tracks?: RawAudioPlanTrack[];
  }>(params.audioSyncPlanPath, "audioSyncPlanPath");
  const { data: packed } = readLocalJsonFile<{
    html?: string;
    css?: string;
    script?: string;
    durationSec?: number;
    durationInFrames?: number;
    variables?: unknown[];
    themePreset?: string;
    captionStyle?: string;
  }>(params.packedPath, "packedPath");

  if (typeof packed.html !== "string" || !packed.html.trim()) {
    throw new Error("packedPath JSON must contain a non-empty string field 'html'.");
  }

  const planDir = path.dirname(resolvedPlanPath);
  const resolveRelativeLocalFile = (raw?: RawAudioPlanTrack): string | null => {
    const candidate = (raw?.localFile || raw?.filePath || raw?.path || "").trim();
    if (!candidate) return null;
    return path.isAbsolute(candidate) ? candidate : path.resolve(planDir, candidate);
  };

  // Pre-verify local audio files exist before mutating server state
  const voiceLocalFile = resolveRelativeLocalFile(audioPlan.voice);
  const bgmLocalFile = resolveRelativeLocalFile(audioPlan.bgm);
  if (voiceLocalFile && !fs.existsSync(voiceLocalFile)) {
    throw new Error(`voice.localFile not found: ${voiceLocalFile}`);
  }
  if (bgmLocalFile && !fs.existsSync(bgmLocalFile)) {
    throw new Error(`bgm.localFile not found: ${bgmLocalFile}`);
  }
  const sfxRawList = Array.isArray(audioPlan.sfx)
    ? audioPlan.sfx
    : Array.isArray(audioPlan.cues)
      ? audioPlan.cues
      : Array.isArray(audioPlan.items)
        ? audioPlan.items
        : [];
  const sfxLocalFiles = new Map<number, string>();
  sfxRawList.forEach((item, idx) => {
    const fp = resolveRelativeLocalFile(item);
    if (fp && isPlaceholderAssetId(item?.assetId)) {
      if (!fs.existsSync(fp)) {
        throw new Error(`sfx[${idx}].localFile not found: ${fp}`);
      }
      sfxLocalFiles.set(idx, fp);
    }
  });

  // 2. Fetch current project metadata & pre-existing project assets
  const { project: beforeProject } = await fetchProjectInfoDirect(projectId);
  const fps = Math.max(1, beforeProject.meta.fps || 30);

  // 3. Concurrent upload + SHA-256 skip cache (.sync_cache.json beside audioSyncPlanPath)
  const syncCachePath = path.join(planDir, ".sync_cache.json");
  let syncCache: Record<string, Record<string, string>> = {};
  if (fs.existsSync(syncCachePath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(syncCachePath, "utf8")) as unknown;
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        syncCache = parsed as Record<string, Record<string, string>>;
      }
    } catch {}
  }
  const projectShaCache: Record<string, string> = { ...(syncCache[projectId] ?? {}) };
  let syncCacheDirty = false;

  const computeSha256Stream = (fp: string): Promise<string> =>
    new Promise((resolve, reject) => {
      const h = crypto.createHash("sha256");
      const s = fs.createReadStream(fp);
      s.on("data", (chunk) => h.update(chunk));
      s.on("end", () => resolve(h.digest("hex")));
      s.on("error", reject);
    });

  const getSha256ForAudio = async (fp: string, hintSha?: string): Promise<string> => {
    const cleanHint = typeof hintSha === "string" ? hintSha.trim().toLowerCase() : "";
    if (/^[0-9a-f]{64}$/.test(cleanHint)) return cleanHint;
    return computeSha256Stream(fp);
  };

  // Deduplicate upload tasks across voice/bgm/sfx by resolved path & run them concurrently
  const inFlightByKey = new Map<string, Promise<{ assetId: string; reused: boolean }>>();
  let reusedAudioCount = 0;
  let uploadedAudioCount = 0;

  const resolveOrUploadAudio = (
    fp: string,
    hintSha?: string,
  ): Promise<{ assetId: string; reused: boolean }> => {
    const norm = path.resolve(fp);
    const existing = inFlightByKey.get(norm);
    if (existing) return existing;
    const job = (async () => {
      const sha = await getSha256ForAudio(norm, hintSha);
      const cachedAssetId = projectShaCache[sha];
      if (cachedAssetId && beforeProject.assets && beforeProject.assets[cachedAssetId]) {
        reusedAudioCount += 1;
        return { assetId: cachedAssetId, reused: true };
      }
      const up = await uploadLocalFileDirect({ projectId, filePath: norm });
      projectShaCache[sha] = up.assetId;
      syncCacheDirty = true;
      uploadedAudioCount += 1;
      return { assetId: up.assetId, reused: false };
    })();
    inFlightByKey.set(norm, job);
    return job;
  };

  let voiceAssetId =
    typeof audioPlan.voice?.assetId === "string" && !isPlaceholderAssetId(audioPlan.voice.assetId)
      ? audioPlan.voice.assetId.trim()
      : undefined;
  let bgmAssetId =
    typeof audioPlan.bgm?.assetId === "string" && !isPlaceholderAssetId(audioPlan.bgm.assetId)
      ? audioPlan.bgm.assetId.trim()
      : undefined;
  const sfxAssetIdByIndex = new Map<number, string>();

  const uploadJobs: Array<Promise<void>> = [];
  if (voiceLocalFile) {
    uploadJobs.push(
      resolveOrUploadAudio(
        voiceLocalFile,
        audioPlan.voice?.localSha256 ?? audioPlan.voice?.sha256,
      ).then((r) => {
        voiceAssetId = r.assetId;
      }),
    );
  }
  if (bgmLocalFile) {
    uploadJobs.push(
      resolveOrUploadAudio(
        bgmLocalFile,
        audioPlan.bgm?.localSha256 ?? audioPlan.bgm?.sha256,
      ).then((r) => {
        bgmAssetId = r.assetId;
      }),
    );
  }
  for (const [idx, fp] of sfxLocalFiles.entries()) {
    const rawSfx = sfxRawList[idx];
    uploadJobs.push(
      resolveOrUploadAudio(fp, rawSfx?.localSha256 ?? rawSfx?.sha256).then((r) => {
        sfxAssetIdByIndex.set(idx, r.assetId);
      }),
    );
  }
  if (uploadJobs.length > 0) {
    await Promise.all(uploadJobs);
  }
  if (syncCacheDirty) {
    syncCache[projectId] = projectShaCache;
    try {
      const tmpCache = `${syncCachePath}.tmp_${Date.now().toString(36)}`;
      fs.writeFileSync(tmpCache, JSON.stringify(syncCache, null, 2), "utf8");
      fs.renameSync(tmpCache, syncCachePath);
    } catch {}
  }

  // 4. Sync meta.durationInFrames (prefer audioPlan, fallback packed)
  let durationInFrames = beforeProject.meta.durationInFrames;
  const rawDurFrames =
    typeof audioPlan.durationInFrames === "number" && audioPlan.durationInFrames > 0
      ? audioPlan.durationInFrames
      : typeof packed.durationInFrames === "number" && packed.durationInFrames > 0
        ? packed.durationInFrames
        : typeof audioPlan.durationSec === "number" && audioPlan.durationSec > 0
          ? Math.round(audioPlan.durationSec * fps)
          : typeof packed.durationSec === "number" && packed.durationSec > 0
            ? Math.round(packed.durationSec * fps)
            : undefined;
  if (rawDurFrames !== undefined && Number.isFinite(rawDurFrames) && rawDurFrames > 0) {
    durationInFrames = await updateProjectDurationDirect(
      projectId,
      rawDurFrames,
      "episode_sync_local",
    );
  }

  // 5. Batch-replace all audio tracks in ONE atomic call
  const tracks = extractTracksFromAudioPlan(audioPlan, {
    voiceAssetId,
    bgmAssetId,
    sfxAssetIdByIndex,
  });
  const { res: batchRes } = await fetchStudioWithFailover(
    `/api/v1/projects/${encodeURIComponent(projectId)}/audio/batch`,
    {
      method: "POST",
      headers: authHeaders({ "Content-Type": "application/json" }),
      body: JSON.stringify({
        tracks,
        replaceMode: "replace",
        actor: "agent",
      }),
    },
    60_000,
  );
  if (!batchRes.ok) {
    throw new Error(`POST audio/batch failed (HTTP ${batchRes.status}): ${await batchRes.text()}`);
  }
  const batchData = (await batchRes.json()) as {
    trackCount: number;
    version: number;
  };

  // 6. Optionally clean replaced/unreferenced old project-scoped audio assets
  const deletedOldAssets: Array<{ assetId: string; name: string; freedBytes: number }> = [];
  if (params.cleanOldAudioAssets === true) {
    const activeAudioAssetIds = new Set<string>(tracks.map((t) => t.assetId));
    if (voiceAssetId) activeAudioAssetIds.add(voiceAssetId);
    if (bgmAssetId) activeAudioAssetIds.add(bgmAssetId);
    const packedCombined = `${packed.html || ""}\n${packed.css || ""}\n${packed.script || ""}`;
    for (const oldAsset of Object.values(beforeProject.assets ?? {})) {
      if (oldAsset.kind !== "audio") continue;
      if (activeAudioAssetIds.has(oldAsset.id)) continue;
      if (packedCombined.includes(oldAsset.id)) continue;
      try {
        const { res: delRes } = await fetchStudioWithFailover(
          `/api/v1/projects/${encodeURIComponent(projectId)}/assets/${encodeURIComponent(oldAsset.id)}`,
          { method: "DELETE", headers: authHeaders() },
          20_000,
        );
        if (delRes.ok) {
          const delData = (await delRes.json()) as { freedBytes?: number };
          deletedOldAssets.push({
            assetId: oldAsset.id,
            name: oldAsset.name,
            freedBytes: Number(delData.freedBytes || 0),
          });
        }
      } catch {}
    }
  }

  // 7. Push packed composition HTML/CSS/JS directly & run Guardrail #1 runtime audit
  const compRes = await compositionSetFromFileDirect({
    projectId,
    filePath: params.packedPath,
    runRuntimeAudit: params.runRuntimeAudit !== false,
    themePreset: params.themePreset,
    captionStyle: params.captionStyle,
    updateMetaDuration: false, // already synchronized in step 4
  });

  return {
    ok: compRes.ok,
    version: compRes.version || batchData.version,
    previewUrl: compRes.previewUrl,
    durationInFrames: compRes.durationInFrames || durationInFrames,
    voiceAssetId: voiceAssetId ?? null,
    bgmAssetId: bgmAssetId ?? null,
    audioTrackCount: batchData.trackCount,
    reusedAudioCount,
    uploadedAudioCount,
    deletedOldAssets,
    lint: compRes.lint,
    runtimeAudit: compRes.runtimeAudit,
  };
}

async function publishBundleLocalDirect(params: {
  projectId: string;
  covers?: Array<{
    filePath: string;
    aspectRatio?: "16:9" | "3:4" | "4:3" | "9:16" | "1:1" | "custom";
    aspect?: "16:9" | "3:4" | "4:3" | "9:16" | "1:1" | "custom";
    isPrimary?: boolean;
    label?: string;
  }>;
  bindPrimaryToLatestMp4?: boolean;
  publishTitle?: string;
  publishBody?: string;
}) {
  const projectId = String(params.projectId || "").trim();
  if (!projectId) throw new Error("projectId is required");

  const coverInputs = Array.isArray(params.covers) ? params.covers : [];
  for (let i = 0; i < coverInputs.length; i++) {
    const fp = path.resolve(String(coverInputs[i]?.filePath || "").trim());
    if (!fp || !fs.existsSync(fp) || !fs.statSync(fp).isFile()) {
      throw new Error(`covers[${i}].filePath not found: ${fp}`);
    }
  }

  // 1. Upload all cover images concurrently
  const uploadedCovers = await Promise.all(
    coverInputs.map(async (c, idx) => {
      const up = await uploadLocalFileDirect({ projectId, filePath: c.filePath });
      return {
        idx,
        assetId: up.assetId,
        url: up.url,
        aspect: c.aspectRatio || c.aspect || "16:9",
        isPrimary: c.isPrimary,
        label: c.label,
      };
    }),
  );

  // 2. Attach all covers to the project via POST /api/v1/projects/:id/covers
  const mountedCovers: Array<{
    id: string;
    aspect: string;
    isPrimary: boolean;
    label: string;
    url: string;
  }> = [];
  let primaryCoverUrl: string | null = null;

  for (const item of uploadedCovers) {
    const { res } = await fetchStudioWithFailover(
      `/api/v1/projects/${encodeURIComponent(projectId)}/covers`,
      {
        method: "POST",
        headers: authHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({
          assetId: item.assetId,
          aspect: item.aspect,
          ...(item.isPrimary !== undefined ? { isPrimary: item.isPrimary } : {}),
          ...(item.label !== undefined ? { label: item.label } : {}),
        }),
      },
      30_000,
    );
    if (!res.ok) {
      throw new Error(`POST covers failed (HTTP ${res.status}): ${await res.text()}`);
    }
    const data = (await res.json()) as {
      cover?: { id: string; aspect: string; isPrimary: boolean; label: string; url: string };
      coverUrl?: string | null;
    };
    if (data.cover) {
      mountedCovers.push({
        id: data.cover.id,
        aspect: data.cover.aspect,
        isPrimary: Boolean(data.cover.isPrimary),
        label: data.cover.label,
        url: data.cover.url,
      });
    }
    if (data.coverUrl) primaryCoverUrl = data.coverUrl;
  }

  // 3. Bind primary cover to latest completed MP4 render job when requested (default true)
  let boundRenderJobId: string | null = null;
  if (params.bindPrimaryToLatestMp4 !== false && primaryCoverUrl) {
    const { res: listRes } = await fetchStudioWithFailover(
      `/api/v1/renders?projectId=${encodeURIComponent(projectId)}&kind=mp4&limit=10`,
      { headers: authHeaders() },
      20_000,
    );
    if (listRes.ok) {
      const listData = (await listRes.json()) as {
        items?: Array<{ id: string; kind?: string; status?: string }>;
      };
      const latestMp4 = (listData.items ?? []).find(
        (it) => it.kind === "mp4" && (!it.status || it.status === "completed"),
      );
      if (latestMp4) {
        const { res: patchRes } = await fetchStudioWithFailover(
          `/api/v1/renders/${encodeURIComponent(latestMp4.id)}`,
          {
            method: "PATCH",
            headers: authHeaders({ "Content-Type": "application/json" }),
            body: JSON.stringify({ coverUrl: primaryCoverUrl }),
          },
          20_000,
        );
        if (patchRes.ok) {
          boundRenderJobId = latestMp4.id;
        }
      }
    }
  }

  // 4. Write publishTitle & publishBody
  let finalPublishTitle: string | undefined;
  let finalPublishBodyLength: number | undefined;
  if (params.publishTitle !== undefined || params.publishBody !== undefined) {
    const { res: pubRes } = await fetchStudioWithFailover(
      `/api/v1/projects/${encodeURIComponent(projectId)}/publish`,
      {
        method: "PATCH",
        headers: authHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({
          ...(params.publishTitle !== undefined ? { publishTitle: params.publishTitle } : {}),
          ...(params.publishBody !== undefined ? { publishBody: params.publishBody } : {}),
        }),
      },
      20_000,
    );
    if (!pubRes.ok) {
      throw new Error(`PATCH publish failed (HTTP ${pubRes.status}): ${await pubRes.text()}`);
    }
    const pubData = (await pubRes.json()) as { publishTitle?: string; publishBody?: string };
    finalPublishTitle = pubData.publishTitle ?? "";
    finalPublishBodyLength = (pubData.publishBody ?? "").length;
  }

  return {
    ok: true,
    projectId,
    coverCount: mountedCovers.length,
    primaryCoverUrl,
    covers: mountedCovers,
    boundRenderJobId,
    ...(finalPublishTitle !== undefined ? { publishTitle: finalPublishTitle } : {}),
    ...(finalPublishBodyLength !== undefined ? { publishBodyLength: finalPublishBodyLength } : {}),
  };
}

async function assetsUploadBatchLocalDirect(params: {
  projectId?: string;
  collectionId?: string;
  files: Array<{ filePath: string; name?: string }>;
  concurrency?: number;
}) {
  const projectId = String(params.projectId || "").trim();
  const collectionId = String(params.collectionId || "").trim();
  if (!projectId && !collectionId) {
    throw new Error("Either projectId or collectionId is required");
  }
  const files = Array.isArray(params.files) ? params.files : [];
  if (files.length === 0) {
    throw new Error("files must be a non-empty array");
  }
  for (let i = 0; i < files.length; i++) {
    const fp = path.resolve(String(files[i]?.filePath || "").trim());
    if (!fp || !fs.existsSync(fp) || !fs.statSync(fp).isFile()) {
      throw new Error(`files[${i}].filePath not found: ${fp}`);
    }
  }

  const concurrency = Math.max(
    1,
    Math.min(8, Math.round(Number(params.concurrency || 4)) || 4),
  );
  const results: Array<{
    filePath: string;
    assetId: string;
    assetRef: string;
    name: string;
    kind: string;
    sizeBytes: number;
    url: string;
  }> = new Array(files.length);

  let nextIdx = 0;
  const workerCount = Math.min(concurrency, files.length);
  await Promise.all(
    Array.from({ length: workerCount }, async () => {
      while (true) {
        const i = nextIdx++;
        if (i >= files.length) break;
        const item = files[i];
        const up = await uploadLocalFileDirect({
          projectId: projectId || undefined,
          collectionId: collectionId || undefined,
          filePath: item.filePath,
          name: item.name,
        });
        results[i] = {
          filePath: item.filePath,
          assetId: up.assetId,
          assetRef: up.assetRef,
          name: up.name,
          kind: up.kind,
          sizeBytes: up.sizeBytes,
          url: up.url,
        };
      }
    }),
  );

  return {
    ok: true,
    scope: collectionId ? "collection" : "project",
    uploadedCount: results.length,
    results,
  };
}

function writeJsonRpc(msg: Record<string, unknown>) {
  process.stdout.write(`${JSON.stringify(msg)}\n`);
}

function injectLocalToolsIntoListPayload(payloadText: string): string {
  try {
    const parsed = JSON.parse(payloadText) as {
      result?: { tools?: Array<{ name?: string }> };
    };
    if (parsed?.result && Array.isArray(parsed.result.tools)) {
      const existingNames = new Set(parsed.result.tools.map((t) => t?.name));
      const missing = ALL_LOCAL_TOOLS.filter((t) => !existingNames.has(t.name));
      if (missing.length > 0) {
        parsed.result.tools = [...parsed.result.tools, ...missing];
      }
      return JSON.stringify(parsed);
    }
  } catch {}
  return payloadText;
}

interface JsonRpcReq {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: Record<string, unknown>;
}

const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });

rl.on("line", async (line) => {
  const trimmed = line.trim();
  if (!trimmed) return;

  let req: JsonRpcReq | null = null;
  try {
    req = JSON.parse(trimmed) as JsonRpcReq;
  } catch {
    // Pass raw line through to remote proxy below
  }

  const reqId = req && "id" in req ? req.id : undefined;
  const method = req?.method;

  // 1. Handle local-disk tool calls directly in this local Node process (zero LLM context bloat)
  if (method === "tools/call" && req?.params?.name === LOCAL_UPLOAD_TOOL_DEF.name) {
    try {
      const args = (req.params.arguments ?? {}) as {
        projectId?: string;
        collectionId?: string;
        filePath?: string;
        name?: string;
        chunkThresholdKb?: number;
        chunkSizeKb?: number;
      };
      const uploaded = await uploadLocalFileDirect({
        projectId: args.projectId,
        collectionId: args.collectionId,
        filePath: args.filePath ?? "",
        name: args.name,
        chunkThresholdKb: args.chunkThresholdKb,
        chunkSizeKb: args.chunkSizeKb,
      });
      if (reqId !== undefined) {
        writeJsonRpc({
          jsonrpc: "2.0",
          id: reqId,
          result: {
            content: [{ type: "text", text: JSON.stringify(uploaded) }],
          },
        });
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (reqId !== undefined) {
        writeJsonRpc({
          jsonrpc: "2.0",
          id: reqId,
          result: {
            isError: true,
            content: [{ type: "text", text: `asset_upload_local_file failed: ${msg}` }],
          },
        });
      }
    }
    return;
  }

  if (method === "tools/call" && req?.params?.name === LOCAL_RENDER_UPLOAD_TOOL_DEF.name) {
    try {
      const args = (req.params.arguments ?? {}) as {
        projectId?: string;
        jobId?: string;
        filePath?: string;
        kind?: "auto" | "mp4" | "still" | "contact-sheet";
        title?: string;
        note?: string;
        chunkThresholdKb?: number;
        chunkSizeKb?: number;
      };
      const uploaded = await uploadLocalRenderDirect({
        projectId: args.projectId,
        jobId: args.jobId,
        filePath: args.filePath ?? "",
        kind: args.kind,
        title: args.title,
        note: args.note,
        chunkThresholdKb: args.chunkThresholdKb,
        chunkSizeKb: args.chunkSizeKb,
      });
      if (reqId !== undefined) {
        writeJsonRpc({
          jsonrpc: "2.0",
          id: reqId,
          result: {
            content: [{ type: "text", text: JSON.stringify(uploaded) }],
          },
        });
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (reqId !== undefined) {
        writeJsonRpc({
          jsonrpc: "2.0",
          id: reqId,
          result: {
            isError: true,
            content: [{ type: "text", text: `render_upload_local_file failed: ${msg}` }],
          },
        });
      }
    }
    return;
  }

  if (method === "tools/call" && req?.params?.name === LOCAL_COMPOSITION_FROM_FILE_TOOL_DEF.name) {
    try {
      const args = (req.params.arguments ?? {}) as {
        projectId?: string;
        filePath?: string;
        runRuntimeAudit?: boolean;
        themePreset?: string;
        captionStyle?: string;
        updateMetaDuration?: boolean;
      };
      const result = await compositionSetFromFileDirect({
        projectId: args.projectId ?? "",
        filePath: args.filePath ?? "",
        runRuntimeAudit: args.runRuntimeAudit,
        themePreset: args.themePreset,
        captionStyle: args.captionStyle,
        updateMetaDuration: args.updateMetaDuration,
      });
      if (reqId !== undefined) {
        writeJsonRpc({
          jsonrpc: "2.0",
          id: reqId,
          result: {
            content: [{ type: "text", text: JSON.stringify(result) }],
          },
        });
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (reqId !== undefined) {
        writeJsonRpc({
          jsonrpc: "2.0",
          id: reqId,
          result: {
            isError: true,
            content: [{ type: "text", text: `composition_set_from_file failed: ${msg}` }],
          },
        });
      }
    }
    return;
  }

  if (method === "tools/call" && req?.params?.name === LOCAL_AUDIO_SYNC_FROM_FILE_TOOL_DEF.name) {
    try {
      const args = (req.params.arguments ?? {}) as {
        projectId?: string;
        filePath?: string;
        voiceAssetId?: string;
        bgmAssetId?: string;
        replaceMode?: "replace" | "merge";
      };
      const result = await audioSyncFromFileDirect({
        projectId: args.projectId ?? "",
        filePath: args.filePath ?? "",
        voiceAssetId: args.voiceAssetId,
        bgmAssetId: args.bgmAssetId,
        replaceMode: args.replaceMode,
      });
      if (reqId !== undefined) {
        writeJsonRpc({
          jsonrpc: "2.0",
          id: reqId,
          result: {
            content: [{ type: "text", text: JSON.stringify(result) }],
          },
        });
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (reqId !== undefined) {
        writeJsonRpc({
          jsonrpc: "2.0",
          id: reqId,
          result: {
            isError: true,
            content: [{ type: "text", text: `audio_sync_from_file failed: ${msg}` }],
          },
        });
      }
    }
    return;
  }

  if (method === "tools/call" && req?.params?.name === LOCAL_EPISODE_SYNC_TOOL_DEF.name) {
    try {
      const args = (req.params.arguments ?? {}) as {
        projectId?: string;
        packedPath?: string;
        audioSyncPlanPath?: string;
        runRuntimeAudit?: boolean;
        cleanOldAudioAssets?: boolean;
        themePreset?: string;
        captionStyle?: string;
      };
      const result = await episodeSyncLocalDirect({
        projectId: args.projectId ?? "",
        packedPath: args.packedPath ?? "",
        audioSyncPlanPath: args.audioSyncPlanPath ?? "",
        runRuntimeAudit: args.runRuntimeAudit,
        cleanOldAudioAssets: args.cleanOldAudioAssets,
        themePreset: args.themePreset,
        captionStyle: args.captionStyle,
      });
      if (reqId !== undefined) {
        writeJsonRpc({
          jsonrpc: "2.0",
          id: reqId,
          result: {
            content: [{ type: "text", text: JSON.stringify(result) }],
          },
        });
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (reqId !== undefined) {
        writeJsonRpc({
          jsonrpc: "2.0",
          id: reqId,
          result: {
            isError: true,
            content: [{ type: "text", text: `episode_sync_local failed: ${msg}` }],
          },
        });
      }
    }
    return;
  }

  if (method === "tools/call" && req?.params?.name === LOCAL_PUBLISH_BUNDLE_TOOL_DEF.name) {
    try {
      const args = (req.params.arguments ?? {}) as {
        projectId?: string;
        covers?: Array<{
          filePath: string;
          aspectRatio?: "16:9" | "3:4" | "4:3" | "9:16" | "1:1" | "custom";
          aspect?: "16:9" | "3:4" | "4:3" | "9:16" | "1:1" | "custom";
          isPrimary?: boolean;
          label?: string;
        }>;
        bindPrimaryToLatestMp4?: boolean;
        publishTitle?: string;
        publishBody?: string;
      };
      const result = await publishBundleLocalDirect({
        projectId: args.projectId ?? "",
        covers: args.covers,
        bindPrimaryToLatestMp4: args.bindPrimaryToLatestMp4,
        publishTitle: args.publishTitle,
        publishBody: args.publishBody,
      });
      if (reqId !== undefined) {
        writeJsonRpc({
          jsonrpc: "2.0",
          id: reqId,
          result: {
            content: [{ type: "text", text: JSON.stringify(result) }],
          },
        });
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (reqId !== undefined) {
        writeJsonRpc({
          jsonrpc: "2.0",
          id: reqId,
          result: {
            isError: true,
            content: [{ type: "text", text: `publish_bundle_local failed: ${msg}` }],
          },
        });
      }
    }
    return;
  }

  if (method === "tools/call" && req?.params?.name === LOCAL_ASSETS_UPLOAD_BATCH_TOOL_DEF.name) {
    try {
      const args = (req.params.arguments ?? {}) as {
        projectId?: string;
        collectionId?: string;
        files?: Array<{ filePath: string; name?: string }>;
        concurrency?: number;
      };
      const result = await assetsUploadBatchLocalDirect({
        projectId: args.projectId,
        collectionId: args.collectionId,
        files: args.files ?? [],
        concurrency: args.concurrency,
      });
      if (reqId !== undefined) {
        writeJsonRpc({
          jsonrpc: "2.0",
          id: reqId,
          result: {
            content: [{ type: "text", text: JSON.stringify(result) }],
          },
        });
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (reqId !== undefined) {
        writeJsonRpc({
          jsonrpc: "2.0",
          id: reqId,
          result: {
            isError: true,
            content: [{ type: "text", text: `assets_upload_batch_local failed: ${msg}` }],
          },
        });
      }
    }
    return;
  }

  // 2. Standalone --local-only mode (no remote HTTP proxy)
  if (localOnly) {
    if (method === "initialize" && reqId !== undefined) {
      writeJsonRpc({
        jsonrpc: "2.0",
        id: reqId,
        result: {
          protocolVersion: String(req?.params?.protocolVersion || "2024-11-05"),
          capabilities: { tools: {} },
          serverInfo: { name: "agent-video-studio-local-upload", version: "2.5.0" },
        },
      });
      return;
    }
    if (method === "notifications/initialized") return;
    if (method === "ping" && reqId !== undefined) {
      writeJsonRpc({ jsonrpc: "2.0", id: reqId, result: {} });
      return;
    }
    if (method === "tools/list" && reqId !== undefined) {
      writeJsonRpc({
        jsonrpc: "2.0",
        id: reqId,
        result: { tools: ALL_LOCAL_TOOLS },
      });
      return;
    }
    if (reqId !== undefined) {
      writeJsonRpc({
        jsonrpc: "2.0",
        id: reqId,
        error: { code: -32601, message: `Method not supported in --local-only mode: ${method}` },
      });
    }
    return;
  }

  // 3. Default unified bridge mode: forward to remote Streamable-HTTP MCP (LAN primary + public auto-failover)
  let currentBase = await resolveActiveBaseUrl();
  const postToMcp = async (targetBase: string) => {
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
    };
    if (apiToken) headers.Authorization = `Bearer ${apiToken}`;
    if (mcpSessionId) headers["Mcp-Session-Id"] = mcpSessionId;

    return fetch(`${targetBase}/mcp`, {
      method: "POST",
      headers,
      body: trimmed,
      signal: AbortSignal.timeout(120_000),
    });
  };

  try {
    let res: Response;
    try {
      res = await postToMcp(currentBase);
    } catch (firstErr) {
      const altBase = getOtherRoute(currentBase);
      if (!altBase) throw firstErr;
      process.stderr.write(
        `[mcp-stdio] ${currentBase} unreachable (${firstErr instanceof Error ? firstErr.message : String(firstErr)}), failing over -> ${altBase}\n`,
      );
      activeBaseUrl = altBase;
      currentBase = altBase;
      routeResolvedAt = Date.now();
      mcpSessionId = null;
      res = await postToMcp(altBase);
    }

    const newSessionId = res.headers.get("mcp-session-id");
    if (newSessionId) mcpSessionId = newSessionId;

    const contentType = res.headers.get("content-type") || "";
    const text = await res.text();
    const shouldInjectTools = method === "tools/list";

    if (contentType.includes("text/event-stream")) {
      for (const chunk of text.split(/\r?\n/)) {
        if (chunk.startsWith("data:")) {
          const payload = chunk.slice(5).trim();
          if (payload) {
            const out = shouldInjectTools ? injectLocalToolsIntoListPayload(payload) : payload;
            process.stdout.write(`${out}\n`);
          }
        }
      }
    } else if (text.trim()) {
      const out = shouldInjectTools ? injectLocalToolsIntoListPayload(text.trim()) : text.trim();
      process.stdout.write(`${out}\n`);
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    process.stderr.write(`[mcp-stdio] proxy error: ${msg}\n`);
    if (reqId !== undefined) {
      writeJsonRpc({
        jsonrpc: "2.0",
        id: reqId,
        error: { code: -32000, message: `MCP proxy error (${currentBase}/mcp): ${msg}` },
      });
    }
  }
});
