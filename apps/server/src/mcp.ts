import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import {
  AudioTrackItemSchema,
  CaptionStylePresetSchema,
  CompositionVariableSchema,
  createHyperframesStarter,
  getWorkflowDefinition,
  ThemeSkinPresetSchema,
  TimelineCommandError,
  TimelineOperation,
  type TimelineProject,
  type VideoCollection,
  WORKFLOW_CATALOG,
  WorkflowIdSchema,
  WorkflowStepStatusSchema,
} from "@studio/schema";
import { compileMergedWorkflowSkill } from "./workflow-skills.js";
import { generateSkillMarkdown } from "./skill-template.js";
import type { StudioStore } from "./db.js";
import type { RealtimeHub } from "./hub.js";
import type { RenderQueue } from "./render-queue.js";
import type { SettingsManager } from "./settings.js";
import { config } from "./config.js";
import { runTranscribeAsset, runTtsSynthesize } from "./tools/tts.js";
import { runCaptureWebpage } from "./tools/capture.js";
import { searchSfxFreesound, searchStockMedia } from "./tools/stock.js";
import {
  pollAiMediaTask,
  runGenerateAiImage,
  runGenerateAiVideo,
} from "./tools/ai-media.js";
import {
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
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

function ok(data: unknown) {
  return {
    content: [{ type: "text" as const, text: JSON.stringify(data) }],
  };
}

function fail(err: unknown) {
  const payload =
    err instanceof TimelineCommandError
      ? { error: err.message, code: err.code }
      : { error: err instanceof Error ? err.message : String(err) };
  return {
    isError: true,
    content: [{ type: "text" as const, text: JSON.stringify(payload) }],
  };
}

function compactProjectSummary(project: TimelineProject) {
  return {
    id: project.id,
    name: project.name,
    version: project.version,
    collectionId: project.collectionId ?? null,
    episodeNumber: project.episodeNumber ?? null,
    meta: {
      width: project.meta.width,
      height: project.meta.height,
      fps: project.meta.fps,
      durationInFrames: project.meta.durationInFrames,
    },
    createdAt: project.createdAt,
    updatedAt: project.updatedAt,
  };
}

function compactCollectionSummary(collection: VideoCollection | null) {
  if (!collection) return null;
  return {
    id: collection.id,
    name: collection.name,
    color: collection.color,
    sharedAssetCount: Object.keys(collection.sharedAssets ?? {}).length,
  };
}

export function createStudioMcpServer(deps: {
  store: StudioStore;
  hub: RealtimeHub;
  renderQueue: RenderQueue;
  settings: SettingsManager;
  importUrlAsset: (projectId: string, url: string, name?: string) => Promise<unknown>;
  deleteProjectAsset: (
    projectId: string,
    assetId: string,
    actor?: "human" | "agent" | "system",
  ) => {
    ok: true;
    deletedAssetId: string;
    deletedName: string;
    fileRemoved: boolean;
    freedBytes: number;
    project: unknown;
  };
  exportJianyingZip: (projectId: string, draftName?: string) => {
    draftName: string;
    zipFilename: string;
    downloadUrl: string;
    sizeBytes: number;
    stats: Record<string, number>;
  };
}) {
  const { store, hub, renderQueue, settings, importUrlAsset, deleteProjectAsset, exportJianyingZip } = deps;

  const server = new McpServer(
    {
      name: "agent-video-studio",
      version: "2.0.0",
    },
    {
      instructions: [
        "You are connected to Agent Video Studio v2.0 — a pure HyperFrames (HTML + CSS + paused GSAP Timeline) video production studio with Independent FFmpeg Multi-Track Audio and 3 Anti-Breakage Guardrails.",
        "ALWAYS follow this workflow when creating or editing videos for the user:",
        "1. First check if the user or the built-in Web Copilot left pending briefs, template picks, canvas coordinates, or client comments by calling `handoff_list_tasks` on the target project! When you finish a task, mark it done with `handoff_update_task`.",
        "2. Pick the best matching workflow (product-promo | talking-head | data-story | ai-drama | short-viral | video-recap | freeform) and call `workflow_get_guide` to load the live SQLite-fused Director Skill (also use `skill_search` / `skill_get` for deep modules, and `template_list` / `template_get` to inspect & reuse Chinese curated templates, 450+ official GitHub HyperFrames templates, or the user's saved templates).",
        "3. Create or inspect a project via `workflow_create_project` or `composition_get`, and update stage progress via `workflow_update_step`.",
        "4. Prepare real media & audio before visuals: `capture_webpage` (2x screenshot + DOM % coords), `tts_synthesize` (auto-adds FFmpeg voice track + word captions), `audio_trim_silences` (auto-cuts dead-air pauses with 0.18s breathing margin), `stock_search_media`, `sfx_search`, `ai_generate_image`, `ai_generate_video`, `audio_upsert` (independent FFmpeg voice/bgm/sfx tracks with -14 LUFS mix), and `audio_extract_beats` (extracts BGM beat timestamps into `window.__beats`).",
        "5. Write deterministic visuals via `composition_set({ projectId, html, css, script, runRuntimeAudit: true })` using `.clip[data-start][data-duration]`, `asset://<assetId>`, and `const tl = gsap.timeline({ paused: true }); window.__timelines['main'] = tl;`. NEVER use setTimeout/setInterval/requestAnimationFrame/Date.now()/Math.random()/CSS @keyframes/transition/animation/repeat:-1.",
        "6. Guardrail #1 Auto-Repair: if `composition_set` returns `ok: false`, read every error and `Fix:` hint, repair your code immediately, and re-submit until `ok: true` before replying to the user.",
        "7. Before final delivery, call `qa_render_contact_sheet` to visually verify layout, then deliver via `render_mp4` (1080p/2K/4K H.264/H.265/VP9-Alpha) or `export_jianying_draft`.",
      ].join("\n"),
    },
  );

  // Expose live master Skill guide as a native MCP Resource so any MCP client can read it directly
  server.resource(
    "studio-skill-guide",
    "studio://skill.md",
    { mimeType: "text/markdown", description: "Master Agent Video Studio v2.0 HyperFrames Director Skill & Tool Reference" },
    async () => ({
      contents: [
        {
          uri: "studio://skill.md",
          mimeType: "text/markdown",
          text: generateSkillMarkdown(config.publicBaseUrl),
        },
      ],
    }),
  );

  const applyAgentOp = (projectId: string, op: TimelineOperation, toolName: string) => {
    const result = store.applyOperation(projectId, op, "agent", toolName);
    hub.broadcastProject(result.project, result.entry);
    return result;
  };

  // ── Workflows & Specialized Skill Guides ────────────────────────────────
  server.tool(
    "workflow_list",
    "List all 7 specialized video production workflows (product-promo, talking-head, data-story, ai-drama, short-viral, video-recap, freeform) with their curated GitHub high-star Skills, pipeline steps, and recommended cards.",
    {},
    async () =>
      ok({
        workflows: WORKFLOW_CATALOG.map((w) => ({
          id: w.id,
          name: w.name,
          tagline: w.tagline,
          skillUrl: `${config.publicBaseUrl}${w.skillPath}`,
          steps: w.steps.map((s) => ({ id: s.id, title: s.title })),
          recommendedCards: w.recommendedCards,
          curatedSkills: w.curatedSkills.map((s) => ({ name: s.name, repo: s.repo, role: s.role })),
        })),
      }),
  );

  server.tool(
    "workflow_get_guide",
    "Fetch the live database-compiled, deduplicated fused Director Skill guide for a specific video workflow (plus an index of deep on-demand modules retrievable via skill_get).",
    {
      workflowId: WorkflowIdSchema,
      includeDeepModules: z.boolean().optional(),
    },
    async ({ workflowId, includeDeepModules }) => {
      const def = getWorkflowDefinition(workflowId);
      const compiled = compileMergedWorkflowSkill(
        store,
        workflowId,
        config.publicBaseUrl,
        Boolean(includeDeepModules),
      );
      return ok({
        workflow: def,
        coreModules: compiled.coreModules,
        deepModules: compiled.deepModules,
        charCount: compiled.charCount,
        guideMarkdown: compiled.markdown,
      });
    },
  );

  // ── SQLite Skill Knowledge Base (Progressive Disclosure for AI) ─────────
  server.tool(
    "skill_list",
    "List all enabled distilled video Skill modules stored in the Studio SQLite database (shared-core rules, vertical playbooks, Seedance/Kling/Veo syntax, aesthetic cases, and user custom skills).",
    {
      category: z.string().optional(),
      workflowId: WorkflowIdSchema.optional(),
    },
    async ({ category, workflowId }) => {
      const skills = store.listSkillModules({
        category,
        workflowId,
        enabledOnly: true,
      });
      return ok({
        count: skills.length,
        skills: skills.map((s) => ({
          slug: s.slug,
          title: s.title,
          category: s.category,
          tier: s.tier,
          workflows: s.workflows,
          sourceAttribution: s.sourceAttribution,
          summary: s.summary,
        })),
      });
    },
  );

  server.tool(
    "skill_search",
    "Full-text search inside the Studio SQLite Skill Knowledge Base (e.g., query 'Seedance', 'Kling 3.0', '反PPT', '30ms', 'LUFS', '安全边距') to pull exact distilled production rules on demand.",
    {
      query: z.string().min(1),
      workflowId: WorkflowIdSchema.optional(),
    },
    async ({ query, workflowId }) => {
      const hits = store.listSkillModules({
        query,
        workflowId,
        enabledOnly: true,
      });
      return ok({
        query,
        count: hits.length,
        matches: hits.map((s) => ({
          slug: s.slug,
          title: s.title,
          category: s.category,
          tier: s.tier,
          sourceAttribution: s.sourceAttribution,
          summary: s.summary,
          contentMd: s.contentMd,
        })),
      });
    },
  );

  server.tool(
    "skill_get",
    "Retrieve the full distilled Markdown content of a specific Skill module by slug (e.g., 'deep-model-seedance', 'deep-model-kling', 'deep-model-veo', 'deep-shotcraft-cases', 'core-qa-hard-rules').",
    { slug: z.string().min(1) },
    async ({ slug }) => {
      const mod = store.getSkillModule(slug);
      if (!mod || !mod.enabled) {
        return fail(new Error(`Skill module "${slug}" not found or disabled.`));
      }
      return ok({ skill: mod });
    },
  );

  server.tool(
    "workflow_create_project",
    "Create a new video project pre-configured with a specialized workflow starter template (product-promo, talking-head, data-story, ai-drama, short-viral, video-recap, or freeform) and live step progress tracking. Optionally assign to a collectionId to inherit default canvas dimensions, fps, theme, and shared collection assets. Returns compact project/collection summaries by default (pass includeSharedAssets=true only if needed).",
    {
      workflowId: WorkflowIdSchema,
      name: z.string().min(1),
      brief: z.string().optional(),
      collectionId: z.string().optional(),
      episodeNumber: z.number().int().min(1).optional(),
      width: z.number().int().min(320).max(4096).optional(),
      height: z.number().int().min(320).max(4096).optional(),
      fps: z.number().int().min(15).max(60).optional(),
      durationInFrames: z.number().int().min(30).max(108000).optional(),
      includeSharedAssets: z.boolean().optional(),
    },
    async ({ includeSharedAssets, ...createArgs }) => {
      try {
        const project = store.createProject(createArgs, "agent");
        hub.broadcastProject(project);
        const collection = project.collectionId ? store.getCollection(project.collectionId) : null;
        const withShared = includeSharedAssets === true;
        return ok({
          project: compactProjectSummary(project),
          collection: compactCollectionSummary(collection),
          ...(withShared ? { sharedAssets: collection ? Object.values(collection.sharedAssets) : [] } : {}),
          workflow: getWorkflowDefinition(createArgs.workflowId),
          previewUrl: `${config.publicBaseUrl}/api/v1/projects/${project.id}/preview.html`,
          webUrl: `${config.publicBaseUrl}/?project=${project.id}`,
        });
      } catch (err) {
        return fail(err);
      }
    },
  );

  server.tool(
    "workflow_update_step",
    "Update the project's workflow stage status (pending / in_progress / done / skipped) or brief so the human sees real-time progress on the top workflow bar in the browser.",
    {
      projectId: z.string().min(1),
      workflowId: WorkflowIdSchema.optional(),
      stepId: z.string().min(1).optional(),
      status: WorkflowStepStatusSchema.optional(),
      brief: z.string().optional(),
    },
    async ({ projectId, workflowId, stepId, status, brief }) => {
      try {
        const result = applyAgentOp(
          projectId,
          {
            type: "workflow.update",
            ...(workflowId ? { workflowId } : {}),
            ...(brief !== undefined ? { brief } : {}),
            ...(stepId && status ? { stepStatus: { [stepId]: status } } : {}),
          },
          "workflow_update_step",
        );
        return ok({
          version: result.project.version,
          workflow: result.project.workflow,
          summary: result.entry.summary,
        });
      } catch (err) {
        return fail(err);
      }
    },
  );

  // ── Collections (Video Series + Shared Assets) ──────────────────────────
  server.tool(
    "collection_list",
    "List all video collections (series) with default dimensions/fps/workflow, episode counts, and shared asset counts.",
    {},
    async () => ok({ collections: store.listCollections() }),
  );

  server.tool(
    "collection_create",
    "Create a new video collection (series) that stores shared assets (sprites/BGM/3D models) and default canvas width/height/fps/workflow inherited by new episodes.",
    {
      name: z.string().min(1),
      description: z.string().optional(),
      color: z.string().optional(),
      defaultWidth: z.number().int().min(320).max(4096).optional(),
      defaultHeight: z.number().int().min(320).max(4096).optional(),
      defaultFps: z.number().int().min(15).max(120).optional(),
      defaultWorkflowId: WorkflowIdSchema.optional(),
      defaultThemePreset: ThemeSkinPresetSchema.optional(),
    },
    async (args) => {
      try {
        const collection = store.createCollection(args);
        return ok({ collection });
      } catch (err) {
        return fail(err);
      }
    },
  );

  server.tool(
    "collection_update",
    "Update a collection's name, description, accent color, or default episode specs (width, height, fps, workflow, theme).",
    {
      collectionId: z.string().min(1),
      name: z.string().min(1).optional(),
      description: z.string().optional(),
      color: z.string().optional(),
      defaultWidth: z.number().int().min(320).max(4096).optional(),
      defaultHeight: z.number().int().min(320).max(4096).optional(),
      defaultFps: z.number().int().min(15).max(120).optional(),
      defaultWorkflowId: WorkflowIdSchema.optional(),
      defaultThemePreset: ThemeSkinPresetSchema.optional(),
    },
    async ({ collectionId, ...patch }) => {
      try {
        const collection = store.updateCollection(collectionId, patch);
        if (!collection) return fail(new Error(`Collection "${collectionId}" not found.`));
        return ok({ collection });
      } catch (err) {
        return fail(err);
      }
    },
  );

  server.tool(
    "collection_delete",
    "Losslessly dissolve a collection: never deletes videos (moves episodes back to ungrouped and preserves any referenced shared assets inside each episode).",
    { collectionId: z.string().min(1) },
    async ({ collectionId }) => {
      const res = store.deleteCollection(collectionId);
      if (!res.deleted) return fail(new Error(`Collection "${collectionId}" not found.`));
      return ok({ ok: true, movedProjectIds: res.movedProjectIds });
    },
  );

  server.tool(
    "project_set_collection",
    "Assign or move a project into a collection (or pass collectionId: null to move back to ungrouped), with optional episodeNumber. Returns compact project/collection summaries by default (pass includeSharedAssets=true only if needed).",
    {
      projectId: z.string().min(1),
      collectionId: z.string().nullable(),
      episodeNumber: z.number().int().min(1).nullable().optional(),
      includeSharedAssets: z.boolean().optional(),
    },
    async ({ projectId, collectionId, episodeNumber, includeSharedAssets }) => {
      try {
        const project = store.assignProjectCollection(projectId, collectionId, episodeNumber);
        hub.broadcastProject(project);
        const collection = project.collectionId ? store.getCollection(project.collectionId) : null;
        const withShared = includeSharedAssets === true;
        return ok({
          project: compactProjectSummary(project),
          collection: compactCollectionSummary(collection),
          ...(withShared ? { sharedAssets: collection ? Object.values(collection.sharedAssets) : [] } : {}),
          previewUrl: `${config.publicBaseUrl}/api/v1/projects/${project.id}/preview.html`,
        });
      } catch (err) {
        return fail(err);
      }
    },
  );

  server.tool(
    "collection_asset_promote",
    "Promote an existing project asset into its parent collection's shared asset library (keeping the exact same asset://<id> so all episodes in the collection can use it without re-uploading).",
    {
      projectId: z.string().min(1),
      assetId: z.string().min(1),
    },
    async ({ projectId, assetId }) => {
      try {
        const res = store.promoteProjectAssetToCollection(projectId, assetId);
        hub.broadcastProject(res.project);
        return ok({
          ok: true,
          asset: res.asset,
          assetRef: `asset://${res.asset.id}`,
          collectionId: res.collection.id,
          collectionName: res.collection.name,
        });
      } catch (err) {
        return fail(err);
      }
    },
  );

  // ── Projects ────────────────────────────────────────────────────────────
  server.tool(
    "project_list",
    "List video projects on this Studio server (optionally filtered by collectionId or 'ungrouped'), plus available collections.",
    { collectionId: z.string().optional() },
    async ({ collectionId }) =>
      ok({
        projects: store.listProjects(collectionId),
        collections: store.listCollections(),
        webUrl: config.publicBaseUrl,
      }),
  );

  server.tool(
    "project_create",
    "Create a new video project (blank or launch demo template). Optionally pass collectionId to inherit default dimensions/fps/workflow/theme and shared collection assets. Returns compact project/collection summaries by default (pass includeSharedAssets=true only if needed).",
    {
      name: z.string().min(1),
      template: z.enum(["blank", "demo"]).optional(),
      collectionId: z.string().optional(),
      episodeNumber: z.number().int().min(1).optional(),
      width: z.number().int().min(320).max(3840).optional(),
      height: z.number().int().min(320).max(3840).optional(),
      fps: z.number().int().min(15).max(60).optional(),
      durationInFrames: z.number().int().min(30).max(108000).optional(),
      includeSharedAssets: z.boolean().optional(),
    },
    async ({ includeSharedAssets, ...createArgs }) => {
      try {
        const project = store.createProject(createArgs, "agent");
        hub.broadcastProject(project);
        const collection = project.collectionId ? store.getCollection(project.collectionId) : null;
        const withShared = includeSharedAssets === true;
        return ok({
          project: compactProjectSummary(project),
          collection: compactCollectionSummary(collection),
          ...(withShared ? { sharedAssets: collection ? Object.values(collection.sharedAssets) : [] } : {}),
          previewUrl: `${config.publicBaseUrl}/api/v1/projects/${project.id}/preview.html`,
        });
      } catch (err) {
        return fail(err);
      }
    },
  );

  server.tool(
    "project_get",
    "Fetch compact TimelineProject metadata (<1.5KB by default to prevent context overflow). Defaults to includeComposition=false, includeAudioTrackDetails=false, includeSharedAssets=false — returns meta, compact audioTracks summary ({ count, voice, bgm, sfxCount }), covers, publish copy, version, and compositionBytes. Pass includeComposition=true, includeAudioTrackDetails=true, or includeSharedAssets=true only when full source or full track/asset lists are explicitly needed.",
    {
      projectId: z.string().min(1),
      includeComposition: z.boolean().optional(),
      includeAudioTrackDetails: z.boolean().optional(),
      includeSharedAssets: z.boolean().optional(),
    },
    async ({ projectId, includeComposition, includeAudioTrackDetails, includeSharedAssets }) => {
      const project = store.getProject(projectId);
      if (!project) return fail(new Error(`Project "${projectId}" not found.`));
      const collection = project.collectionId ? store.getCollection(project.collectionId) : null;
      const comp = project.composition;
      const htmlBytes = comp?.html ? Buffer.byteLength(comp.html, "utf8") : 0;
      const cssBytes = comp?.css ? Buffer.byteLength(comp.css, "utf8") : 0;
      const scriptBytes = comp?.script ? Buffer.byteLength(comp.script, "utf8") : 0;
      const compositionBytes = {
        html: htmlBytes,
        css: cssBytes,
        script: scriptBytes,
        total: htmlBytes + cssBytes + scriptBytes,
      };
      const withComp = includeComposition === true;
      const withAudioDetails = includeAudioTrackDetails === true || withComp;
      const withShared = includeSharedAssets === true;
      const sharedAssetCount = collection ? Object.keys(collection.sharedAssets).length : 0;

      const voiceTrack = project.audioTracks.find((t) => t.kind === "voice");
      const bgmTrack = project.audioTracks.find((t) => t.kind === "bgm");
      const sfxCount = project.audioTracks.filter((t) => t.kind === "sfx").length;
      const audioTracksSummary = {
        count: project.audioTracks.length,
        voice: voiceTrack
          ? {
              id: voiceTrack.id,
              assetId: voiceTrack.assetId,
              startSec: voiceTrack.startSec,
              ...(voiceTrack.durationSec !== undefined ? { durationSec: voiceTrack.durationSec } : {}),
              volume: voiceTrack.volume,
              muted: voiceTrack.muted,
            }
          : null,
        bgm: bgmTrack
          ? {
              id: bgmTrack.id,
              assetId: bgmTrack.assetId,
              startSec: bgmTrack.startSec,
              ...(bgmTrack.durationSec !== undefined ? { durationSec: bgmTrack.durationSec } : {}),
              volume: bgmTrack.volume,
              muted: bgmTrack.muted,
            }
          : null,
        sfxCount,
      };

      const projected = withComp
        ? project
        : {
            id: project.id,
            name: project.name,
            version: project.version,
            collectionId: project.collectionId ?? null,
            episodeNumber: project.episodeNumber ?? null,
            meta: {
              width: project.meta.width,
              height: project.meta.height,
              fps: project.meta.fps,
              durationInFrames: project.meta.durationInFrames,
            },
            audioTracks: withAudioDetails ? project.audioTracks : audioTracksSummary,
            coverUrl: project.coverUrl ?? null,
            covers: (project.covers ?? []).map((c) => ({
              id: c.id,
              aspect: c.aspect,
              isPrimary: c.isPrimary,
              label: c.label,
              url: c.url,
            })),
            publishTitle: project.publishTitle ?? "",
            publishBodyLength: (project.publishBody ?? "").length,
            projectAssetCount: Object.keys(project.assets ?? {}).length,
            captionCount: (project.captions ?? []).length,
            beatCount: (project.beats ?? []).length,
            lastLintOk: comp?.lastLint?.ok ?? null,
            updatedAt: project.updatedAt,
          };

      const collectionView = collection
        ? withShared
          ? collection
          : {
              id: collection.id,
              name: collection.name,
              sharedAssetCount,
            }
        : null;

      return ok({
        project: projected,
        compositionBytes,
        collection: collectionView,
        sharedAssetCount,
        ...(withShared ? { sharedAssets: collection ? Object.values(collection.sharedAssets) : [] } : {}),
        previewUrl: `${config.publicBaseUrl}/?project=${project.id}`,
      });
    },
  );

  server.tool(
    "project_update_meta",
    "Update project name, dimensions, fps, durationInFrames, or theme tokens.",
    {
      projectId: z.string().min(1),
      name: z.string().min(1).optional(),
      description: z.string().optional(),
      width: z.number().int().optional(),
      height: z.number().int().optional(),
      fps: z.number().int().optional(),
      durationInFrames: z.number().int().optional(),
      theme: z.record(z.unknown()).optional(),
    },
    async ({ projectId, name, description, width, height, fps, durationInFrames, theme }) => {
      try {
        const res = applyAgentOp(
          projectId,
          {
            type: "project.updateMeta",
            name,
            description,
            meta: {
              ...(width !== undefined ? { width } : {}),
              ...(height !== undefined ? { height } : {}),
              ...(fps !== undefined ? { fps } : {}),
              ...(durationInFrames !== undefined ? { durationInFrames } : {}),
              ...(theme ? { theme: theme as never } : {}),
            },
          },
          "project_update_meta",
        );
        return ok({ version: res.project.version, meta: res.project.meta, summary: res.entry.summary });
      } catch (err) {
        return fail(err);
      }
    },
  );

  // ── Subtitles & Markers ─────────────────────────────────────────────────
  server.tool(
    "captions_set",
    "Set word-level timestamp captions on a project (automatically rendered in the top title-safe caption bar by HyperFrames).",
    {
      projectId: z.string().min(1),
      captions: z.array(
        z.object({
          text: z.string(),
          startMs: z.number().nonnegative(),
          endMs: z.number().nonnegative(),
          highlight: z.boolean().optional(),
        }),
      ),
    },
    async ({ projectId, captions }) => {
      try {
        const res = applyAgentOp(projectId, { type: "captions.set", captions }, "captions_set");
        return ok({ version: res.project.version, count: captions.length });
      } catch (err) {
        return fail(err);
      }
    },
  );

  server.tool(
    "markers_set",
    "Set chapter, beat, or cue markers on the project timeline.",
    {
      projectId: z.string().min(1),
      markers: z.array(
        z.object({
          id: z.string().min(1),
          frame: z.number().int().nonnegative(),
          label: z.string(),
          kind: z.enum(["beat", "chapter", "cue"]).default("cue"),
          color: z.string().optional(),
        }),
      ),
    },
    async ({ projectId, markers }) => {
      try {
        const res = applyAgentOp(projectId, { type: "markers.set", markers }, "markers_set");
        return ok({ version: res.project.version, count: markers.length });
      } catch (err) {
        return fail(err);
      }
    },
  );

  // ── History ─────────────────────────────────────────────────────────────
  server.tool(
    "history_list",
    "List recent human and agent edits for a project.",
    { projectId: z.string().min(1), limit: z.number().int().min(1).max(100).optional() },
    async ({ projectId, limit }) => ok({ entries: store.listHistory(projectId, limit ?? 30) }),
  );

  server.tool(
    "history_undo",
    "Undo the latest change on a project.",
    { projectId: z.string().min(1) },
    async ({ projectId }) => {
      const restored = store.stepHistory(projectId, "undo");
      if (!restored) return fail(new Error(`Project "${projectId}" not found.`));
      hub.broadcastProject(restored);
      return ok({ version: restored.version });
    },
  );

  server.tool(
    "history_redo",
    "Redo a previously undone change on a project.",
    { projectId: z.string().min(1) },
    async ({ projectId }) => {
      const restored = store.stepHistory(projectId, "redo");
      if (!restored) return fail(new Error(`Project "${projectId}" not found.`));
      hub.broadcastProject(restored);
      return ok({ version: restored.version });
    },
  );

  // ── Assets ──────────────────────────────────────────────────────────────
  server.tool(
    "asset_list",
    "List registered media assets on a project and/or shared assets inherited from its parent collection (both usable via asset://<id>). Supports scope ('all' | 'project' | 'collection') and kind ('all' | 'image' | 'audio' | 'video' | 'model') filters to avoid dumping large shared libraries into context.",
    {
      projectId: z.string().min(1),
      scope: z.enum(["all", "project", "collection"]).optional(),
      kind: z.enum(["all", "image", "audio", "video", "model"]).optional(),
    },
    async ({ projectId, scope, kind }) => {
      const project = store.getProject(projectId);
      if (!project) return fail(new Error(`Project "${projectId}" not found.`));
      const collection = project.collectionId ? store.getCollection(project.collectionId) : null;
      const effectiveScope = scope ?? "all";
      const effectiveKind = kind ?? "all";
      const matchKind = <T extends { kind: string }>(arr: T[]) =>
        effectiveKind === "all" ? arr : arr.filter((a) => a.kind === effectiveKind);

      const allProjectAssets = Object.values(project.assets);
      const allSharedAssets = collection ? Object.values(collection.sharedAssets) : [];
      const assets = effectiveScope === "collection" ? [] : matchKind(allProjectAssets);
      const sharedAssets = effectiveScope === "project" ? [] : matchKind(allSharedAssets);

      return ok({
        scope: effectiveScope,
        kind: effectiveKind,
        projectAssetCount: assets.length,
        sharedAssetCount: sharedAssets.length,
        totalProjectAssets: allProjectAssets.length,
        totalSharedAssets: allSharedAssets.length,
        assets,
        sharedAssets,
        collectionId: collection?.id ?? null,
        collectionName: collection?.name ?? null,
      });
    },
  );

  server.tool(
    "asset_import_url",
    "Have the Studio server download a remote image/video/audio URL directly into project assets (bypasses Cloudflare 100MB upload cap).",
    {
      projectId: z.string().min(1),
      url: z.string().url(),
      name: z.string().optional(),
    },
    async ({ projectId, url, name }) => {
      try {
        const asset = await importUrlAsset(projectId, url, name);
        return ok({ asset });
      } catch (err) {
        return fail(err);
      }
    },
  );

  server.tool(
    "asset_delete",
    "Delete an uploaded media asset from a project (also removes any audio tracks referencing it and frees server disk space if no other project references the file).",
    {
      projectId: z.string().min(1),
      assetId: z.string().min(1),
    },
    async ({ projectId, assetId }) => {
      try {
        const res = deleteProjectAsset(projectId, assetId, "agent");
        return ok({
          ok: true,
          deletedAssetId: res.deletedAssetId,
          deletedName: res.deletedName,
          fileRemoved: res.fileRemoved,
          freedBytes: res.freedBytes,
        });
      } catch (err) {
        return fail(err);
      }
    },
  );

  // ── Media & AI Production Tools ─────────────────────────────────────────
  server.tool(
    "tts_synthesize",
    "Synthesize narration voiceover (Edge-TTS free default, BreezeBlue Breeze TTS 2, Fish Audio, or OpenAI-compatible TTS), auto-register as project audio asset, optionally insert onto audio track, and populate synchronized word-level captions.",
    {
      projectId: z.string().min(1),
      text: z.string().min(1),
      provider: z.enum(["edge", "breezeblue", "fish", "openai"]).optional(),
      voice: z.string().optional(),
      rate: z.string().optional(),
      pitch: z.string().optional(),
      instructions: z.string().optional(),
      model: z.string().optional(),
      referenceId: z.string().optional(),
      guidanceScale: z.number().min(1).max(10).optional(),
      name: z.string().optional(),
      updateCaptions: z.boolean().optional(),
      addToTimeline: z.boolean().optional(),
      startFrame: z.number().int().min(0).optional(),
    },
    async (args) => {
      try {
        const result = await runTtsSynthesize(
          { store, hub, settings },
          { ...args, actor: "agent" },
        );
        return ok({
          provider: result.provider,
          asset: result.asset,
          durationSec: result.durationSec,
          captionMode: result.captionMode,
          captionCount: result.captions.length,
          captionsPreview: result.captions.slice(0, 12),
          version: result.project.version,
        });
      } catch (err) {
        return fail(err);
      }
    },
  );

  server.tool(
    "caption_transcribe_asset",
    "Transcribe an uploaded narration audio asset using OpenAI-compatible Whisper API into word-level synchronized project captions.",
    {
      projectId: z.string().min(1),
      assetId: z.string().min(1),
      language: z.string().optional(),
      updateCaptions: z.boolean().optional(),
    },
    async (args) => {
      try {
        const result = await runTranscribeAsset(
          { store, hub, settings },
          { ...args, actor: "agent" },
        );
        return ok({
          text: result.text,
          durationSec: result.durationSec,
          captionCount: result.captions.length,
          captionsPreview: result.captions.slice(0, 12),
          version: result.project.version,
        });
      } catch (err) {
        return fail(err);
      }
    },
  );

  server.tool(
    "capture_webpage",
    "Capture a crisp 2x screenshot of any HTTP/HTTPS webpage via headless Chromium, save it as a project image asset, and return exact percentage bounding boxes for requested CSS selectors (ready for spotlight-focus-callout & webpage-scroll-tour).",
    {
      projectId: z.string().min(1),
      url: z.string().url(),
      viewportWidth: z.number().int().min(360).max(2560).optional(),
      viewportHeight: z.number().int().min(360).max(2560).optional(),
      deviceScaleFactor: z.number().min(1).max(3).optional(),
      fullPage: z.boolean().optional(),
      waitMs: z.number().int().min(0).max(10000).optional(),
      selectors: z.array(z.string()).max(20).optional(),
      name: z.string().optional(),
    },
    async (args) => {
      try {
        const result = await runCaptureWebpage(
          { store, hub },
          { ...args, actor: "agent" },
        );
        return ok({
          asset: result.asset,
          pageTitle: result.pageTitle,
          viewport: result.viewport,
          elements: result.elements,
          version: result.project.version,
        });
      } catch (err) {
        return fail(err);
      }
    },
  );

  server.tool(
    "stock_search_media",
    "Search royalty-free stock photos or videos from Pexels and Pixabay (requires keys configured in Settings Center). Use asset_import_url on downloadUrl to pull a chosen clip into the project.",
    {
      query: z.string().min(1),
      kind: z.enum(["image", "video"]).optional(),
      provider: z.enum(["auto", "pexels", "pixabay"]).optional(),
      orientation: z.enum(["landscape", "portrait", "square"]).optional(),
      limit: z.number().int().min(1).max(20).optional(),
    },
    async (args) => {
      try {
        const result = await searchStockMedia(settings, args);
        return ok(result);
      } catch (err) {
        return fail(err);
      }
    },
  );

  server.tool(
    "sfx_search",
    "Search sound effects (whoosh, click, chime, rise, impact) via Freesound API (requires Freesound API key in Settings Center). Use asset_import_url on previewUrl to add to project.",
    {
      query: z.string().min(1),
      limit: z.number().int().min(1).max(20).optional(),
      maxDurationSec: z.number().positive().optional(),
    },
    async (args) => {
      try {
        const result = await searchSfxFreesound(settings, args);
        return ok(result);
      } catch (err) {
        return fail(err);
      }
    },
  );

  server.tool(
    "ai_generate_image",
    "Generate a custom image via configured Gemini or OpenAI-compatible Image API and save it directly into project assets.",
    {
      projectId: z.string().min(1),
      prompt: z.string().min(1),
      provider: z.enum(["auto", "openai", "gemini"]).optional(),
      size: z.string().optional(),
      aspectRatio: z.string().optional(),
      model: z.string().optional(),
      name: z.string().optional(),
    },
    async (args) => {
      try {
        const result = await runGenerateAiImage(
          { store, hub, settings },
          { ...args, actor: "agent" },
        );
        return ok({
          task: result.task,
          asset: result.asset,
          version: result.project.version,
        });
      } catch (err) {
        return fail(err);
      }
    },
  );

  server.tool(
    "ai_generate_video",
    "Submit an async AI B-roll video generation job (Google Veo, Kling, or Seedance/Ark) with automatic public webhook callback + polling support. Poll with ai_media_task_status.",
    {
      projectId: z.string().min(1),
      prompt: z.string().min(1),
      provider: z.enum(["auto", "veo", "kling", "seedance"]).optional(),
      aspectRatio: z.enum(["16:9", "9:16", "1:1"]).optional(),
      durationSec: z.number().int().min(3).max(10).optional(),
      imageUrl: z.string().url().optional(),
      model: z.string().optional(),
    },
    async (args) => {
      try {
        const result = await runGenerateAiVideo(
          { store, hub, settings },
          { ...args, actor: "agent" },
        );
        return ok(result);
      } catch (err) {
        return fail(err);
      }
    },
  );

  server.tool(
    "ai_media_task_status",
    "Check and actively poll status of an async AI video/image generation task; automatically downloads and registers the video asset once upstream succeeds.",
    {
      taskId: z.string().min(1),
      pollUpstream: z.boolean().optional(),
    },
    async ({ taskId, pollUpstream }) => {
      try {
        const task =
          pollUpstream !== false
            ? await pollAiMediaTask({ store, hub, settings }, taskId)
            : store.getAiMediaTask(taskId);
        if (!task) return fail(new Error(`AI media task "${taskId}" not found.`));
        return ok({ task });
      } catch (err) {
        return fail(err);
      }
    },
  );

  // ── HyperFrames Composition, Guardrail #1 Auto-QA & Independent FFmpeg Audio ──
  server.tool(
    "composition_get",
    "Read the project's current HyperFrames HTML/CSS/GSAP composition, last Guardrail #1 lint report, FFmpeg audio tracks, and extracted music beats.",
    { projectId: z.string().min(1) },
    async ({ projectId }) => {
      const project = store.getProject(projectId);
      if (!project) return fail(new Error(`Project "${projectId}" not found.`));
      const comp =
        project.composition ??
        createHyperframesStarter(project.workflow?.workflowId ?? "product-promo");
      return ok({
        projectId: project.id,
        version: project.version,
        meta: project.meta,
        composition: comp,
        audioTracks: project.audioTracks ?? [],
        beats: project.beats ?? [],
        assets: Object.values(project.assets).map((a) => ({
          id: a.id,
          name: a.name,
          kind: a.kind,
          assetRef: `asset://${a.id}`,
          durationSec: a.durationSec,
          width: a.width,
          height: a.height,
        })),
      });
    },
  );

  server.tool(
    "composition_set",
    "Write or update the project's HyperFrames HTML/CSS/GSAP composition (supports Hypit-style {{varKey}} variables, 6 theme skins, and 5 caption styles). Automatically runs Guardrail #1 static contract lint and optional headless Chromium runtime audit. If ok === false, follow the Fix hints and re-submit until ok === true.",
    {
      projectId: z.string().min(1),
      html: z.string().min(1),
      css: z.string().optional(),
      script: z.string().optional(),
      variables: z.array(CompositionVariableSchema).optional(),
      themePreset: ThemeSkinPresetSchema.optional(),
      captionStyle: CaptionStylePresetSchema.optional(),
      runRuntimeAudit: z.boolean().optional(),
    },
    async ({ projectId, html, css, script, variables, themePreset, captionStyle, runRuntimeAudit }) => {
      try {
        const project = store.getProjectForRender(projectId);
        if (!project) return fail(new Error(`Project "${projectId}" not found.`));
        const current =
          project.composition ??
          createHyperframesStarter(project.workflow?.workflowId ?? "product-promo");
        const nextCss = css !== undefined ? css : current.css;
        const nextScript = script !== undefined ? script : current.script;
        const lint = lintHyperframesComposition(
          {
            html,
            css: nextCss,
            script: nextScript,
            variables: variables ?? current.variables,
          },
          project,
        );

        const applied = applyAgentOp(
          projectId,
          {
            type: "composition.set",
            html,
            css: nextCss,
            script: nextScript,
            ...(variables !== undefined ? { variables } : {}),
            ...(themePreset !== undefined ? { themePreset } : {}),
            ...(captionStyle !== undefined ? { captionStyle } : {}),
            lastLint: lint,
          },
          "composition_set",
        );

        let runtimeAudit: Awaited<ReturnType<typeof runHyperframesRuntimeAudit>> | null = null;
        if (runRuntimeAudit !== false && lint.ok) {
          const localUrl = `http://127.0.0.1:${config.port}/api/v1/projects/${projectId}/preview.html?render=1${config.apiToken ? `&token=${encodeURIComponent(config.apiToken)}` : ""}`;
          const shotName = `audit_${projectId.replace(/[^a-zA-Z0-9_-]/g, "_")}_${Date.now().toString(36)}.png`;
          runtimeAudit = await runHyperframesRuntimeAudit(localUrl, applied.project, {
            screenshotDestPath: path.join(config.qaDir, shotName),
            screenshotPublicUrl: `/media/qa/${shotName}`,
          });
          if (!runtimeAudit.ok) {
            lint.ok = false;
            lint.errors.push(...runtimeAudit.runtimeErrors.map((e) => `运行时异常: ${e}`));
          }
        }

        return ok({
          ok: lint.ok && (!runtimeAudit || runtimeAudit.ok),
          version: applied.project.version,
          previewUrl: `${config.publicBaseUrl}/api/v1/projects/${projectId}/preview.html`,
          lint,
          runtimeAudit,
          nextAction:
            lint.ok && (!runtimeAudit || runtimeAudit.ok)
              ? "Guardrail #1 passed. You may proceed to qa_render_contact_sheet or render_mp4."
              : "Guardrail #1 FAILED. Fix every listed error following the Fix hints and call composition_set again before replying to the user.",
        });
      } catch (err) {
        return fail(err);
      }
    },
  );

  server.tool(
    "composition_audit",
    "Run full Guardrail #1 static lint (2D + Three.js 3D spec/model checks) + headless Chromium WebGL runtime audit with screenshot pixel variance & non-black verification.",
    { projectId: z.string().min(1) },
    async ({ projectId }) => {
      try {
        const project = store.getProjectForRender(projectId);
        if (!project) return fail(new Error(`Project "${projectId}" not found.`));
        const comp =
          project.composition ??
          createHyperframesStarter(project.workflow?.workflowId ?? "product-promo");
        const lint = lintHyperframesComposition(comp, project);
        const localUrl = `http://127.0.0.1:${config.port}/api/v1/projects/${projectId}/preview.html?render=1${config.apiToken ? `&token=${encodeURIComponent(config.apiToken)}` : ""}`;
        const shotName = `audit_${projectId.replace(/[^a-zA-Z0-9_-]/g, "_")}_${Date.now().toString(36)}.png`;
        const runtimeAudit = await runHyperframesRuntimeAudit(localUrl, project, {
          screenshotDestPath: path.join(config.qaDir, shotName),
          screenshotPublicUrl: `/media/qa/${shotName}`,
        });
        return ok({
          ok: lint.ok && runtimeAudit.ok,
          lint,
          runtimeAudit,
        });
      } catch (err) {
        return fail(err);
      }
    },
  );

  server.tool(
    "audio_upsert",
    "Add or update an independent FFmpeg audio track (voiceover, bgm, or sfx) mixed with anti-pop fades (>=30ms) and -14 LUFS loudness normalization on export (Guardrail #2). Returns a slim summary instead of echoing all tracks.",
    {
      projectId: z.string().min(1),
      track: AudioTrackItemSchema,
    },
    async ({ projectId, track }) => {
      try {
        const applied = applyAgentOp(projectId, { type: "audio.upsert", track }, "audio_upsert");
        return ok({
          ok: true,
          version: applied.project.version,
          trackCount: applied.project.audioTracks.length,
          upsertedIds: [track.id],
          removedIds: [],
          summary: applied.entry.summary,
        });
      } catch (err) {
        return fail(err);
      }
    },
  );

  server.tool(
    "audio_upsert_batch",
    "Atomically add, update, or replace multiple independent FFmpeg audio tracks (voice, bgm, sfx) in a single call. When replaceMode='replace', old tracks not present in the new list are automatically removed. Returns a slim summary without echoing full track JSON.",
    {
      projectId: z.string().min(1),
      tracks: z.array(
        AudioTrackItemSchema.partial({
          id: true,
          kind: true,
          startSec: true,
          trimStartSec: true,
          volume: true,
          fadeInSec: true,
          fadeOutSec: true,
          muted: true,
        }),
      ),
      replaceMode: z.enum(["merge", "replace"]).optional(),
    },
    async ({ projectId, tracks, replaceMode }) => {
      try {
        const existing = store.getProject(projectId);
        if (!existing) return fail(new Error(`Project "${projectId}" not found.`));
        const mode: "merge" | "replace" = replaceMode === "replace" ? "replace" : "merge";
        const beforeIds = new Set(existing.audioTracks.map((t) => t.id));
        const normalized = tracks.map((t, idx) =>
          AudioTrackItemSchema.parse({
            ...t,
            id:
              t.id?.trim() ||
              `aud_${Date.now().toString(36)}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
          }),
        );
        const upsertedIds = normalized.map((t) => t.id);
        const applied = applyAgentOp(
          projectId,
          { type: "audio.batch", tracks: normalized, replaceMode: mode },
          "audio_upsert_batch",
        );
        const afterIds = new Set(applied.project.audioTracks.map((t) => t.id));
        const removedIds = Array.from(beforeIds).filter((oldId) => !afterIds.has(oldId));
        return ok({
          ok: true,
          version: applied.project.version,
          trackCount: applied.project.audioTracks.length,
          replaceMode: mode,
          upsertedIds,
          removedIds,
          summary: applied.entry.summary,
        });
      } catch (err) {
        return fail(err);
      }
    },
  );

  server.tool(
    "audio_delete",
    "Remove an independent FFmpeg audio track by id.",
    {
      projectId: z.string().min(1),
      audioTrackId: z.string().min(1),
    },
    async ({ projectId, audioTrackId }) => {
      try {
        const applied = applyAgentOp(
          projectId,
          { type: "audio.delete", audioTrackId },
          "audio_delete",
        );
        return ok({
          ok: true,
          version: applied.project.version,
          trackCount: applied.project.audioTracks.length,
          removedIds: [audioTrackId],
          summary: applied.entry.summary,
        });
      } catch (err) {
        return fail(err);
      }
    },
  );

  server.tool(
    "audio_extract_beats",
    "Analyze a BGM audio asset using FFmpeg PCM onset detection (~150ms) and save beat timestamps (in seconds) to project.beats and window.__beats for GSAP beat-synced cuts.",
    {
      projectId: z.string().min(1),
      assetId: z.string().min(1),
      minIntervalSec: z.number().min(0.15).max(2).optional(),
      maxBeats: z.number().int().min(4).max(160).optional(),
    },
    async ({ projectId, assetId, minIntervalSec, maxBeats }) => {
      try {
        const project = store.getProject(projectId);
        if (!project) return fail(new Error(`Project "${projectId}" not found.`));
        const asset = project.assets[assetId];
        if (!asset || !asset.localPath || !fs.existsSync(asset.localPath)) {
          return fail(new Error(`Audio asset "${assetId}" not found on disk.`));
        }
        const extracted = await extractAudioBeats(asset.localPath, { minIntervalSec, maxBeats });
        const applied = applyAgentOp(
          projectId,
          { type: "beats.set", beats: extracted.beats },
          "audio_extract_beats",
        );
        return ok({
          version: applied.project.version,
          estimatedBpm: extracted.estimatedBpm,
          durationSec: extracted.durationSec,
          beatCount: extracted.beats.length,
          beats: extracted.beats,
        });
      } catch (err) {
        return fail(err);
      }
    },
  );

  server.tool(
    "audio_trim_silences",
    "Automatically detect and remove dead-air silences from an audio or talking-head video asset using FFmpeg with natural speech padding (default 0.18s margin, inspired by kajisho5/ffmpeg-skill). Registers a new trimmed asset without overwriting the original.",
    {
      projectId: z.string().min(1),
      assetId: z.string().min(1),
      noiseDb: z.number().min(-70).max(-10).optional().describe("Silence threshold in dB (default -35)"),
      minSilenceSec: z.number().min(0.15).max(5).optional().describe("Minimum pause duration to cut (default 0.45s)"),
      marginSec: z.number().min(0.04).max(0.6).optional().describe("Natural breathing padding preserved around speech (default 0.18s)"),
    },
    async ({ projectId, assetId, noiseDb, minSilenceSec, marginSec }) => {
      try {
        const project = store.getProject(projectId);
        if (!project) return fail(new Error(`Project "${projectId}" not found.`));
        const asset = project.assets[assetId];
        if (!asset || !asset.localPath || !fs.existsSync(asset.localPath)) {
          return fail(new Error(`Asset "${assetId}" not found on disk.`));
        }
        if (asset.kind !== "audio" && asset.kind !== "video") {
          return fail(new Error(`Asset "${assetId}" is not audio or video.`));
        }
        const isVideo = asset.kind === "video";
        const outExt = isVideo ? ".mp4" : ".mp3";
        const outAssetId = `asset_${crypto.randomBytes(4).toString("hex")}`;
        const projectAssetsDir = path.join(config.assetsDir, projectId);
        fs.mkdirSync(projectAssetsDir, { recursive: true });
        const filename = `${outAssetId}_trimmed${outExt}`;
        const outPath = path.join(projectAssetsDir, filename);

        const res = await trimAssetSilences({
          inputPath: asset.localPath,
          outputPath: outPath,
          isVideo,
          noiseDb,
          minSilenceSec,
          marginSec,
        });

        if (!res.trimmed) {
          return ok({ ...res, newAsset: null });
        }

        const stat = fs.statSync(outPath);
        const baseName = asset.name.replace(/\.[^.]+$/, "");
        const newAsset = {
          id: outAssetId,
          name: `已去气口 · ${baseName}${outExt}`,
          kind: (isVideo ? "video" : "audio") as "video" | "audio",
          url: `/media/assets/${projectId}/${filename}`,
          localPath: outPath,
          mimeType: isVideo ? "video/mp4" : "audio/mpeg",
          sizeBytes: stat.size,
          durationSec: res.newDurationSec,
          createdAt: new Date().toISOString(),
        };
        const applied = applyAgentOp(
          projectId,
          { type: "asset.upsert", asset: newAsset },
          "audio_trim_silences",
        );
        return ok({
          ...res,
          version: applied.project.version,
          newAsset: { id: newAsset.id, name: newAsset.name, url: newAsset.url, durationSec: newAsset.durationSec },
        });
      } catch (err) {
        return fail(err);
      }
    },
  );

  server.tool(
    "composition_patch_vars",
    "Instant Hypit-style variant generation: update {{varKey}} template variable values (copy, colors, asset://<id>) without touching HTML/CSS/GSAP code.",
    {
      projectId: z.string().min(1),
      values: z.record(z.string()),
    },
    async ({ projectId, values }) => {
      try {
        const applied = applyAgentOp(
          projectId,
          { type: "composition.patchVars", values },
          "composition_patch_vars",
        );
        return ok({
          version: applied.project.version,
          variables: applied.project.composition?.variables ?? [],
          summary: applied.entry.summary,
        });
      } catch (err) {
        return fail(err);
      }
    },
  );

  server.tool(
    "reference_analyze_video",
    "Hypit-style Reference Video Reverse Analyzer: detects shot cuts via FFmpeg, extracts beats/BPM, generates a numbered Reference Shot Sheet PNG, and returns a structured Shot Blueprint for cloning into a variable-driven HyperFrames template.",
    {
      projectId: z.string().min(1),
      assetId: z.string().min(1),
    },
    async ({ projectId, assetId }) => {
      try {
        const project = store.getProject(projectId);
        if (!project) return fail(new Error(`Project "${projectId}" not found.`));
        const asset = project.assets[assetId];
        if (!asset || !asset.localPath || !fs.existsSync(asset.localPath)) {
          return fail(new Error(`Video asset "${assetId}" not found on disk.`));
        }
        const analysis = await analyzeReferenceVideo(asset.localPath, projectId);
        if (analysis.beats.length > 0) {
          applyAgentOp(projectId, { type: "beats.set", beats: analysis.beats }, "reference_extract_beats");
        }
        return ok({
          ...analysis,
          contactSheetPath: undefined,
          absoluteContactSheetUrl: `${config.publicBaseUrl}${analysis.contactSheetUrl}`,
        });
      } catch (err) {
        return fail(err);
      }
    },
  );

  // ── Visual QA & Async Render ────────────────────────────────────────────
  server.tool(
    "qa_render_still",
    "Queue a fast single-frame PNG render for visual inspection (async, poll render_status).",
    { projectId: z.string().min(1), frame: z.number().int().min(0) },
    async ({ projectId, frame }) => {
      try {
        const job = renderQueue.enqueue(projectId, "still", { frame });
        return ok({ job });
      } catch (err) {
        return fail(err);
      }
    },
  );

  server.tool(
    "qa_render_contact_sheet",
    "Queue a multi-frame contact sheet (up to 16 frames) so the agent can visually audit pacing, layout, and typography. Pass explicit `frames` (frame indices) or `timestampsSec` (seconds) to capture exact keyframes instead of evenly-spaced samples.",
    {
      projectId: z.string().min(1),
      count: z.number().int().min(1).max(16).optional(),
      frames: z.array(z.number().int().min(0)).min(1).max(16).optional(),
      timestampsSec: z.array(z.number().min(0)).min(1).max(16).optional(),
    },
    async ({ projectId, count, frames, timestampsSec }) => {
      try {
        const project = store.getProject(projectId);
        const fps = Math.max(1, project?.meta.fps || 30);
        const maxF = Math.max(0, (project?.meta.durationInFrames || 1) - 1);
        const resolvedFrames =
          frames && frames.length > 0
            ? frames.slice(0, 16).map((f) => Math.max(0, Math.min(maxF, Math.round(f))))
            : timestampsSec && timestampsSec.length > 0
              ? timestampsSec.slice(0, 16).map((sec) => Math.max(0, Math.min(maxF, Math.round(sec * fps))))
              : undefined;
        const job = renderQueue.enqueue(projectId, "contact-sheet", {
          count: resolvedFrames ? resolvedFrames.length : (count ?? 8),
          ...(resolvedFrames ? { frames: resolvedFrames } : {}),
          ...(timestampsSec && timestampsSec.length > 0 ? { timestampsSec } : {}),
        });
        return ok({ job, frames: resolvedFrames ?? null });
      } catch (err) {
        return fail(err);
      }
    },
  );

  server.tool(
    "render_mp4",
    "Queue a full video export (H.264 MP4, H.265/HEVC 4K MP4, or VP9 Alpha transparent WebM) in the render queue. Supports rateControl='crf' (default) or rateControl='vbr' with bitrateKbps (e.g. 22000), videoBitrate (e.g. '22M'/'25000k'), or bitrateMbps (e.g. 25), auto-configuring maxrate=1.25x, bufsize=2x, yuv420p, full BT.709 color tags, and +faststart. Returns immediately to avoid Cloudflare 100s timeout.",
    {
      projectId: z.string().min(1),
      codec: z.enum(["h264", "h265", "vp9-alpha"]).optional(),
      rateControl: z.enum(["crf", "vbr"]).optional(),
      crf: z.number().int().min(10).max(35).optional(),
      tenBit: z.boolean().optional(),
      bitrateKbps: z.number().min(2000).max(120000).optional(),
      videoBitrate: z.union([z.string(), z.number()]).optional(),
      bitrateMbps: z.number().min(2).max(120).optional(),
      maxrateMbps: z.number().min(2).max(180).optional(),
    },
    async ({ projectId, codec, rateControl, crf, tenBit, bitrateKbps, videoBitrate, bitrateMbps, maxrateMbps }) => {
      try {
        const job = renderQueue.enqueue(projectId, "mp4", {
          ...(codec ? { codec } : {}),
          ...(rateControl ? { rateControl } : {}),
          ...(crf !== undefined ? { crf } : {}),
          ...(tenBit !== undefined ? { tenBit } : {}),
          ...(bitrateKbps !== undefined ? { bitrateKbps } : {}),
          ...(videoBitrate !== undefined ? { videoBitrate } : {}),
          ...(bitrateMbps !== undefined ? { bitrateMbps } : {}),
          ...(maxrateMbps !== undefined ? { maxrateMbps } : {}),
        });
        return ok({ job });
      } catch (err) {
        return fail(err);
      }
    },
  );

  server.tool(
    "export_jianying_draft",
    "Export the project as a JianYing Pro (剪映专业版) editable draft with all bundled media, timeline tracks, motion text cues, and synchronized captions. Supports mode='zip' (instant downloadable .zip archive) or mode='local-worker' (writes directly into the local Windows PC JianYing Pro Drafts folder).",
    {
      projectId: z.string().min(1),
      mode: z.enum(["zip", "local-worker"]).optional(),
      draftName: z.string().optional(),
      draftsDir: z.string().optional(),
    },
    async ({ projectId, mode, draftName, draftsDir }) => {
      try {
        if (mode === "local-worker") {
          const job = renderQueue.enqueue(projectId, "jianying-draft", {
            ...(draftName ? { draftName } : {}),
            ...(draftsDir ? { draftsDir } : {}),
          });
          return ok({ mode: "local-worker", job });
        }
        const out = exportJianyingZip(projectId, draftName);
        return ok({
          mode: "zip",
          ...out,
          absoluteDownloadUrl: `${config.publicBaseUrl}${out.downloadUrl}`,
        });
      } catch (err) {
        return fail(err);
      }
    },
  );

  server.tool(
    "render_status",
    "Check progress and output URL of a render or QA job.",
    { jobId: z.string().min(1) },
    async ({ jobId }) => {
      const job = store.getRenderJob(jobId);
      if (!job) return fail(new Error(`Render job "${jobId}" not found.`));
      return ok({
        job,
        absoluteOutputUrl: job.outputUrl ? `${config.publicBaseUrl}${job.outputUrl}` : null,
      });
    },
  );

  server.tool(
    "project_set_cover",
    "Add or set a video cover (supports multiple covers per video across aspect ratios such as 16:9, 4:3, 3:4, 9:16, 1:1, custom) or clear all covers. Accepts an existing project/collection assetId, a coverUrl (e.g. from qa_render_still or asset_upload_local_file), optional label/aspect/width/height/isPrimary, or clear=true.",
    {
      projectId: z.string().min(1),
      assetId: z.string().optional(),
      coverUrl: z.string().optional(),
      label: z.string().max(60).optional(),
      aspect: z.enum(["16:9", "4:3", "3:4", "9:16", "1:1", "custom"]).optional(),
      width: z.number().int().positive().optional(),
      height: z.number().int().positive().optional(),
      isPrimary: z.boolean().optional(),
      renderJobId: z.string().optional(),
      clear: z.boolean().optional(),
    },
    async ({ projectId, assetId, coverUrl, label, aspect, width, height, isPrimary, renderJobId, clear }) => {
      try {
        const project = store.getProjectForRender(projectId);
        if (!project) return fail(new Error(`Project "${projectId}" not found.`));

        if (clear) {
          const updated = store.setProjectCover(projectId, null);
          hub.broadcastProject(updated);
          if (renderJobId) {
            const uj = store.updateRenderJobMeta(renderJobId, { coverUrl: null });
            if (uj) hub.broadcastRenderJob(uj);
          }
          return ok({ ok: true, projectId, coverUrl: null, covers: [] });
        }

        let resolvedUrl: string | null = null;
        if (assetId) {
          const asset = project.assets[assetId];
          if (!asset) return fail(new Error(`Asset "${assetId}" not found.`));
          resolvedUrl = asset.url;
        } else if (coverUrl && coverUrl.trim()) {
          resolvedUrl = coverUrl.trim();
        } else {
          return fail(new Error("Provide assetId, coverUrl, or clear=true."));
        }

        const res = store.addProjectCover(projectId, {
          url: resolvedUrl,
          label,
          aspect,
          width,
          height,
          isPrimary: isPrimary ?? true,
        });
        hub.broadcastProject(res.project);
        let updatedJob = null;
        if (renderJobId) {
          updatedJob = store.updateRenderJobMeta(renderJobId, { coverUrl: res.cover.url });
          if (updatedJob) hub.broadcastRenderJob(updatedJob);
        }
        return ok({
          ok: true,
          projectId,
          cover: res.cover,
          coverUrl: res.project.coverUrl ?? null,
          absoluteCoverUrl: res.project.coverUrl ? `${config.publicBaseUrl}${res.project.coverUrl}` : null,
          covers: res.project.covers.map((c) => ({
            ...c,
            absoluteUrl: `${config.publicBaseUrl}${c.url}`,
          })),
          ...(updatedJob ? { job: updatedJob } : {}),
        });
      } catch (err) {
        return fail(err);
      }
    },
  );

  server.tool(
    "project_list_covers",
    "List all multi-aspect video covers attached to a project (e.g. 16:9 Bilibili, 3:4 Xiaohongshu, 9:16 Douyin).",
    { projectId: z.string().min(1) },
    async ({ projectId }) => {
      const project = store.getProject(projectId);
      if (!project) return fail(new Error(`Project "${projectId}" not found.`));
      return ok({
        projectId,
        coverUrl: project.coverUrl ?? null,
        covers: (project.covers ?? []).map((c) => ({
          ...c,
          absoluteUrl: `${config.publicBaseUrl}${c.url}`,
        })),
      });
    },
  );

  server.tool(
    "project_update_cover",
    "Update a specific video cover's label, aspect ratio, or promote it to primary cover.",
    {
      projectId: z.string().min(1),
      coverId: z.string().min(1),
      label: z.string().max(60).optional(),
      aspect: z.enum(["16:9", "4:3", "3:4", "9:16", "1:1", "custom"]).optional(),
      isPrimary: z.boolean().optional(),
    },
    async ({ projectId, coverId, label, aspect, isPrimary }) => {
      try {
        const res = store.updateProjectCover(projectId, coverId, { label, aspect, isPrimary });
        if (!res) return fail(new Error(`Cover "${coverId}" not found.`));
        hub.broadcastProject(res.project);
        return ok({ ok: true, cover: res.cover, covers: res.project.covers });
      } catch (err) {
        return fail(err);
      }
    },
  );

  server.tool(
    "project_delete_cover",
    "Delete a specific cover from a project's multi-cover list.",
    {
      projectId: z.string().min(1),
      coverId: z.string().min(1),
    },
    async ({ projectId, coverId }) => {
      try {
        const res = store.deleteProjectCover(projectId, coverId);
        if (!res) return fail(new Error(`Cover "${coverId}" not found.`));
        hub.broadcastProject(res.project);
        return ok({ ok: true, deletedId: coverId, coverUrl: res.project.coverUrl ?? null, covers: res.project.covers });
      } catch (err) {
        return fail(err);
      }
    },
  );

  server.tool(
    "project_set_publish_copy",
    "Set or update the publishing title (strictly <= 30 characters) and body copy (description, hashtags, chapters) attached to a video project so it displays alongside the video and covers in the Video Library and Render Output Vault.",
    {
      projectId: z.string().min(1),
      publishTitle: z.string().max(30).optional(),
      publishBody: z.string().max(10000).optional(),
    },
    async ({ projectId, publishTitle, publishBody }) => {
      try {
        const updated = store.setProjectPublishCopy(projectId, { publishTitle, publishBody });
        hub.broadcastProject(updated);
        return ok({
          ok: true,
          projectId,
          publishTitle: updated.publishTitle ?? "",
          publishBody: updated.publishBody ?? "",
        });
      } catch (err) {
        return fail(err);
      }
    },
  );

  server.tool(
    "render_list",
    "List rendered videos (MP4/WebM) and images (stills/contact-sheets) in the Render Output Vault, optionally filtered by projectId, collectionId, or kind.",
    {
      projectId: z.string().optional(),
      collectionId: z.string().optional(),
      kind: z.enum(["all", "video", "image", "mp4", "still", "contact-sheet"]).optional(),
      includeIncomplete: z.boolean().optional(),
      limit: z.number().int().min(1).max(200).optional(),
    },
    async ({ projectId, collectionId, kind, includeIncomplete, limit }) => {
      try {
        const res = store.listRenderVault({
          projectId,
          collectionId,
          kind: kind ?? "all",
          includeIncomplete: Boolean(includeIncomplete),
          limit: limit ?? 50,
        });
        return ok({
          ...res,
          items: res.items.map((it) => ({
            ...it,
            absoluteOutputUrl: it.outputUrl ? `${config.publicBaseUrl}${it.outputUrl}` : null,
            absoluteCoverUrl: it.coverUrl ? `${config.publicBaseUrl}${it.coverUrl}` : null,
          })),
        });
      } catch (err) {
        return fail(err);
      }
    },
  );

  server.tool(
    "render_update",
    "Rename, add a note, or set/clear the cover image for a rendered video/image in the Render Output Vault.",
    {
      jobId: z.string().min(1),
      title: z.string().max(120).optional(),
      note: z.string().max(400).optional(),
      coverUrl: z.string().nullable().optional(),
    },
    async ({ jobId, title, note, coverUrl }) => {
      try {
        const updated = store.updateRenderJobMeta(jobId, { title, note, coverUrl });
        if (!updated) return fail(new Error(`Render job "${jobId}" not found.`));
        hub.broadcastRenderJob(updated);
        return ok({ job: updated });
      } catch (err) {
        return fail(err);
      }
    },
  );

  server.tool(
    "render_delete",
    "Delete a rendered video/image record and safely remove its file from server disk to free storage.",
    { jobId: z.string().min(1) },
    async ({ jobId }) => {
      try {
        const res = store.deleteRenderJob(jobId);
        if (!res) return fail(new Error(`Render job "${jobId}" not found.`));
        return ok({ ok: true, id: jobId, freedBytes: res.freedBytes });
      } catch (err) {
        return fail(err);
      }
    },
  );

  // ── Shared Copilot <-> External Agent Handoff Board ─────────────────────
  server.tool(
    "handoff_list_tasks",
    "Pull all pending Handoff Tasks queued by the user or built-in Web Copilot (including linked template slugs, canvas coordinates, asset IDs, and unresolved client review comments) for a project.",
    {
      projectId: z.string().min(1),
      status: z.enum(["all", "open", "in_progress", "done"]).optional(),
    },
    async ({ projectId, status }) => {
      try {
        const project = store.getProject(projectId);
        if (!project) return fail(new Error(`Project "${projectId}" not found.`));
        const tasks = store.listHandoffTasks(projectId, status ?? "all");
        const unresolvedComments = store
          .listReviewComments(projectId)
          .filter((c) => !c.resolved);
        return ok({
          projectId,
          projectName: project.name,
          openTaskCount: tasks.filter((t) => t.status !== "done").length,
          tasks,
          unresolvedComments,
        });
      } catch (err) {
        return fail(err);
      }
    },
  );

  server.tool(
    "handoff_update_task",
    "Claim (in_progress) or complete (done) a Handoff Task on the shared board so the web UI updates in real time.",
    {
      projectId: z.string().min(1),
      taskId: z.string().min(1),
      status: z.enum(["open", "in_progress", "done"]),
      resolutionNote: z.string().optional(),
    },
    async ({ projectId, taskId, status, resolutionNote }) => {
      try {
        const updated = store.updateHandoffTask(projectId, taskId, {
          status,
          claimedBy: status === "open" ? null : "agent",
          ...(resolutionNote !== undefined ? { resolutionNote } : {}),
        });
        if (!updated) return fail(new Error(`Handoff task "${taskId}" not found.`));
        hub.broadcastHandoff(projectId, store.listHandoffTasks(projectId));
        return ok({ task: updated });
      } catch (err) {
        return fail(err);
      }
    },
  );

  // ── Video Template Library (Chinese Curated + 450+ Official HyperFrames Registry + Custom) ──
  server.tool(
    "template_list",
    "Browse or search the Studio Video Template Library (builtin-cn curated Chinese templates including category='3d' Three.js scenes, 450+ official heygen-com/hyperframes GitHub registry templates, and user custom templates).",
    {
      source: z.enum(["all", "builtin-cn", "hyperframes-registry", "custom"]).optional(),
      category: z.string().optional(),
      query: z.string().optional(),
    },
    async ({ source, category, query }) => {
      const list = store.listVideoTemplates({
        source: (source as TemplateSource | "all") ?? "all",
        category: (category as TemplateCategory | "all") ?? "all",
        query,
        includeCode: false,
      });
      return ok({
        total: list.length,
        templates: list.slice(0, 60).map((t) => ({
          slug: t.slug,
          title: t.title,
          source: t.source,
          category: t.category,
          aspectRatio: t.aspectRatio,
          width: t.width,
          height: t.height,
          durationSec: t.durationSec,
          cachedInSqlite: Boolean(t.cachedAt),
          tags: t.tags,
          description: t.description,
        })),
      });
    },
  );

  server.tool(
    "template_get",
    "Fetch full HTML/CSS/GSAP source & {{variables}} of any template by slug (auto-downloads and caches official GitHub HyperFrames registry templates into SQLite on first access).",
    { slug: z.string().min(1) },
    async ({ slug }) => {
      try {
        const tpl = await ensureTemplateCached(store, slug);
        return ok({ template: tpl });
      } catch (err) {
        return fail(err);
      }
    },
  );

  server.tool(
    "template_apply",
    "Apply a video template directly to a project's HyperFrames canvas (optionally matching width/height/duration).",
    {
      projectId: z.string().min(1),
      slug: z.string().min(1),
      resizeCanvas: z.boolean().optional(),
    },
    async ({ projectId, slug, resizeCanvas }) => {
      try {
        const project = store.getProject(projectId);
        if (!project) return fail(new Error(`Project "${projectId}" not found.`));
        const tpl = await ensureTemplateCached(store, slug);
        const ops: TimelineOperation[] = [];
        if (resizeCanvas !== false) {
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
        const applied = applyAgentOp(projectId, { type: "batch", operations: ops }, "template_apply");
        return ok({
          version: applied.project.version,
          appliedSlug: tpl.slug,
          title: tpl.title,
          variableCount: tpl.variables.length,
        });
      } catch (err) {
        return fail(err);
      }
    },
  );

  server.tool(
    "template_save_from_project",
    "Save the current project's HyperFrames composition as a reusable custom template in the SQLite Template Library.",
    {
      projectId: z.string().min(1),
      title: z.string().min(1),
      category: z.enum(["promo", "short-viral", "talking-head", "data-viz", "cinema", "code", "social", "transition", "custom"]).optional(),
      description: z.string().optional(),
    },
    async ({ projectId, title, category, description }) => {
      try {
        const project = store.getProject(projectId);
        if (!project) return fail(new Error(`Project "${projectId}" not found.`));
        const comp =
          project.composition ??
          createHyperframesStarter(project.workflow?.workflowId ?? "product-promo");
        const w = project.meta.width || 1920;
        const h = project.meta.height || 1080;
        const durationSec = Number(
          (project.meta.durationInFrames / Math.max(1, project.meta.fps || 30)).toFixed(1),
        );
        const saved = store.saveCustomVideoTemplate({
          title,
          category: category ?? "custom",
          aspectRatio: w === h ? "1:1" : Math.abs(w / h - 16 / 9) < 0.08 ? "16:9" : Math.abs(w / h - 9 / 16) < 0.08 ? "9:16" : Math.abs(w / h - 3 / 4) < 0.06 ? "3:4" : `${w}:${h}`,
          width: w,
          height: h,
          durationSec,
          description: description || project.description || "",
          html: comp.html,
          css: comp.css,
          script: comp.script,
          variables: comp.variables ?? [],
          themePreset: comp.themePreset ?? "default",
          captionStyle: comp.captionStyle ?? "glass-pill",
        });
        return ok({ template: saved });
      } catch (err) {
        return fail(err);
      }
    },
  );

  server.tool(
    "template_sync_official_registry",
    "Refresh the official 450+ heygen-com/hyperframes GitHub template directory index into local SQLite.",
    {},
    async () => {
      try {
        const res = await syncOfficialHyperframesRegistry(store);
        return ok(res);
      } catch (err) {
        return fail(err);
      }
    },
  );

  return server;
}
