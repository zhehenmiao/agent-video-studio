import crypto from "node:crypto";
import type { Actor, MediaAsset, TimelineProject } from "@studio/schema";
import { config } from "../config.js";
import type { AiMediaTaskRecord, StudioStore } from "../db.js";
import type { RealtimeHub } from "../hub.js";
import type { SettingsManager } from "../settings.js";
import { saveBufferAsProjectAsset } from "./asset-helpers.js";

export interface GenerateAiImageInput {
  projectId: string;
  prompt: string;
  provider?: "auto" | "openai" | "gemini";
  size?: string;
  aspectRatio?: string;
  model?: string;
  name?: string;
  actor?: Actor;
}

export interface GenerateAiVideoInput {
  projectId: string;
  prompt: string;
  provider?: "auto" | "veo" | "kling" | "seedance";
  aspectRatio?: "16:9" | "9:16" | "1:1";
  durationSec?: number;
  imageUrl?: string;
  model?: string;
  publicBaseUrl?: string;
  actor?: Actor;
}

/** Generate standard Kling HS256 JWT when AccessKey + SecretKey are provided instead of a relay API Key */
function buildKlingJwt(accessKey: string, secretKey: string): string {
  const b64url = (obj: unknown) =>
    Buffer.from(JSON.stringify(obj)).toString("base64url");
  const now = Math.floor(Date.now() / 1000);
  const header = b64url({ alg: "HS256", typ: "JWT" });
  const payload = b64url({ iss: accessKey, exp: now + 1800, nbf: now - 5 });
  const sig = crypto
    .createHmac("sha256", secretKey)
    .update(`${header}.${payload}`)
    .digest("base64url");
  return `${header}.${payload}.${sig}`;
}

