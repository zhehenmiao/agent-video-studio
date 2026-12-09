import fs from "node:fs";
import path from "node:path";
import type { Actor, MediaAsset, TimelineOperation, TimelineProject, WordCaption } from "@studio/schema";
import type { StudioStore } from "../db.js";
import type { RealtimeHub } from "../hub.js";
import type { SettingsManager, TtsProviderId } from "../settings.js";
import {
  estimateMp3DurationSec,
  probeMediaFile,
  saveBufferAsProjectAsset,
} from "./asset-helpers.js";
import { synthesizeEdgeTtsV2 } from "./edge-tts-client.js";

export interface TtsSynthesizeInput {
  projectId: string;
  text: string;
  provider?: TtsProviderId;
  voice?: string;
  rate?: string;
  pitch?: string;
  /** BreezeBlue Voice Design / Voice Direction prompt */
  instructions?: string;
  /** BreezeBlue model_id / Fish model / OpenAI tts model */
  model?: string;
  /** Fish Audio reference_id or BreezeBlue saved voice_id */
  referenceId?: string;
  /** BreezeBlue guidance_scale (1.0 - 10.0) */
  guidanceScale?: number;
  /** Optional asset display name */
  name?: string;
  /** Whether to replace project.captions with aligned word captions (default true) */
  updateCaptions?: boolean;
  /** Whether to append audio clip to the audio track automatically (default true) */
  addToTimeline?: boolean;
  /** Start frame when adding to timeline (default 0) */
  startFrame?: number;
  actor?: Actor;
}

export interface TtsSynthesizeResult {
  provider: TtsProviderId;
  asset: MediaAsset;
  captions: WordCaption[];
  durationSec: number;
  captionMode: "exact-word-boundary" | "whisper-aligned" | "estimated-proportional";
  project: TimelineProject;
}

export const RECOMMENDED_EDGE_VOICES = [
  { id: "zh-CN-XiaoxiaoNeural", label: "晓晓（女声 · 温暖自然）", locale: "zh-CN" },
  { id: "zh-CN-YunxiNeural", label: "云希（男声 · 阳光解说）", locale: "zh-CN" },
  { id: "zh-CN-YunjianNeural", label: "云健（男声 · 沉稳播报）", locale: "zh-CN" },
  { id: "zh-CN-XiaoyiNeural", label: "晓伊（女声 · 活泼轻快）", locale: "zh-CN" },
  { id: "zh-CN-YunyangNeural", label: "云扬（男声 · 新闻专业）", locale: "zh-CN" },
  { id: "zh-TW-HsiaoChenNeural", label: "晓臻（台湾女声 · 亲切）", locale: "zh-TW" },
  { id: "en-US-AriaNeural", label: "Aria (English · Natural Female)", locale: "en-US" },
  { id: "en-US-GuyNeural", label: "Guy (English · Confident Male)", locale: "en-US" },
];

/**
 * Estimates comfortable word/chunk-level captions proportionally across a known audio duration
 * when a TTS backend returns raw audio without word boundaries.
 */
