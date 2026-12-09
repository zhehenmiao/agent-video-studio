import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { pipeline } from "node:stream/promises";
import Fastify from "fastify";
import cors from "@fastify/cors";
import multipart from "@fastify/multipart";
import fastifyStatic from "@fastify/static";
import websocket from "@fastify/websocket";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import {
  ActorSchema,
  CARD_CATALOG,
  getCardDefinition,
  MediaAsset,
  TimelineCommandError,
  TimelineOperationSchema,
} from "@studio/schema";
import { config } from "./config.js";
import { StudioStore } from "./db.js";
import { RealtimeHub } from "./hub.js";
import { RenderQueue } from "./render-queue.js";
import { createStudioMcpServer } from "./mcp.js";
import { generateSkillMarkdown } from "./skill-template.js";

function inferAssetKind(mimeType: string, filename: string): MediaAsset["kind"] {
  const lower = `${mimeType} ${filename}`.toLowerCase();
  if (lower.includes("video") || /\.(mp4|webm|mov|mkv)$/.test(lower)) return "video";
  if (lower.includes("audio") || /\.(mp3|wav|m4a|ogg|aac|flac)$/.test(lower)) return "audio";
  return "image";
}

function sanitizeFilename(name: string): string {
  return name.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 120) || "file.bin";
}

