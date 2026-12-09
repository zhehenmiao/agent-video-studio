import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import {
  AudioTrackItemSchema,
  CARD_CATALOG,
  createHyperframesStarter,
  getCardDefinition,
  getWorkflowDefinition,
  TimelineCommandError,
  TimelineOperation,
  TimelineOperationSchema,
  WORKFLOW_CATALOG,
  WorkflowIdSchema,
  WorkflowStepStatusSchema,
} from "@studio/schema";
import { compileMergedWorkflowSkill } from "./workflow-skills.js";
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
import { extractAudioBeats } from "./tools/ffmpeg-audio.js";
import fs from "node:fs";

function ok(data: unknown) {
  return {
    content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }],
  };
}

function fail(err: unknown) {
  const payload =
    err instanceof TimelineCommandError
      ? { error: err.message, code: err.code }
      : { error: err instanceof Error ? err.message : String(err) };
  return {
    isError: true,
    content: [{ type: "text" as const, text: JSON.stringify(payload, null, 2) }],
  };
}

export function createStudioMcpServer(deps: {
  store: StudioStore;
  hub: RealtimeHub;
  renderQueue: RenderQueue;
  settings: SettingsManager;
  importUrlAsset: (projectId: string, url: string, name?: string) => Promise<unknown>;
  exportJianyingZip: (projectId: string, draftName?: string) => {
    draftName: string;
    zipFilename: string;
    downloadUrl: string;
    sizeBytes: number;
    stats: Record<string, number>;
  };
}) {
  const { store, hub, renderQueue, settings, importUrlAsset, exportJianyingZip } = deps;

  const server = new McpServer({
    name: "agent-video-studio",
    version: "2.0.0",
  });

  const applyAgentOp = (projectId: string, op: TimelineOperation, toolName: string) => {
    const result = store.applyOperation(projectId, op, "agent", toolName);
    hub.broadcastProject(result.project, result.entry);
    return result;
  };

  // ── Workflows & Specialized Skill Guides ────────────────────────────────
  server.tool(
    "workflow_list",
    "List all 5 specialized video production workflows (product-promo, talking-head, data-story, ai-drama, freeform) with their curated GitHub high-star Skills, pipeline steps, and recommended cards.",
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
    "Create a new video project pre-configured with a specialized workflow starter template (product-promo, talking-head, data-story, ai-drama, or freeform) and live step progress tracking.",
    {
      workflowId: WorkflowIdSchema,
      name: z.string().min(1),
      brief: z.string().optional(),
      width: z.number().int().min(320).max(4096).optional(),
      height: z.number().int().min(320).max(4096).optional(),
      fps: z.number().int().min(15).max(60).optional(),
      durationInFrames: z.number().int().min(30).max(108000).optional(),
    },
    async (args) => {
      try {
        const project = store.createProject(args, "agent");
        hub.broadcastProject(project);
        return ok({
          project,
          workflow: getWorkflowDefinition(args.workflowId),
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

  // ── Projects ────────────────────────────────────────────────────────────
  server.tool("project_list", "List all video projects on this Studio server.", {}, async () =>
    ok({ projects: store.listProjects(), webUrl: config.publicBaseUrl }),
  );

  server.tool(
    "project_create",
    "Create a new video project (blank or launch demo template).",
    {
      name: z.string().min(1),
      template: z.enum(["blank", "demo"]).optional(),
      width: z.number().int().min(320).max(3840).optional(),
      height: z.number().int().min(320).max(3840).optional(),
      fps: z.number().int().min(15).max(60).optional(),
      durationInFrames: z.number().int().min(30).max(108000).optional(),
    },
    async (args) => {
      try {
        const project = store.createProject(args, "agent");
        hub.broadcastProject(project);
        return ok({
          project,
          previewUrl: `${config.publicBaseUrl}/?project=${project.id}`,
        });
      } catch (err) {
        return fail(err);
      }
    },
  );

  server.tool(
    "project_get",
    "Fetch the full TimelineProject JSON for a given projectId.",
    { projectId: z.string().min(1) },
    async ({ projectId }) => {
      const project = store.getProject(projectId);
      if (!project) return fail(new Error(`Project "${projectId}" not found.`));
      return ok({ project, previewUrl: `${config.publicBaseUrl}/?project=${project.id}` });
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

  // ── Catalog ─────────────────────────────────────────────────────────────
  server.tool(
    "catalog_list_cards",
    "List all built-in motion cards, categories, tags, and default props.",
    {
      category: z.enum(["general", "talking-head", "product", "data"]).optional(),
    },
    async ({ category }) => {
      const cards = category
        ? CARD_CATALOG.filter((c) => c.category === category)
        : CARD_CATALOG;
      return ok({
        count: cards.length,
        cards: cards.map((c) => ({
          id: c.id,
          name: c.name,
          category: c.category,
          description: c.description,
          recommendedDurationSec: c.recommendedDurationSec,
          tags: c.tags,
        })),
      });
    },
  );

  server.tool(
    "catalog_get_card_schema",
    "Get exact props fields and defaults for a specific motion cardId.",
    { cardId: z.string().min(1) },
    async ({ cardId }) => {
      const def = getCardDefinition(cardId);
      if (!def) return fail(new Error(`Unknown cardId "${cardId}".`));
      return ok(def);
    },
  );

  // ── Tracks & Clips ──────────────────────────────────────────────────────
  server.tool(
    "track_upsert",
    "Create or update a timeline track (backdrop, video, motion, subtitle, audio).",
    {
      projectId: z.string().min(1),
      id: z.string().min(1),
      type: z.enum(["backdrop", "video", "motion", "subtitle", "audio"]),
      name: z.string().min(1),
      index: z.number().int().min(0).optional(),
    },
    async ({ projectId, id, type, name, index }) => {
      try {
        const res = applyAgentOp(
          projectId,
          { type: "track.upsert", track: { id, type, name }, index },
          "track_upsert",
        );
        return ok({ version: res.project.version, summary: res.entry.summary });
      } catch (err) {
        return fail(err);
      }
    },
  );

  server.tool(
    "track_delete",
    "Delete an unlocked track by trackId.",
    { projectId: z.string().min(1), trackId: z.string().min(1) },
    async ({ projectId, trackId }) => {
      try {
        const res = applyAgentOp(projectId, { type: "track.delete", trackId }, "track_delete");
        return ok({ version: res.project.version, summary: res.entry.summary });
      } catch (err) {
        return fail(err);
      }
    },
  );

  server.tool(
    "clip_add",
    "Add a motion-card, video, image, audio, or subtitle-block clip onto an unlocked track.",
    {
      projectId: z.string().min(1),
      trackId: z.string().min(1),
      name: z.string().min(1),
      kind: z.enum(["motion-card", "video", "image", "audio", "subtitle-block"]),
      fromFrame: z.number().int().min(0),
      durationInFrames: z.number().int().min(1),
      cardId: z.string().optional(),
      assetId: z.string().optional(),
      props: z.record(z.unknown()).optional(),
      transitionIn: z
        .object({
          type: z.enum(["none", "fade", "slide-up", "slide-left", "zoom", "wipe"]),
          durationInFrames: z.number().int().min(0).max(90),
        })
        .optional(),
      transitionOut: z
        .object({
          type: z.enum(["none", "fade", "slide-up", "slide-left", "zoom", "wipe"]),
          durationInFrames: z.number().int().min(0).max(90),
        })
        .optional(),
    },
    async ({ projectId, trackId, ...clip }) => {
      try {
        const res = applyAgentOp(projectId, { type: "clip.add", trackId, clip }, "clip_add");
        return ok({
          version: res.project.version,
          summary: res.entry.summary,
          durationInFrames: res.project.meta.durationInFrames,
        });
      } catch (err) {
        return fail(err);
      }
    },
  );

  server.tool(
    "clip_update",
    "Update timing, props, transitions, or track of an unlocked clip.",
    {
      projectId: z.string().min(1),
      clipId: z.string().min(1),
      targetTrackId: z.string().optional(),
      patch: z.record(z.unknown()),
    },
    async ({ projectId, clipId, targetTrackId, patch }) => {
      try {
        const res = applyAgentOp(
          projectId,
          { type: "clip.update", clipId, targetTrackId, patch: patch as never },
          "clip_update",
        );
        return ok({ version: res.project.version, summary: res.entry.summary });
      } catch (err) {
        return fail(err);
      }
    },
  );

  server.tool(
    "clip_delete",
    "Delete an unlocked clip by clipId.",
    { projectId: z.string().min(1), clipId: z.string().min(1) },
    async ({ projectId, clipId }) => {
      try {
        const res = applyAgentOp(projectId, { type: "clip.delete", clipId }, "clip_delete");
        return ok({ version: res.project.version, summary: res.entry.summary });
      } catch (err) {
        return fail(err);
      }
    },
  );

  server.tool(
    "clip_split",
    "Split an unlocked clip into two clips at a given frame.",
    { projectId: z.string().min(1), clipId: z.string().min(1), atFrame: z.number().int().min(1) },
    async ({ projectId, clipId, atFrame }) => {
      try {
        const res = applyAgentOp(projectId, { type: "clip.split", clipId, atFrame }, "clip_split");
        return ok({ version: res.project.version, summary: res.entry.summary });
      } catch (err) {
        return fail(err);
      }
    },
  );

  server.tool(
    "clip_duplicate",
    "Duplicate a clip immediately after itself on the same unlocked track.",
    { projectId: z.string().min(1), clipId: z.string().min(1) },
    async ({ projectId, clipId }) => {
      try {
        const res = applyAgentOp(projectId, { type: "clip.duplicate", clipId }, "clip_duplicate");
        return ok({ version: res.project.version, summary: res.entry.summary });
      } catch (err) {
        return fail(err);
      }
    },
  );

  server.tool(
    "timeline_batch_apply",
    "Atomically apply multiple timeline operations in one versioned transaction (all succeed or all roll back).",
    {
      projectId: z.string().min(1),
      operations: z.array(z.record(z.unknown())).min(1).max(100),
    },
    async ({ projectId, operations }) => {
      try {
        const parsed = TimelineOperationSchema.parse({
          type: "batch",
          operations,
        });
        const res = applyAgentOp(projectId, parsed, "timeline_batch_apply");
        return ok({
          version: res.project.version,
          summary: res.entry.summary,
          durationInFrames: res.project.meta.durationInFrames,
        });
      } catch (err) {
        return fail(err);
      }
    },
  );

  server.tool(
    "captions_set",
    "Set word-level timestamp captions on a project (drives word-sync-subtitles card).",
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
    "List all registered media assets on a project.",
    { projectId: z.string().min(1) },
    async ({ projectId }) => {
      const project = store.getProject(projectId);
      if (!project) return fail(new Error(`Project "${projectId}" not found.`));
      return ok({ assets: Object.values(project.assets) });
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
    "Write or update the project's HyperFrames HTML/CSS/GSAP composition. Automatically runs Guardrail #1 static contract lint (blocking setTimeout/@keyframes/transition/Math.random/repeat:-1) and optional headless Chromium runtime audit. If ok === false, follow the Fix hints and re-submit until ok === true.",
    {
      projectId: z.string().min(1),
      html: z.string().min(1),
      css: z.string().optional(),
      script: z.string().optional(),
      runRuntimeAudit: z.boolean().optional(),
    },
    async ({ projectId, html, css, script, runRuntimeAudit }) => {
      try {
        const project = store.getProject(projectId);
        if (!project) return fail(new Error(`Project "${projectId}" not found.`));
        const current =
          project.composition ??
          createHyperframesStarter(project.workflow?.workflowId ?? "product-promo");
        const nextCss = css !== undefined ? css : current.css;
        const nextScript = script !== undefined ? script : current.script;
        const lint = lintHyperframesComposition({ html, css: nextCss, script: nextScript });

        const applied = applyAgentOp(
          projectId,
          {
            type: "composition.set",
            html,
            css: nextCss,
            script: nextScript,
            lastLint: lint,
          },
          "composition_set",
        );

        let runtimeAudit: { ok: boolean; runtimeErrors: string[]; checkedTimes: number[] } | null =
          null;
        if (runRuntimeAudit !== false && lint.ok) {
          const localUrl = `http://127.0.0.1:${config.port}/api/v1/projects/${projectId}/preview.html?render=1${config.apiToken ? `&token=${encodeURIComponent(config.apiToken)}` : ""}`;
          runtimeAudit = await runHyperframesRuntimeAudit(localUrl, applied.project);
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
    "Run full Guardrail #1 static lint + headless Chromium 3-checkpoint runtime audit on the current HyperFrames composition.",
    { projectId: z.string().min(1) },
    async ({ projectId }) => {
      try {
        const project = store.getProject(projectId);
        if (!project) return fail(new Error(`Project "${projectId}" not found.`));
        const comp =
          project.composition ??
          createHyperframesStarter(project.workflow?.workflowId ?? "product-promo");
        const lint = lintHyperframesComposition(comp);
        const localUrl = `http://127.0.0.1:${config.port}/api/v1/projects/${projectId}/preview.html?render=1${config.apiToken ? `&token=${encodeURIComponent(config.apiToken)}` : ""}`;
        const runtimeAudit = await runHyperframesRuntimeAudit(localUrl, project);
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
    "Add or update an independent FFmpeg audio track (voiceover, bgm, or sfx) mixed with anti-pop fades (>=30ms) and -14 LUFS loudness normalization on export (Guardrail #2).",
    {
      projectId: z.string().min(1),
      track: AudioTrackItemSchema,
    },
    async ({ projectId, track }) => {
      try {
        const applied = applyAgentOp(projectId, { type: "audio.upsert", track }, "audio_upsert");
        return ok({
          version: applied.project.version,
          audioTracks: applied.project.audioTracks,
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
          version: applied.project.version,
          audioTracks: applied.project.audioTracks,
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
    "Queue a multi-frame contact sheet (up to 8 frames) so the agent can visually audit pacing, layout, and typography.",
    {
      projectId: z.string().min(1),
      count: z.number().int().min(2).max(8).optional(),
      frames: z.array(z.number().int().min(0)).max(8).optional(),
    },
    async ({ projectId, count, frames }) => {
      try {
        const job = renderQueue.enqueue(projectId, "contact-sheet", {
          count: count ?? 8,
          ...(frames ? { frames } : {}),
        });
        return ok({ job });
      } catch (err) {
        return fail(err);
      }
    },
  );

  server.tool(
    "render_mp4",
    "Queue a full video export (H.264 MP4, H.265/HEVC 4K MP4, or VP9 Alpha transparent WebM) in the render queue. Returns immediately to avoid Cloudflare 100s timeout.",
    {
      projectId: z.string().min(1),
      codec: z.enum(["h264", "h265", "vp9-alpha"]).optional(),
      crf: z.number().int().min(10).max(35).optional(),
    },
    async ({ projectId, codec, crf }) => {
      try {
        const job = renderQueue.enqueue(projectId, "mp4", {
          ...(codec ? { codec } : {}),
          ...(crf !== undefined ? { crf } : {}),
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

  return server;
}