export async function runGenerateAiImage(
  deps: { store: StudioStore; hub: RealtimeHub; settings: SettingsManager },
  input: GenerateAiImageInput,
): Promise<{
  task: AiMediaTaskRecord;
  asset: MediaAsset;
  project: TimelineProject;
}> {
  const project = deps.store.getProject(input.projectId);
  if (!project) throw new Error(`工程 "${input.projectId}" 不存在。`);
  const prompt = input.prompt.trim();
  if (!prompt) throw new Error("生图提示词不能为空。");

  const aiCfg = deps.settings.getEffective().aiMedia;
  let provider: "openai" | "gemini";
  if (input.provider === "openai" || input.provider === "gemini") {
    provider = input.provider;
  } else if (aiCfg.gemini.apiKey) {
    provider = "gemini";
  } else if (aiCfg.openaiImage.apiKey) {
    provider = "openai";
  } else {
    throw new Error("请先在「设置中心」配置 Gemini 或 OpenAI 兼容生图 API Key。");
  }

  const task = deps.store.createAiMediaTask({
    projectId: input.projectId,
    kind: "image",
    provider,
    status: "running",
    prompt,
    meta: { size: input.size, aspectRatio: input.aspectRatio },
  });

  try {
    let imageBuf: Buffer;
    let mimeType = "image/png";
    let ext = "png";

    if (provider === "openai") {
      if (!aiCfg.openaiImage.apiKey) {
        throw new Error("尚未配置 OpenAI 兼容生图 API Key。");
      }
      const base = aiCfg.openaiImage.apiBase.replace(/\/$/, "");
      const model = input.model || aiCfg.openaiImage.model || "gpt-image-1";
      const res = await fetch(`${base}/images/generations`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${aiCfg.openaiImage.apiKey}`,
        },
        body: JSON.stringify({
          model,
          prompt,
          size: input.size || "1536x1024",
          n: 1,
        }),
      });
      if (!res.ok) {
        const errText = (await res.text()).slice(0, 300);
        throw new Error(`AI 生图失败 (HTTP ${res.status}): ${errText || res.statusText}`);
      }
      const data = (await res.json()) as {
        data?: Array<{ b64_json?: string; url?: string }>;
      };
      const first = data.data?.[0];
      if (first?.b64_json) {
        imageBuf = Buffer.from(first.b64_json, "base64");
      } else if (first?.url) {
        const imgRes = await fetch(first.url);
        if (!imgRes.ok) throw new Error(`下载生成图片失败 (HTTP ${imgRes.status})`);
        mimeType = imgRes.headers.get("content-type")?.split(";")[0] || "image/png";
        ext = mimeType.includes("jpeg") ? "jpg" : mimeType.includes("webp") ? "webp" : "png";
        imageBuf = Buffer.from(await imgRes.arrayBuffer());
      } else {
        throw new Error("生图接口未返回有效图片数据。");
      }
    } else {
      if (!aiCfg.gemini.apiKey) {
        throw new Error("尚未配置 Gemini API Key。");
      }
      const base = aiCfg.gemini.apiBase.replace(/\/$/, "");
      const model = input.model || aiCfg.gemini.imageModel || "gemini-2.5-flash-image";
      const res = await fetch(
        `${base}/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(aiCfg.gemini.apiKey)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contents: [{ parts: [{ text: prompt }] }],
            generationConfig: {
              responseModalities: ["IMAGE", "TEXT"],
              ...(input.aspectRatio
                ? { imageConfig: { aspectRatio: input.aspectRatio } }
                : {}),
            },
          }),
        },
      );
      if (!res.ok) {
        const errText = (await res.text()).slice(0, 300);
        throw new Error(`Gemini 生图失败 (HTTP ${res.status}): ${errText || res.statusText}`);
      }
      const data = (await res.json()) as {
        candidates?: Array<{
          content?: {
            parts?: Array<{
              inlineData?: { mimeType?: string; data?: string };
              inline_data?: { mime_type?: string; data?: string };
            }>;
          };
        }>;
      };
      const parts = data.candidates?.[0]?.content?.parts ?? [];
      const imgPart = parts.find((p) => p.inlineData?.data || p.inline_data?.data);
      const b64 = imgPart?.inlineData?.data || imgPart?.inline_data?.data;
      if (!b64) throw new Error("Gemini 未返回图像数据，请检查模型名称与提示词。");
      mimeType = imgPart?.inlineData?.mimeType || imgPart?.inline_data?.mime_type || "image/png";
      ext = mimeType.includes("jpeg") ? "jpg" : mimeType.includes("webp") ? "webp" : "png";
      imageBuf = Buffer.from(b64, "base64");
    }

    const snippet = prompt.replace(/\s+/g, "").slice(0, 14) || "ai-image";
    const saved = await saveBufferAsProjectAsset({
      store: deps.store,
      hub: deps.hub,
      projectId: input.projectId,
      buffer: imageBuf,
      filename: `ai_img_${provider}_${Date.now().toString(36)}.${ext}`,
      displayName: input.name?.trim() || `AI生图-${provider}-${snippet}.${ext}`,
      mimeType,
      kind: "image",
      actor: input.actor ?? "agent",
      toolName: "ai_generate_image",
    });

    const updatedTask = deps.store.updateAiMediaTask(task.id, {
      status: "completed",
      resultAssetId: saved.asset.id,
      resultUrl: saved.asset.url,
    })!;

    return { task: updatedTask, asset: saved.asset, project: saved.project };
  } catch (err) {
    deps.store.updateAiMediaTask(task.id, {
      status: "failed",
      error: err instanceof Error ? err.message : String(err),
    });
    throw err;
  }
}

