import fs from "node:fs";
import path from "node:path";
import {
  AudioTrackItemSchema,
  CaptionStylePresetSchema,
  CompositionVariableSchema,
  createHyperframesStarter,
  getWorkflowDefinition,
  ThemeSkinPresetSchema,
  TimelineOperation,
  type TimelineProject,
} from "@studio/schema";
import { config } from "../config.js";
import type { DirectorToolEvent, StudioStore } from "../db.js";
import type { RealtimeHub } from "../hub.js";
import type { RenderQueue } from "../render-queue.js";
import type { SettingsManager } from "../settings.js";
import { compileMergedWorkflowSkill } from "../workflow-skills.js";
import { runTtsSynthesize } from "./tts.js";
import { runCaptureWebpage } from "./capture.js";
import { searchSfxFreesound, searchStockMedia } from "./stock.js";
import { pollAiMediaTask, runGenerateAiImage, runGenerateAiVideo } from "./ai-media.js";
import {
  lintHyperframesComposition,
  renderHyperframesJob,
  runHyperframesRuntimeAudit,
} from "./hyperframes-engine.js";
import { extractAudioBeats, trimAssetSilences } from "./ffmpeg-audio.js";
import { analyzeReferenceVideo } from "./reference-video.js";
import { ensureTemplateCached } from "./hyperframes-registry.js";
import crypto from "node:crypto";

export interface DirectorDeps {
  store: StudioStore;
  hub: RealtimeHub;
  renderQueue: RenderQueue;
  settings: SettingsManager;
  importUrlAsset: (projectId: string, url: string, name?: string) => Promise<unknown>;
  exportJianyingZip: (projectId: string, draftName?: string) => unknown;
}

export type DirectorStreamEvent =
  | { type: "status"; text: string }
  | { type: "tool_start"; event: DirectorToolEvent }
  | { type: "tool_end"; event: DirectorToolEvent }
  | { type: "assistant"; content: string; toolEvents: DirectorToolEvent[] }
  | { type: "error"; error: string };

