import {
  CARD_CATALOG,
  getCardDefinition,
  getWorkflowDefinition,
  TimelineOperation,
  TimelineOperationSchema,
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
      name: "catalog_list_cards",
      description: "List all 30 built-in motion cards (including custom-tsx-card for live React/Remotion TSX coding).",
      parameters: { type: "object", properties: { category: { type: "string" } } },
    },
  },
  {
    type: "function",
    function: {
      name: "catalog_get_card_schema",
      description: "Get exact props schema and defaultProps for a specific motion card before adding/editing it.",
      parameters: {
        type: "object",
        properties: { cardId: { type: "string" } },
        required: ["cardId"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "project_get",
      description: "Read the latest state of the current video project (tracks, clips, assets, captions, markers, workflow).",
      parameters: { type: "object", properties: {} },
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
      name: "timeline_apply",
      description:
        "Apply one or a batch of atomic timeline operations (clip.add, clip.update, clip.delete, clip.split, clip.duplicate, track.upsert, project.updateMeta, markers.set, captions.set). For custom Remotion TSX animations, use clip.add with kind='motion-card', cardId='custom-tsx-card', props={ code, customData, preloadAssetIds }.",
      parameters: {
        type: "object",
        properties: {
          operation: {
            type: "object",
            description: "Single TimelineOperation or { type: 'batch', operations: [...] }",
          },
        },
        required: ["operation"],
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
];

function summarizeProjectForDirector(project: TimelineProject): string {
  const wf = getWorkflowDefinition(project.workflow?.workflowId);
  const tracksSummary = project.tracks.map((t) => ({
    id: t.id,
    name: t.name,
    type: t.type,
    locked: t.locked,
    clips: t.clips.map((c) => ({
      id: c.id,
      name: c.name,
      kind: c.kind,
      cardId: c.cardId,
      assetId: c.assetId,
      fromFrame: c.fromFrame,
      durationInFrames: c.durationInFrames,
      locked: c.locked,
    })),
  }));
  const assetsSummary = Object.values(project.assets).map((a) => ({
    id: a.id,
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
      },
      workflow: {
        id: wf.id,
        name: wf.name,
        brief: project.workflow?.brief ?? "",
        steps: project.workflow?.steps ?? {},
      },
      tracks: tracksSummary,
      assets: assetsSummary,
      captionCount: project.captions.length,
      markerCount: project.markers.length,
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
    case "catalog_list_cards": {
      const cat = typeof rawArgs.category === "string" ? rawArgs.category : "";
      const cards = cat ? CARD_CATALOG.filter((c) => c.category === cat) : CARD_CATALOG;
      return {
        cards: cards.map((c) => ({
          id: c.id,
          name: c.name,
          category: c.category,
          recommendedDurationSec: c.recommendedDurationSec,
          description: c.description,
        })),
      };
    }
    case "catalog_get_card_schema": {
      const card = getCardDefinition(String(rawArgs.cardId ?? ""));
      if (!card) throw new Error(`动效卡 "${rawArgs.cardId}" 不存在`);
      return { card };
    }
    case "project_get": {
      const p = deps.store.getProject(projectId);
      if (!p) throw new Error("工程不存在");
      return JSON.parse(summarizeProjectForDirector(p));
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
    case "timeline_apply": {
      const parsed = TimelineOperationSchema.parse(rawArgs.operation);
      return applyOp(parsed, parsed.type === "batch" ? "timeline_batch_apply" : parsed.type.replace(".", "_"));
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

  const systemPrompt = [
    `你是「Agent 视频制作台」的网页内置全自动 AI 视频导演与 Remotion TSX 动效工程师。请始终用简洁清晰的简体中文回复用户。`,
    `你拥有直接操控当前工程时间轴、调用配音/网页2x截图/免版权素材/AI生图/AI生视频/审片/剪映导出工具、以及通过 custom-tsx-card 直接编写标准 React/Remotion TSX 动效代码的全部权限。`,
    `重要原则：`,
    `1. 优先批量调用 timeline_apply({ operation: { type: "batch", operations: [...] } }) 一次性编排镜头，减少碎片历史。`,
    `2. 当需要定制高级动效或内置卡片无法表达时，大胆使用 cardId="custom-tsx-card" 直接编写标准 Remotion TSX（直接用注入的 spring/interpolate/Easing/Icons/globalFrame/beatIntensity/theme/rand/assetUrl，无需 import，严禁 @keyframes/transition/Math.random）。`,
    `3. 严禁修改或绕过用户已锁定的轨道或片段（locked: true）。`,
    `4. 推进工作流每一步时调用 workflow_update_step 更新进度条。`,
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

  for (let step = 0; step < maxSteps; step++) {
    params.emit({
      type: "status",
      text: step === 0 ? `正在结合「${fusedSkill.workflowName}」融合手册思考方案...` : `第 ${step + 1} 轮编排执行中...`,
    });

    const res = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${llmCfg.apiKey}`,
      },
      body: JSON.stringify({
        model: llmCfg.model || "gpt-4o",
        messages,
        tools: DIRECTOR_TOOLS,
        tool_choice: "auto",
        temperature: 0.4,
      }),
    });

    if (!res.ok) {
      const errTxt = (await res.text()).slice(0, 400);
      throw new Error(`AI 导演模型请求失败 (HTTP ${res.status}): ${errTxt || res.statusText}`);
    }

    const data = (await res.json()) as {
      choices?: Array<{
        message?: {
          role?: string;
          content?: string | null;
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
      tool_calls: toolCalls,
    });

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
        toolOutput = await executeDirectorTool(
          deps,
          params.projectId,
          toolName,
          parsedArgs,
          baseUrl,
        );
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
