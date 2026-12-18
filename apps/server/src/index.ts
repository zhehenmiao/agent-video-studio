import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import Fastify from "fastify";
import cors from "@fastify/cors";
import multipart from "@fastify/multipart";
import fastifyStatic from "@fastify/static";
import websocket from "@fastify/websocket";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import {
  ActorSchema,
  AudioTrackItemSchema,
  buildJianyingDraft,
  CaptionStylePresetSchema,
  CARD_CATALOG,
  CompositionVariableSchema,
  createHyperframesStarter,
  getCardDefinition,
  MediaAsset,
  ThemeSkinPresetSchema,
  TimelineCommandError,
  TimelineOperationSchema,
  WORKFLOW_CATALOG,
  WorkflowIdSchema,
} from "@studio/schema";
import { config, REPO_ROOT } from "./config.js";
import { StudioStore } from "./db.js";
import { RealtimeHub } from "./hub.js";
import { RenderQueue } from "./render-queue.js";
import { createStudioMcpServer } from "./mcp.js";
import { generateSkillMarkdown } from "./skill-template.js";
import { compileMergedWorkflowSkill, isValidWorkflowId } from "./workflow-skills.js";
import type { SkillModuleCategory, SkillModuleTier } from "./skills-seed.js";
import { SettingsManager, type SettingsTestProviderId } from "./settings.js";
import {
  RECOMMENDED_EDGE_VOICES,
  runTranscribeAsset,
  runTtsSynthesize,
} from "./tools/tts.js";
import { runCaptureWebpage } from "./tools/capture.js";
import { searchSfxFreesound, searchStockMedia } from "./tools/stock.js";
import {
  handleAiMediaWebhook,
  pollAiMediaTask,
  runGenerateAiImage,
  runGenerateAiVideo,
} from "./tools/ai-media.js";
import { buildZipBuffer, type ZipEntryInput } from "./tools/zip.js";
import { runBuiltInDirectorChat } from "./tools/ai-director.js";
import {
  buildHyperframesDocument,
  lintHyperframesComposition,
  runHyperframesRuntimeAudit,
} from "./tools/hyperframes-engine.js";
import { extractAudioBeats, trimAssetSilences } from "./tools/ffmpeg-audio.js";
import { analyzeReferenceVideo } from "./tools/reference-video.js";
import {
  ensureTemplateCached,
  syncOfficialHyperframesRegistry,
} from "./tools/hyperframes-registry.js";
import type { TemplateCategory, TemplateSource } from "./templates-seed.js";