export async function runGenerateAiVideo(
  deps: { store: StudioStore; hub: RealtimeHub; settings: SettingsManager },
  input: GenerateAiVideoInput,
): Promise<{ task: AiMediaTaskRecord; webhookUrl: string }> {
  const project = deps.store.getProject(input.projectId);
  if (!project) throw new Error(`工程 "${input.projectId}" 不存在。`);
  const prompt = input.prompt.trim();
  if (!prompt) throw new Error("视频生成提示词不能为空。");

  const aiCfg = deps.settings.getEffective().aiMedia;
  let provider: "veo" | "kling" | "seedance";
  if (input.provider === "veo" || input.provider === "kling" || input.provider === "seedance") {
    provider = input.provider;
  } else if (aiCfg.seedance.apiKey) {
    provider = "seedance";
  } else if (aiCfg.kling.apiKey || (aiCfg.kling.accessKey && aiCfg.kling.secretKey)) {
    provider = "kling";
  } else if (aiCfg.gemini.apiKey) {
    provider = "veo";
  } else {
    throw new Error("请先在「设置中心」配置 Seedance、Kling 或 Google Veo API 凭证。");
  }

  const webhookSecret = crypto.randomBytes(12).toString("hex");
  const taskId = `aim_${Date.now().toString(36)}_${crypto.randomBytes(3).toString("hex")}`;
  const baseUrl = (input.publicBaseUrl || config.publicBaseUrl).replace(/\/$/, "");
  const webhookUrl = `${baseUrl}/api/v1/webhooks/ai-media/${taskId}?secret=${webhookSecret}`;

  deps.store.createAiMediaTask({
    id: taskId,
    projectId: input.projectId,
    kind: "video",
    provider,
    status: "queued",
    prompt,
    meta: {
      webhookSecret,
      webhookUrl,
      aspectRatio: input.aspectRatio ?? "16:9",
      durationSec: input.durationSec ?? 5,
    },
  });

  try {
    let externalTaskId: string | null = null;

    if (provider === "veo") {
      if (!aiCfg.gemini.apiKey) throw new Error("尚未配置 Gemini / Veo API Key。");
      const base = aiCfg.gemini.apiBase.replace(/\/$/, "");
      const model = input.model || aiCfg.gemini.veoModel || "veo-2.0-generate-001";
      const res = await fetch(
        `${base}/models/${encodeURIComponent(model)}:predictLongRunning?key=${encodeURIComponent(aiCfg.gemini.apiKey)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            instances: [{ prompt }],
            parameters: {
              aspectRatio: input.aspectRatio ?? "16:9",
              durationSeconds: input.durationSec ?? 5,
            },
          }),
        },
      );
      if (!res.ok) {
        const errText = (await res.text()).slice(0, 300);
        throw new Error(`Veo 提交失败 (HTTP ${res.status}): ${errText || res.statusText}`);
      }
      const data = (await res.json()) as { name?: string };
      externalTaskId = data.name ?? null;
    } else if (provider === "kling") {
      const authToken =
        aiCfg.kling.apiKey ||
        (aiCfg.kling.accessKey && aiCfg.kling.secretKey
          ? buildKlingJwt(aiCfg.kling.accessKey, aiCfg.kling.secretKey)
          : "");
      if (!authToken) throw new Error("尚未配置 Kling API Key 或 AccessKey/SecretKey。");
      const base = aiCfg.kling.apiBase.replace(/\/$/, "");
      const endpoint = input.imageUrl
        ? `${base}/v1/videos/image2video`
        : `${base}/v1/videos/text2video`;
      const res = await fetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({
          model_name: input.model || aiCfg.kling.model || "kling-v2-master",
          prompt,
          aspect_ratio: input.aspectRatio ?? "16:9",
          duration: String(input.durationSec ?? 5),
          ...(input.imageUrl ? { image: input.imageUrl } : {}),
          callback_url: webhookUrl,
        }),
      });
      if (!res.ok) {
        const errText = (await res.text()).slice(0, 300);
        throw new Error(`Kling 提交失败 (HTTP ${res.status}): ${errText || res.statusText}`);
      }
      const data = (await res.json()) as { data?: { task_id?: string }; task_id?: string };
      externalTaskId = data.data?.task_id ?? data.task_id ?? null;
    } else {
      if (!aiCfg.seedance.apiKey) throw new Error("尚未配置 Seedance / 火山方舟 API Key。");
      const base = aiCfg.seedance.apiBase.replace(/\/$/, "");
      const model = input.model || aiCfg.seedance.model || "doubao-seedance-1-0-pro-250528";
      const content: Array<Record<string, unknown>> = [
        {
          type: "text",
          text: `${prompt} --ratio ${input.aspectRatio ?? "16:9"} --dur ${input.durationSec ?? 5}`,
        },
      ];
      if (input.imageUrl) {
        content.push({ type: "image_url", image_url: { url: input.imageUrl } });
      }
      const res = await fetch(`${base}/contents/generations/tasks`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${aiCfg.seedance.apiKey}`,
        },
        body: JSON.stringify({
          model,
          content,
          callback_url: webhookUrl,
        }),
      });
      if (!res.ok) {
        const errText = (await res.text()).slice(0, 300);
        throw new Error(`Seedance 提交失败 (HTTP ${res.status}): ${errText || res.statusText}`);
      }
      const data = (await res.json()) as { id?: string; task_id?: string };
      externalTaskId = data.id ?? data.task_id ?? null;
    }

    const updated = deps.store.updateAiMediaTask(taskId, {
      status: "running",
      externalTaskId,
    })!;
    return { task: updated, webhookUrl };
  } catch (err) {
    deps.store.updateAiMediaTask(taskId, {
      status: "failed",
      error: err instanceof Error ? err.message : String(err),
    });
    throw err;
  }
}

