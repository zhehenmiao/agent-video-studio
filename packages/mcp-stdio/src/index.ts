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

const ALL_LOCAL_TOOLS = [LOCAL_UPLOAD_TOOL_DEF, LOCAL_RENDER_UPLOAD_TOOL_DEF];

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
            content: [{ type: "text", text: JSON.stringify(uploaded, null, 2) }],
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
            content: [{ type: "text", text: JSON.stringify(uploaded, null, 2) }],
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