export function buildProportionalCaptions(
  rawText: string,
  durationSec: number,
  offsetMs = 0,
): WordCaption[] {
  const cleaned = rawText
    .replace(/\[[^\]]{1,12}\]/g, "") // strip BreezeBlue vocal tags like [笑], [叹气]
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned) return [];

  // Tokenize into natural CJK 2-4 char phrases or English words
  const tokens: Array<{ text: string; weight: number }> = [];
  const rawSegments = cleaned.match(/[\u4e00-\u9fff]+|[A-Za-z0-9'-]+|[，。！？；、,.!?;:]/g) ?? [
    cleaned,
  ];

  for (const seg of rawSegments) {
    if (/^[，。！？；、,.!?;:]$/.test(seg)) {
      if (tokens.length > 0) {
        tokens[tokens.length - 1].weight += /[。！？.!?]/.test(seg) ? 2.4 : 1.2;
      }
      continue;
    }
    if (/^[\u4e00-\u9fff]+$/.test(seg)) {
      // Split long CJK runs into readable 2-3 char cadence chunks for word-sync captions
      for (let i = 0; i < seg.length; ) {
        const remaining = seg.length - i;
        const step = remaining === 4 ? 2 : remaining >= 3 ? 2 : remaining;
        const chunk = seg.slice(i, i + step);
        tokens.push({ text: chunk, weight: chunk.length });
        i += step;
      }
    } else {
      tokens.push({ text: seg, weight: Math.max(1.4, seg.length * 0.45) });
    }
  }

  const totalWeight = tokens.reduce((acc, t) => acc + t.weight, 0) || 1;
  const totalMs = Math.max(400, Math.round(durationSec * 1000));
  let cursor = offsetMs;

  return tokens.map((tok, idx) => {
    const startMs = Math.round(cursor);
    const sliceMs = (tok.weight / totalWeight) * totalMs;
    cursor += sliceMs;
    const endMs =
      idx === tokens.length - 1
        ? Math.round(offsetMs + totalMs)
        : Math.max(startMs + 80, Math.round(cursor));
    return {
      text: tok.text,
      startMs,
      endMs,
    };
  });
}

async function synthesizeWithEdge(
  text: string,
  options: { voice: string; rate?: string; pitch?: string },
): Promise<{
  buffer: Buffer;
  mimeType: string;
  ext: string;
  captions: WordCaption[];
  durationSec?: number;
}> {
  const out = await synthesizeEdgeTtsV2({
    text,
    voice: options.voice || "zh-CN-XiaoxiaoNeural",
    rate: options.rate,
    pitch: options.pitch,
    timeoutMs: 20_000,
  });
  return {
    buffer: out.buffer,
    mimeType: "audio/mpeg",
    ext: "mp3",
    captions: out.captions,
    durationSec: out.durationSec,
  };
}

async function synthesizeWithBreezeBlue(
  text: string,
  settings: ReturnType<SettingsManager["getEffective"]>["tts"]["breezeblue"],
  input: TtsSynthesizeInput,
): Promise<{ buffer: Buffer; mimeType: string; ext: string }> {
  if (!settings.apiKey) {
    throw new Error("尚未配置 BreezeBlue API Key，请先在「设置中心」填写。");
  }
  const base = settings.apiBase.replace(/\/$/, "");
  const voiceId = (input.referenceId || input.voice || settings.defaultVoiceId || "").trim();
  const modelId = (input.model || settings.defaultModel || "breeze-tts-2").trim();
  const instructions = (input.instructions || settings.defaultInstructions || "").trim();
  const guidanceScale = input.guidanceScale ?? 4.0;

  // Support both Voice Clone/Saved Voice streaming endpoint and Voice Design /audio/speech endpoint
  const useVoiceEndpoint = Boolean(voiceId && !voiceId.startsWith("design:"));
  const endpoint = useVoiceEndpoint
    ? `${base}/text-to-speech/${encodeURIComponent(voiceId)}/stream`
    : `${base}/audio/speech`;

  const payload: Record<string, unknown> = {
    model_id: modelId,
    model: modelId,
    text,
    input: text,
    ...(instructions ? { instructions } : {}),
    voice_settings: { guidance_scale: guidanceScale },
  };
  if (useVoiceEndpoint) {
    payload.voice_id = voiceId;
  }

  const res = await fetch(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "xi-api-key": settings.apiKey,
      Authorization: `Bearer ${settings.apiKey}`,
    },
    body: JSON.stringify(payload),
  });

  if (!res.ok) {
    const errText = (await res.text()).slice(0, 300);
    throw new Error(`BreezeBlue 合成失败 (HTTP ${res.status}): ${errText || res.statusText}`);
  }

  const contentType = res.headers.get("content-type") || "audio/mpeg";
  const ext = contentType.includes("wav")
    ? "wav"
    : contentType.includes("ogg")
      ? "ogg"
      : "mp3";
  const buffer = Buffer.from(await res.arrayBuffer());
  if (buffer.length === 0) throw new Error("BreezeBlue 返回空音频。");
  return { buffer, mimeType: contentType.split(";")[0], ext };
}