async function ingestCompletedVideoUrl(
  deps: { store: StudioStore; hub: RealtimeHub },
  task: AiMediaTaskRecord,
  videoUrl: string,
  extraHeaders?: Record<string, string>,
): Promise<AiMediaTaskRecord> {
  const res = await fetch(videoUrl, { headers: extraHeaders });
  if (!res.ok) {
    throw new Error(`下载生成视频失败 (HTTP ${res.status})`);
  }
  const buf = Buffer.from(await res.arrayBuffer());
  const snippet = task.prompt.replace(/\s+/g, "").slice(0, 12) || "video";
  const saved = await saveBufferAsProjectAsset({
    store: deps.store,
    hub: deps.hub,
    projectId: task.projectId,
    buffer: buf,
    filename: `ai_vid_${task.provider}_${Date.now().toString(36)}.mp4`,
    displayName: `AI视频-${task.provider}-${snippet}.mp4`,
    mimeType: "video/mp4",
    kind: "video",
    actor: "agent",
    toolName: "ai_generate_video",
  });
  return deps.store.updateAiMediaTask(task.id, {
    status: "completed",
    resultAssetId: saved.asset.id,
    resultUrl: saved.asset.url,
    error: null,
  })!;
}

/** Handles public webhook callbacks from Kling / Seedance / external AI media relays */
export async function handleAiMediaWebhook(
  deps: { store: StudioStore; hub: RealtimeHub },
  taskId: string,
  secret: string | undefined,
  payload: Record<string, unknown>,
): Promise<AiMediaTaskRecord> {
  const task = deps.store.getAiMediaTask(taskId);
  if (!task) throw new Error(`AI 任务 "${taskId}" 不存在。`);
  const expectedSecret = String(task.meta.webhookSecret || "");
  if (expectedSecret && secret !== expectedSecret) {
    throw new Error("Webhook 签名校验失败。");
  }

  // Extract video URL across common provider callback formats (Kling, Seedance, generic)
  const dataObj = (payload.data ?? payload) as Record<string, unknown>;
  const taskResult = (dataObj.task_result ?? dataObj.content ?? dataObj) as Record<string, unknown>;
  const videos = Array.isArray(taskResult.videos) ? taskResult.videos : [];
  const firstVideo = (videos[0] ?? {}) as Record<string, unknown>;
  const videoUrl =
    (typeof payload.video_url === "string" && payload.video_url) ||
    (typeof dataObj.video_url === "string" && dataObj.video_url) ||
    (typeof taskResult.video_url === "string" && taskResult.video_url) ||
    (typeof firstVideo.url === "string" && firstVideo.url) ||
    "";

  const statusStr = String(
    payload.status ?? dataObj.task_status ?? dataObj.status ?? "",
  ).toLowerCase();

  if (videoUrl) {
    return ingestCompletedVideoUrl(deps, task, videoUrl);
  }
  if (["failed", "error", "canceled", "cancelled"].includes(statusStr)) {
    return deps.store.updateAiMediaTask(taskId, {
      status: "failed",
      error: String(payload.error ?? dataObj.task_status_msg ?? "上游视频生成失败"),
    })!;
  }
  return deps.store.updateAiMediaTask(taskId, {
    meta: { lastWebhookPayload: payload },
  })!;
}