const DIRECTOR_TOOLS = [
  {
    type: "function",
    function: {
      name: "skill_search",
      description: "Search the SQLite Skill Knowledge Base for specific rules, Seedance/Kling/Veo syntax, or aesthetic cases.",
      parameters: {
        type: "object",
        properties: { query: { type: "string" } },
        required: ["query"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "skill_get",
      description: "Read the full Markdown of a deep Skill module by slug (e.g. deep-model-seedance, deep-model-kling, deep-model-veo, deep-shotcraft-cases, deep-retention-audit).",
      parameters: {
        type: "object",
        properties: { slug: { type: "string" } },
        required: ["slug"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "composition_get",
      description: "Read the current HyperFrames HTML/CSS/GSAP source code, lint report, FFmpeg audio tracks, beats, and assets.",
      parameters: { type: "object", properties: {} },
    },
  },
  {
    type: "function",
    function: {
      name: "composition_set",
      description:
        "Write/update the HyperFrames HTML, CSS, and paused GSAP timeline script. Automatically runs Guardrail #1 static contract lint + headless Chromium runtime audit. If ok === false, you MUST fix every error using the Fix hints and call composition_set again before replying to the user!",
      parameters: {
        type: "object",
        properties: {
          html: { type: "string", description: "Inner HTML for the HyperFrames root stage using .clip[data-start][data-duration] sections, {{varKey}} reusable slots, and asset://<assetId> refs." },
          css: { type: "string", description: "Pure deterministic CSS (NO @keyframes, NO transition, NO animation)." },
          script: { type: "string", description: "GSAP timeline script: create const tl = gsap.timeline({ paused: true }); register window.__timelines['main'] = tl; NO setTimeout/setInterval/requestAnimationFrame/Math.random/repeat:-1." },
          variables: {
            type: "array",
            description: "Optional Hypit-style editable template variables referenced as {{key}} in HTML/CSS so user can swap text/color/asset for variants without code.",
            items: {
              type: "object",
              properties: {
                key: { type: "string" },
                label: { type: "string" },
                type: { type: "string", enum: ["text", "color", "asset"] },
                value: { type: "string" },
              },
              required: ["key", "label", "value"],
            },
          },
          themePreset: {
            type: "string",
            enum: ["default", "blue-archive", "midnight-indigo", "apple-light", "warm-paper", "cyber-neon", "cinema-gold", "finance-navy"],
          },
          captionStyle: {
            type: "string",
            enum: ["glass-pill", "karaoke-bold", "cinema-bar", "minimal-clean", "neon-pop"],
          },
        },
        required: ["html", "css", "script"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "project_update_meta",
      description: "Update video resolution (1920x1080 / 2560x1440 / 3840x2160 / 1080x1920), fps (30/60), or total durationInFrames.",
      parameters: {
        type: "object",
        properties: {
          width: { type: "number" },
          height: { type: "number" },
          fps: { type: "number" },
          durationInFrames: { type: "number" },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "audio_upsert",
      description: "Add or update an independent FFmpeg audio track (voice, bgm, or sfx) mixed cleanly with >=30ms anti-pop fades and -14 LUFS loudness normalization on export.",
      parameters: {
        type: "object",
        properties: {
          id: { type: "string" },
          name: { type: "string" },
          kind: { type: "string", enum: ["voice", "bgm", "sfx"] },
          assetId: { type: "string" },
          startSec: { type: "number" },
          trimStartSec: { type: "number" },
          durationSec: { type: "number" },
          volume: { type: "number" },
          fadeInSec: { type: "number" },
          fadeOutSec: { type: "number" },
          muted: { type: "boolean" },
        },
        required: ["id", "name", "kind", "assetId", "startSec"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "audio_delete",
      description: "Remove an independent FFmpeg audio track by id.",
      parameters: {
        type: "object",
        properties: { audioTrackId: { type: "string" } },
        required: ["audioTrackId"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "audio_extract_beats",
      description: "Extract musical beat timestamps (in seconds) from an uploaded BGM audio asset using FFmpeg PCM onset detection and save into window.__beats.",
      parameters: {
        type: "object",
        properties: {
          assetId: { type: "string" },
          minIntervalSec: { type: "number" },
          maxBeats: { type: "number" },
        },
        required: ["assetId"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "audio_trim_silences",
      description: "Smart silence removal (kajisho5/ffmpeg-skill): automatically cut dead-air pauses from an audio or talking-head video asset while keeping 0.18s natural breath margin, saving a new trimmed asset.",
      parameters: {
        type: "object",
        properties: {
          assetId: { type: "string" },
          noiseDb: { type: "number", description: "Default -35" },
          minSilenceSec: { type: "number", description: "Default 0.45" },
          marginSec: { type: "number", description: "Default 0.18" },
        },
        required: ["assetId"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "workflow_update_step",
      description: "Update the top workflow progress bar step status (pending | in_progress | done | skipped) or project brief.",
      parameters: {
        type: "object",
        properties: {
          stepId: { type: "string" },
          status: { type: "string", enum: ["pending", "in_progress", "done", "skipped"] },
          brief: { type: "string" },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "tts_synthesize",
      description: "Generate narration voiceover (edge free default, breezeblue, fish, or openai), add to audio track, and sync word-level captions.",
      parameters: {
        type: "object",
        properties: {
          text: { type: "string" },
          provider: { type: "string", enum: ["edge", "breezeblue", "fish", "openai"] },
          voice: { type: "string" },
          instructions: { type: "string" },
          startFrame: { type: "number" },
          addToTimeline: { type: "boolean" },
          updateCaptions: { type: "boolean" },
        },
        required: ["text"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "capture_webpage",
      description: "Capture a 2x crisp screenshot of an HTTP/HTTPS webpage and extract exact CSS selector percentage coordinates for spotlight-focus-callout.",
      parameters: {
        type: "object",
        properties: {
          url: { type: "string" },
          fullPage: { type: "boolean" },
          selectors: { type: "array", items: { type: "string" } },
          name: { type: "string" },
        },
        required: ["url"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "stock_search_media",
      description: "Search royalty-free photos/videos via Pexels or Pixabay.",
      parameters: {
        type: "object",
        properties: {
          query: { type: "string" },
          kind: { type: "string", enum: ["image", "video"] },
          limit: { type: "number" },
        },
        required: ["query"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "sfx_search",
      description: "Search Freesound SFX (whoosh, click, chime, riser, impact).",
      parameters: {
        type: "object",
        properties: {
          query: { type: "string" },
          limit: { type: "number" },
        },
        required: ["query"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "asset_import_url",
      description: "Download a remote media URL (e.g. from stock_search_media or sfx_search) into project assets.",
      parameters: {
        type: "object",
        properties: {
          url: { type: "string" },
          name: { type: "string" },
        },
        required: ["url"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "ai_generate_image",
      description: "Generate a custom image via configured Gemini or OpenAI-compatible Image API and save it into project assets.",
      parameters: {
        type: "object",
        properties: {
          prompt: { type: "string" },
          provider: { type: "string", enum: ["auto", "gemini", "openai"] },
          aspectRatio: { type: "string" },
          name: { type: "string" },
        },
        required: ["prompt"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "ai_generate_video",
      description: "Submit an async AI video generation task (Seedance / Kling / Veo) with automatic webhook + polling.",
      parameters: {
        type: "object",
        properties: {
          prompt: { type: "string" },
          provider: { type: "string", enum: ["auto", "seedance", "kling", "veo"] },
          aspectRatio: { type: "string", enum: ["16:9", "9:16", "1:1"] },
          durationSec: { type: "number" },
          imageUrl: { type: "string" },
        },
        required: ["prompt"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "ai_media_task_status",
      description: "Poll an async AI video generation task and auto-import into assets once complete.",
      parameters: {
        type: "object",
        properties: { taskId: { type: "string" } },
        required: ["taskId"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "reference_analyze_video",
      description:
        "Hypit-style Reference Video Reverse Analyzer: takes an uploaded reference video assetId, detects exact shot cuts via FFmpeg, extracts audio beats/BPM, stitches a numbered Reference Shot Sheet PNG, and feeds the image to you so you can clone its pacing & layout into a reusable {{variable}} HyperFrames template.",
      parameters: {
        type: "object",
        properties: {
          assetId: { type: "string" },
        },
        required: ["assetId"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "qa_visual_inspect",
      description:
        "Synchronously renders a crisp 4x2 (8-frame) contact sheet PNG of the current HyperFrames composition and feeds the image directly into your vision so you can inspect text overlap, safe margins, alignment, blank frames, and aesthetics with your own eyes and immediately fix any visual flaw!",
      parameters: {
        type: "object",
        properties: {
          count: { type: "number", description: "Number of evenly spaced frames (4-8, default 8)." },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "qa_render_contact_sheet",
      description: "Queue a 4x2 multi-frame contact sheet for visual QA review.",
      parameters: {
        type: "object",
        properties: { count: { type: "number" } },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "render_mp4",
      description: "Queue final video render (h264 MP4, h265 4K HEVC, or vp9-alpha transparent WebM).",
      parameters: {
        type: "object",
        properties: {
          codec: { type: "string", enum: ["h264", "h265", "vp9-alpha"] },
          crf: { type: "number" },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "export_jianying_draft",
      description: "Export the current project as a JianYing Pro editable draft (.zip or local-worker direct write).",
      parameters: {
        type: "object",
        properties: {
          mode: { type: "string", enum: ["zip", "local-worker"] },
          draftName: { type: "string" },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "template_list",
      description: "Search the Studio Video Template Library (Chinese curated templates, 450+ official GitHub HyperFrames templates, and user custom templates).",
      parameters: {
        type: "object",
        properties: {
          source: { type: "string", enum: ["all", "builtin-cn", "hyperframes-registry", "custom"] },
          category: { type: "string" },
          query: { type: "string" },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "template_apply",
      description: "Apply a video template by slug directly to the current project canvas (auto-fetches & caches GitHub official templates into SQLite if needed).",
      parameters: {
        type: "object",
        properties: {
          slug: { type: "string" },
          resizeCanvas: { type: "boolean", description: "Default true: also match canvas width/height/duration to template" },
        },
        required: ["slug"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "handoff_list_tasks",
      description: "List all shared Handoff Tasks for the External MCP Agent (Claude Code / Antigravity / Cursor) plus unresolved client review comments on this project.",
      parameters: {
        type: "object",
        properties: {
          status: { type: "string", enum: ["all", "open", "in_progress", "done"] },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "handoff_create_task",
      description: "Create a structured Handoff Task on the shared External Agent Task Board (with optional templateSlug, timestamp, canvas X%/Y% coordinates, and linked asset IDs) so the External MCP Agent can pick it up and execute heavy multi-scene edits.",
      parameters: {
        type: "object",
        properties: {
          title: { type: "string", description: "Short clear task title in Chinese" },
          instruction: { type: "string", description: "Actionable structured spec for the external Agent (scenes, copy, visual rules, asset refs)" },
          priority: { type: "string", enum: ["high", "normal", "low"] },
          timeSec: { type: "number" },
          xPercent: { type: "number" },
          yPercent: { type: "number" },
          templateSlug: { type: "string", description: "Optional template slug (auto-cached in SQLite for the external Agent to inspect via template_get)" },
          assetIds: { type: "array", items: { type: "string" } },
        },
        required: ["title", "instruction"],
      },
    },
  },
];

function summarizeProjectForDirector(project: TimelineProject): string {
  const wf = getWorkflowDefinition(project.workflow?.workflowId);
  const comp =
    project.composition ?? createHyperframesStarter(project.workflow?.workflowId ?? "product-promo");
  const assetsSummary = Object.values(project.assets).map((a) => ({
    id: a.id,
    assetRef: `asset://${a.id}`,
    name: a.name,
    kind: a.kind,
    durationSec: a.durationSec,
    width: a.width,
    height: a.height,
  }));
  return JSON.stringify(
    {
      projectId: project.id,
      name: project.name,
      version: project.version,
      meta: {
        width: project.meta.width,
        height: project.meta.height,
        fps: project.meta.fps,
        durationInFrames: project.meta.durationInFrames,
        durationSec: Number((project.meta.durationInFrames / Math.max(1, project.meta.fps)).toFixed(2)),
      },
      workflow: {
        id: wf.id,
        name: wf.name,
        brief: project.workflow?.brief ?? "",
        steps: project.workflow?.steps ?? {},
      },
      compositionSummary: {
        htmlChars: comp.html.length,
        cssChars: comp.css.length,
        scriptChars: comp.script.length,
        lastLint: comp.lastLint ?? null,
      },
      audioTracks: project.audioTracks ?? [],
      beats: (project.beats ?? []).slice(0, 40),
      assets: assetsSummary,
      captionCount: project.captions.length,
    },
    null,
    2,
  );
}

async function executeDirectorTool(
  deps: DirectorDeps,
  projectId: string,
  toolName: string,
  rawArgs: Record<string, unknown>,
  publicBaseUrl: string,
): Promise<unknown> {
  const applyOp = (op: TimelineOperation, name: string) => {
    const applied = deps.store.applyOperation(projectId, op, "agent", name);
    deps.hub.broadcastProject(applied.project, applied.entry);
    return { version: applied.project.version, summary: applied.entry.summary };
  };

  switch (toolName) {
    case "skill_search": {
      const hits = deps.store.listSkillModules({
        query: String(rawArgs.query ?? ""),
        enabledOnly: true,
      });
      return {
        count: hits.length,
        matches: hits.slice(0, 5).map((s) => ({
          slug: s.slug,
          title: s.title,
          contentMd: s.contentMd,
        })),
      };
    }
    case "skill_get": {
      const mod = deps.store.getSkillModule(String(rawArgs.slug ?? ""));
      if (!mod || !mod.enabled) throw new Error(`Skill "${rawArgs.slug}" 不存在或已停用`);
      return { skill: mod };
    }
    case "composition_get": {
      const p = deps.store.getProject(projectId);
      if (!p) throw new Error("工程不存在");
      const comp =
        p.composition ?? createHyperframesStarter(p.workflow?.workflowId ?? "product-promo");
      return {
        meta: p.meta,
        composition: comp,
        audioTracks: p.audioTracks ?? [],
        beats: p.beats ?? [],
        assets: Object.values(p.assets).map((a) => ({
          id: a.id,
          assetRef: `asset://${a.id}`,
          name: a.name,
          kind: a.kind,
          durationSec: a.durationSec,
        })),
      };
    }
    case "composition_set": {
      const html = String(rawArgs.html ?? "");
      const css = String(rawArgs.css ?? "");
      const script = String(rawArgs.script ?? "");
      const variables = Array.isArray(rawArgs.variables)
        ? rawArgs.variables.map((v) => CompositionVariableSchema.parse(v))
        : undefined;
      const themePreset =
        typeof rawArgs.themePreset === "string"
          ? ThemeSkinPresetSchema.catch("default").parse(rawArgs.themePreset)
          : undefined;
      const captionStyle =
        typeof rawArgs.captionStyle === "string"
          ? CaptionStylePresetSchema.catch("glass-pill").parse(rawArgs.captionStyle)
          : undefined;

      const lint = lintHyperframesComposition({ html, css, script });
      const applied = deps.store.applyOperation(
        projectId,
        {
          type: "composition.set",
          html,
          css,
          script,
          ...(variables !== undefined ? { variables } : {}),
          ...(themePreset !== undefined ? { themePreset } : {}),
          ...(captionStyle !== undefined ? { captionStyle } : {}),
          lastLint: lint,
        },
        "agent",
        "composition_set",
      );
      deps.hub.broadcastProject(applied.project, applied.entry);

      let runtimeAudit: { ok: boolean; runtimeErrors: string[]; checkedTimes: number[] } | null =
        null;
      if (lint.ok) {
        const localUrl = `http://127.0.0.1:${config.port}/api/v1/projects/${projectId}/preview.html?render=1${config.apiToken ? `&token=${encodeURIComponent(config.apiToken)}` : ""}`;
        runtimeAudit = await runHyperframesRuntimeAudit(localUrl, applied.project);
        if (!runtimeAudit.ok) {
          lint.ok = false;
          lint.errors.push(...runtimeAudit.runtimeErrors.map((e) => `运行时异常: ${e}`));
          const updated = deps.store.applyOperation(
            projectId,
            { type: "composition.set", html, css, script, lastLint: lint },
            "system",
            "composition_audit",
          );
          deps.hub.broadcastProject(updated.project, updated.entry);
        }
      }

      const passed = lint.ok && (!runtimeAudit || runtimeAudit.ok);
      return {
        ok: passed,
        version: applied.project.version,
        lint,
        runtimeAudit,
        instruction: passed
          ? "护栏 #1 校验与无头浏览器运行审计全部通过！可直接汇报或触发审片拼图/导出。"
          : "护栏 #1 未通过！请立即根据上面的 errors 和 Fix 提示修复代码并重新调用 composition_set，切勿把坏画面留给用户。",
      };
    }
    case "project_update_meta": {
      return applyOp(
        {
          type: "project.updateMeta",
          meta: {
            ...(typeof rawArgs.width === "number" ? { width: Math.round(rawArgs.width) } : {}),
            ...(typeof rawArgs.height === "number" ? { height: Math.round(rawArgs.height) } : {}),
            ...(typeof rawArgs.fps === "number" ? { fps: Math.round(rawArgs.fps) } : {}),
            ...(typeof rawArgs.durationInFrames === "number"
              ? { durationInFrames: Math.round(rawArgs.durationInFrames) }
              : {}),
          },
        },
        "project_update_meta",
      );
    }
    case "audio_upsert": {
      const track = AudioTrackItemSchema.parse(rawArgs);
      return applyOp({ type: "audio.upsert", track }, "audio_upsert");
    }
    case "audio_delete": {
      return applyOp(
        { type: "audio.delete", audioTrackId: String(rawArgs.audioTrackId ?? "") },
        "audio_delete",
      );
    }
    case "audio_extract_beats": {
      const p = deps.store.getProject(projectId);
      if (!p) throw new Error("工程不存在");
      const assetId = String(rawArgs.assetId ?? "");
      const asset = p.assets[assetId];
      if (!asset || !asset.localPath || !fs.existsSync(asset.localPath)) {
        throw new Error(`未找到音频素材 "${assetId}"`);
      }
      const extracted = await extractAudioBeats(asset.localPath, {
        minIntervalSec: typeof rawArgs.minIntervalSec === "number" ? rawArgs.minIntervalSec : undefined,
        maxBeats: typeof rawArgs.maxBeats === "number" ? rawArgs.maxBeats : undefined,
      });
      applyOp({ type: "beats.set", beats: extracted.beats }, "audio_extract_beats");
      return {
        estimatedBpm: extracted.estimatedBpm,
        durationSec: extracted.durationSec,
        beatCount: extracted.beats.length,
        beats: extracted.beats,
      };
    }
    case "audio_trim_silences": {
      const p = deps.store.getProject(projectId);
      if (!p) throw new Error("工程不存在");
      const assetId = String(rawArgs.assetId ?? "");
      const asset = p.assets[assetId];
      if (!asset || !asset.localPath || !fs.existsSync(asset.localPath)) {
        throw new Error(`未找到音视频素材 "${assetId}"`);
      }
      if (asset.kind !== "audio" && asset.kind !== "video") {
        throw new Error("智能去气口仅支持音频或视频素材");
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
        noiseDb: typeof rawArgs.noiseDb === "number" ? rawArgs.noiseDb : undefined,
        minSilenceSec: typeof rawArgs.minSilenceSec === "number" ? rawArgs.minSilenceSec : undefined,
        marginSec: typeof rawArgs.marginSec === "number" ? rawArgs.marginSec : undefined,
      });
      if (!res.trimmed) return res;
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
      applyOp({ type: "asset.upsert", asset: newAsset }, "audio_trim_silences");
      return {
        ...res,
        newAssetId: newAsset.id,
        newAssetName: newAsset.name,
        assetRef: `asset://${newAsset.id}`,
      };
    }
    case "workflow_update_step": {
      const stepId = typeof rawArgs.stepId === "string" ? rawArgs.stepId : undefined;
      const status = typeof rawArgs.status === "string" ? rawArgs.status : undefined;
      return applyOp(
        {
          type: "workflow.update",
          ...(typeof rawArgs.brief === "string" ? { brief: rawArgs.brief } : {}),
          ...(stepId && status
            ? { stepStatus: { [stepId]: status as "pending" | "in_progress" | "done" | "skipped" } }
            : {}),
        },
        "workflow_update_step",
      );
    }
    case "tts_synthesize": {
      const res = await runTtsSynthesize(
        { store: deps.store, hub: deps.hub, settings: deps.settings },
        {
          projectId,
          text: String(rawArgs.text ?? ""),
          provider: rawArgs.provider as "edge" | "breezeblue" | "fish" | "openai" | undefined,
          voice: typeof rawArgs.voice === "string" ? rawArgs.voice : undefined,
          instructions: typeof rawArgs.instructions === "string" ? rawArgs.instructions : undefined,
          startFrame: typeof rawArgs.startFrame === "number" ? rawArgs.startFrame : 0,
          addToTimeline: rawArgs.addToTimeline !== false,
          updateCaptions: rawArgs.updateCaptions !== false,
          actor: "agent",
        },
      );
      return {
        provider: res.provider,
        assetId: res.asset.id,
        durationSec: res.durationSec,
        captionCount: res.captions.length,
        captionMode: res.captionMode,
      };
    }
    case "capture_webpage": {
      const res = await runCaptureWebpage(
        { store: deps.store, hub: deps.hub },
        {
          projectId,
          url: String(rawArgs.url ?? ""),
          fullPage: Boolean(rawArgs.fullPage),
          selectors: Array.isArray(rawArgs.selectors) ? rawArgs.selectors.map(String) : undefined,
          name: typeof rawArgs.name === "string" ? rawArgs.name : undefined,
          actor: "agent",
        },
      );
      return {
        assetId: res.asset.id,
        assetName: res.asset.name,
        width: res.asset.width,
        height: res.asset.height,
        elements: res.elements,
      };
    }
    case "stock_search_media": {
      return searchStockMedia(deps.settings, {
        query: String(rawArgs.query ?? ""),
        kind: (rawArgs.kind as "image" | "video") ?? "video",
        limit: typeof rawArgs.limit === "number" ? rawArgs.limit : 6,
      });
    }
    case "sfx_search": {
      return searchSfxFreesound(deps.settings, {
        query: String(rawArgs.query ?? ""),
        limit: typeof rawArgs.limit === "number" ? rawArgs.limit : 6,
      });
    }
    case "asset_import_url": {
      return deps.importUrlAsset(
        projectId,
        String(rawArgs.url ?? ""),
        typeof rawArgs.name === "string" ? rawArgs.name : undefined,
      );
    }
    case "ai_generate_image": {
      const res = await runGenerateAiImage(
        { store: deps.store, hub: deps.hub, settings: deps.settings },
        {
          projectId,
          prompt: String(rawArgs.prompt ?? ""),
          provider: rawArgs.provider as "auto" | "gemini" | "openai" | undefined,
          aspectRatio: typeof rawArgs.aspectRatio === "string" ? rawArgs.aspectRatio : undefined,
          name: typeof rawArgs.name === "string" ? rawArgs.name : undefined,
          actor: "agent",
        },
      );
      return { assetId: res.asset.id, assetName: res.asset.name, url: res.asset.url };
    }
    case "ai_generate_video": {
      return runGenerateAiVideo(
        { store: deps.store, hub: deps.hub, settings: deps.settings },
        {
          projectId,
          prompt: String(rawArgs.prompt ?? ""),
          provider: rawArgs.provider as "auto" | "seedance" | "kling" | "veo" | undefined,
          aspectRatio: rawArgs.aspectRatio as "16:9" | "9:16" | "1:1" | undefined,
          durationSec: typeof rawArgs.durationSec === "number" ? rawArgs.durationSec : 5,
          imageUrl: typeof rawArgs.imageUrl === "string" ? rawArgs.imageUrl : undefined,
          publicBaseUrl,
          actor: "agent",
        },
      );
    }
    case "ai_media_task_status": {
      return pollAiMediaTask(
        { store: deps.store, hub: deps.hub, settings: deps.settings },
        String(rawArgs.taskId ?? ""),
      );
    }
    case "reference_analyze_video": {
      const p = deps.store.getProject(projectId);
      if (!p) throw new Error("工程不存在");
      const assetId = String(rawArgs.assetId ?? "");
      const asset = p.assets[assetId];
      if (!asset || !asset.localPath || !fs.existsSync(asset.localPath)) {
        throw new Error(`未找到参考视频素材 "${assetId}"`);
      }
      const analysis = await analyzeReferenceVideo(asset.localPath, projectId);
      if (analysis.beats.length > 0) {
        applyOp({ type: "beats.set", beats: analysis.beats }, "reference_extract_beats");
      }
      return {
        durationSec: analysis.durationSec,
        width: analysis.width,
        height: analysis.height,
        fps: analysis.fps,
        shotCount: analysis.shotCount,
        shots: analysis.shots,
        estimatedBpm: analysis.estimatedBpm,
        beatCount: analysis.beats.length,
        contactSheetUrl: analysis.contactSheetUrl,
        blueprintMarkdown: analysis.blueprintMarkdown,
        _visionImagePath: analysis.contactSheetPath,
        _visionPrompt:
          "这是参考视频按镜头切点自动抽取的参考分镜拼图。请仔细观察每一幕的版式、配色、文字层级与节奏，并用 composition_set 将其复刻为带可替换 variables（{{varKey}} 变量槽）的 HyperFrames 模板！",
      };
    }
    case "qa_visual_inspect": {
      const p = deps.store.getProject(projectId);
      if (!p) throw new Error("工程不存在");
      const count = Math.max(4, Math.min(8, Number(rawArgs.count ?? 8)));
      const sheetName = `qa_inspect_${projectId}_${Date.now().toString(36)}.png`;
      const outputPath = path.join(config.qaDir, sheetName);
      const tempDir = path.join(config.qaDir, `_tmp_inspect_${Date.now().toString(36)}`);
      const localUrl = `http://127.0.0.1:${config.port}/api/v1/projects/${encodeURIComponent(projectId)}/preview.html?render=1${config.apiToken ? `&token=${encodeURIComponent(config.apiToken)}` : ""}`;
      try {
        await renderHyperframesJob({
          project: p,
          previewUrl: localUrl,
          kind: "contact-sheet",
          count,
          outputPath,
          tempDir,
          resolveAssetLocalPath: (aid) => {
            const a = p.assets[aid];
            return a?.localPath && fs.existsSync(a.localPath) ? a.localPath : null;
          },
        });
      } finally {
        fs.rmSync(tempDir, { recursive: true, force: true });
      }
      return {
        ok: true,
        frameCount: count,
        contactSheetUrl: `/media/qa/${sheetName}`,
        _visionImagePath: outputPath,
        _visionPrompt:
          "这是刚刚渲染出的当前视频 4×2 抽帧审片拼图（共 8 个等距时间点）。请你亲眼严格检查：1) 首帧是否黑屏？2) 有无文字重叠、出界或对比度不足？3) 构图是否美观、安全边距是否充足？若发现任何视觉瑕疵，立刻调 composition_set 修复后再回复用户；若全部满意则简洁汇报结果！",
      };
    }
    case "qa_render_contact_sheet": {
      const job = deps.renderQueue.enqueue(projectId, "contact-sheet", {
        count: typeof rawArgs.count === "number" ? rawArgs.count : 8,
      });
      return { jobId: job.id, status: job.status };
    }
    case "render_mp4": {
      const job = deps.renderQueue.enqueue(projectId, "mp4", {
        codec: rawArgs.codec ?? "h264",
        ...(typeof rawArgs.crf === "number" ? { crf: rawArgs.crf } : {}),
      });
      return { jobId: job.id, status: job.status };
    }
    case "export_jianying_draft": {
      if (rawArgs.mode === "local-worker") {
        const job = deps.renderQueue.enqueue(projectId, "jianying-draft", {
          ...(typeof rawArgs.draftName === "string" ? { draftName: rawArgs.draftName } : {}),
        });
        return { mode: "local-worker", jobId: job.id };
      }
      return deps.exportJianyingZip(
        projectId,
        typeof rawArgs.draftName === "string" ? rawArgs.draftName : undefined,
      );
    }
    case "template_list": {
      const list = deps.store.listVideoTemplates({
        source: (rawArgs.source as "all" | "builtin-cn" | "hyperframes-registry" | "custom") || "all",
        category: (rawArgs.category as "all" | "promo") || "all",
        query: typeof rawArgs.query === "string" ? rawArgs.query : undefined,
        includeCode: false,
      });
      return {
        total: list.length,
        templates: list.slice(0, 30).map((t) => ({
          slug: t.slug,
          title: t.title,
          source: t.source,
          category: t.category,
          aspectRatio: t.aspectRatio,
          width: t.width,
          height: t.height,
          durationSec: t.durationSec,
          cached: Boolean(t.cachedAt),
          description: t.description,
        })),
      };
    }
    case "template_apply": {
      const slug = String(rawArgs.slug ?? "").trim();
      const tpl = await ensureTemplateCached(deps.store, slug);
      const resizeCanvas = rawArgs.resizeCanvas !== false;
      const ops: TimelineOperation[] = [];
      if (resizeCanvas) {
        const cur = deps.store.getProject(projectId);
        const fps = cur?.meta.fps || 30;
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
      const res = applyOp({ type: "batch", operations: ops }, "template_apply");
      return {
        appliedSlug: tpl.slug,
        title: tpl.title,
        version: res.version,
        variableCount: tpl.variables.length,
      };
    }
    case "handoff_list_tasks": {
      const status = (rawArgs.status as "all" | "open" | "in_progress" | "done") || "all";
      const tasks = deps.store.listHandoffTasks(projectId, status);
      const openComments = deps.store
        .listReviewComments(projectId)
        .filter((c) => !c.resolved);
      return {
        openTaskCount: tasks.filter((t) => t.status !== "done").length,
        tasks,
        unresolvedReviewComments: openComments,
      };
    }
    case "handoff_create_task": {
      const templateSlug = typeof rawArgs.templateSlug === "string" ? rawArgs.templateSlug.trim() : null;
      if (templateSlug) {
        try {
          await ensureTemplateCached(deps.store, templateSlug);
        } catch {
          // non-fatal if offline
        }
      }
      const created = deps.store.createHandoffTask({
        projectId,
        title: String(rawArgs.title ?? "外部 Agent 修改任务"),
        instruction: String(rawArgs.instruction ?? ""),
        priority: (rawArgs.priority as "high" | "normal" | "low") || "normal",
        createdBy: "copilot",
        timeSec: typeof rawArgs.timeSec === "number" ? rawArgs.timeSec : null,
        xPercent: typeof rawArgs.xPercent === "number" ? rawArgs.xPercent : null,
        yPercent: typeof rawArgs.yPercent === "number" ? rawArgs.yPercent : null,
        templateSlug,
        assetIds: Array.isArray(rawArgs.assetIds) ? rawArgs.assetIds.map(String) : [],
      });
      deps.hub.broadcastHandoff(projectId, deps.store.listHandoffTasks(projectId));
      return { ok: true, task: created };
    }
    default:
      throw new Error(`未知工具: ${toolName}`);
  }
}

export async function runBuiltInDirectorChat(
  deps: DirectorDeps,
  params: {
    projectId: string;
    userMessage: string;
    publicBaseUrl?: string;
    emit: (ev: DirectorStreamEvent) => void;
  },
): Promise<{ content: string; toolEvents: DirectorToolEvent[] }> {
  const project = deps.store.getProject(params.projectId);
  if (!project) throw new Error(`工程 "${params.projectId}" 不存在。`);

  const llmCfg = deps.settings.getEffective().director;
  if (!llmCfg.apiKey) {
    throw new Error(
      "尚未配置「AI 导演大脑（LLM）」API Key。请先点击顶部「设置中心 → AI 导演大脑」填写任意 OpenAI 兼容模型（GPT / Claude 中转 / DeepSeek / Gemini 等）。",
    );
  }

  // Persist user message immediately
  deps.store.appendDirectorMessage({
    projectId: params.projectId,
    role: "user",
    content: params.userMessage,
  });

  const wfId = project.workflow?.workflowId ?? "freeform";
  const baseUrl = (params.publicBaseUrl || config.publicBaseUrl).replace(/\/$/, "");
  const fusedSkill = compileMergedWorkflowSkill(deps.store, wfId, baseUrl, false);

  const openTasks = deps.store.listHandoffTasks(params.projectId).filter((t) => t.status !== "done");
  const openComments = deps.store.listReviewComments(params.projectId).filter((c) => !c.resolved);

  const systemPrompt = [
    `你是「Agent 视频工作台」的网页内置【AI 现场副导 · 外部 Agent 协作助手】。用户主力使用外部 MCP Agent（如 Claude Code / Antigravity / Cursor）制作整片视频，而你驻守在网页审片台，负责「辅助外部 Agent 干活 + 现场快速微调」。用户不懂剪辑也不懂代码，请始终用通俗、简洁的简体中文回复，绝不让用户手改代码！`,
    `你的核心分工（牢记两条边界）：`,
    `A. 【你直接动手秒做的轻活】：① 挑模板并套用（template_list / template_apply）；② 素材预处理（2× 网页抓图 capture_webpage、去气口 audio_trim_silences、提鼓点 audio_extract_beats、配音 tts_synthesize、参考视频拆镜 reference_analyze_video、搜素材/音效）；③ 现场小微调（改字、换主色/字幕样式、更新 {{变量槽}}、调音轨音量）；④ 睁眼审片挑刺（qa_visual_inspect 查看 4×2 拼图找遮挡/排版问题）；⑤ 触发导出（render_mp4 / export_jianying_draft）。`,
    `B. 【主动派单给外部主力 Agent 的重活】：当用户提出复杂多幕重构、大改剧本动效、要求“整理需求/审片意见/模板交给外部 Agent”时，调用 \`handoff_create_task\` 把需求拆成结构化交接任务单（带上精确时间点、画面 X%/Y% 坐标、关联素材 ID、参考模板 slug）存进共享「交接任务板」，并告知用户可点右上角「复制外部 Agent 接单指令」直接发给外部 Agent 一键执行！`,
    `技术护栏铁律：`,
    `1. 【护栏 #1 自动质检】：如果你直接改动了画面（composition_set），先调 composition_get 再提交完整 HTML/CSS/GSAP；只要返回 ok: false 必须立即自修重提直至通过！`,
    `2. 【护栏 #2 独立 FFmpeg 混音】：所有音频走 audio_upsert / tts_synthesize，严禁在 HTML 里用 Audio() 硬播。`,
    `3. 【严格确定性】：严禁 setTimeout / setInterval / requestAnimationFrame / Date.now() / Math.random()（改用 window.__hfRand(seed)）/ CSS @keyframes / transition / GSAP repeat: -1；所有动画挂到 gsap.timeline({ paused: true }) 并赋给 window.__timelines["main"] = tl。`,
    `\n===== 当前工程待外部 Agent 交接任务（${openTasks.length} 条）与未解决审片意见（${openComments.length} 条） =====\n${JSON.stringify({ openTasks, openComments })}`,
    `\n===== 当前工作流融合导演手册（来自 SQLite Skill 知识库） =====\n${fusedSkill.markdown}`,
    `\n===== 当前工程实时状态 =====\n${summarizeProjectForDirector(project)}`,
  ].join("\n");

  const recentHistory = deps.store.listDirectorMessages(params.projectId, 16);
  const messages: Array<Record<string, unknown>> = [
    { role: "system", content: systemPrompt },
    ...recentHistory.map((m) => ({
      role: m.role,
      content: m.content,
    })),
  ];

  const toolEvents: DirectorToolEvent[] = [];
  let finalText = "";
  const endpoint = `${llmCfg.apiBase.replace(/\/$/, "")}/chat/completions`;
  const maxSteps = llmCfg.maxSteps || 12;
  const configuredEffort = llmCfg.reasoningEffort || "";
  let visionDisabled = false;
  let thinkingParamDisabled = false;
  let reasoningParamDisabled = false;

  const stripVisionImages = (msgs: Array<Record<string, unknown>>) => {
    for (const m of msgs) {
      if (Array.isArray(m.content)) {
        const texts = (m.content as Array<{ type?: string; text?: string }>)
          .filter((p) => p.type === "text" && p.text)
          .map((p) => p.text);
        m.content = texts.join("\n") || "（当前模型不支持直接看图，已按代码护栏结果继续）";
      }
    }
  };

  for (let step = 0; step < maxSteps; step++) {
    params.emit({
      type: "status",
      text: step === 0 ? `正在结合「${fusedSkill.workflowName}」融合手册思考方案...` : `第 ${step + 1} 轮编排执行中...`,
    });

    const callModel = () => {
      const reqBody: Record<string, unknown> = {
        model: llmCfg.model || "gpt-4o",
        messages,
        tools: DIRECTOR_TOOLS,
        tool_choice: "auto",
        temperature: 0.4,
      };
      if (!reasoningParamDisabled && configuredEffort) {
        if (configuredEffort === "off") {
          if (!thinkingParamDisabled) {
            reqBody.thinking = { type: "disabled" };
          }
        } else {
          if (!thinkingParamDisabled) {
            reqBody.thinking = { type: "enabled" };
          }
          reqBody.reasoning_effort = configuredEffort;
        }
      }
      const timeoutMs =
        configuredEffort === "high" || configuredEffort === "max" ? 240_000 : 120_000;
      return fetch(endpoint, {
        method: "POST",
        signal: AbortSignal.timeout(timeoutMs),
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${llmCfg.apiKey}`,
        },
        body: JSON.stringify(reqBody),
      });
    };

    let res = await callModel();
    // Smart 400/422 graceful downgrades (vision image_url vs thinking/reasoning_effort without stepping on each other)
    if (!res.ok && (res.status === 400 || res.status === 422)) {
      const hasVisionMsg = !visionDisabled && messages.some((m) => Array.isArray(m.content));
      const peekErr = await res.clone().text().catch(() => "");
      const looksLikeVisionErr =
        hasVisionMsg && /image|vision|multimodal|content.*string|unknown.*part/i.test(peekErr);

      if (looksLikeVisionErr) {
        visionDisabled = true;
        stripVisionImages(messages);
        params.emit({
          type: "status",
          text: "当前模型暂不支持多模态看图，已自动降级为代码护栏校验继续执行...",
        });
        res = await callModel();
      }

      if (!res.ok && (res.status === 400 || res.status === 422) && configuredEffort && !reasoningParamDisabled) {
        if (!thinkingParamDisabled && configuredEffort !== "off") {
          thinkingParamDisabled = true;
          res = await callModel();
        }
        if (!res.ok && (res.status === 400 || res.status === 422)) {
          reasoningParamDisabled = true;
          params.emit({
            type: "status",
            text: "当前模型接口不支持思考强度参数，已自动按默认模式继续...",
          });
          res = await callModel();
        }
      }

      if (!res.ok && (res.status === 400 || res.status === 422) && !visionDisabled && messages.some((m) => Array.isArray(m.content))) {
        visionDisabled = true;
        stripVisionImages(messages);
        params.emit({
          type: "status",
          text: "当前模型暂不支持多模态看图，已自动降级为代码护栏校验继续执行...",
        });
        res = await callModel();
      }
    }

    if (!res.ok) {
      const errTxt = (await res.text()).slice(0, 400);
      throw new Error(`AI 导演模型请求失败 (HTTP ${res.status}): ${errTxt || res.statusText}`);
    }

    const data = (await res.json()) as {
      choices?: Array<{
        message?: {
          role?: string;
          content?: string | null;
          reasoning_content?: string | null;
          tool_calls?: Array<{
            id: string;
            type: string;
            function: { name: string; arguments: string };
          }>;
        };
      }>;
    };

    const msg = data.choices?.[0]?.message;
    if (!msg) throw new Error("大模型未返回有效响应");

    const toolCalls = msg.tool_calls ?? [];
    if (toolCalls.length === 0) {
      finalText = (msg.content ?? "").trim() || "已完成全部编排操作，请在预览窗查看效果。";
      break;
    }

    messages.push({
      role: "assistant",
      content: msg.content ?? "",
      ...(msg.reasoning_content ? { reasoning_content: msg.reasoning_content } : {}),
      tool_calls: toolCalls,
    });

    const pendingVisionAttachments: Array<{ imagePath: string; prompt: string }> = [];

    for (const tc of toolCalls) {
      const toolName = tc.function.name;
      let parsedArgs: Record<string, unknown> = {};
      try {
        parsedArgs = tc.function.arguments ? JSON.parse(tc.function.arguments) : {};
      } catch {
        parsedArgs = {};
      }

      const ev: DirectorToolEvent = {
        id: tc.id || `tc_${Date.now()}_${toolEvents.length}`,
        toolName,
        status: "running",
        argsPreview: JSON.stringify(parsedArgs).slice(0, 180),
      };
      toolEvents.push(ev);
      params.emit({ type: "tool_start", event: { ...ev } });

      let toolOutput: unknown;
      try {
        const rawOut = await executeDirectorTool(
          deps,
          params.projectId,
          toolName,
          parsedArgs,
          baseUrl,
        );
        if (
          rawOut &&
          typeof rawOut === "object" &&
          "_visionImagePath" in rawOut &&
          typeof (rawOut as Record<string, unknown>)._visionImagePath === "string"
        ) {
          const obj = { ...(rawOut as Record<string, unknown>) };
          const imgPath = String(obj._visionImagePath);
          const vPrompt = String(obj._visionPrompt || "请仔细检查这张审片拼图并修复发现的视觉问题。");
          delete obj._visionImagePath;
          delete obj._visionPrompt;
          if (!visionDisabled && fs.existsSync(imgPath)) {
            pendingVisionAttachments.push({ imagePath: imgPath, prompt: vPrompt });
          }
          toolOutput = obj;
        } else {
          toolOutput = rawOut;
        }
        ev.status = "done";
        ev.resultPreview = JSON.stringify(toolOutput).slice(0, 220);
      } catch (err) {
        const errMsg = err instanceof Error ? err.message : String(err);
        toolOutput = { error: errMsg };
        ev.status = "error";
        ev.resultPreview = errMsg.slice(0, 220);
      }

      params.emit({ type: "tool_end", event: { ...ev } });
      messages.push({
        role: "tool",
        tool_call_id: tc.id,
        content: JSON.stringify(toolOutput).slice(0, 6000),
      });
    }

    // Feed rendered PNG(s) directly to the Vision LLM so it inspects frames with its own eyes!
    for (const att of pendingVisionAttachments) {
      try {
        const b64 = fs.readFileSync(att.imagePath).toString("base64");
        params.emit({ type: "status", text: "AI 导演正在亲眼审视抽帧画面，检查构图与排版..." });
        messages.push({
          role: "user",
          content: [
            { type: "text", text: att.prompt },
            { type: "image_url", image_url: { url: `data:image/png;base64,${b64}` } },
          ],
        });
      } catch {}
    }
  }

  if (!finalText) {
    finalText = `已完成 ${toolEvents.length} 步工具编排，请在预览窗与时间轴查看最新画面！`;
  }

  deps.store.appendDirectorMessage({
    projectId: params.projectId,
    role: "assistant",
    content: finalText,
    toolEvents,
  });

  params.emit({ type: "assistant", content: finalText, toolEvents });
  return { content: finalText, toolEvents };
}