async function main() {
  const app = Fastify({
    logger: { level: process.env.LOG_LEVEL || "info" },
    trustProxy: true,
    bodyLimit: 50 * 1024 * 1024, // 50 MB per request (large uploads use chunked endpoint for CF)
  });

  await app.register(cors, { origin: true });
  await app.register(multipart, { limits: { fileSize: 95 * 1024 * 1024 } });
  await app.register(websocket);

  const store = new StudioStore();
  const hub = new RealtimeHub();
  const renderQueue = new RenderQueue(store, hub);

  const importUrlAsset = async (
    projectId: string,
    url: string,
    customName?: string,
  ): Promise<MediaAsset> => {
    const res = await fetch(url);
    if (!res.ok) {
      throw new Error(`Failed to fetch URL (${res.status} ${res.statusText})`);
    }
    const contentType = res.headers.get("content-type") || "application/octet-stream";
    const urlName = path.basename(new URL(url).pathname) || "remote-asset";
    const safeName = sanitizeFilename(customName || urlName);
    const assetId = `asset_${Date.now().toString(36)}_${crypto.randomBytes(3).toString("hex")}`;
    const storedName = `${assetId}_${safeName}`;
    const destPath = path.join(config.assetsDir, storedName);

    const buf = Buffer.from(await res.arrayBuffer());
    fs.writeFileSync(destPath, buf);

    const asset: MediaAsset = {
      id: assetId,
      name: customName || urlName,
      kind: inferAssetKind(contentType, safeName),
      url: `/media/assets/${storedName}`,
      localPath: destPath,
      mimeType: contentType,
      sizeBytes: buf.length,
      createdAt: new Date().toISOString(),
    };

    const applied = store.applyOperation(
      projectId,
      { type: "asset.upsert", asset },
      "agent",
      "asset_import_url",
    );
    hub.broadcastProject(applied.project, applied.entry);
    return asset;
  };

  // Optional Bearer Token auth on /api/v1/* and /mcp when API_TOKEN is configured
  app.addHook("onRequest", async (request, reply) => {
    if (!config.apiToken) return;
    const urlPath = request.url.split("?")[0];
    const protectedRoute =
      urlPath.startsWith("/api/v1/") || urlPath === "/mcp";
    if (!protectedRoute) return;

    // Allow browser info bootstrap without exposing project data
    if (urlPath === "/api/v1/server-info") return;

    const header = request.headers.authorization || "";
    const queryToken = (request.query as Record<string, string | undefined>)?.token;
    const token = header.startsWith("Bearer ")
      ? header.slice(7).trim()
      : (queryToken || "").trim();

    if (token !== config.apiToken) {
      reply.code(401).send({
        error: "Unauthorized. Provide Authorization: Bearer <API_TOKEN>.",
        code: "UNAUTHORIZED",
      });
    }
  });

  // ── Media Static Files ──────────────────────────────────────────────────
  await app.register(fastifyStatic, {
    root: config.dataDir,
    prefix: "/media/",
    decorateReply: false,
  });

  // ── Health & Skill Discovery ────────────────────────────────────────────
  app.get("/health", async () => ({
    ok: true,
    service: "agent-video-studio",
    version: "0.1.0",
    renderConcurrency: config.renderConcurrency,
    renderMode: config.renderMode,
    worker: renderQueue.getWorkerStatus(),
    authEnabled: Boolean(config.apiToken),
  }));

  app.get("/skill.md", async (request, reply) => {
    const proto =
      (request.headers["x-forwarded-proto"] as string) || request.protocol || "http";
    const host =
      (request.headers["x-forwarded-host"] as string) || request.headers.host;
    const inferredBase =
      process.env.PUBLIC_BASE_URL || (host ? `${proto}://${host}` : config.publicBaseUrl);
    reply
      .type("text/markdown; charset=utf-8")
      .send(generateSkillMarkdown(inferredBase));
  });

  app.get("/api/v1/server-info", async (request) => {
    const proto =
      (request.headers["x-forwarded-proto"] as string) || request.protocol || "http";
    const host =
      (request.headers["x-forwarded-host"] as string) || request.headers.host;
    const publicBaseUrl =
      process.env.PUBLIC_BASE_URL || (host ? `${proto}://${host}` : config.publicBaseUrl);
    return {
      publicBaseUrl: publicBaseUrl.replace(/\/$/, ""),
      mcpUrl: `${publicBaseUrl.replace(/\/$/, "")}/mcp`,
      skillUrl: `${publicBaseUrl.replace(/\/$/, "")}/skill.md`,
      authEnabled: Boolean(config.apiToken),
      renderConcurrency: config.renderConcurrency,
      renderMode: config.renderMode,
      worker: renderQueue.getWorkerStatus(),
      cardCount: CARD_CATALOG.length,
    };
  });

  // ── WebSocket Live Sync ─────────────────────────────────────────────────
  app.get("/ws", { websocket: true }, (socket, request) => {
    const q = request.query as Record<string, string | undefined>;
    if (config.apiToken && q?.token !== config.apiToken) {
      socket.close(4001, "Unauthorized");
      return;
    }
    hub.register(socket, q?.projectId ?? null);
  });

  // ── Streamable HTTP MCP Endpoint (Stateless, Cloudflare Tunnel safe) ────
  app.post("/mcp", async (request, reply) => {
    reply.hijack();
    const mcpServer = createStudioMcpServer({
      store,
      hub,
      renderQueue,
      importUrlAsset,
    });
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
    });
    reply.raw.on("close", () => {
      void transport.close();
      void mcpServer.close();
    });
    await mcpServer.connect(transport);
    await transport.handleRequest(request.raw, reply.raw, request.body);
  });

  app.get("/mcp", async (_request, reply) => {
    reply.code(405).send({
      error: "Stateless Streamable HTTP MCP endpoint expects POST JSON-RPC requests.",
    });
  });

  // ── Catalog REST API ────────────────────────────────────────────────────
  app.get("/api/v1/cards", async () => ({ cards: CARD_CATALOG }));
  app.get("/api/v1/cards/:cardId", async (request, reply) => {
    const { cardId } = request.params as { cardId: string };
    const card = getCardDefinition(cardId);
    if (!card) return reply.code(404).send({ error: `Card "${cardId}" not found` });
    return { card };
  });

  // ── Projects REST API ───────────────────────────────────────────────────
  app.get("/api/v1/projects", async () => ({ projects: store.listProjects() }));

  app.post("/api/v1/projects", async (request, reply) => {
    const body = (request.body ?? {}) as {
      name?: string;
      template?: "blank" | "demo";
      width?: number;
      height?: number;
      fps?: number;
      durationInFrames?: number;
    };
    const actor = ActorSchema.catch("human").parse(request.headers["x-studio-actor"]);
    const project = store.createProject(
      {
        name: body.name?.trim() || "Untitled Video",
        template: body.template,
        width: body.width,
        height: body.height,
        fps: body.fps,
        durationInFrames: body.durationInFrames,
      },
      actor,
    );
    hub.broadcastProject(project);
    return reply.code(201).send({ project });
  });

  app.get("/api/v1/projects/:id", async (request, reply) => {
    const { id } = request.params as { id: string };
    const project = store.getProject(id);
    if (!project) return reply.code(404).send({ error: "Project not found" });
    return {
      project,
      history: store.listHistory(id, 40),
      renderJobs: store.listRenderJobs(id, 15),
    };
  });

  app.delete("/api/v1/projects/:id", async (request, reply) => {
    const { id } = request.params as { id: string };
    const deleted = store.deleteProject(id);
    if (!deleted) return reply.code(404).send({ error: "Project not found" });
    return { ok: true };
  });

  app.post("/api/v1/projects/:id/clone", async (request, reply) => {
    const { id } = request.params as { id: string };
    const body = (request.body ?? {}) as { name?: string };
    const actor = ActorSchema.catch("human").parse(request.headers["x-studio-actor"]);
    const cloned = store.cloneProject(id, body.name, actor);
    if (!cloned) return reply.code(404).send({ error: "Project not found" });
    hub.broadcastProject(cloned);
    return reply.code(201).send({ project: cloned });
  });

  app.post("/api/v1/projects/import", async (request, reply) => {
    try {
      const actor = ActorSchema.catch("human").parse(request.headers["x-studio-actor"]);
      const project = store.importProject(request.body, actor);
      hub.broadcastProject(project);
      return reply.code(201).send({ project });
    } catch (err) {
      return reply.code(400).send({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post("/api/v1/projects/:id/operations", async (request, reply) => {
    const { id } = request.params as { id: string };
    const body = (request.body ?? {}) as {
      operation?: unknown;
      toolName?: string;
      actor?: string;
    };
    const actor = ActorSchema.catch("human").parse(
      body.actor ?? request.headers["x-studio-actor"],
    );
    const toolName = body.toolName || (actor === "agent" ? "rest_operation" : "ui_edit");

    try {
      const op = TimelineOperationSchema.parse(body.operation);
      const result = store.applyOperation(id, op, actor, toolName);
      hub.broadcastProject(result.project, result.entry);
      return { project: result.project, entry: result.entry };
    } catch (err) {
      if (err instanceof TimelineCommandError) {
        const status = err.code === "TRACK_LOCKED" || err.code === "CLIP_LOCKED" ? 423 : 400;
        return reply.code(status).send({ error: err.message, code: err.code });
      }
      return reply
        .code(400)
        .send({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.get("/api/v1/projects/:id/history", async (request) => {
    const { id } = request.params as { id: string };
    return { history: store.listHistory(id, 50) };
  });

  app.post("/api/v1/projects/:id/undo", async (request, reply) => {
    const { id } = request.params as { id: string };
    const restored = store.stepHistory(id, "undo");
    if (!restored) return reply.code(404).send({ error: "Project not found" });
    hub.broadcastProject(restored);
    return { project: restored, history: store.listHistory(id, 40) };
  });

  app.post("/api/v1/projects/:id/redo", async (request, reply) => {
    const { id } = request.params as { id: string };
    const restored = store.stepHistory(id, "redo");
    if (!restored) return reply.code(404).send({ error: "Project not found" });
    hub.broadcastProject(restored);
    return { project: restored, history: store.listHistory(id, 40) };
  });

  // ── Asset Uploads (Standard Multipart + CF-safe Chunked + URL Import) ───
  app.post("/api/v1/projects/:id/assets", async (request, reply) => {
    const { id } = request.params as { id: string };
    if (!store.getProject(id)) return reply.code(404).send({ error: "Project not found" });
    const file = await request.file();
    if (!file) return reply.code(400).send({ error: "Missing multipart file field" });

    const assetId = `asset_${Date.now().toString(36)}_${crypto.randomBytes(3).toString("hex")}`;
    const safeName = sanitizeFilename(file.filename);
    const storedName = `${assetId}_${safeName}`;
    const destPath = path.join(config.assetsDir, storedName);

    await pipeline(file.file, fs.createWriteStream(destPath));
    const stat = fs.statSync(destPath);

    const asset: MediaAsset = {
      id: assetId,
      name: file.filename,
      kind: inferAssetKind(file.mimetype, safeName),
      url: `/media/assets/${storedName}`,
      localPath: destPath,
      mimeType: file.mimetype,
      sizeBytes: stat.size,
      createdAt: new Date().toISOString(),
    };

    const actor = ActorSchema.catch("human").parse(request.headers["x-studio-actor"]);
    const applied = store.applyOperation(
      id,
      { type: "asset.upsert", asset },
      actor,
      "asset_upload",
    );
    hub.broadcastProject(applied.project, applied.entry);
    return reply.code(201).send({ asset, project: applied.project });
  });

  app.post("/api/v1/projects/:id/assets/chunk", async (request, reply) => {
    const q = request.query as { uploadId?: string; index?: string };
    const uploadId = sanitizeFilename(q.uploadId || "");
    const index = Number(q.index);
    if (!uploadId || !Number.isInteger(index) || index < 0) {
      return reply.code(400).send({ error: "uploadId and non-negative integer index required" });
    }
    const dir = path.join(config.chunksDir, uploadId);
    fs.mkdirSync(dir, { recursive: true });
    const chunkBuf = Buffer.isBuffer(request.body)
      ? request.body
      : Buffer.from(typeof request.body === "string" ? request.body : "");
    fs.writeFileSync(path.join(dir, `${String(index).padStart(6, "0")}.part`), chunkBuf);
    return { ok: true, uploadId, index, bytes: chunkBuf.length };
  });

  app.post("/api/v1/projects/:id/assets/chunk/complete", async (request, reply) => {
    const { id } = request.params as { id: string };
    if (!store.getProject(id)) return reply.code(404).send({ error: "Project not found" });
    const body = (request.body ?? {}) as {
      uploadId?: string;
      filename?: string;
      mimeType?: string;
      totalChunks?: number;
    };
    const uploadId = sanitizeFilename(body.uploadId || "");
    const dir = path.join(config.chunksDir, uploadId);
    if (!uploadId || !fs.existsSync(dir)) {
      return reply.code(400).send({ error: "Chunk directory not found" });
    }

    const parts = fs.readdirSync(dir).filter((f) => f.endsWith(".part")).sort();
    const assetId = `asset_${Date.now().toString(36)}_${crypto.randomBytes(3).toString("hex")}`;
    const safeName = sanitizeFilename(body.filename || "upload.bin");
    const storedName = `${assetId}_${safeName}`;
    const destPath = path.join(config.assetsDir, storedName);

    const out = fs.createWriteStream(destPath);
    for (const part of parts) {
      out.write(fs.readFileSync(path.join(dir, part)));
    }
    await new Promise<void>((resolve, reject) => {
      out.end(() => resolve());
      out.on("error", reject);
    });
    fs.rmSync(dir, { recursive: true, force: true });

    const stat = fs.statSync(destPath);
    const asset: MediaAsset = {
      id: assetId,
      name: body.filename || safeName,
      kind: inferAssetKind(body.mimeType || "application/octet-stream", safeName),
      url: `/media/assets/${storedName}`,
      localPath: destPath,
      mimeType: body.mimeType || "application/octet-stream",
      sizeBytes: stat.size,
      createdAt: new Date().toISOString(),
    };
    const actor = ActorSchema.catch("human").parse(request.headers["x-studio-actor"]);
    const applied = store.applyOperation(
      id,
      { type: "asset.upsert", asset },
      actor,
      "asset_chunk_upload",
    );
    hub.broadcastProject(applied.project, applied.entry);
    return reply.code(201).send({ asset, project: applied.project });
  });

  app.post("/api/v1/projects/:id/assets/import-url", async (request, reply) => {
    const { id } = request.params as { id: string };
    const body = (request.body ?? {}) as { url?: string; name?: string };
    if (!body.url) return reply.code(400).send({ error: "url is required" });
    try {
      const asset = await importUrlAsset(id, body.url, body.name);
      return reply.code(201).send({ asset });
    } catch (err) {
      return reply.code(400).send({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  // ── Async Renders & Visual QA ───────────────────────────────────────────
  app.post("/api/v1/projects/:id/render", async (request, reply) => {
    const { id } = request.params as { id: string };
    if (!store.getProject(id)) return reply.code(404).send({ error: "Project not found" });
    const body = (request.body ?? {}) as {
      kind?: "mp4" | "still" | "contact-sheet";
      frame?: number;
      count?: number;
      frames?: number[];
    };
    const kind = body.kind ?? "mp4";
    const job = renderQueue.enqueue(id, kind, {
      ...(body.frame !== undefined ? { frame: body.frame } : {}),
      ...(body.count !== undefined ? { count: body.count } : {}),
      ...(body.frames !== undefined ? { frames: body.frames } : {}),
    });
    return reply.code(202).send({ job });
  });

  app.get("/api/v1/renders/:jobId", async (request, reply) => {
    const { jobId } = request.params as { jobId: string };
    const job = store.getRenderJob(jobId);
    if (!job) return reply.code(404).send({ error: "Render job not found" });
    return { job };
  });

  app.get("/api/v1/projects/:id/renders", async (request) => {
    const { id } = request.params as { id: string };
    return { jobs: store.listRenderJobs(id, 20) };
  });

  // ── Local PC Render Worker Endpoints (4K Offloading) ────────────────────
  app.post("/api/v1/worker/heartbeat", async (request) => {
    const body = (request.body ?? {}) as { workerName?: string };
    renderQueue.recordWorkerHeartbeat(body.workerName || "local-worker");
    return { ok: true, worker: renderQueue.getWorkerStatus() };
  });

  app.post("/api/v1/worker/claim", async (request) => {
    const body = (request.body ?? {}) as { workerName?: string };
    renderQueue.recordWorkerHeartbeat(body.workerName || "local-worker");
    const job = store.claimNextQueuedJob();
    if (!job) return { job: null };
    hub.broadcastRenderJob(job);
    const project = store.getProject(job.projectId);
    if (!project) {
      const failed = store.updateRenderJob(job.id, {
        status: "failed",
        error: `Project "${job.projectId}" not found`,
      });
      if (failed) hub.broadcastRenderJob(failed);
      return { job: null };
    }
    return { job, project };
  });

  app.post("/api/v1/worker/jobs/:jobId/progress", async (request, reply) => {
    const { jobId } = request.params as { jobId: string };
    const body = (request.body ?? {}) as { progress?: number; workerName?: string };
    if (body.workerName) renderQueue.recordWorkerHeartbeat(body.workerName);
    const updated = store.updateRenderJob(jobId, {
      status: "running",
      progress: Math.max(0, Math.min(99, Number(body.progress ?? 0))),
    });
    if (!updated) return reply.code(404).send({ error: "Render job not found" });
    hub.broadcastRenderJob(updated);
    return { job: updated };
  });

  app.post("/api/v1/worker/jobs/:jobId/fail", async (request, reply) => {
    const { jobId } = request.params as { jobId: string };
    const body = (request.body ?? {}) as { error?: string };
    const updated = store.updateRenderJob(jobId, {
      status: "failed",
      error: body.error || "Worker render failed",
    });
    if (!updated) return reply.code(404).send({ error: "Render job not found" });
    hub.broadcastRenderJob(updated);
    return { job: updated };
  });

  app.post("/api/v1/worker/jobs/:jobId/chunk", async (request, reply) => {
    const { jobId } = request.params as { jobId: string };
    const q = request.query as { index?: string };
    const index = Number(q.index);
    if (!Number.isInteger(index) || index < 0) {
      return reply.code(400).send({ error: "Non-negative integer index required" });
    }
    const dir = path.join(config.chunksDir, `render_${sanitizeFilename(jobId)}`);
    fs.mkdirSync(dir, { recursive: true });
    const chunkBuf = Buffer.isBuffer(request.body)
      ? request.body
      : Buffer.from(typeof request.body === "string" ? request.body : "");
    fs.writeFileSync(path.join(dir, `${String(index).padStart(6, "0")}.part`), chunkBuf);
    return { ok: true, jobId, index, bytes: chunkBuf.length };
  });

  app.post("/api/v1/worker/jobs/:jobId/complete", async (request, reply) => {
    const { jobId } = request.params as { jobId: string };
    const existing = store.getRenderJob(jobId);
    if (!existing) return reply.code(404).send({ error: "Render job not found" });
    const body = (request.body ?? {}) as { filename?: string };
    const dir = path.join(config.chunksDir, `render_${sanitizeFilename(jobId)}`);
    if (!fs.existsSync(dir)) {
      return reply.code(400).send({ error: "No uploaded chunks found for this render job" });
    }
    const parts = fs.readdirSync(dir).filter((f) => f.endsWith(".part")).sort();
    const isMp4 = existing.kind === "mp4";
    const targetDir = isMp4 ? config.rendersDir : config.qaDir;
    const urlPrefix = isMp4 ? "/media/renders/" : "/media/qa/";
    const safeName = sanitizeFilename(
      body.filename || `${existing.projectId}-${jobId}.${isMp4 ? "mp4" : "png"}`,
    );
    const destPath = path.join(targetDir, safeName);

    const out = fs.createWriteStream(destPath);
    for (const part of parts) {
      out.write(fs.readFileSync(path.join(dir, part)));
    }
    await new Promise<void>((resolve, reject) => {
      out.end(() => resolve());
      out.on("error", reject);
    });
    fs.rmSync(dir, { recursive: true, force: true });

    const updated = store.updateRenderJob(jobId, {
      status: "completed",
      progress: 100,
      outputPath: destPath,
      outputUrl: `${urlPrefix}${safeName}`,
      error: null,
    });
    if (updated) hub.broadcastRenderJob(updated);
    return { job: updated };
  });

  // ── Serve Built Web Workbench in Single-Container Production Mode ───────
  if (fs.existsSync(config.webDistDir)) {
    await app.register(fastifyStatic, {
      root: config.webDistDir,
      prefix: "/",
      wildcard: false,
    });
    app.setNotFoundHandler((request, reply) => {
      if (request.url.startsWith("/api/") || request.url.startsWith("/media/")) {
        reply.code(404).send({ error: "Not found" });
        return;
      }
      reply.sendFile("index.html");
    });
  }

  // Raw binary support for chunked uploads
  app.addContentTypeParser(
    "application/octet-stream",
    { parseAs: "buffer" },
    (_req, body, done) => done(null, body),
  );

  await app.listen({ port: config.port, host: config.host });
  app.log.info(
    `Agent Video Studio listening on http://${config.host}:${config.port} (public: ${config.publicBaseUrl})`,
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