/** Actively polls upstream provider status for an AI video task and auto-imports when ready */
export async function pollAiMediaTask(
  deps: { store: StudioStore; hub: RealtimeHub; settings: SettingsManager },
  taskId: string,
): Promise<AiMediaTaskRecord> {
  const task = deps.store.getAiMediaTask(taskId);
  if (!task) throw new Error(`AI 任务 "${taskId}" 不存在。`);
  if (task.status === "completed" || task.status === "failed" || !task.externalTaskId) {
    return task;
  }

  const aiCfg = deps.settings.getEffective().aiMedia;

  if (task.provider === "veo" && aiCfg.gemini.apiKey) {
    const base = aiCfg.gemini.apiBase.replace(/\/$/, "");
    const opName = task.externalTaskId.replace(/^\/+/, "");
    const res = await fetch(`${base}/${opName}?key=${encodeURIComponent(aiCfg.gemini.apiKey)}`);
    if (!res.ok) return task;
    const data = (await res.json()) as {
      done?: boolean;
      error?: { message?: string };
      response?: {
        generateVideoResponse?: {
          generatedSamples?: Array<{ video?: { uri?: string } }>;
        };
      };
    };
    if (data.error) {
      return deps.store.updateAiMediaTask(taskId, {
        status: "failed",
        error: data.error.message || "Veo 生成失败",
      })!;
    }
    const uri = data.response?.generateVideoResponse?.generatedSamples?.[0]?.video?.uri;
    if (data.done && uri) {
      const dlUrl = uri.includes("key=") ? uri : `${uri}${uri.includes("?") ? "&" : "?"}key=${encodeURIComponent(aiCfg.gemini.apiKey)}`;
      return ingestCompletedVideoUrl(deps, task, dlUrl);
    }
    return task;
  }

  if (task.provider === "seedance" && aiCfg.seedance.apiKey) {
    const base = aiCfg.seedance.apiBase.replace(/\/$/, "");
    const res = await fetch(`${base}/contents/generations/tasks/${encodeURIComponent(task.externalTaskId)}`, {
      headers: { Authorization: `Bearer ${aiCfg.seedance.apiKey}` },
    });
    if (!res.ok) return task;
    const data = (await res.json()) as {
      status?: string;
      content?: { video_url?: string };
      error?: { message?: string };
    };
    if (data.status === "succeeded" && data.content?.video_url) {
      return ingestCompletedVideoUrl(deps, task, data.content.video_url);
    }
    if (data.status === "failed") {
      return deps.store.updateAiMediaTask(taskId, {
        status: "failed",
        error: data.error?.message || "Seedance 生成失败",
      })!;
    }
    return task;
  }

  if (task.provider === "kling") {
    const authToken =
      aiCfg.kling.apiKey ||
      (aiCfg.kling.accessKey && aiCfg.kling.secretKey
        ? buildKlingJwt(aiCfg.kling.accessKey, aiCfg.kling.secretKey)
        : "");
    if (!authToken) return task;
    const base = aiCfg.kling.apiBase.replace(/\/$/, "");
    const res = await fetch(`${base}/v1/videos/text2video/${encodeURIComponent(task.externalTaskId)}`, {
      headers: { Authorization: `Bearer ${authToken}` },
    });
    if (!res.ok) return task;
    const data = (await res.json()) as {
      data?: {
        task_status?: string;
        task_status_msg?: string;
        task_result?: { videos?: Array<{ url?: string }> };
      };
    };
    const st = data.data?.task_status;
    const videoUrl = data.data?.task_result?.videos?.[0]?.url;
    if (st === "succeed" && videoUrl) {
      return ingestCompletedVideoUrl(deps, task, videoUrl);
    }
    if (st === "failed") {
      return deps.store.updateAiMediaTask(taskId, {
        status: "failed",
        error: data.data?.task_status_msg || "Kling 生成失败",
      })!;
    }
  }

  return task;
}