async function synthesizeWithFishAudio(
  text: string,
  settings: ReturnType<SettingsManager["getEffective"]>["tts"]["fish"],
  input: TtsSynthesizeInput,
): Promise<{ buffer: Buffer; mimeType: string; ext: string }> {
  if (!settings.apiKey) {
    throw new Error("尚未配置 Fish Audio API Key，请先在「设置中心」填写。");
  }
  const base = settings.apiBase.replace(/\/$/, "");
  const referenceId = (input.referenceId || input.voice || settings.defaultReferenceId || "").trim();
  const model = (input.model || settings.defaultModel || "speech-1.6").trim();

  const res = await fetch(`${base}/v1/tts`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${settings.apiKey}`,
      model,
    },
    body: JSON.stringify({
      text,
      format: "mp3",
      ...(referenceId ? { reference_id: referenceId } : {}),
    }),
  });

  if (!res.ok) {
    const errText = (await res.text()).slice(0, 300);
    throw new Error(`Fish Audio 合成失败 (HTTP ${res.status}): ${errText || res.statusText}`);
  }
  const buffer = Buffer.from(await res.arrayBuffer());
  if (buffer.length === 0) throw new Error("Fish Audio 返回空音频。");
  return { buffer, mimeType: "audio/mpeg", ext: "mp3" };
}

async function synthesizeWithOpenAI(
  text: string,
  settings: ReturnType<SettingsManager["getEffective"]>["tts"]["openai"],
  input: TtsSynthesizeInput,
): Promise<{ buffer: Buffer; mimeType: string; ext: string }> {
  if (!settings.apiKey) {
    throw new Error("尚未配置 OpenAI 兼容 TTS API Key，请先在「设置中心」填写。");
  }
  const base = settings.apiBase.replace(/\/$/, "");
  const model = (input.model || settings.ttsModel || "gpt-4o-mini-tts").trim();
  const voice = (input.voice || settings.ttsVoice || "alloy").trim();

  const res = await fetch(`${base}/audio/speech`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${settings.apiKey}`,
    },
    body: JSON.stringify({
      model,
      voice,
      input: text,
      response_format: "mp3",
      ...(input.instructions ? { instructions: input.instructions } : {}),
    }),
  });

  if (!res.ok) {
    const errText = (await res.text()).slice(0, 300);
    throw new Error(`OpenAI 兼容 TTS 合成失败 (HTTP ${res.status}): ${errText || res.statusText}`);
  }
  const buffer = Buffer.from(await res.arrayBuffer());
  if (buffer.length === 0) throw new Error("TTS 接口返回空音频。");
  return { buffer, mimeType: "audio/mpeg", ext: "mp3" };
}