function inferAssetKind(mimeType: string, filename: string): MediaAsset["kind"] {
  const lower = `${mimeType} ${filename}`.toLowerCase();
  if (lower.includes("model/gltf") || /\.(glb|gltf)$/.test(lower)) return "model";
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
  const settings = new SettingsManager(store);

  const importUrlAsset = async (
    projectId: string,
    url: string,
    customName?: string,
  ): Promise<MediaAsset> => {
    let parsedUrl: URL;
    try {
      parsedUrl = new URL(url);
    } catch {
      throw new Error("无效的素材 URL 格式");
    }
    if (parsedUrl.protocol !== "http:" && parsedUrl.protocol !== "https:") {
      throw new Error("仅允许导入 http:// 或 https:// 协议的远程素材");
    }
    const res = await fetch(parsedUrl.toString(), { signal: AbortSignal.timeout(30_000) });
    if (!res.ok) {
      throw new Error(`Failed to fetch URL (${res.status} ${res.statusText})`);
    }
    const contentType = res.headers.get("content-type") || "application/octet-stream";
    const urlName = path.basename(parsedUrl.pathname) || "remote-asset";
    const safeName = sanitizeFilename(customName || urlName);
    const assetId = `asset_${Date.now().toString(36)}_${crypto.randomBytes(3).toString("hex")}`;
    const storedName = `${assetId}_${safeName}`;
    const destPath = path.join(config.assetsDir, storedName);

    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length > 95 * 1024 * 1024) {
      throw new Error("远程素材超过 95MB 大小限制");
    }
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

  const exportJianyingZip = (
    projectId: string,
    draftName?: string,
  ): {
    draftName: string;
    zipFilename: string;
    downloadUrl: string;
    sizeBytes: number;
    stats: {
      videoSegments: number;
      audioSegments: number;
      textSegments: number;
      durationUs: number;
    };
  } => {
    const project = store.getProjectForRender(projectId);
    if (!project) throw new Error(`工程 "${projectId}" 不存在。`);

    const draft = buildJianyingDraft(project, {
      draftName,
      assetPathResolver: (_asset, bundledFilename) => `Resources/${bundledFilename}`,
    });

    const folder = draft.draftName;
    const contentJson = JSON.stringify(draft.draftContent, null, 2);
    const metaJson = JSON.stringify(draft.draftMetaInfo, null, 2);

    const entries: ZipEntryInput[] = [
      { name: `${folder}/draft_content.json`, data: contentJson },
      { name: `${folder}/draft_info.json`, data: contentJson },
      { name: `${folder}/draft_meta_info.json`, data: metaJson },
      { name: `${folder}/README-剪映导入说明.txt`, data: draft.readmeText },
    ];

    for (const item of draft.bundledAssets) {
      if (item.asset.localPath && fs.existsSync(item.asset.localPath)) {
        entries.push({
          name: `${folder}/Resources/${item.bundledFilename}`,
          data: fs.readFileSync(item.asset.localPath),
          storeOnly: true,
        });
      }
    }

    const zipBuf = buildZipBuffer(entries);
    const zipFilename = `${sanitizeFilename(project.id)}_jianying_${Date.now().toString(36)}.zip`;
    const destPath = path.join(config.rendersDir, zipFilename);
    fs.writeFileSync(destPath, zipBuf);

    return {
      draftName: draft.draftName,
      zipFilename,
      downloadUrl: `/media/renders/${zipFilename}`,
      sizeBytes: zipBuf.length,
      stats: draft.stats,
    };
  };

  // Optional Bearer Token auth on /api/v1/* and /mcp when API_TOKEN is configured,
  // plus strict isolation blocking any direct DB/chunks access via /media/*
  app.addHook("onRequest", async (request, reply) => {
    const urlPath = request.url.split("?")[0];
    if (urlPath.startsWith("/media/")) {
      const allowedMediaPrefix =
        urlPath.startsWith("/media/assets/") ||
        urlPath.startsWith("/media/renders/") ||
        urlPath.startsWith("/media/qa/");
      if (!allowedMediaPrefix || /\.sqlite/i.test(urlPath) || urlPath.includes("..")) {
        reply.code(403).send({ error: "Forbidden media path" });
        return;
      }
    }

    if (!config.apiToken) return;
    const protectedRoute =
      urlPath.startsWith("/api/v1/") || urlPath === "/mcp";
    if (!protectedRoute) return;

    // Allow browser info bootstrap & signed external AI webhooks without Bearer token
    if (urlPath === "/api/v1/server-info") return;
    if (urlPath.startsWith("/api/v1/webhooks/")) return;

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

  // ── Media Static Files (STRICTLY scoped to assets/renders/qa — NEVER expose studio.sqlite!) ──
  // /media/assets/* filenames include immutable random assetIds, so long-lived immutable caching + Range (206)
  // lets browser disk cache serve 2K PNGs and audio instantly on iframe reloads without re-downloading.
  await app.register(fastifyStatic, {
    root: config.assetsDir,
    prefix: "/media/assets/",
    decorateReply: false,
    acceptRanges: true,
    etag: true,
    lastModified: true,
    cacheControl: true,
    maxAge: 31536000 * 1000,
    immutable: true,
  });
  await app.register(fastifyStatic, {
    root: config.rendersDir,
    prefix: "/media/renders/",
    decorateReply: false,
    acceptRanges: true,
    etag: true,
    lastModified: true,
    cacheControl: true,
    maxAge: 86400 * 1000,
  });
  await app.register(fastifyStatic, {
    root: config.qaDir,
    prefix: "/media/qa/",
    decorateReply: false,
    acceptRanges: true,
    etag: true,
    lastModified: true,
    cacheControl: true,
    maxAge: 86400 * 1000,
  });

  const gsapDistPath = path.join(REPO_ROOT, "node_modules/gsap/dist/gsap.min.js");
  app.get("/vendor/gsap.min.js", async (_request, reply) => {
    if (!fs.existsSync(gsapDistPath)) {
      return reply.code(404).send("gsap.min.js not found");
    }
    return reply
      .header("Cache-Control", "public, max-age=86400")
      .type("application/javascript; charset=utf-8")
      .send(fs.readFileSync(gsapDistPath));
  });

  const threeRuntimeCandidates = [
    path.join(REPO_ROOT, "apps/server/dist/vendor/hf-three-runtime.js"),
    path.join(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")), "vendor/hf-three-runtime.js"),
  ];
  app.get("/vendor/hf-three-runtime.js", async (_request, reply) => {
    const file = threeRuntimeCandidates.find((p) => fs.existsSync(p));
    if (!file) {
      return reply.code(404).send("hf-three-runtime.js not built; run npm run build");
    }
    return reply
      .header("Cache-Control", "public, max-age=86400")
      .type("application/javascript; charset=utf-8")
      .send(fs.readFileSync(file));
  });

  // ── Health & Skill Discovery ────────────────────────────────────────────
  const healthPayload = () => ({
    ok: true,
    service: "agent-video-studio",
    version: "2.2.1",
    engine: "hyperframes",
    renderConcurrency: config.renderConcurrency,
    renderMode: config.renderMode,
    worker: renderQueue.getWorkerStatus(),
    authEnabled: Boolean(config.apiToken),
  });
  app.get("/health", async () => healthPayload());
  app.get("/healthz", async () => healthPayload());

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

  app.get("/skills/:workflowFile", async (request, reply) => {
    const { workflowFile } = request.params as { workflowFile: string };
    const q = request.query as { full?: string };
    const workflowId = workflowFile.replace(/\.md$/i, "");
    if (!isValidWorkflowId(workflowId)) {
      return reply.code(404).send({ error: `未知工作流 Skill: "${workflowId}"` });
    }
    const proto =
      (request.headers["x-forwarded-proto"] as string) || request.protocol || "http";
    const host =
      (request.headers["x-forwarded-host"] as string) || request.headers.host;
    const inferredBase =
      process.env.PUBLIC_BASE_URL || (host ? `${proto}://${host}` : config.publicBaseUrl);
    const compiled = compileMergedWorkflowSkill(
      store,
      workflowId,
      inferredBase,
      q.full === "1" || q.full === "true",
    );
    reply
      .type("text/markdown; charset=utf-8")
      .send(compiled.markdown);
  });

  app.get("/api/v1/workflows", async () => ({ workflows: WORKFLOW_CATALOG }));

  // ── Skill Knowledge Base REST API (SQLite CRUD + Real-Time Fusion Preview) ──
  app.get("/api/v1/skills", async (request) => {
    const q = request.query as { category?: string; workflowId?: string; q?: string };
    return {
      skills: store.listSkillModules({
        category: q.category,
        workflowId: q.workflowId,
        query: q.q,
      }),
    };
  });

  app.get("/api/v1/skills/merged/:workflowId", async (request, reply) => {
    const { workflowId } = request.params as { workflowId: string };
    const q = request.query as { full?: string };
    if (!isValidWorkflowId(workflowId)) {
      return reply.code(404).send({ error: `未知工作流: "${workflowId}"` });
    }
    const proto =
      (request.headers["x-forwarded-proto"] as string) || request.protocol || "http";
    const host =
      (request.headers["x-forwarded-host"] as string) || request.headers.host;
    const inferredBase =
      process.env.PUBLIC_BASE_URL || (host ? `${proto}://${host}` : config.publicBaseUrl);
    return compileMergedWorkflowSkill(
      store,
      workflowId,
      inferredBase,
      q.full === "1" || q.full === "true",
    );
  });

  app.get("/api/v1/skills/:slug", async (request, reply) => {
    const { slug } = request.params as { slug: string };
    const mod = store.getSkillModule(slug);
    if (!mod) return reply.code(404).send({ error: `Skill 模块 "${slug}" 不存在` });
    return { skill: mod };
  });

  app.post("/api/v1/skills", async (request, reply) => {
    const body = (request.body ?? {}) as {
      slug?: string;
      title?: string;
      category?: SkillModuleCategory;
      tier?: SkillModuleTier;
      workflows?: string[];
      sourceAttribution?: string;
      summary?: string;
      contentMd?: string;
      priority?: number;
      enabled?: boolean;
    };
    if (!body.title?.trim() || !body.contentMd?.trim()) {
      return reply.code(400).send({ error: "标题 title 与内容 contentMd 不能为空" });
    }
    const slug =
      body.slug?.trim() ||
      `custom-${Date.now().toString(36)}-${crypto.randomBytes(2).toString("hex")}`;
    try {
      const skill = store.upsertSkillModule({
        slug,
        title: body.title,
        category: body.category ?? "custom",
        tier: body.tier ?? "core",
        workflows: Array.isArray(body.workflows) && body.workflows.length ? body.workflows : ["all"],
        sourceAttribution: body.sourceAttribution ?? "自定义导入",
        summary: body.summary ?? "",
        contentMd: body.contentMd,
        priority: body.priority ?? 55,
        enabled: body.enabled !== false,
        isBuiltin: false,
      });
      return reply.code(201).send({ skill });
    } catch (err) {
      return reply.code(400).send({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.put("/api/v1/skills/:slug", async (request, reply) => {
    const { slug } = request.params as { slug: string };
    const existing = store.getSkillModule(slug);
    if (!existing) return reply.code(404).send({ error: `Skill 模块 "${slug}" 不存在` });
    const body = (request.body ?? {}) as Partial<{
      title: string;
      category: SkillModuleCategory;
      tier: SkillModuleTier;
      workflows: string[];
      sourceAttribution: string;
      summary: string;
      contentMd: string;
      priority: number;
      enabled: boolean;
    }>;
    const skill = store.upsertSkillModule({
      slug,
      title: body.title ?? existing.title,
      category: body.category ?? existing.category,
      tier: body.tier ?? existing.tier,
      workflows: body.workflows ?? existing.workflows,
      sourceAttribution: body.sourceAttribution ?? existing.sourceAttribution,
      summary: body.summary ?? existing.summary,
      contentMd: body.contentMd ?? existing.contentMd,
      priority: body.priority ?? existing.priority,
      enabled: body.enabled ?? existing.enabled,
      isBuiltin: existing.isBuiltin,
    });
    return { skill };
  });

  app.delete("/api/v1/skills/:slug", async (request, reply) => {
    const { slug } = request.params as { slug: string };
    const okDeleted = store.deleteSkillModule(slug);
    if (!okDeleted) return reply.code(404).send({ error: `Skill 模块 "${slug}" 不存在` });
    return { ok: true };
  });

  app.post("/api/v1/skills/reset-builtin", async () => {
    const resetCount = store.seedBuiltinSkillsIfMissing(true);
    return { ok: true, resetCount, skills: store.listSkillModules() };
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
      upload: settings.getEffective().upload,
    };
  });

    const isFileStillReferencedAnywhere = (resolvedFile: string, ignoreProjectId?: string, ignoreCollectionId?: string): boolean => {
      const refInProjects = store.listProjects().some((summary) => {
        if (ignoreProjectId && summary.id === ignoreProjectId) return false;
        const other = store.getProject(summary.id);
        if (!other) return false;
        return Object.values(other.assets).some(
          (a) => a.localPath && path.resolve(a.localPath) === resolvedFile,
        );
      });
      if (refInProjects) return true;
      return store.listCollections().some((col) => {
        if (ignoreCollectionId && col.id === ignoreCollectionId) return false;
        return Object.values(col.sharedAssets).some(
          (a) => a.localPath && path.resolve(a.localPath) === resolvedFile,
        );
      });
    };

    const tryRemoveUnusedAssetFile = (
      localPath: string | undefined,
      ignoreProjectId?: string,
      ignoreCollectionId?: string,
    ): { fileRemoved: boolean; freedBytes: number } => {
      if (!localPath || !fs.existsSync(localPath)) return { fileRemoved: false, freedBytes: 0 };
      const resolvedFile = path.resolve(localPath);
      const resolvedAssetsRoot = path.resolve(config.assetsDir);
      const isInsideAssetsDir =
        resolvedFile.startsWith(resolvedAssetsRoot + path.sep) ||
        resolvedFile === resolvedAssetsRoot;
      if (!isInsideAssetsDir) return { fileRemoved: false, freedBytes: 0 };
      if (isFileStillReferencedAnywhere(resolvedFile, ignoreProjectId, ignoreCollectionId)) {
        return { fileRemoved: false, freedBytes: 0 };
      }
      try {
        const freedBytes = fs.statSync(resolvedFile).size;
        fs.rmSync(resolvedFile, { force: true });
        return { fileRemoved: true, freedBytes };
      } catch {
        return { fileRemoved: false, freedBytes: 0 };
      }
    };

    const deleteProjectAsset = (
      projectId: string,
      assetId: string,
      actor: "human" | "agent" | "system" = "human",
    ) => {
      const project = store.getProject(projectId);
      if (!project) {
        const err = new Error(`Project "${projectId}" not found`) as Error & { statusCode?: number };
        err.statusCode = 404;
        throw err;
      }
      const target = project.assets[assetId];
      if (!target) {
        const err = new Error(`Asset "${assetId}" not found`) as Error & { statusCode?: number };
        err.statusCode = 404;
        throw err;
      }

      const applied = store.applyOperation(
        projectId,
        { type: "asset.delete", assetId },
        actor,
        "asset_delete",
      );
      hub.broadcastProject(applied.project, applied.entry);

      const { fileRemoved, freedBytes } = tryRemoveUnusedAssetFile(target.localPath, projectId);
      return {
        ok: true as const,
        deletedAssetId: assetId,
        deletedName: target.name,
        fileRemoved,
        freedBytes,
        project: applied.project,
      };
    };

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
      settings,
      importUrlAsset,
      deleteProjectAsset,
      exportJianyingZip,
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

  // ── Collections (Video Series + Shared Assets) REST API ─────────────────
  app.get("/api/v1/collections", async () => ({ collections: store.listCollections() }));

  app.post("/api/v1/collections", async (request, reply) => {
    const body = (request.body ?? {}) as {
      name?: string;
      description?: string;
      color?: string;
      defaultWidth?: number;
      defaultHeight?: number;
      defaultFps?: number;
      defaultWorkflowId?: string;
      defaultThemePreset?: string;
    };
    if (!body.name?.trim()) return reply.code(400).send({ error: "合集名称不能为空" });
    const collection = store.createCollection({
      name: body.name.trim(),
      description: body.description,
      color: body.color,
      defaultWidth: body.defaultWidth,
      defaultHeight: body.defaultHeight,
      defaultFps: body.defaultFps,
      defaultWorkflowId: body.defaultWorkflowId
        ? WorkflowIdSchema.catch("freeform").parse(body.defaultWorkflowId)
        : undefined,
      defaultThemePreset: body.defaultThemePreset
        ? ThemeSkinPresetSchema.catch("default").parse(body.defaultThemePreset)
        : undefined,
    });
    return reply.code(201).send({ collection });
  });

  app.get("/api/v1/collections/:colId", async (request, reply) => {
    const { colId } = request.params as { colId: string };
    const collection = store.getCollection(colId);
    if (!collection) return reply.code(404).send({ error: "合集不存在" });
    return { collection, projects: store.listProjects(colId) };
  });

  app.patch("/api/v1/collections/:colId", async (request, reply) => {
    const { colId } = request.params as { colId: string };
    const body = (request.body ?? {}) as {
      name?: string;
      description?: string;
      color?: string;
      defaultWidth?: number;
      defaultHeight?: number;
      defaultFps?: number;
      defaultWorkflowId?: string;
      defaultThemePreset?: string;
    };
    const updated = store.updateCollection(colId, {
      name: body.name,
      description: body.description,
      color: body.color,
      defaultWidth: body.defaultWidth,
      defaultHeight: body.defaultHeight,
      defaultFps: body.defaultFps,
      defaultWorkflowId: body.defaultWorkflowId
        ? WorkflowIdSchema.catch("freeform").parse(body.defaultWorkflowId)
        : undefined,
      defaultThemePreset: body.defaultThemePreset
        ? ThemeSkinPresetSchema.catch("default").parse(body.defaultThemePreset)
        : undefined,
    });
    if (!updated) return reply.code(404).send({ error: "合集不存在" });
    return { collection: updated };
  });

  app.delete("/api/v1/collections/:colId", async (request, reply) => {
    const { colId } = request.params as { colId: string };
    const res = store.deleteCollection(colId);
    if (!res.deleted) return reply.code(404).send({ error: "合集不存在" });
    let freedBytes = 0;
    for (const a of res.removedSharedAssets) {
      const rm = tryRemoveUnusedAssetFile(a.localPath, undefined, colId);
      freedBytes += rm.freedBytes;
    }
    return { ok: true, movedProjectIds: res.movedProjectIds, freedBytes };
  });

  app.post("/api/v1/collections/:colId/assets", async (request, reply) => {
    const { colId } = request.params as { colId: string };
    if (!store.getCollection(colId)) return reply.code(404).send({ error: "合集不存在" });
    const file = await request.file();
    if (!file) return reply.code(400).send({ error: "Missing multipart file field" });
    const assetId = `asset_${Date.now().toString(36)}_${crypto.randomBytes(3).toString("hex")}`;
    const safeName = sanitizeFilename(file.filename);
    const storedName = `${assetId}_${safeName}`;
    const destPath = path.join(config.assetsDir, storedName);
    try {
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
      const collection = store.upsertCollectionAsset(colId, asset);
      return reply.code(201).send({ asset, collection, sharedAssets: collection.sharedAssets });
    } catch (err) {
      if (fs.existsSync(destPath)) {
        try {
          fs.rmSync(destPath, { force: true });
        } catch {}
      }
      throw err;
    }
  });

  app.get("/api/v1/collections/:colId/assets/chunk/status", async (request, reply) => {
    const { colId } = request.params as { colId: string };
    if (!store.getCollection(colId)) return reply.code(404).send({ error: "合集不存在" });
    const q = request.query as { uploadId?: string };
    const uploadId = sanitizeFilename(q.uploadId || "");
    if (!uploadId) return reply.code(400).send({ error: "uploadId required" });
    const dir = path.join(config.chunksDir, uploadId);
    if (!fs.existsSync(dir)) {
      return { uploadId, uploadedIndices: [], chunkSizes: {}, uploadedBytes: 0 };
    }
    const uploadedIndices: number[] = [];
    const chunkSizes: Record<number, number> = {};
    let uploadedBytes = 0;
    for (const entry of fs.readdirSync(dir)) {
      const m = entry.match(/^(\d+)\.part$/);
      if (!m) continue;
      const idx = Number(m[1]);
      try {
        const st = fs.statSync(path.join(dir, entry));
        if (st.isFile() && st.size > 0) {
          uploadedIndices.push(idx);
          chunkSizes[idx] = st.size;
          uploadedBytes += st.size;
        }
      } catch {}
    }
    uploadedIndices.sort((a, b) => a - b);
    return { uploadId, uploadedIndices, chunkSizes, uploadedBytes };
  });

  app.post("/api/v1/collections/:colId/assets/chunk", async (request, reply) => {
    const { colId } = request.params as { colId: string };
    if (!store.getCollection(colId)) return reply.code(404).send({ error: "合集不存在" });
    const q = request.query as {
      uploadId?: string;
      index?: string;
      totalChunks?: string;
      totalSize?: string;
      filename?: string;
    };
    const uploadId = sanitizeFilename(q.uploadId || "");
    const index = Number(q.index);
    if (!uploadId || !Number.isInteger(index) || index < 0) {
      return reply.code(400).send({ error: "uploadId and non-negative integer index required" });
    }
    const chunkBuf = Buffer.isBuffer(request.body)
      ? request.body
      : Buffer.from(typeof request.body === "string" ? request.body : "");
    const dir = path.join(config.chunksDir, uploadId);
    fs.mkdirSync(dir, { recursive: true });
    const partPath = path.join(dir, `${String(index).padStart(6, "0")}.part`);
    const tmpPath = `${partPath}.${crypto.randomBytes(3).toString("hex")}.tmp`;
    fs.writeFileSync(tmpPath, chunkBuf);
    fs.renameSync(tmpPath, partPath);
    try {
      fs.writeFileSync(
        path.join(dir, "meta.json"),
        JSON.stringify({ collectionId: colId, uploadId, filename: q.filename, updatedAt: new Date().toISOString() }),
      );
    } catch {}
    return { ok: true, uploadId, index, bytes: chunkBuf.length };
  });

  app.post("/api/v1/collections/:colId/assets/chunk/complete", async (request, reply) => {
    const { colId } = request.params as { colId: string };
    if (!store.getCollection(colId)) return reply.code(404).send({ error: "合集不存在" });
    const body = (request.body ?? {}) as {
      uploadId?: string;
      filename?: string;
      mimeType?: string;
      totalChunks?: number;
      totalSize?: number;
      sha256?: string;
    };
    const uploadId = sanitizeFilename(body.uploadId || "");
    const dir = path.join(config.chunksDir, uploadId);
    if (!uploadId || !fs.existsSync(dir)) return reply.code(400).send({ error: "Chunk directory not found" });

    let orderedParts: string[];
    if (typeof body.totalChunks === "number" && body.totalChunks > 0) {
      const missingIndices: number[] = [];
      orderedParts = [];
      for (let i = 0; i < body.totalChunks; i++) {
        const partName = `${String(i).padStart(6, "0")}.part`;
        if (!fs.existsSync(path.join(dir, partName))) missingIndices.push(i);
        else orderedParts.push(partName);
      }
      if (missingIndices.length > 0) {
        return reply.code(400).send({ error: `缺少 ${missingIndices.length} 个分片`, missingIndices });
      }
    } else {
      orderedParts = fs.readdirSync(dir).filter((f) => f.endsWith(".part")).sort();
    }

    const assetId = `asset_${Date.now().toString(36)}_${crypto.randomBytes(3).toString("hex")}`;
    const safeName = sanitizeFilename(body.filename || "upload.bin");
    const storedName = `${assetId}_${safeName}`;
    const destPath = path.join(config.assetsDir, storedName);
    const hash = crypto.createHash("sha256");
    let assembledBytes = 0;
    const out = fs.createWriteStream(destPath);
    for (const part of orderedParts) {
      const buf = fs.readFileSync(path.join(dir, part));
      assembledBytes += buf.length;
      hash.update(buf);
      if (!out.write(buf)) await new Promise<void>((r) => out.once("drain", r));
    }
    await new Promise<void>((resolve, reject) => {
      out.end(() => resolve());
      out.on("error", reject);
    });
    const actualSha256 = hash.digest("hex");
    if (typeof body.totalSize === "number" && body.totalSize > 0 && assembledBytes !== body.totalSize) {
      try {
        fs.rmSync(destPath, { force: true });
      } catch {}
      return reply.code(400).send({ error: `合并字节校验失败（实际 ${assembledBytes} / 期望 ${body.totalSize}）` });
    }
    if (body.sha256 && actualSha256 !== body.sha256.trim().toLowerCase()) {
      try {
        fs.rmSync(destPath, { force: true });
      } catch {}
      return reply.code(400).send({ error: "合并 SHA-256 校验失败" });
    }
    fs.rmSync(dir, { recursive: true, force: true });

    const asset: MediaAsset = {
      id: assetId,
      name: body.filename || safeName,
      kind: inferAssetKind(body.mimeType || "application/octet-stream", safeName),
      url: `/media/assets/${storedName}`,
      localPath: destPath,
      mimeType: body.mimeType || "application/octet-stream",
      sizeBytes: assembledBytes,
      createdAt: new Date().toISOString(),
    };
    const collection = store.upsertCollectionAsset(colId, asset);
    return reply.code(201).send({ asset, collection, sharedAssets: collection.sharedAssets, verifiedBytes: assembledBytes, sha256: actualSha256 });
  });

  app.delete("/api/v1/collections/:colId/assets/:assetId", async (request, reply) => {
    const { colId, assetId } = request.params as { colId: string; assetId: string };
    try {
      const { collection, removed } = store.deleteCollectionAsset(colId, assetId);
      const { fileRemoved, freedBytes } = tryRemoveUnusedAssetFile(removed.localPath, undefined, colId);
      return {
        ok: true,
        deletedAssetId: assetId,
        deletedName: removed.name,
        fileRemoved,
        freedBytes,
        collection,
        sharedAssets: collection.sharedAssets,
      };
    } catch (err) {
      return reply.code(404).send({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post("/api/v1/projects/:id/collection", async (request, reply) => {
    const { id } = request.params as { id: string };
    const body = (request.body ?? {}) as { collectionId?: string | null; episodeNumber?: number | null };
    try {
      const project = store.assignProjectCollection(
        id,
        body.collectionId ?? null,
        body.episodeNumber,
      );
      const collection = project.collectionId ? store.getCollection(project.collectionId) : null;
      hub.broadcastProject(project);
      return {
        project,
        collection,
        sharedAssets: collection?.sharedAssets ?? {},
      };
    } catch (err) {
      return reply.code(400).send({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post("/api/v1/projects/:id/cover", async (request, reply) => {
    const { id } = request.params as { id: string };
    const project = store.getProjectForRender(id);
    if (!project) return reply.code(404).send({ error: "Project not found" });
    const q = request.query as {
      renderJobId?: string;
      label?: string;
      aspect?: "16:9" | "4:3" | "3:4" | "9:16" | "1:1" | "custom";
      width?: string;
      height?: string;
      isPrimary?: string;
    };

    let nextCoverUrl: string | null = null;
    let targetRenderJobId: string | null = q.renderJobId || null;
    let label = q.label;
    let aspect = q.aspect;
    let width = q.width ? Number(q.width) : undefined;
    let height = q.height ? Number(q.height) : undefined;
    let isPrimary = q.isPrimary !== undefined ? q.isPrimary !== "0" && q.isPrimary !== "false" : true;
    let clearAll = false;

    if (request.isMultipart()) {
      const file = await request.file();
      if (!file) return reply.code(400).send({ error: "Missing multipart file field" });
      const safeName = sanitizeFilename(file.filename || "cover.png");
      const ext = path.extname(safeName) || ".png";
      const storedName = `cover_${sanitizeFilename(id)}_${Date.now().toString(36)}_${crypto.randomBytes(3).toString("hex")}${ext}`;
      const destPath = path.join(config.assetsDir, storedName);
      await pipeline(file.file, fs.createWriteStream(destPath));
      nextCoverUrl = `/media/assets/${storedName}`;
    } else {
      const body = (request.body ?? {}) as {
        coverUrl?: string | null;
        url?: string | null;
        assetId?: string | null;
        renderJobId?: string | null;
        label?: string;
        aspect?: "16:9" | "4:3" | "3:4" | "9:16" | "1:1" | "custom";
        width?: number;
        height?: number;
        isPrimary?: boolean;
        clear?: boolean;
      };
      if (body.renderJobId) targetRenderJobId = body.renderJobId;
      if (body.label !== undefined) label = body.label;
      if (body.aspect !== undefined) aspect = body.aspect;
      if (body.width !== undefined) width = body.width;
      if (body.height !== undefined) height = body.height;
      if (body.isPrimary !== undefined) isPrimary = body.isPrimary;

      const rawUrl = body.coverUrl !== undefined ? body.coverUrl : body.url;
      if (body.clear || rawUrl === null) {
        clearAll = true;
      } else if (body.assetId) {
        const asset = project.assets[body.assetId];
        if (!asset) {
          return reply.code(404).send({ error: `Asset "${body.assetId}" not found in project or collection` });
        }
        nextCoverUrl = asset.url;
      } else if (typeof rawUrl === "string" && rawUrl.trim()) {
        nextCoverUrl = rawUrl.trim();
      } else {
        return reply.code(400).send({ error: "Provide cover image file, coverUrl, assetId, or clear: true" });
      }
    }

    let updatedProject;
    let addedCover = null;
    if (clearAll) {
      updatedProject = store.setProjectCover(id, null);
    } else {
      const res = store.addProjectCover(id, {
        url: nextCoverUrl!,
        label,
        aspect,
        width: Number.isFinite(width) ? width : undefined,
        height: Number.isFinite(height) ? height : undefined,
        isPrimary,
      });
      updatedProject = res.project;
      addedCover = res.cover;
    }
    hub.broadcastProject(updatedProject);

    let updatedJob = null;
    if (targetRenderJobId) {
      updatedJob = store.updateRenderJobMeta(targetRenderJobId, {
        coverUrl: clearAll ? null : updatedProject.coverUrl ?? nextCoverUrl,
      });
      if (updatedJob) hub.broadcastRenderJob(updatedJob);
    }

    return {
      ok: true,
      coverUrl: updatedProject.coverUrl ?? null,
      covers: updatedProject.covers ?? [],
      ...(addedCover ? { cover: addedCover } : {}),
      project: updatedProject,
      ...(updatedJob ? { job: updatedJob } : {}),
    };
  });

  app.get("/api/v1/projects/:id/covers", async (request, reply) => {
    const { id } = request.params as { id: string };
    const project = store.getProject(id);
    if (!project) return reply.code(404).send({ error: "Project not found" });
    return { coverUrl: project.coverUrl ?? null, covers: project.covers ?? [] };
  });

  app.post("/api/v1/projects/:id/covers", async (request, reply) => {
    const { id } = request.params as { id: string };
    const project = store.getProjectForRender(id);
    if (!project) return reply.code(404).send({ error: "Project not found" });
    const q = request.query as {
      label?: string;
      aspect?: "16:9" | "4:3" | "3:4" | "9:16" | "1:1" | "custom";
      width?: string;
      height?: string;
      isPrimary?: string;
      renderJobId?: string;
    };

    let url = "";
    let label = q.label;
    let aspect = q.aspect;
    let width = q.width ? Number(q.width) : undefined;
    let height = q.height ? Number(q.height) : undefined;
    let isPrimary = q.isPrimary !== undefined ? q.isPrimary === "1" || q.isPrimary === "true" : undefined;
    let targetRenderJobId: string | null = q.renderJobId || null;

    if (request.isMultipart()) {
      const file = await request.file();
      if (!file) return reply.code(400).send({ error: "Missing multipart file field" });
      const safeName = sanitizeFilename(file.filename || "cover.png");
      const ext = path.extname(safeName) || ".png";
      const storedName = `cover_${sanitizeFilename(id)}_${Date.now().toString(36)}_${crypto.randomBytes(3).toString("hex")}${ext}`;
      const destPath = path.join(config.assetsDir, storedName);
      await pipeline(file.file, fs.createWriteStream(destPath));
      url = `/media/assets/${storedName}`;
    } else {
      const body = (request.body ?? {}) as {
        url?: string;
        coverUrl?: string;
        assetId?: string;
        label?: string;
        aspect?: "16:9" | "4:3" | "3:4" | "9:16" | "1:1" | "custom";
        width?: number;
        height?: number;
        isPrimary?: boolean;
        renderJobId?: string;
      };
      if (body.label !== undefined) label = body.label;
      if (body.aspect !== undefined) aspect = body.aspect;
      if (body.width !== undefined) width = body.width;
      if (body.height !== undefined) height = body.height;
      if (body.isPrimary !== undefined) isPrimary = body.isPrimary;
      if (body.renderJobId) targetRenderJobId = body.renderJobId;
      if (body.assetId) {
        const asset = project.assets[body.assetId];
        if (!asset) return reply.code(404).send({ error: `Asset "${body.assetId}" not found` });
        url = asset.url;
      } else if (typeof (body.url || body.coverUrl) === "string" && (body.url || body.coverUrl)!.trim()) {
        url = (body.url || body.coverUrl)!.trim();
      } else {
        return reply.code(400).send({ error: "Provide cover file, url/coverUrl, or assetId" });
      }
    }

    const res = store.addProjectCover(id, {
      url,
      label,
      aspect,
      width: Number.isFinite(width) ? width : undefined,
      height: Number.isFinite(height) ? height : undefined,
      isPrimary,
    });
    hub.broadcastProject(res.project);
    if (targetRenderJobId && res.cover.isPrimary) {
      const uj = store.updateRenderJobMeta(targetRenderJobId, { coverUrl: res.cover.url });
      if (uj) hub.broadcastRenderJob(uj);
    }
    return {
      ok: true,
      cover: res.cover,
      coverUrl: res.project.coverUrl ?? null,
      covers: res.project.covers ?? [],
      project: res.project,
    };
  });

  app.patch("/api/v1/projects/:id/covers/:coverId", async (request, reply) => {
    const { id, coverId } = request.params as { id: string; coverId: string };
    const body = (request.body ?? {}) as {
      label?: string;
      aspect?: "16:9" | "4:3" | "3:4" | "9:16" | "1:1" | "custom";
      isPrimary?: boolean;
    };
    try {
      const res = store.updateProjectCover(id, coverId, body);
      if (!res) return reply.code(404).send({ error: "Cover not found" });
      hub.broadcastProject(res.project);
      return {
        ok: true,
        cover: res.cover,
        coverUrl: res.project.coverUrl ?? null,
        covers: res.project.covers ?? [],
        project: res.project,
      };
    } catch (err) {
      return reply.code(404).send({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.delete("/api/v1/projects/:id/covers/:coverId", async (request, reply) => {
    const { id, coverId } = request.params as { id: string; coverId: string };
    try {
      const res = store.deleteProjectCover(id, coverId);
      if (!res) return reply.code(404).send({ error: "Cover not found" });
      hub.broadcastProject(res.project);
      return {
        ok: true,
        deletedId: coverId,
        coverUrl: res.project.coverUrl ?? null,
        covers: res.project.covers ?? [],
        project: res.project,
      };
    } catch (err) {
      return reply.code(404).send({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.patch("/api/v1/projects/:id/publish", async (request, reply) => {
    const { id } = request.params as { id: string };
    const body = (request.body ?? {}) as { publishTitle?: string; publishBody?: string };
    try {
      const updated = store.setProjectPublishCopy(id, {
        ...(body.publishTitle !== undefined ? { publishTitle: String(body.publishTitle) } : {}),
        ...(body.publishBody !== undefined ? { publishBody: String(body.publishBody) } : {}),
      });
      hub.broadcastProject(updated);
      return {
        ok: true,
        publishTitle: updated.publishTitle ?? "",
        publishBody: updated.publishBody ?? "",
        project: updated,
      };
    } catch (err) {
      return reply.code(404).send({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post("/api/v1/projects/:id/assets/:assetId/promote", async (request, reply) => {
    const { id, assetId } = request.params as { id: string; assetId: string };
    try {
      const res = store.promoteProjectAssetToCollection(id, assetId);
      hub.broadcastProject(res.project);
      return {
        ok: true,
        asset: res.asset,
        project: res.project,
        collection: res.collection,
        sharedAssets: res.collection.sharedAssets,
      };
    } catch (err) {
      return reply.code(400).send({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  // ── Projects REST API ───────────────────────────────────────────────────
  app.get("/api/v1/projects", async (request) => {
    const q = request.query as { collectionId?: string };
    const filterCol = q.collectionId !== undefined ? q.collectionId : undefined;
    return {
      projects: store.listProjects(filterCol),
      collections: store.listCollections(),
    };
  });

  app.post("/api/v1/projects", async (request, reply) => {
    const body = (request.body ?? {}) as {
      name?: string;
      template?: "blank" | "demo";
      workflowId?: string;
      brief?: string;
      width?: number;
      height?: number;
      fps?: number;
      durationInFrames?: number;
      collectionId?: string | null;
      episodeNumber?: number | null;
    };
    const actor = ActorSchema.catch("human").parse(request.headers["x-studio-actor"]);
    const parsedWf = body.workflowId ? WorkflowIdSchema.catch("freeform").parse(body.workflowId) : undefined;
    const project = store.createProject(
      {
        name: body.name?.trim() || "未命名视频工程",
        template: body.template,
        workflowId: parsedWf,
        brief: body.brief,
        width: body.width,
        height: body.height,
        fps: body.fps,
        durationInFrames: body.durationInFrames,
        collectionId: body.collectionId ?? null,
        episodeNumber: body.episodeNumber ?? null,
      },
      actor,
    );
    hub.broadcastProject(project);
    const collection = project.collectionId ? store.getCollection(project.collectionId) : null;
    return reply.code(201).send({ project, collection, sharedAssets: collection?.sharedAssets ?? {} });
  });

  app.get("/api/v1/projects/:id", async (request, reply) => {
    const { id } = request.params as { id: string };
    const project = store.getProject(id);
    if (!project) return reply.code(404).send({ error: "Project not found" });
    const collection = project.collectionId ? store.getCollection(project.collectionId) : null;
    return {
      project,
      collection,
      sharedAssets: collection?.sharedAssets ?? {},
      history: store.listHistory(id, 40),
      renderJobs: store.listRenderJobs(id, 15),
      comments: store.listReviewComments(id),
      handoffTasks: store.listHandoffTasks(id),
    };
  });

  // ── Video Templates Library API (Chinese Curated + 450+ GitHub Official Registry + Custom) ──
  app.get("/api/v1/templates", async (request) => {
    const q = request.query as {
      source?: TemplateSource | "all";
      category?: TemplateCategory | "all";
      query?: string;
    };
    const templates = store.listVideoTemplates({
      source: q.source || "all",
      category: q.category || "all",
      query: q.query,
      includeCode: false,
    });
    return { templates };
  });

  app.post("/api/v1/templates/sync-official", async () => {
    return syncOfficialHyperframesRegistry(store);
  });

  app.get("/api/v1/templates/:slug", async (request, reply) => {
    const { slug } = request.params as { slug: string };
    try {
      const template = await ensureTemplateCached(store, slug);
      return { template };
    } catch (err) {
      return reply.code(404).send({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.delete("/api/v1/templates/:slug", async (request, reply) => {
    const { slug } = request.params as { slug: string };
    const deleted = store.deleteCustomVideoTemplate(slug);
    if (!deleted) return reply.code(404).send({ error: "仅可删除你自定义保存的模板" });
    return { ok: true };
  });

  app.post("/api/v1/projects/:id/templates/apply", async (request, reply) => {
    const { id } = request.params as { id: string };
    const project = store.getProject(id);
    if (!project) return reply.code(404).send({ error: "工程不存在" });
    const body = (request.body ?? {}) as { slug?: string; resizeCanvas?: boolean };
    if (!body.slug?.trim()) return reply.code(400).send({ error: "缺少模板 slug" });
    try {
      const tpl = await ensureTemplateCached(store, body.slug.trim());
      const ops: Array<import("@studio/schema").TimelineOperation> = [];
      if (body.resizeCanvas !== false) {
        const fps = project.meta.fps || 30;
        ops.push({
          type: "project.updateMeta",
          meta: {
            width: tpl.width,
            height: tpl.height,
            durationInFrames: Math.max(30, Math.round(tpl.durationSec * fps)),
          },
        });
      }
      ops.push({
        type: "composition.set",
        compositionId: "main",
        html: tpl.html,
        css: tpl.css,
        script: tpl.script,
        variables: tpl.variables,
        themePreset: tpl.themePreset,
        captionStyle: tpl.captionStyle,
        lastLint: lintHyperframesComposition({
          html: tpl.html,
          css: tpl.css,
          script: tpl.script,
        }),
      });
      const applied = store.applyOperation(id, { type: "batch", operations: ops }, "human", "template_apply");
      hub.broadcastProject(applied.project, applied.entry);
      return { template: tpl, project: applied.project, entry: applied.entry };
    } catch (err) {
      return reply.code(400).send({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post("/api/v1/projects/:id/templates/save", async (request, reply) => {
    const { id } = request.params as { id: string };
    const project = store.getProject(id);
    if (!project) return reply.code(404).send({ error: "工程不存在" });
    const body = (request.body ?? {}) as {
      title?: string;
      category?: TemplateCategory;
      description?: string;
      tags?: string[];
    };
    const comp =
      project.composition ?? createHyperframesStarter(project.workflow?.workflowId ?? "product-promo");
    const w = project.meta.width || 1920;
    const h = project.meta.height || 1080;
    const durationSec = Number(
      (project.meta.durationInFrames / Math.max(1, project.meta.fps || 30)).toFixed(1),
    );
    const saved = store.saveCustomVideoTemplate({
      title: body.title?.trim() || `${project.name} 模板`,
      category: body.category || "custom",
      aspectRatio: w === h ? "1:1" : Math.abs(w / h - 16 / 9) < 0.08 ? "16:9" : Math.abs(w / h - 9 / 16) < 0.08 ? "9:16" : Math.abs(w / h - 3 / 4) < 0.06 ? "3:4" : `${w}:${h}`,
      width: w,
      height: h,
      durationSec,
      tags: body.tags ?? ["我的模板"],
      description: body.description || project.description || "",
      html: comp.html,
      css: comp.css,
      script: comp.script,
      variables: comp.variables ?? [],
      themePreset: comp.themePreset ?? "default",
      captionStyle: comp.captionStyle ?? "glass-pill",
    });
    return reply.code(201).send({ template: saved });
  });

  // ── Shared Copilot <-> External Agent Handoff Board API ─────────────────
  app.get("/api/v1/projects/:id/handoff", async (request, reply) => {
    const { id } = request.params as { id: string };
    if (!store.getProject(id)) return reply.code(404).send({ error: "工程不存在" });
    return { tasks: store.listHandoffTasks(id) };
  });

  app.post("/api/v1/projects/:id/handoff", async (request, reply) => {
    const { id } = request.params as { id: string };
    if (!store.getProject(id)) return reply.code(404).send({ error: "工程不存在" });
    const body = (request.body ?? {}) as {
      title?: string;
      instruction?: string;
      priority?: "high" | "normal" | "low";
      createdBy?: "copilot" | "human" | "client-review";
      timeSec?: number | null;
      xPercent?: number | null;
      yPercent?: number | null;
      templateSlug?: string | null;
      assetIds?: string[];
    };
    if (!body.title?.trim() && !body.instruction?.trim()) {
      return reply.code(400).send({ error: "请填写任务标题或修改要求" });
    }
    if (body.templateSlug?.trim()) {
      try {
        await ensureTemplateCached(store, body.templateSlug.trim());
      } catch {
        // non-fatal if offline
      }
    }
    const task = store.createHandoffTask({
      projectId: id,
      title: body.title?.trim() || body.instruction!.trim().slice(0, 32),
      instruction: body.instruction?.trim() || body.title!.trim(),
      priority: body.priority || "normal",
      createdBy: body.createdBy || "human",
      timeSec: typeof body.timeSec === "number" ? body.timeSec : null,
      xPercent: typeof body.xPercent === "number" ? body.xPercent : null,
      yPercent: typeof body.yPercent === "number" ? body.yPercent : null,
      templateSlug: body.templateSlug?.trim() || null,
      assetIds: Array.isArray(body.assetIds) ? body.assetIds : [],
    });
    const tasks = store.listHandoffTasks(id);
    hub.broadcastHandoff(id, tasks);
    return reply.code(201).send({ task, tasks });
  });

  app.patch("/api/v1/projects/:id/handoff/:taskId", async (request, reply) => {
    const { id, taskId } = request.params as { id: string; taskId: string };
    const body = (request.body ?? {}) as {
      status?: "open" | "in_progress" | "done";
      resolutionNote?: string | null;
      priority?: "high" | "normal" | "low";
    };
    const updated = store.updateHandoffTask(id, taskId, body);
    if (!updated) return reply.code(404).send({ error: "任务不存在" });
    const tasks = store.listHandoffTasks(id);
    hub.broadcastHandoff(id, tasks);
    return { task: updated, tasks };
  });

  app.delete("/api/v1/projects/:id/handoff/:taskId", async (request, reply) => {
    const { id, taskId } = request.params as { id: string; taskId: string };
    const deleted = store.deleteHandoffTask(id, taskId);
    if (!deleted) return reply.code(404).send({ error: "任务不存在" });
    const tasks = store.listHandoffTasks(id);
    hub.broadcastHandoff(id, tasks);
    return { ok: true, tasks };
  });

  // ── HyperFrames Live Preview, Composition Guardrail Lint & Audio Routes ─
  app.get("/api/v1/projects/:id/preview.html", async (request, reply) => {
    const { id } = request.params as { id: string };
    const project = store.getProjectForRender(id);
    if (!project) return reply.code(404).send("Project not found");
    const q = request.query as { render?: string; assetBase?: string };
    const html = buildHyperframesDocument(project, {
      assetBaseUrl: typeof q.assetBase === "string" ? q.assetBase : "",
      renderMode: q.render === "1",
    });
    return reply
      .header("Cache-Control", "no-store")
      .type("text/html; charset=utf-8")
      .send(html);
  });

  app.post("/api/v1/projects/:id/composition", async (request, reply) => {
    const { id } = request.params as { id: string };
    const project = store.getProjectForRender(id);
    if (!project) return reply.code(404).send({ error: "工程不存在" });
    const body = (request.body ?? {}) as {
      html?: string;
      css?: string;
      script?: string;
      variables?: unknown[];
      themePreset?: string;
      captionStyle?: string;
      runRuntimeAudit?: boolean;
      slim?: boolean;
      actor?: string;
    };
    const actor = ActorSchema.catch("human").parse(
      body.actor ?? request.headers["x-studio-actor"],
    );
    const current =
      project.composition ?? createHyperframesStarter(project.workflow?.workflowId ?? "product-promo");
    const nextHtml = typeof body.html === "string" ? body.html : current.html;
    const nextCss = typeof body.css === "string" ? body.css : current.css;
    const nextScript = typeof body.script === "string" ? body.script : current.script;
    const nextVariables = Array.isArray(body.variables)
      ? body.variables.map((v) => CompositionVariableSchema.parse(v))
      : undefined;
    const nextThemePreset =
      typeof body.themePreset === "string"
        ? ThemeSkinPresetSchema.catch("default").parse(body.themePreset)
        : undefined;
    const nextCaptionStyle =
      typeof body.captionStyle === "string"
        ? CaptionStylePresetSchema.catch("glass-pill").parse(body.captionStyle)
        : undefined;

    const lint = lintHyperframesComposition(
      {
        html: nextHtml,
        css: nextCss,
        script: nextScript,
        variables: nextVariables ?? current.variables,
      },
      project,
    );
    const applied = store.applyOperation(
      id,
      {
        type: "composition.set",
        html: nextHtml,
        css: nextCss,
        script: nextScript,
        ...(nextVariables !== undefined ? { variables: nextVariables } : {}),
        ...(nextThemePreset !== undefined ? { themePreset: nextThemePreset } : {}),
        ...(nextCaptionStyle !== undefined ? { captionStyle: nextCaptionStyle } : {}),
        lastLint: lint,
      },
      actor,
      "composition_set",
    );
    hub.broadcastProject(applied.project, applied.entry);

    let runtimeAudit: Awaited<ReturnType<typeof runHyperframesRuntimeAudit>> | null = null;
    if (body.runRuntimeAudit && lint.ok) {
      const localUrl = `http://127.0.0.1:${config.port}/api/v1/projects/${id}/preview.html?render=1${config.apiToken ? `&token=${encodeURIComponent(config.apiToken)}` : ""}`;
      const shotName = `audit_${sanitizeFilename(id)}_${Date.now().toString(36)}.png`;
      runtimeAudit = await runHyperframesRuntimeAudit(localUrl, applied.project, {
        screenshotDestPath: path.join(config.qaDir, shotName),
        screenshotPublicUrl: `/media/qa/${shotName}`,
      });
      if (!runtimeAudit.ok) {
        lint.ok = false;
        lint.errors.push(...runtimeAudit.runtimeErrors.map((e) => `运行时异常: ${e}`));
      }
    }

    if (body.slim) {
      return {
        ok: lint.ok && (!runtimeAudit || runtimeAudit.ok),
        version: applied.project.version,
        durationInFrames: applied.project.meta.durationInFrames,
        previewUrl: `${config.publicBaseUrl}/api/v1/projects/${id}/preview.html`,
        lint,
        runtimeAudit,
      };
    }
    return { project: applied.project, lint, runtimeAudit };
  });

  app.post("/api/v1/projects/:id/composition/audit", async (request, reply) => {
    const { id } = request.params as { id: string };
    const project = store.getProjectForRender(id);
    if (!project) return reply.code(404).send({ error: "工程不存在" });
    const comp =
      project.composition ?? createHyperframesStarter(project.workflow?.workflowId ?? "product-promo");
    const lint = lintHyperframesComposition(comp, project);
    const localUrl = `http://127.0.0.1:${config.port}/api/v1/projects/${id}/preview.html?render=1${config.apiToken ? `&token=${encodeURIComponent(config.apiToken)}` : ""}`;
    const shotName = `audit_${sanitizeFilename(id)}_${Date.now().toString(36)}.png`;
    const runtimeAudit = await runHyperframesRuntimeAudit(localUrl, project, {
      screenshotDestPath: path.join(config.qaDir, shotName),
      screenshotPublicUrl: `/media/qa/${shotName}`,
    });
    const mergedLint = {
      ...lint,
      ok: lint.ok && runtimeAudit.ok,
      errors: [
        ...lint.errors,
        ...runtimeAudit.runtimeErrors.map((e) => `无头浏览器运行报错: ${e}`),
      ],
      checkedAt: new Date().toISOString(),
    };
    const applied = store.applyOperation(
      id,
      {
        type: "composition.set",
        html: comp.html,
        css: comp.css,
        script: comp.script,
        lastLint: mergedLint,
      },
      "system",
      "composition_audit",
    );
    hub.broadcastProject(applied.project, applied.entry);
    return { project: applied.project, lint: mergedLint, runtimeAudit };
  });

  app.post("/api/v1/projects/:id/audio", async (request, reply) => {
    const { id } = request.params as { id: string };
    const project = store.getProject(id);
    if (!project) return reply.code(404).send({ error: "工程不存在" });
    const actor = ActorSchema.catch("human").parse(request.headers["x-studio-actor"]);
    try {
      const track = AudioTrackItemSchema.parse(request.body);
      const applied = store.applyOperation(id, { type: "audio.upsert", track }, actor, "audio_upsert");
      hub.broadcastProject(applied.project, applied.entry);
      return {
        ok: true,
        version: applied.project.version,
        trackCount: applied.project.audioTracks.length,
        upsertedIds: [track.id],
        removedIds: [],
        summary: applied.entry.summary,
        project: applied.project,
        track,
      };
    } catch (err) {
      return reply.code(400).send({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post("/api/v1/projects/:id/audio/batch", async (request, reply) => {
    const { id } = request.params as { id: string };
    const project = store.getProject(id);
    if (!project) return reply.code(404).send({ error: "工程不存在" });
    const body = (request.body ?? {}) as {
      tracks?: unknown[];
      replaceMode?: "merge" | "replace";
      actor?: string;
    };
    if (!Array.isArray(body.tracks)) {
      return reply.code(400).send({ error: "tracks 必须是数组" });
    }
    const actor = ActorSchema.catch("human").parse(
      body.actor ?? request.headers["x-studio-actor"],
    );
    const replaceMode: "merge" | "replace" =
      body.replaceMode === "replace" ? "replace" : "merge";
    try {
      const beforeIds = new Set(project.audioTracks.map((t) => t.id));
      const parsedTracks = body.tracks.map((raw, idx) => {
        const obj = (raw ?? {}) as Record<string, unknown>;
        const trackId =
          typeof obj.id === "string" && obj.id.trim()
            ? obj.id.trim()
            : `aud_${Date.now().toString(36)}_${idx}_${crypto.randomBytes(2).toString("hex")}`;
        return AudioTrackItemSchema.parse({ ...obj, id: trackId });
      });
      const upsertedIds = parsedTracks.map((t) => t.id);
      const applied = store.applyOperation(
        id,
        { type: "audio.batch", tracks: parsedTracks, replaceMode },
        actor,
        "audio_upsert_batch",
      );
      hub.broadcastProject(applied.project, applied.entry);
      const afterIds = new Set(applied.project.audioTracks.map((t) => t.id));
      const removedIds = Array.from(beforeIds).filter((oldId) => !afterIds.has(oldId));
      return {
        ok: true,
        version: applied.project.version,
        trackCount: applied.project.audioTracks.length,
        replaceMode,
        upsertedIds,
        removedIds,
        summary: applied.entry.summary,
      };
    } catch (err) {
      return reply.code(400).send({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.delete("/api/v1/projects/:id/audio/:audioTrackId", async (request, reply) => {
    const { id, audioTrackId } = request.params as { id: string; audioTrackId: string };
    const actor = ActorSchema.catch("human").parse(request.headers["x-studio-actor"]);
    try {
      const applied = store.applyOperation(
        id,
        { type: "audio.delete", audioTrackId },
        actor,
        "audio_delete",
      );
      hub.broadcastProject(applied.project, applied.entry);
      return { project: applied.project };
    } catch (err) {
      return reply.code(400).send({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post("/api/v1/projects/:id/tools/extract-beats", async (request, reply) => {
    const { id } = request.params as { id: string };
    const project = store.getProjectForRender(id);
    if (!project) return reply.code(404).send({ error: "工程不存在" });
    const body = (request.body ?? {}) as {
      assetId?: string;
      minIntervalSec?: number;
      maxBeats?: number;
    };
    const asset = body.assetId ? project.assets[body.assetId] : undefined;
    if (!asset || !asset.localPath || !fs.existsSync(asset.localPath)) {
      return reply.code(400).send({ error: "未找到指定的音频素材，请先上传 BGM 或音频文件" });
    }
    const actor = ActorSchema.catch("human").parse(request.headers["x-studio-actor"]);
    try {
      const result = await extractAudioBeats(asset.localPath, {
        minIntervalSec: body.minIntervalSec,
        maxBeats: body.maxBeats,
      });
      const applied = store.applyOperation(
        id,
        { type: "beats.set", beats: result.beats },
        actor,
        "audio_extract_beats",
      );
      hub.broadcastProject(applied.project, applied.entry);
      return { ...result, project: applied.project };
    } catch (err) {
      return reply.code(400).send({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  // ── Smart Silence Removal (kajisho5/ffmpeg-skill inspired) ─────────────
  app.post("/api/v1/projects/:id/tools/trim-silences", async (request, reply) => {
    const { id } = request.params as { id: string };
    const project = store.getProjectForRender(id);
    if (!project) return reply.code(404).send({ error: "工程不存在" });
    const body = (request.body ?? {}) as {
      assetId?: string;
      noiseDb?: number;
      minSilenceSec?: number;
      marginSec?: number;
    };
    const asset = body.assetId ? project.assets[body.assetId] : undefined;
    if (!asset || !asset.localPath || !fs.existsSync(asset.localPath)) {
      return reply.code(400).send({ error: "未找到指定的音视频素材，请先上传音频或视频" });
    }
    if (asset.kind !== "audio" && asset.kind !== "video") {
      return reply.code(400).send({ error: "智能去气口仅支持音频或视频素材" });
    }
    const actor = ActorSchema.catch("human").parse(request.headers["x-studio-actor"]);
    try {
      const isVideo = asset.kind === "video";
      const outExt = isVideo ? ".mp4" : ".mp3";
      const outAssetId = `asset_${crypto.randomBytes(4).toString("hex")}`;
      const projectAssetsDir = path.join(config.assetsDir, id);
      fs.mkdirSync(projectAssetsDir, { recursive: true });
      const filename = `${outAssetId}_trimmed${outExt}`;
      const outPath = path.join(projectAssetsDir, filename);

      const res = await trimAssetSilences({
        inputPath: asset.localPath,
        outputPath: outPath,
        isVideo,
        noiseDb: body.noiseDb,
        minSilenceSec: body.minSilenceSec,
        marginSec: body.marginSec,
      });

      if (!res.trimmed) {
        return { ...res, newAsset: null, project };
      }

      const stat = fs.statSync(outPath);
      const baseName = asset.name.replace(/\.[^.]+$/, "");
      const newAsset: MediaAsset = {
        id: outAssetId,
        name: `已去气口 · ${baseName}${outExt}`,
        kind: isVideo ? "video" : "audio",
        url: `/media/assets/${id}/${filename}`,
        localPath: outPath,
        mimeType: isVideo ? "video/mp4" : "audio/mpeg",
        sizeBytes: stat.size,
        durationSec: res.newDurationSec,
        createdAt: new Date().toISOString(),
      };

      const applied = store.applyOperation(
        id,
        { type: "asset.upsert", asset: newAsset },
        actor,
        "audio_trim_silences",
      );
      hub.broadcastProject(applied.project, applied.entry);
      return { ...res, newAsset, project: applied.project };
    } catch (err) {
      return reply.code(400).send({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  // ── Hypit-Style Reference Video Reverse Analyzer ───────────────────────
  app.post("/api/v1/projects/:id/tools/analyze-reference", async (request, reply) => {
    const { id } = request.params as { id: string };
    const project = store.getProjectForRender(id);
    if (!project) return reply.code(404).send({ error: "工程不存在" });
    const body = (request.body ?? {}) as { assetId?: string };
    const asset = body.assetId ? project.assets[body.assetId] : undefined;
    if (!asset || !asset.localPath || !fs.existsSync(asset.localPath)) {
      return reply.code(400).send({ error: "未找到指定的参考视频素材，请先上传 MP4 视频" });
    }
    try {
      const analysis = await analyzeReferenceVideo(asset.localPath, id);
      let updatedProject = project;
      if (analysis.beats.length > 0) {
        const applied = store.applyOperation(
          id,
          { type: "beats.set", beats: analysis.beats },
          "human",
          "reference_analyze_video",
        );
        hub.broadcastProject(applied.project, applied.entry);
        updatedProject = applied.project;
      }
      return {
        ...analysis,
        contactSheetPath: undefined,
        project: updatedProject,
      };
    } catch (err) {
      return reply.code(400).send({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  // ── One-Click Historical Version Restore ───────────────────────────────
  app.post("/api/v1/projects/:id/history/:version/restore", async (request, reply) => {
    const { id, version } = request.params as { id: string; version: string };
    const targetVer = Number(version);
    if (!Number.isInteger(targetVer) || targetVer < 1) {
      return reply.code(400).send({ error: "无效的版本号" });
    }
    const restored = store.restoreHistoryVersion(id, targetVer);
    if (!restored) return reply.code(404).send({ error: `未找到历史版本 v${targetVer}` });
    hub.broadcastProject(restored.project, restored.entry);
    return {
      project: restored.project,
      entry: restored.entry,
      history: store.listHistory(id, 40),
    };
  });

  // ── Client Read-Only Share Links & Review Comments (Owner Auth) ────────
  app.get("/api/v1/projects/:id/shares", async (request, reply) => {
    const { id } = request.params as { id: string };
    if (!store.getProject(id)) return reply.code(404).send({ error: "工程不存在" });
    return { shares: store.listShareLinks(id) };
  });

  app.post("/api/v1/projects/:id/shares", async (request, reply) => {
    const { id } = request.params as { id: string };
    const project = store.getProject(id);
    if (!project) return reply.code(404).send({ error: "工程不存在" });
    const body = (request.body ?? {}) as { title?: string; allowComments?: boolean };
    const share = store.createShareLink(id, {
      title: body.title || project.name,
      allowComments: body.allowComments !== false,
    });
    return reply.code(201).send({ share });
  });

  app.delete("/api/v1/projects/:id/shares/:token", async (request, reply) => {
    const { id, token } = request.params as { id: string; token: string };
    const ok = store.revokeShareLink(id, token);
    if (!ok) return reply.code(404).send({ error: "分享链接不存在" });
    return { ok: true };
  });

  app.get("/api/v1/projects/:id/comments", async (request, reply) => {
    const { id } = request.params as { id: string };
    if (!store.getProject(id)) return reply.code(404).send({ error: "工程不存在" });
    return { comments: store.listReviewComments(id) };
  });

  app.post("/api/v1/projects/:id/comments", async (request, reply) => {
    const { id } = request.params as { id: string };
    if (!store.getProject(id)) return reply.code(404).send({ error: "工程不存在" });
    const body = (request.body ?? {}) as {
      authorName?: string;
      timeSec?: number;
      xPercent?: number;
      yPercent?: number;
      content?: string;
    };
    if (!body.content?.trim()) return reply.code(400).send({ error: "评论内容不能为空" });
    const comment = store.addReviewComment({
      projectId: id,
      authorName: body.authorName || "导演本人",
      timeSec: Number(body.timeSec ?? 0),
      xPercent: typeof body.xPercent === "number" ? body.xPercent : null,
      yPercent: typeof body.yPercent === "number" ? body.yPercent : null,
      content: body.content,
    });
    hub.broadcastComment(id, comment);
    return reply.code(201).send({ comment });
  });

  app.patch("/api/v1/projects/:id/comments/:commentId", async (request, reply) => {
    const { id, commentId } = request.params as { id: string; commentId: string };
    const body = (request.body ?? {}) as { resolved?: boolean };
    const ok = store.setReviewCommentResolved(id, commentId, Boolean(body.resolved));
    if (!ok) return reply.code(404).send({ error: "评论不存在" });
    return { ok: true, comments: store.listReviewComments(id) };
  });

  app.delete("/api/v1/projects/:id/comments/:commentId", async (request, reply) => {
    const { id, commentId } = request.params as { id: string; commentId: string };
    const ok = store.deleteReviewComment(id, commentId);
    if (!ok) return reply.code(404).send({ error: "评论不存在" });
    return { ok: true, comments: store.listReviewComments(id) };
  });

  // ── Public Read-Only Client Share Endpoints (Completely Isolated from API_TOKEN) ──
  app.get("/api/public/share/:token", async (request, reply) => {
    const { token } = request.params as { token: string };
    const share = store.getActiveShareLink(token);
    if (!share) return reply.code(404).send({ error: "审片链接不存在或已被导演撤销" });
    const project = store.getProjectForRender(share.projectId);
    if (!project) return reply.code(404).send({ error: "关联工程不存在" });
    const completedRenders = store
      .listRenderJobs(project.id, 10)
      .filter((j) => j.status === "completed" && j.kind === "mp4" && j.outputUrl)
      .map((j) => ({ id: j.id, outputUrl: j.outputUrl, updatedAt: j.updatedAt }));
    const audioPreviewTracks = (project.audioTracks ?? [])
      .filter((t) => !t.muted && project.assets[t.assetId])
      .map((t) => ({
        id: t.id,
        url: project.assets[t.assetId].url,
        startSec: t.startSec,
        trimStartSec: t.trimStartSec ?? 0,
        durationSec: t.durationSec ?? project.assets[t.assetId].durationSec,
        volume: t.volume,
      }));
    return {
      share: {
        token: share.token,
        title: share.title || project.name,
        allowComments: share.allowComments,
        createdAt: share.createdAt,
      },
      project: {
        id: project.id,
        name: project.name,
        version: project.version,
        meta: {
          width: project.meta.width,
          height: project.meta.height,
          fps: project.meta.fps,
          durationInFrames: project.meta.durationInFrames,
        },
        beats: project.beats ?? [],
        audioPreviewTracks,
      },
      completedRenders,
      comments: share.allowComments ? store.listReviewComments(project.id) : [],
    };
  });

  app.get("/api/public/share/:token/preview.html", async (request, reply) => {
    const { token } = request.params as { token: string };
    const share = store.getActiveShareLink(token);
    if (!share) return reply.code(404).send("审片链接不存在或已撤销");
    const project = store.getProjectForRender(share.projectId);
    if (!project) return reply.code(404).send("工程不存在");
    const html = buildHyperframesDocument(project, { assetBaseUrl: "", renderMode: false });
    return reply
      .header("Cache-Control", "no-store")
      .type("text/html; charset=utf-8")
      .send(html);
  });

  app.post("/api/public/share/:token/comments", async (request, reply) => {
    const { token } = request.params as { token: string };
    const share = store.getActiveShareLink(token);
    if (!share) return reply.code(404).send({ error: "审片链接不存在或已撤销" });
    if (!share.allowComments) return reply.code(403).send({ error: "该分享链接未开启评论" });
    const body = (request.body ?? {}) as {
      authorName?: string;
      timeSec?: number;
      xPercent?: number;
      yPercent?: number;
      content?: string;
    };
    if (!body.content?.trim()) return reply.code(400).send({ error: "请填写修改意见内容" });
    const comment = store.addReviewComment({
      projectId: share.projectId,
      shareToken: share.token,
      authorName: body.authorName || "客户审片",
      timeSec: Number(body.timeSec ?? 0),
      xPercent: typeof body.xPercent === "number" ? body.xPercent : null,
      yPercent: typeof body.yPercent === "number" ? body.yPercent : null,
      content: body.content,
    });
    hub.broadcastComment(share.projectId, comment);
    return reply.code(201).send({ comment });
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

  // ── Asset Uploads (Standard Multipart + Resumable CF-safe Chunked + URL Import) ─
  app.post("/api/v1/projects/:id/assets", async (request, reply) => {
    const { id } = request.params as { id: string };
    if (!store.getProject(id)) return reply.code(404).send({ error: "Project not found" });
    const expectedBytes = Number(request.headers["content-length"] || 0);
    let receivedBytes = 0;
    let fileNameForLog = "(unknown)";
    let destPath: string | null = null;

    const onAborted = () => {
      app.log.warn(
        {
          projectId: id,
          filename: fileNameForLog,
          receivedBytes,
          expectedBytes,
          clientIp: request.ip,
        },
        "Multipart asset upload aborted by client/tunnel",
      );
    };
    request.raw.once("aborted", onAborted);

    try {
      const file = await request.file();
      if (!file) return reply.code(400).send({ error: "Missing multipart file field" });
      fileNameForLog = file.filename;

      const assetId = `asset_${Date.now().toString(36)}_${crypto.randomBytes(3).toString("hex")}`;
      const safeName = sanitizeFilename(file.filename);
      const storedName = `${assetId}_${safeName}`;
      destPath = path.join(config.assetsDir, storedName);

      const byteCounter = new Transform({
        transform(chunk, _enc, cb) {
          receivedBytes += chunk.length;
          cb(null, chunk);
        },
      });
      await pipeline(file.file, byteCounter, fs.createWriteStream(destPath));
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
      app.log.info(
        { projectId: id, assetId, filename: file.filename, sizeBytes: stat.size, clientIp: request.ip },
        "Multipart asset upload completed",
      );
      return reply.code(201).send({ asset, project: applied.project });
    } catch (err) {
      app.log.warn(
        {
          projectId: id,
          filename: fileNameForLog,
          receivedBytes,
          expectedBytes,
          clientIp: request.ip,
          error: err instanceof Error ? err.message : String(err),
        },
        "Multipart asset upload failed",
      );
      if (destPath && fs.existsSync(destPath)) {
        try {
          fs.rmSync(destPath, { force: true });
        } catch {}
      }
      throw err;
    } finally {
      request.raw.off("aborted", onAborted);
    }
  });

  app.get("/api/v1/projects/:id/assets/chunk/status", async (request, reply) => {
    const { id } = request.params as { id: string };
    if (!store.getProject(id)) return reply.code(404).send({ error: "Project not found" });
    const q = request.query as { uploadId?: string };
    const uploadId = sanitizeFilename(q.uploadId || "");
    if (!uploadId) return reply.code(400).send({ error: "uploadId required" });

    const dir = path.join(config.chunksDir, uploadId);
    if (!fs.existsSync(dir)) {
      return { uploadId, uploadedIndices: [], chunkSizes: {}, uploadedBytes: 0 };
    }

    const uploadedIndices: number[] = [];
    const chunkSizes: Record<number, number> = {};
    let uploadedBytes = 0;
    for (const entry of fs.readdirSync(dir)) {
      const m = entry.match(/^(\d+)\.part$/);
      if (!m) continue;
      const idx = Number(m[1]);
      const full = path.join(dir, entry);
      try {
        const st = fs.statSync(full);
        if (st.isFile() && st.size > 0) {
          uploadedIndices.push(idx);
          chunkSizes[idx] = st.size;
          uploadedBytes += st.size;
        }
      } catch {}
    }
    uploadedIndices.sort((a, b) => a - b);
    return { uploadId, uploadedIndices, chunkSizes, uploadedBytes };
  });

  app.post("/api/v1/projects/:id/assets/chunk", async (request, reply) => {
    const { id } = request.params as { id: string };
    if (!store.getProject(id)) return reply.code(404).send({ error: "Project not found" });
    const q = request.query as {
      uploadId?: string;
      index?: string;
      totalChunks?: string;
      totalSize?: string;
      filename?: string;
    };
    const uploadId = sanitizeFilename(q.uploadId || "");
    const index = Number(q.index);
    const expectedBytes = Number(request.headers["content-length"] || 0);
    if (!uploadId || !Number.isInteger(index) || index < 0) {
      return reply.code(400).send({ error: "uploadId and non-negative integer index required" });
    }
    const chunkBuf = Buffer.isBuffer(request.body)
      ? request.body
      : Buffer.from(typeof request.body === "string" ? request.body : "");
    if (expectedBytes > 0 && chunkBuf.length !== expectedBytes) {
      app.log.warn(
        {
          projectId: id,
          uploadId,
          index,
          receivedBytes: chunkBuf.length,
          expectedBytes,
          clientIp: request.ip,
        },
        "Chunk upload truncated/incomplete",
      );
      return reply.code(400).send({
        error: `分片 ${index} 字节不完整（收到 ${chunkBuf.length} / 期望 ${expectedBytes} 字节）`,
      });
    }

    const dir = path.join(config.chunksDir, uploadId);
    fs.mkdirSync(dir, { recursive: true });
    const partPath = path.join(dir, `${String(index).padStart(6, "0")}.part`);
    const tmpPath = `${partPath}.${crypto.randomBytes(3).toString("hex")}.tmp`;
    fs.writeFileSync(tmpPath, chunkBuf);
    fs.renameSync(tmpPath, partPath);

    try {
      fs.writeFileSync(
        path.join(dir, "meta.json"),
        JSON.stringify({
          projectId: id,
          uploadId,
          filename: q.filename || undefined,
          totalChunks: q.totalChunks ? Number(q.totalChunks) : undefined,
          totalSize: q.totalSize ? Number(q.totalSize) : undefined,
          updatedAt: new Date().toISOString(),
        }),
      );
    } catch {}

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
      totalSize?: number;
      sha256?: string;
    };
    const uploadId = sanitizeFilename(body.uploadId || "");
    const dir = path.join(config.chunksDir, uploadId);
    if (!uploadId || !fs.existsSync(dir)) {
      return reply.code(400).send({ error: "Chunk directory not found" });
    }

    let orderedParts: string[];
    if (typeof body.totalChunks === "number" && Number.isInteger(body.totalChunks) && body.totalChunks > 0) {
      const missingIndices: number[] = [];
      orderedParts = [];
      for (let i = 0; i < body.totalChunks; i++) {
        const partName = `${String(i).padStart(6, "0")}.part`;
        const full = path.join(dir, partName);
        if (!fs.existsSync(full)) {
          missingIndices.push(i);
        } else {
          orderedParts.push(partName);
        }
      }
      if (missingIndices.length > 0) {
        return reply.code(400).send({
          error: `缺少 ${missingIndices.length} 个分片，请补传后再合并`,
          missingIndices,
        });
      }
    } else {
      orderedParts = fs.readdirSync(dir).filter((f) => f.endsWith(".part")).sort();
      if (orderedParts.length === 0) {
        return reply.code(400).send({ error: "No uploaded chunks found" });
      }
    }

    const assetId = `asset_${Date.now().toString(36)}_${crypto.randomBytes(3).toString("hex")}`;
    const safeName = sanitizeFilename(body.filename || "upload.bin");
    const storedName = `${assetId}_${safeName}`;
    const destPath = path.join(config.assetsDir, storedName);

    const hash = crypto.createHash("sha256");
    let assembledBytes = 0;
    const out = fs.createWriteStream(destPath);
    try {
      for (const part of orderedParts) {
        const buf = fs.readFileSync(path.join(dir, part));
        assembledBytes += buf.length;
        hash.update(buf);
        if (!out.write(buf)) {
          await new Promise<void>((r) => out.once("drain", r));
        }
      }
      await new Promise<void>((resolve, reject) => {
        out.end(() => resolve());
        out.on("error", reject);
      });
    } catch (err) {
      try {
        out.destroy();
        if (fs.existsSync(destPath)) fs.rmSync(destPath, { force: true });
      } catch {}
      throw err;
    }

    const actualSha256 = hash.digest("hex");
    if (typeof body.totalSize === "number" && body.totalSize > 0 && assembledBytes !== body.totalSize) {
      try {
        fs.rmSync(destPath, { force: true });
      } catch {}
      app.log.warn(
        { projectId: id, uploadId, assembledBytes, expectedSize: body.totalSize, clientIp: request.ip },
        "Chunked upload size verification failed",
      );
      return reply.code(400).send({
        error: `文件合并大小校验失败（实际 ${assembledBytes} 字节，期望 ${body.totalSize} 字节）`,
      });
    }
    if (
      typeof body.sha256 === "string" &&
      body.sha256.trim() &&
      actualSha256 !== body.sha256.trim().toLowerCase()
    ) {
      try {
        fs.rmSync(destPath, { force: true });
      } catch {}
      app.log.warn(
        { projectId: id, uploadId, actualSha256, expectedSha256: body.sha256, clientIp: request.ip },
        "Chunked upload SHA-256 verification failed",
      );
      return reply.code(400).send({
        error: "文件合并 SHA-256 哈希校验失败，请重新上传",
      });
    }

    fs.rmSync(dir, { recursive: true, force: true });

    const asset: MediaAsset = {
      id: assetId,
      name: body.filename || safeName,
      kind: inferAssetKind(body.mimeType || "application/octet-stream", safeName),
      url: `/media/assets/${storedName}`,
      localPath: destPath,
      mimeType: body.mimeType || "application/octet-stream",
      sizeBytes: assembledBytes,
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
    app.log.info(
      {
        projectId: id,
        assetId,
        filename: asset.name,
        sizeBytes: assembledBytes,
        totalChunks: orderedParts.length,
        clientIp: request.ip,
      },
      "Chunked asset upload completed & verified",
    );
    return reply.code(201).send({ asset, project: applied.project, verifiedBytes: assembledBytes, sha256: actualSha256 });
  });

  app.delete("/api/v1/projects/:id/assets/:assetId", async (request, reply) => {
    const { id, assetId } = request.params as { id: string; assetId: string };
    const actor = ActorSchema.catch("human").parse(request.headers["x-studio-actor"]);
    try {
      const result = deleteProjectAsset(id, assetId, actor);
      app.log.info(
        {
          projectId: id,
          assetId,
          fileRemoved: result.fileRemoved,
          freedBytes: result.freedBytes,
        },
        "Deleted project asset",
      );
      return result;
    } catch (err) {
      const code = (err as { statusCode?: number })?.statusCode || 400;
      return reply.code(code).send({ error: err instanceof Error ? err.message : String(err) });
    }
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

  // ── Provider Settings Center (SQLite + .env fallback) ───────────────────
  app.get("/api/v1/settings", async () => ({
    settings: settings.getSanitizedForClient(),
    edgeVoices: RECOMMENDED_EDGE_VOICES,
  }));

  app.put("/api/v1/settings", async (request) => {
    const body = (request.body ?? {}) as Record<string, unknown>;
    settings.update(body);
    return { settings: settings.getSanitizedForClient() };
  });

  app.post("/api/v1/settings/test", async (request, reply) => {
    const body = (request.body ?? {}) as {
      provider?: SettingsTestProviderId;
      overrides?: Record<string, unknown>;
    };
    if (!body.provider) {
      return reply.code(400).send({ error: "请指定要测试的服务商 provider" });
    }
    const result = await settings.testConnection(body.provider, body.overrides);
    return result;
  });

  // ── Media & AI Production Tools (TTS / ASR / Capture / Stock / AI) ──────
  app.post("/api/v1/projects/:id/tools/tts", async (request, reply) => {
    const { id } = request.params as { id: string };
    const body = (request.body ?? {}) as Record<string, unknown>;
    const actor = ActorSchema.catch("human").parse(request.headers["x-studio-actor"]);
    try {
      const result = await runTtsSynthesize(
        { store, hub, settings },
        {
          projectId: id,
          text: String(body.text ?? ""),
          provider: body.provider as "edge" | "breezeblue" | "fish" | "openai" | undefined,
          voice: typeof body.voice === "string" ? body.voice : undefined,
          rate: typeof body.rate === "string" ? body.rate : undefined,
          pitch: typeof body.pitch === "string" ? body.pitch : undefined,
          instructions: typeof body.instructions === "string" ? body.instructions : undefined,
          model: typeof body.model === "string" ? body.model : undefined,
          referenceId: typeof body.referenceId === "string" ? body.referenceId : undefined,
          guidanceScale: typeof body.guidanceScale === "number" ? body.guidanceScale : undefined,
          name: typeof body.name === "string" ? body.name : undefined,
          updateCaptions: body.updateCaptions !== false,
          addToTimeline: body.addToTimeline !== false,
          startFrame: typeof body.startFrame === "number" ? body.startFrame : 0,
          actor,
        },
      );
      return reply.code(201).send(result);
    } catch (err) {
      return reply.code(400).send({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post("/api/v1/projects/:id/tools/transcribe", async (request, reply) => {
    const { id } = request.params as { id: string };
    const body = (request.body ?? {}) as {
      assetId?: string;
      language?: string;
      updateCaptions?: boolean;
    };
    if (!body.assetId) return reply.code(400).send({ error: "请提供需要转写的音频素材 assetId" });
    const actor = ActorSchema.catch("human").parse(request.headers["x-studio-actor"]);
    try {
      const result = await runTranscribeAsset(
        { store, hub, settings },
        {
          projectId: id,
          assetId: body.assetId,
          language: body.language,
          updateCaptions: body.updateCaptions !== false,
          actor,
        },
      );
      return result;
    } catch (err) {
      return reply.code(400).send({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post("/api/v1/projects/:id/tools/capture-webpage", async (request, reply) => {
    const { id } = request.params as { id: string };
    const body = (request.body ?? {}) as {
      url?: string;
      viewportWidth?: number;
      viewportHeight?: number;
      deviceScaleFactor?: number;
      fullPage?: boolean;
      waitMs?: number;
      selectors?: string[];
      name?: string;
    };
    if (!body.url) return reply.code(400).send({ error: "请提供要截图的网页地址 url" });
    const actor = ActorSchema.catch("human").parse(request.headers["x-studio-actor"]);
    try {
      const result = await runCaptureWebpage(
        { store, hub },
        {
          projectId: id,
          url: body.url,
          viewportWidth: body.viewportWidth,
          viewportHeight: body.viewportHeight,
          deviceScaleFactor: body.deviceScaleFactor,
          fullPage: body.fullPage,
          waitMs: body.waitMs,
          selectors: body.selectors,
          name: body.name,
          actor,
        },
      );
      return reply.code(201).send(result);
    } catch (err) {
      return reply.code(400).send({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post("/api/v1/tools/stock/search", async (request, reply) => {
    const body = (request.body ?? {}) as {
      query?: string;
      kind?: "image" | "video";
      provider?: "auto" | "pexels" | "pixabay";
      orientation?: "landscape" | "portrait" | "square";
      limit?: number;
    };
    try {
      const result = await searchStockMedia(settings, {
        query: body.query ?? "",
        kind: body.kind,
        provider: body.provider,
        orientation: body.orientation,
        limit: body.limit,
      });
      return result;
    } catch (err) {
      return reply.code(400).send({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post("/api/v1/tools/sfx/search", async (request, reply) => {
    const body = (request.body ?? {}) as {
      query?: string;
      limit?: number;
      maxDurationSec?: number;
    };
    try {
      const result = await searchSfxFreesound(settings, {
        query: body.query ?? "",
        limit: body.limit,
        maxDurationSec: body.maxDurationSec,
      });
      return result;
    } catch (err) {
      return reply.code(400).send({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post("/api/v1/projects/:id/tools/ai-image", async (request, reply) => {
    const { id } = request.params as { id: string };
    const body = (request.body ?? {}) as {
      prompt?: string;
      provider?: "auto" | "openai" | "gemini";
      size?: string;
      aspectRatio?: string;
      model?: string;
      name?: string;
    };
    const actor = ActorSchema.catch("human").parse(request.headers["x-studio-actor"]);
    try {
      const result = await runGenerateAiImage(
        { store, hub, settings },
        {
          projectId: id,
          prompt: body.prompt ?? "",
          provider: body.provider,
          size: body.size,
          aspectRatio: body.aspectRatio,
          model: body.model,
          name: body.name,
          actor,
        },
      );
      return reply.code(201).send(result);
    } catch (err) {
      return reply.code(400).send({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post("/api/v1/projects/:id/tools/ai-video", async (request, reply) => {
    const { id } = request.params as { id: string };
    const body = (request.body ?? {}) as {
      prompt?: string;
      provider?: "auto" | "veo" | "kling" | "seedance";
      aspectRatio?: "16:9" | "9:16" | "1:1";
      durationSec?: number;
      imageUrl?: string;
      model?: string;
    };
    const proto =
      (request.headers["x-forwarded-proto"] as string) || request.protocol || "http";
    const host =
      (request.headers["x-forwarded-host"] as string) || request.headers.host;
    const inferredBase =
      process.env.PUBLIC_BASE_URL || (host ? `${proto}://${host}` : config.publicBaseUrl);
    const actor = ActorSchema.catch("human").parse(request.headers["x-studio-actor"]);
    try {
      const result = await runGenerateAiVideo(
        { store, hub, settings },
        {
          projectId: id,
          prompt: body.prompt ?? "",
          provider: body.provider,
          aspectRatio: body.aspectRatio,
          durationSec: body.durationSec,
          imageUrl: body.imageUrl,
          model: body.model,
          publicBaseUrl: inferredBase,
          actor,
        },
      );
      return reply.code(202).send(result);
    } catch (err) {
      return reply.code(400).send({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.get("/api/v1/projects/:id/ai-media-tasks", async (request) => {
    const { id } = request.params as { id: string };
    return { tasks: store.listAiMediaTasks(id, 30) };
  });

  app.get("/api/v1/ai-media-tasks/:taskId", async (request, reply) => {
    const { taskId } = request.params as { taskId: string };
    const q = request.query as { poll?: string };
    try {
      const task =
        q.poll === "1" || q.poll === "true"
          ? await pollAiMediaTask({ store, hub, settings }, taskId)
          : store.getAiMediaTask(taskId);
      if (!task) return reply.code(404).send({ error: "AI 任务不存在" });
      return { task };
    } catch (err) {
      return reply.code(400).send({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post("/api/v1/webhooks/ai-media/:taskId", async (request, reply) => {
    const { taskId } = request.params as { taskId: string };
    const q = request.query as { secret?: string };
    const payload = (request.body ?? {}) as Record<string, unknown>;
    try {
      const task = await handleAiMediaWebhook({ store, hub }, taskId, q.secret, payload);
      return { ok: true, task };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return reply.code(msg.includes("签名") ? 403 : 400).send({ error: msg });
    }
  });

  // ── Built-in Web AI Director Chat (Streaming NDJSON, Cloudflare-safe) ───
  app.get("/api/v1/projects/:id/director/messages", async (request, reply) => {
    const { id } = request.params as { id: string };
    if (!store.getProject(id)) return reply.code(404).send({ error: "工程不存在" });
    return {
      messages: store.listDirectorMessages(id, 60),
      directorConfigured: Boolean(settings.getEffective().director.apiKey),
      directorModel: settings.getEffective().director.model,
    };
  });

  app.delete("/api/v1/projects/:id/director/messages", async (request, reply) => {
    const { id } = request.params as { id: string };
    if (!store.getProject(id)) return reply.code(404).send({ error: "工程不存在" });
    store.clearDirectorMessages(id);
    return { ok: true };
  });

  app.post("/api/v1/projects/:id/director/chat", async (request, reply) => {
    const { id } = request.params as { id: string };
    if (!store.getProject(id)) return reply.code(404).send({ error: "工程不存在" });
    const body = (request.body ?? {}) as { message?: string };
    const userMessage = String(body.message ?? "").trim();
    if (!userMessage) return reply.code(400).send({ error: "请输入导演指令" });

    const proto =
      (request.headers["x-forwarded-proto"] as string) || request.protocol || "http";
    const host =
      (request.headers["x-forwarded-host"] as string) || request.headers.host;
    const inferredBase =
      process.env.PUBLIC_BASE_URL || (host ? `${proto}://${host}` : config.publicBaseUrl);

    reply.hijack();
    reply.raw.writeHead(200, {
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    });

    const writeEvent = (ev: unknown) => {
      try {
        reply.raw.write(`${JSON.stringify(ev)}\n`);
      } catch {}
    };

    try {
      await runBuiltInDirectorChat(
        { store, hub, renderQueue, settings, importUrlAsset, exportJianyingZip },
        {
          projectId: id,
          userMessage,
          publicBaseUrl: inferredBase,
          emit: writeEvent,
        },
      );
    } catch (err) {
      writeEvent({
        type: "error",
        error: err instanceof Error ? err.message : String(err),
      });
    } finally {
      reply.raw.end();
    }
  });

  // ── Dual-Mode JianYing Pro Draft Export (Web ZIP + Local PC Direct Write) ─
  app.post("/api/v1/projects/:id/export/jianying", async (request, reply) => {
    const { id } = request.params as { id: string };
    const project = store.getProject(id);
    if (!project) return reply.code(404).send({ error: "工程不存在" });
    const body = (request.body ?? {}) as {
      mode?: "zip" | "local-worker";
      draftName?: string;
      draftsDir?: string;
    };

    if (body.mode === "local-worker") {
      const job = renderQueue.enqueue(id, "jianying-draft", {
        ...(body.draftName ? { draftName: body.draftName } : {}),
        ...(body.draftsDir ? { draftsDir: body.draftsDir } : {}),
      });
      return reply.code(202).send({ mode: "local-worker", job });
    }

    try {
      const out = exportJianyingZip(id, body.draftName);
      return reply.code(201).send({ mode: "zip", ...out });
    } catch (err) {
      return reply.code(400).send({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  // ── Async Renders & Visual QA ───────────────────────────────────────────
  app.post("/api/v1/projects/:id/render", async (request, reply) => {
    const { id } = request.params as { id: string };
    if (!store.getProject(id)) return reply.code(404).send({ error: "Project not found" });
    const body = (request.body ?? {}) as {
      kind?: "mp4" | "still" | "contact-sheet" | "jianying-draft";
      frame?: number;
      count?: number;
      frames?: number[];
      timestampsSec?: number[];
      codec?: "h264" | "h265" | "vp9-alpha";
      crf?: number;
      tenBit?: boolean;
      rateControl?: "crf" | "vbr";
      bitrateMbps?: number;
      bitrateKbps?: number;
      videoBitrate?: string | number;
      maxrateMbps?: number;
      draftName?: string;
      draftsDir?: string;
    };
    const kind = body.kind ?? "mp4";
    const job = renderQueue.enqueue(id, kind, {
      ...(body.frame !== undefined ? { frame: body.frame } : {}),
      ...(body.count !== undefined ? { count: body.count } : {}),
      ...(body.frames !== undefined ? { frames: body.frames } : {}),
      ...(body.timestampsSec !== undefined ? { timestampsSec: body.timestampsSec } : {}),
      ...(body.codec !== undefined ? { codec: body.codec } : {}),
      ...(body.crf !== undefined ? { crf: body.crf } : {}),
      ...(body.tenBit !== undefined ? { tenBit: Boolean(body.tenBit) } : {}),
      ...(body.rateControl === "vbr" || body.rateControl === "crf" ? { rateControl: body.rateControl } : {}),
      ...(typeof body.bitrateMbps === "number" && body.bitrateMbps > 0 ? { bitrateMbps: body.bitrateMbps } : {}),
      ...(typeof body.bitrateKbps === "number" && body.bitrateKbps > 0 ? { bitrateKbps: body.bitrateKbps } : {}),
      ...(body.videoBitrate !== undefined && body.videoBitrate !== "" ? { videoBitrate: body.videoBitrate } : {}),
      ...(typeof body.maxrateMbps === "number" && body.maxrateMbps > 0 ? { maxrateMbps: body.maxrateMbps } : {}),
      ...(body.draftName !== undefined ? { draftName: body.draftName } : {}),
      ...(body.draftsDir !== undefined ? { draftsDir: body.draftsDir } : {}),
    });
    return reply.code(202).send({ job });
  });

  app.get("/api/v1/renders", async (request) => {
    const q = request.query as {
      projectId?: string;
      collectionId?: string;
      kind?: string;
      includeIncomplete?: string;
      limit?: string;
    };
    const result = store.listRenderVault({
      projectId: q.projectId || undefined,
      collectionId: q.collectionId || undefined,
      kind: q.kind || "all",
      includeIncomplete: q.includeIncomplete === "1" || q.includeIncomplete === "true",
      limit: q.limit ? Number(q.limit) : 150,
    });
    return result;
  });

  app.get("/api/v1/renders/:jobId", async (request, reply) => {
    const { jobId } = request.params as { jobId: string };
    const job = store.getRenderJob(jobId);
    if (!job) return reply.code(404).send({ error: "Render job not found" });
    return { job };
  });

  app.patch("/api/v1/renders/:jobId", async (request, reply) => {
    const { jobId } = request.params as { jobId: string };
    const body = (request.body ?? {}) as { title?: string; note?: string; coverUrl?: string | null };
    const updated = store.updateRenderJobMeta(jobId, {
      ...(body.title !== undefined ? { title: String(body.title) } : {}),
      ...(body.note !== undefined ? { note: String(body.note) } : {}),
      ...(body.coverUrl !== undefined ? { coverUrl: body.coverUrl === null ? null : String(body.coverUrl) } : {}),
    });
    if (!updated) return reply.code(404).send({ error: "Render job not found" });
    hub.broadcastRenderJob(updated);
    return { job: updated };
  });

  app.delete("/api/v1/renders/:jobId", async (request, reply) => {
    const { jobId } = request.params as { jobId: string };
    const res = store.deleteRenderJob(jobId);
    if (!res) return reply.code(404).send({ error: "Render job not found" });
    return { ok: true, id: jobId, freedBytes: res.freedBytes };
  });

  // ── Render Chunked Upload & Manual/Agent Upload APIs ────────────────────
  const getRenderChunkDir = (jobId: string) =>
    path.join(config.chunksDir, `render_${sanitizeFilename(jobId)}`);

  const handleRenderChunkWrite = (
    jobId: string,
    q: {
      index?: string;
      totalChunks?: string;
      totalBytes?: string;
      uploadedBytes?: string;
      speedBps?: string;
      etaSec?: string;
      filename?: string;
      source?: string;
      chunkSizeBytes?: string;
    },
    bodyBuf: Buffer,
  ) => {
    const index = Number(q.index);
    if (!Number.isInteger(index) || index < 0) {
      throw new Error("Non-negative integer index required");
    }
    const existing = store.getRenderJob(jobId);
    if (existing?.params?.uploadCancelled && q.source !== "manual") {
      throw Object.assign(new Error("Upload cancelled by user"), { statusCode: 409, cancelled: true });
    }
    const dir = getRenderChunkDir(jobId);
    fs.mkdirSync(dir, { recursive: true });
    const partPath = path.join(dir, `${String(index).padStart(6, "0")}.part`);
    const tmpPath = `${partPath}.tmp_${Date.now().toString(36)}_${crypto.randomBytes(2).toString("hex")}`;
    fs.writeFileSync(tmpPath, bodyBuf);
    fs.renameSync(tmpPath, partPath);

    const totalChunks = Math.max(1, Number(q.totalChunks || existing?.params?.totalChunks || 1));
    const totalBytes = Math.max(0, Number(q.totalBytes || existing?.params?.totalBytes || 0));
    const parts = fs.readdirSync(dir).filter((f) => f.endsWith(".part"));
    const uploadedChunks = parts.length;
    let diskBytes = 0;
    for (const p of parts) {
      try {
        diskBytes += fs.statSync(path.join(dir, p)).size;
      } catch {}
    }
    const uploadedBytes = Math.max(diskBytes, Number(q.uploadedBytes || 0));
    const uploadProgress =
      totalBytes > 0
        ? Math.min(99, Math.round((uploadedBytes / totalBytes) * 100))
        : Math.min(99, Math.round((uploadedChunks / totalChunks) * 100));
    const speedBps = Number(q.speedBps || 0);
    const etaSec = Number(q.etaSec || 0);

    const updated = store.updateRenderJob(jobId, {
      status: "running",
      progress: uploadProgress,
      error: null,
      params: {
        phase: "uploading",
        renderProgress: 100,
        uploadProgress,
        uploadedBytes,
        ...(totalBytes > 0 ? { totalBytes } : {}),
        uploadedChunks,
        totalChunks,
        ...(Number.isFinite(speedBps) && speedBps >= 0 ? { uploadSpeedBps: Math.round(speedBps) } : {}),
        ...(Number.isFinite(etaSec) && etaSec >= 0 ? { uploadEtaSec: Math.round(etaSec) } : {}),
        ...(q.filename ? { filename: q.filename } : {}),
        ...(q.source ? { uploadSource: q.source } : {}),
        ...(q.chunkSizeBytes ? { chunkSizeBytes: Number(q.chunkSizeBytes) } : {}),
        uploadCancelled: false,
        uploadError: null,
      },
    });
    if (updated) hub.broadcastRenderJob(updated);
    return {
      ok: true,
      jobId,
      index,
      bytes: bodyBuf.length,
      uploadedChunks,
      totalChunks,
      uploadedBytes,
      uploadProgress,
    };
  };

  const handleRenderChunkComplete = async (
    jobId: string,
    body: {
      filename?: string;
      localOnlyPath?: string;
      totalBytes?: number;
      sha256?: string;
      totalChunks?: number;
    },
  ) => {
    const existing = store.getRenderJob(jobId);
    if (!existing) throw Object.assign(new Error("Render job not found"), { statusCode: 404 });

    // Direct local disk jobs (e.g., Windows JianYing draft folder write) complete without chunk upload
    if (body.localOnlyPath) {
      const updated = store.updateRenderJob(jobId, {
        status: "completed",
        progress: 100,
        outputPath: body.localOnlyPath,
        outputUrl: null,
        error: null,
        params: {
          phase: "completed",
          renderProgress: 100,
          uploadProgress: 100,
          localPath: body.localOnlyPath,
          uploadError: null,
          retryUploadRequested: false,
        },
      });
      if (updated) hub.broadcastRenderJob(updated);
      return updated;
    }

    const dir = getRenderChunkDir(jobId);
    if (!fs.existsSync(dir)) {
      throw Object.assign(new Error("No uploaded chunks found for this render job"), { statusCode: 400 });
    }
    const parts = fs.readdirSync(dir).filter((f) => f.endsWith(".part")).sort();
    const expectedChunks = Number(body.totalChunks || existing.params?.totalChunks || 0);
    if (expectedChunks > 0 && parts.length < expectedChunks) {
      throw Object.assign(
        new Error(`Missing chunks: received ${parts.length}/${expectedChunks}`),
        { statusCode: 400 },
      );
    }

    const isVideo = existing.kind === "mp4";
    const targetDir = isVideo ? config.rendersDir : config.qaDir;
    const urlPrefix = isVideo ? "/media/renders/" : "/media/qa/";
    const defaultExt = isVideo ? "mp4" : "png";
    const safeName = sanitizeFilename(
      body.filename ||
        (typeof existing.params?.filename === "string" && existing.params.filename) ||
        `${existing.projectId}-${jobId}.${defaultExt}`,
    );
    const destPath = path.join(targetDir, safeName);
    const tmpDest = `${destPath}.tmp_${Date.now().toString(36)}`;

    const hasher = body.sha256 ? crypto.createHash("sha256") : null;
    const out = fs.createWriteStream(tmpDest);
    let writtenBytes = 0;
    try {
      for (const part of parts) {
        const chunkBuf = fs.readFileSync(path.join(dir, part));
        writtenBytes += chunkBuf.length;
        if (hasher) hasher.update(chunkBuf);
        if (!out.write(chunkBuf)) {
          await new Promise<void>((r) => out.once("drain", r));
        }
      }
      await new Promise<void>((resolve, reject) => {
        out.end(() => resolve());
        out.on("error", reject);
      });

      const expectedBytes = Number(body.totalBytes || existing.params?.totalBytes || 0);
      if (expectedBytes > 0 && writtenBytes !== expectedBytes) {
        throw Object.assign(
          new Error(`Size mismatch: merged ${writtenBytes} bytes, expected ${expectedBytes} bytes`),
          { statusCode: 400 },
        );
      }
      if (hasher && body.sha256) {
        const actualSha = hasher.digest("hex");
        if (actualSha.toLowerCase() !== body.sha256.trim().toLowerCase()) {
          throw Object.assign(
            new Error(`SHA-256 mismatch: expected ${body.sha256}, got ${actualSha}`),
            { statusCode: 400 },
          );
        }
      }

      fs.renameSync(tmpDest, destPath);
    } catch (err) {
      try {
        if (fs.existsSync(tmpDest)) fs.unlinkSync(tmpDest);
      } catch {}
      throw err;
    }

    try {
      fs.rmSync(dir, { recursive: true, force: true });
    } catch {}

    const updated = store.updateRenderJob(jobId, {
      status: "completed",
      progress: 100,
      outputPath: destPath,
      outputUrl: `${urlPrefix}${safeName}`,
      error: null,
      params: {
        phase: "completed",
        renderProgress: 100,
        uploadProgress: 100,
        uploadedBytes: writtenBytes,
        totalBytes: writtenBytes,
        filename: safeName,
        uploadSpeedBps: 0,
        uploadEtaSec: 0,
        uploadError: null,
        retryUploadRequested: false,
      },
    });
    if (updated) hub.broadcastRenderJob(updated);
    return updated;
  };

  app.get("/api/v1/renders/upload-config", async () => {
    const u = settings.getEffective().upload;
    return {
      chunkThresholdKb: u.chunkThresholdKb,
      chunkSizeKb: u.chunkSizeKb,
      chunkThresholdBytes: u.chunkThresholdKb * 1024,
      chunkSizeBytes: u.chunkSizeKb * 1024,
    };
  });

  app.post("/api/v1/renders/manual/init", async (request, reply) => {
    const body = (request.body ?? {}) as {
      projectId?: string;
      kind?: "mp4" | "still" | "contact-sheet";
      filename?: string;
      totalBytes?: number;
      totalChunks?: number;
      chunkSizeBytes?: number;
      title?: string;
      note?: string;
      source?: "manual" | "agent";
      codec?: "h264" | "h265" | "vp9-alpha";
    };
    const projectId = String(body.projectId || "").trim();
    if (!projectId || !store.getProject(projectId)) {
      return reply.code(404).send({ error: "Project not found" });
    }
    const rawName = sanitizeFilename(body.filename || `upload_${Date.now().toString(36)}.mp4`);
    const ext = path.extname(rawName).toLowerCase();
    const inferredKind: "mp4" | "still" | "contact-sheet" =
      body.kind === "mp4" || body.kind === "still" || body.kind === "contact-sheet"
        ? body.kind
        : [".png", ".jpg", ".jpeg", ".webp", ".gif"].includes(ext)
          ? "still"
          : "mp4";
    const job = store.createRenderJob(projectId, inferredKind, {
      phase: "uploading",
      renderProgress: 100,
      uploadProgress: 0,
      uploadedBytes: 0,
      totalBytes: Math.max(0, Number(body.totalBytes || 0)),
      uploadedChunks: 0,
      totalChunks: Math.max(1, Number(body.totalChunks || 1)),
      chunkSizeBytes: Number(body.chunkSizeBytes || settings.getEffective().upload.chunkSizeKb * 1024),
      filename: `${projectId}-${Date.now().toString(36)}-${rawName}`,
      ...(body.title?.trim() ? { title: body.title.trim().slice(0, 120) } : {}),
      ...(body.note?.trim() ? { note: body.note.trim().slice(0, 400) } : {}),
      ...(body.codec ? { codec: body.codec } : {}),
      uploadSource: body.source === "agent" ? "agent" : "manual",
    });
    const running = store.updateRenderJob(job.id, { status: "running", progress: 0 });
    if (running) hub.broadcastRenderJob(running);
    return reply.code(201).send({ job: running ?? job });
  });

  app.get("/api/v1/renders/:jobId/chunk/status", async (request, reply) => {
    const { jobId } = request.params as { jobId: string };
    const existing = store.getRenderJob(jobId);
    if (!existing) return reply.code(404).send({ error: "Render job not found" });
    const dir = getRenderChunkDir(jobId);
    const uploadedIndices: number[] = [];
    let uploadedBytes = 0;
    if (fs.existsSync(dir)) {
      for (const f of fs.readdirSync(dir)) {
        if (!f.endsWith(".part")) continue;
        const idx = Number(f.slice(0, -5));
        if (Number.isInteger(idx) && idx >= 0) {
          uploadedIndices.push(idx);
          try {
            uploadedBytes += fs.statSync(path.join(dir, f)).size;
          } catch {}
        }
      }
    }
    uploadedIndices.sort((a, b) => a - b);
    const chunkSizeBytes =
      typeof existing.params?.chunkSizeBytes === "number" && existing.params.chunkSizeBytes > 0
        ? existing.params.chunkSizeBytes
        : undefined;
    return { jobId, uploadedIndices, uploadedBytes, ...(chunkSizeBytes ? { chunkSizeBytes } : {}) };
  });

  app.post("/api/v1/renders/:jobId/chunk", async (request, reply) => {
    const { jobId } = request.params as { jobId: string };
    if (!store.getRenderJob(jobId)) return reply.code(404).send({ error: "Render job not found" });
    const workerHeader = request.headers["x-worker-name"];
    if (typeof workerHeader === "string" && workerHeader.trim()) {
      renderQueue.recordWorkerHeartbeat(workerHeader.trim());
    }
    const q = request.query as Record<string, string | undefined>;
    const chunkBuf = Buffer.isBuffer(request.body)
      ? request.body
      : Buffer.from(typeof request.body === "string" ? request.body : "");
    try {
      return handleRenderChunkWrite(jobId, q, chunkBuf);
    } catch (err) {
      const code = Number((err as { statusCode?: number }).statusCode || 400);
      const cancelled = Boolean((err as { cancelled?: boolean }).cancelled);
      return reply.code(code).send({
        error: err instanceof Error ? err.message : String(err),
        ...(cancelled ? { cancelled: true } : {}),
      });
    }
  });

  app.post("/api/v1/renders/:jobId/chunk/complete", async (request, reply) => {
    const { jobId } = request.params as { jobId: string };
    const body = (request.body ?? {}) as {
      filename?: string;
      localOnlyPath?: string;
      totalBytes?: number;
      sha256?: string;
      totalChunks?: number;
    };
    try {
      const updated = await handleRenderChunkComplete(jobId, body);
      return { job: updated };
    } catch (err) {
      const code = Number((err as { statusCode?: number }).statusCode || 400);
      return reply.code(code).send({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post("/api/v1/renders/:jobId/upload-fail", async (request, reply) => {
    const { jobId } = request.params as { jobId: string };
    const body = (request.body ?? {}) as {
      error?: string;
      localPath?: string;
      filename?: string;
      totalBytes?: number;
      uploadedBytes?: number;
      uploadedChunks?: number;
      totalChunks?: number;
    };
    const msg = body.error || "云端切片上传中断，可断点续传或手动上传";
    const updated = store.updateRenderJob(jobId, {
      status: "failed",
      error: `本机渲染已完成，云端上传中断：${msg}`,
      params: {
        phase: "upload_failed",
        renderProgress: 100,
        uploadError: msg,
        uploadSpeedBps: 0,
        uploadEtaSec: 0,
        retryUploadRequested: false,
        ...(body.localPath ? { localPath: body.localPath } : {}),
        ...(body.filename ? { filename: body.filename } : {}),
        ...(body.totalBytes !== undefined ? { totalBytes: body.totalBytes } : {}),
        ...(body.uploadedBytes !== undefined ? { uploadedBytes: body.uploadedBytes } : {}),
        ...(body.uploadedChunks !== undefined ? { uploadedChunks: body.uploadedChunks } : {}),
        ...(body.totalChunks !== undefined ? { totalChunks: body.totalChunks } : {}),
      },
    });
    if (!updated) return reply.code(404).send({ error: "Render job not found" });
    hub.broadcastRenderJob(updated);
    return { job: updated };
  });

  app.post("/api/v1/renders/:jobId/cancel-upload", async (request, reply) => {
    const { jobId } = request.params as { jobId: string };
    const existing = store.getRenderJob(jobId);
    if (!existing) return reply.code(404).send({ error: "Render job not found" });
    const body = (request.body ?? {}) as { deleteIfManual?: boolean };

    if (body.deleteIfManual && existing.params?.uploadSource === "manual" && !existing.outputUrl) {
      const del = store.deleteRenderJob(jobId);
      return { ok: true, deleted: true, id: jobId, freedBytes: del?.freedBytes ?? 0 };
    }

    const msg = "已手动取消云端上传（本机文件与已传分片已保留，可随时断点续传或手动补传）";
    const updated = store.updateRenderJob(jobId, {
      status: "failed",
      error: msg,
      params: {
        phase: "upload_failed",
        renderProgress: 100,
        uploadCancelled: true,
        uploadError: "已手动取消上传",
        uploadSpeedBps: 0,
        uploadEtaSec: 0,
        retryUploadRequested: false,
      },
    });
    if (updated) hub.broadcastRenderJob(updated);
    return { ok: true, deleted: false, job: updated };
  });

  app.post("/api/v1/renders/:jobId/retry-upload", async (request, reply) => {
    const { jobId } = request.params as { jobId: string };
    const existing = store.getRenderJob(jobId);
    if (!existing) return reply.code(404).send({ error: "Render job not found" });
    const updated = store.updateRenderJob(jobId, {
      status: "queued",
      error: null,
      params: {
        phase: "uploading",
        renderProgress: 100,
        uploadCancelled: false,
        uploadError: null,
        retryUploadRequested: true,
      },
    });
    if (updated) hub.broadcastRenderJob(updated);
    return { job: updated };
  });

  app.get("/api/v1/projects/:id/renders", async (request) => {
    const { id } = request.params as { id: string };
    return { jobs: store.listRenderJobs(id, 30) };
  });

  // ── Local PC Render Worker Endpoints (4K Offloading) ────────────────────
  app.post("/api/v1/worker/heartbeat", async (request) => {
    const body = (request.body ?? {}) as { workerName?: string };
    renderQueue.recordWorkerHeartbeat(body.workerName || "local-worker");
    return { ok: true, worker: renderQueue.getWorkerStatus(), upload: settings.getEffective().upload };
  });

  app.post("/api/v1/worker/claim", async (request) => {
    const body = (request.body ?? {}) as { workerName?: string };
    renderQueue.recordWorkerHeartbeat(body.workerName || "local-worker");
    const job = store.claimNextQueuedJob();
    if (!job) return { job: null };
    hub.broadcastRenderJob(job);
    const project = store.getProjectForRender(job.projectId);
    if (!project) {
      const failed = store.updateRenderJob(job.id, {
        status: "failed",
        error: `Project "${job.projectId}" not found`,
      });
      if (failed) hub.broadcastRenderJob(failed);
      return { job: null };
    }
    return { job, project, upload: settings.getEffective().upload };
  });

  app.post("/api/v1/worker/jobs/:jobId/progress", async (request, reply) => {
    const { jobId } = request.params as { jobId: string };
    const body = (request.body ?? {}) as {
      progress?: number;
      renderProgress?: number;
      renderedFrames?: number;
      totalFrames?: number;
      phase?: "rendering" | "uploading";
      localPath?: string;
      filename?: string;
      totalBytes?: number;
      workerName?: string;
      webglMode?: "hardware-gpu" | "software-gl";
      webglRenderer?: string;
    };
    if (body.workerName) renderQueue.recordWorkerHeartbeat(body.workerName);
    const renderPct =
      body.renderProgress !== undefined
        ? Math.max(0, Math.min(100, Number(body.renderProgress)))
        : Math.max(0, Math.min(100, Number(body.progress ?? 0)));
    const extraParams: Record<string, unknown> = {
      phase: body.phase ?? "rendering",
      renderProgress: renderPct,
      ...(body.renderedFrames !== undefined ? { renderedFrames: body.renderedFrames } : {}),
      ...(body.totalFrames !== undefined ? { totalFrames: body.totalFrames } : {}),
      ...(body.localPath ? { localPath: body.localPath } : {}),
      ...(body.filename ? { filename: body.filename } : {}),
      ...(body.totalBytes !== undefined ? { totalBytes: body.totalBytes } : {}),
      ...(body.webglMode ? { webglMode: body.webglMode } : {}),
      ...(body.webglRenderer ? { webglRenderer: body.webglRenderer } : {}),
      ...(body.webglMode === "software-gl"
        ? { softwareGlWarning: "software-gl (无 GPU，SwiftShader 软件渲染速度较慢)" }
        : {}),
    };
    const updated = store.updateRenderJob(jobId, {
      status: "running",
      progress: Math.max(0, Math.min(99, Number(body.progress ?? renderPct))),
      params: extraParams,
    });
    if (!updated) return reply.code(404).send({ error: "Render job not found" });
    hub.broadcastRenderJob(updated);
    return { job: updated };
  });

  app.post("/api/v1/worker/jobs/:jobId/fail", async (request, reply) => {
    const { jobId } = request.params as { jobId: string };
    const body = (request.body ?? {}) as { error?: string };
    const chunkDir = getRenderChunkDir(jobId);
    if (fs.existsSync(chunkDir)) {
      try {
        fs.rmSync(chunkDir, { recursive: true, force: true });
      } catch {}
    }
    const updated = store.updateRenderJob(jobId, {
      status: "failed",
      error: body.error || "Worker render failed",
      params: { phase: "failed", retryUploadRequested: false },
    });
    if (!updated) return reply.code(404).send({ error: "Render job not found" });
    hub.broadcastRenderJob(updated);
    return { job: updated };
  });

  app.post("/api/v1/worker/jobs/:jobId/chunk", async (request, reply) => {
    const { jobId } = request.params as { jobId: string };
    if (!store.getRenderJob(jobId)) return reply.code(404).send({ error: "Render job not found" });
    const workerHeader = request.headers["x-worker-name"];
    if (typeof workerHeader === "string" && workerHeader.trim()) {
      renderQueue.recordWorkerHeartbeat(workerHeader.trim());
    }
    const q = request.query as Record<string, string | undefined>;
    const chunkBuf = Buffer.isBuffer(request.body)
      ? request.body
      : Buffer.from(typeof request.body === "string" ? request.body : "");
    try {
      return handleRenderChunkWrite(jobId, { ...q, source: q.source || "worker" }, chunkBuf);
    } catch (err) {
      return reply.code(400).send({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post("/api/v1/worker/jobs/:jobId/complete", async (request, reply) => {
    const { jobId } = request.params as { jobId: string };
    const body = (request.body ?? {}) as {
      filename?: string;
      localOnlyPath?: string;
      totalBytes?: number;
      sha256?: string;
      totalChunks?: number;
    };
    try {
      const updated = await handleRenderChunkComplete(jobId, body);
      return { job: updated };
    } catch (err) {
      const code = Number((err as { statusCode?: number }).statusCode || 400);
      return reply.code(code).send({ error: err instanceof Error ? err.message : String(err) });
    }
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

  // Periodic orphan chunk cleanup (removes abandoned chunk directories older than 6 hours)
  const cleanupOrphanChunks = () => {
    const MAX_AGE_MS = 6 * 60 * 60_000;
    if (!fs.existsSync(config.chunksDir)) return;
    const now = Date.now();
    let cleaned = 0;
    for (const entry of fs.readdirSync(config.chunksDir)) {
      const full = path.join(config.chunksDir, entry);
      try {
        const st = fs.statSync(full);
        if (!st.isDirectory()) continue;
        let lastTouchedMs = st.mtimeMs;
        const metaPath = path.join(full, "meta.json");
        if (fs.existsSync(metaPath)) {
          try {
            const meta = JSON.parse(fs.readFileSync(metaPath, "utf8")) as { updatedAt?: string };
            const parsed = Date.parse(meta.updatedAt || "");
            if (Number.isFinite(parsed) && parsed > 0) lastTouchedMs = parsed;
          } catch {}
        }
        if (now - lastTouchedMs > MAX_AGE_MS) {
          fs.rmSync(full, { recursive: true, force: true });
          cleaned++;
        }
      } catch {}
    }
    if (cleaned > 0) {
      app.log.info(`Cleaned up ${cleaned} orphan upload chunk director(y/ies)`);
    }
  };
  cleanupOrphanChunks();
  const orphanChunkTimer = setInterval(cleanupOrphanChunks, 30 * 60_000);
  orphanChunkTimer.unref();

  // Clean up any stale "running" render jobs left over from a previous crash/restart
  const startupRecovered = store.recoverStaleRunningJobs(0);
  if (startupRecovered.length > 0) {
    app.log.warn(`Recovered ${startupRecovered.length} interrupted running render job(s) on startup`);
  }
  const staleSweepTimer = setInterval(() => {
    const stale = store.recoverStaleRunningJobs(10 * 60_000);
    for (const j of stale) {
      hub.broadcastRenderJob(j);
      app.log.warn(`Released stale running render job ${j.id}`);
    }
  }, 60_000);
  staleSweepTimer.unref();

  await app.listen({ port: config.port, host: config.host });
  app.log.info(
    `Agent Video Studio listening on http://${config.host}:${config.port} (public: ${config.publicBaseUrl})`,
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
