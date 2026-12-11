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

const baseUrl = (
  process.env.STUDIO_URL ||
  process.env.PUBLIC_BASE_URL ||
  "http://localhost:3000"
).replace(/\/$/, "");
const apiToken = (process.env.STUDIO_API_TOKEN || process.env.API_TOKEN || "").trim();
const mcpUrl = `${baseUrl}/mcp`;
const localOnly = process.argv.includes("--local-only");

const MULTIPART_MAX_BYTES = 40 * 1024 * 1024; // 40 MB direct multipart; larger files auto-switch to 10MB chunks
const CHUNK_SIZE_BYTES = 10 * 1024 * 1024;

let mcpSessionId: string | null = null;

const LOCAL_UPLOAD_TOOL_DEF = {
  name: "asset_upload_local_file",
  description:
    "Upload a local file (image, video, audio, or 3D .glb/.gltf model) directly from this machine's disk to Agent Video Studio (either a projectId OR a shared collectionId) via multipart/form-data (auto-switches to 10MB chunked upload for files >40MB) without passing any file bytes through the LLM context. Returns assetId and asset://<assetId> reference ready for composition_set or audio_upsert.",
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
    },
    required: ["filePath"],
  },
};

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
  const scope: "project" | "collection" = collectionId ? "collection" : "project";
  const endpointBase = collectionId
    ? `${baseUrl}/api/v1/collections/${encodeURIComponent(collectionId)}/assets`
    : `${baseUrl}/api/v1/projects/${encodeURIComponent(projectId)}/assets`;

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

  if (stat.size <= MULTIPART_MAX_BYTES) {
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

  // Large file (>40 MB): Cloudflare-Tunnel-safe 10MB chunked upload with 3x retry
  const uploadId = `mcp_${Date.now().toString(36)}_${crypto.randomBytes(4).toString("hex")}`;
  const totalChunks = Math.max(1, Math.ceil(stat.size / CHUNK_SIZE_BYTES));
  const fd = fs.openSync(resolved, "r");
  try {
    for (let i = 0; i < totalChunks; i++) {
      const start = i * CHUNK_SIZE_BYTES;
      const len = Math.min(CHUNK_SIZE_BYTES, stat.size - start);
      const buf = Buffer.alloc(len);
      fs.readSync(fd, buf, 0, len, start);

      let uploaded = false;
      let lastErr: Error | null = null;
      for (let attempt = 1; attempt <= 3; attempt++) {
        try {
          const res = await fetch(
            `${endpointBase}/chunk?uploadId=${encodeURIComponent(uploadId)}&index=${i}`,
            {
              method: "POST",
              headers: authHeaders({ "Content-Type": "application/octet-stream" }),
              body: buf,
              signal: AbortSignal.timeout(90_000),
            },
          );
          if (!res.ok) throw new Error(`Chunk ${i} HTTP ${res.status}: ${await res.text()}`);
          uploaded = true;
          break;
        } catch (err) {
          lastErr = err instanceof Error ? err : new Error(String(err));
          if (attempt < 3) {
            await new Promise((r) => setTimeout(r, attempt * 1500));
          }
        }
      }
      if (!uploaded) throw lastErr ?? new Error(`Chunk ${i} failed after 3 attempts`);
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

function writeJsonRpc(msg: Record<string, unknown>) {
  process.stdout.write(`${JSON.stringify(msg)}\n`);
}

function injectLocalToolsIntoListPayload(payloadText: string): string {
  try {
    const parsed = JSON.parse(payloadText) as {
      result?: { tools?: Array<{ name?: string }> };
    };
    if (parsed?.result && Array.isArray(parsed.result.tools)) {
      const exists = parsed.result.tools.some((t) => t?.name === LOCAL_UPLOAD_TOOL_DEF.name);
      if (!exists) {
        parsed.result.tools = [...parsed.result.tools, LOCAL_UPLOAD_TOOL_DEF];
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
      };
      const uploaded = await uploadLocalFileDirect({
        projectId: args.projectId,
        collectionId: args.collectionId,
        filePath: args.filePath ?? "",
        name: args.name,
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
        result: { tools: [LOCAL_UPLOAD_TOOL_DEF] },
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

  // 3. Default unified bridge mode: forward to remote Streamable-HTTP MCP and inject local tool on tools/list
  try {
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
    };
    if (apiToken) headers.Authorization = `Bearer ${apiToken}`;
    if (mcpSessionId) headers["Mcp-Session-Id"] = mcpSessionId;

    const res = await fetch(mcpUrl, {
      method: "POST",
      headers,
      body: trimmed,
      signal: AbortSignal.timeout(120_000),
    });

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
        error: { code: -32000, message: `MCP proxy error (${mcpUrl}): ${msg}` },
      });
    }
  }
});