export async function transcribeBufferWithWhisper(
  buffer: Buffer,
  filename: string,
  settings: ReturnType<SettingsManager["getEffective"]>["tts"]["openai"],
  language?: string,
): Promise<{ text: string; captions: WordCaption[]; durationSec?: number }> {
  if (!settings.apiKey) {
    throw new Error("尚未配置 OpenAI 兼容 Whisper API Key，请先在「设置中心」填写。");
  }
  const base = settings.apiBase.replace(/\/$/, "");
  const form = new FormData();
  const blob = new Blob([new Uint8Array(buffer)], { type: "audio/mpeg" });
  form.append("file", blob, filename || "narration.mp3");
  form.append("model", settings.whisperModel || "whisper-1");
  form.append("response_format", "verbose_json");
  form.append("timestamp_granularities[]", "word");
  form.append("timestamp_granularities[]", "segment");
  if (language) form.append("language", language);

  const res = await fetch(`${base}/audio/transcriptions`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${settings.apiKey}`,
    },
    body: form,
  });

  if (!res.ok) {
    const errText = (await res.text()).slice(0, 300);
    throw new Error(`Whisper 转写失败 (HTTP ${res.status}): ${errText || res.statusText}`);
  }

  const data = (await res.json()) as {
    text?: string;
    duration?: number;
    words?: Array<{ word: string; start: number; end: number }>;
    segments?: Array<{ text: string; start: number; end: number }>;
  };

  let captions: WordCaption[] = [];
  if (Array.isArray(data.words) && data.words.length > 0) {
    captions = data.words
      .filter((w) => w.word && w.word.trim())
      .map((w) => ({
        text: w.word.trim(),
        startMs: Math.max(0, Math.round(w.start * 1000)),
        endMs: Math.max(Math.round(w.start * 1000) + 60, Math.round(w.end * 1000)),
      }));
  } else if (Array.isArray(data.segments) && data.segments.length > 0) {
    for (const seg of data.segments) {
      const segDur = Math.max(0.2, seg.end - seg.start);
      captions.push(...buildProportionalCaptions(seg.text, segDur, Math.round(seg.start * 1000)));
    }
  } else if (data.text) {
    captions = buildProportionalCaptions(data.text, data.duration ?? 5);
  }

  return {
    text: data.text ?? captions.map((c) => c.text).join(""),
    captions,
    durationSec: data.duration,
  };
}

export async function runTtsSynthesize(
  deps: { store: StudioStore; hub: RealtimeHub; settings: SettingsManager },
  input: TtsSynthesizeInput,
): Promise<TtsSynthesizeResult> {
  const project = deps.store.getProject(input.projectId);
  if (!project) throw new Error(`工程 "${input.projectId}" 不存在。`);
  const text = input.text.trim();
  if (!text) throw new Error("配音文案不能为空。");

  const effective = deps.settings.getEffective();
  const provider: TtsProviderId = input.provider ?? effective.tts.defaultProvider ?? "edge";

  let audioBuf: Buffer;
  let mimeType = "audio/mpeg";
  let ext = "mp3";
  let captions: WordCaption[] = [];
  let exactDurationSec: number | undefined;
  let captionMode: TtsSynthesizeResult["captionMode"] = "estimated-proportional";

  if (provider === "edge") {
    const out = await synthesizeWithEdge(text, {
      voice: input.voice || effective.tts.edge.defaultVoice || "zh-CN-XiaoxiaoNeural",
      rate: input.rate,
      pitch: input.pitch,
    });
    audioBuf = out.buffer;
    mimeType = out.mimeType;
    ext = out.ext;
    exactDurationSec = out.durationSec;
    if (out.captions.length > 0) {
      captions = out.captions;
      captionMode = "exact-word-boundary";
    }
  } else if (provider === "breezeblue") {
    const out = await synthesizeWithBreezeBlue(text, effective.tts.breezeblue, input);
    audioBuf = out.buffer;
    mimeType = out.mimeType;
    ext = out.ext;
  } else if (provider === "fish") {
    const out = await synthesizeWithFishAudio(text, effective.tts.fish, input);
    audioBuf = out.buffer;
    mimeType = out.mimeType;
    ext = out.ext;
  } else {
    const out = await synthesizeWithOpenAI(text, effective.tts.openai, input);
    audioBuf = out.buffer;
    mimeType = out.mimeType;
    ext = out.ext;
  }

  const snippet = text.replace(/\s+/g, "").slice(0, 14) || "voiceover";
  const displayName = input.name?.trim() || `AI配音-${provider}-${snippet}.${ext}`;
  const filename = `tts_${provider}_${Date.now().toString(36)}.${ext}`;

  const saved = await saveBufferAsProjectAsset({
    store: deps.store,
    hub: deps.hub,
    projectId: input.projectId,
    buffer: audioBuf,
    filename,
    displayName,
    mimeType,
    kind: "audio",
    durationSec: exactDurationSec,
    actor: input.actor ?? "agent",
    toolName: "tts_synthesize",
  });

  const durationSec =
    saved.asset.durationSec ??
    exactDurationSec ??
    estimateMp3DurationSec(audioBuf.length, provider === "edge" ? 48 : 96);

  // Align captions if provider didn't return exact boundaries
  const startOffsetMs = Math.round(((input.startFrame ?? 0) / project.meta.fps) * 1000);
  if (captions.length === 0) {
    captions = buildProportionalCaptions(text, durationSec, startOffsetMs);
    captionMode = "estimated-proportional";
  } else if (startOffsetMs > 0) {
    captions = captions.map((c) => ({
      ...c,
      startMs: c.startMs + startOffsetMs,
      endMs: c.endMs + startOffsetMs,
    }));
  }

  let latestProject = saved.project;
  const ops: TimelineOperation[] = [];

  if (input.updateCaptions !== false && captions.length > 0) {
    ops.push({ type: "captions.set", captions });
  }

  if (input.addToTimeline !== false) {
    const audioTrack =
      latestProject.tracks.find((t) => t.type === "audio" && !t.locked) ??
      latestProject.tracks.find((t) => !t.locked);
    if (audioTrack) {
      const fromFrame = Math.max(0, input.startFrame ?? 0);
      const durationInFrames = Math.max(15, Math.ceil(durationSec * latestProject.meta.fps));
      ops.push({
        type: "clip.add",
        trackId: audioTrack.id,
        clip: {
          name: displayName,
          kind: "audio",
          assetId: saved.asset.id,
          fromFrame,
          durationInFrames,
          props: {},
          volume: 1,
          fadeInFrames: 4,
          fadeOutFrames: 6,
        },
      });
    }
  }

  if (ops.length > 0) {
    const applied = deps.store.applyOperation(
      input.projectId,
      ops.length === 1 ? ops[0] : { type: "batch", operations: ops },
      input.actor ?? "agent",
      "tts_synthesize",
    );
    deps.hub.broadcastProject(applied.project, applied.entry);
    latestProject = applied.project;
  }

  return {
    provider,
    asset: { ...saved.asset, durationSec },
    captions,
    durationSec,
    captionMode,
    project: latestProject,
  };
}

export async function runTranscribeAsset(
  deps: { store: StudioStore; hub: RealtimeHub; settings: SettingsManager },
  input: {
    projectId: string;
    assetId: string;
    language?: string;
    updateCaptions?: boolean;
    actor?: Actor;
  },
): Promise<{
  text: string;
  captions: WordCaption[];
  durationSec?: number;
  project: TimelineProject;
}> {
  const project = deps.store.getProject(input.projectId);
  if (!project) throw new Error(`工程 "${input.projectId}" 不存在。`);
  const asset = project.assets[input.assetId];
  if (!asset) throw new Error(`素材 "${input.assetId}" 不存在。`);
  if (!asset.localPath || !fs.existsSync(asset.localPath)) {
    throw new Error(`素材 "${asset.name}" 本地文件不可访问，无法转写。`);
  }

  const buffer = fs.readFileSync(asset.localPath);
  const probed = await probeMediaFile(asset.localPath);
  const effective = deps.settings.getEffective();
  const result = await transcribeBufferWithWhisper(
    buffer,
    path.basename(asset.localPath),
    effective.tts.openai,
    input.language,
  );

  let latestProject = project;
  if (input.updateCaptions !== false && result.captions.length > 0) {
    const applied = deps.store.applyOperation(
      input.projectId,
      { type: "captions.set", captions: result.captions },
      input.actor ?? "agent",
      "caption_transcribe_asset",
    );
    deps.hub.broadcastProject(applied.project, applied.entry);
    latestProject = applied.project;
  }

  return {
    text: result.text,
    captions: result.captions,
    durationSec: result.durationSec ?? probed.durationSec ?? asset.durationSec,
    project: latestProject,
  };
}
