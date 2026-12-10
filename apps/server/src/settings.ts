import type { StudioStore } from "./db.js";

export type TtsProviderId = "edge" | "breezeblue" | "fish" | "openai";
export type SettingsTestProviderId =
  | "edge"
  | "breezeblue"
  | "fish"
  | "openai"
  | "pexels"
  | "pixabay"
  | "freesound"
  | "openaiImage"
  | "gemini"
  | "kling"
  | "seedance"
  | "director"
  | "lan";

export type ReasoningEffortLevel = "" | "off" | "low" | "medium" | "high" | "max";

const VALID_REASONING_EFFORTS = new Set<string>(["", "off", "low", "medium", "high", "max"]);

export interface StudioProviderSettings {
  network: {
    lanBaseUrl: string;
    publicBaseUrl: string;
    preferLan: boolean;
  };
  director: {
    apiBase: string;
    apiKey: string;
    model: string;
    maxSteps: number;
    reasoningEffort: ReasoningEffortLevel;
  };
  tts: {
    defaultProvider: TtsProviderId;
    edge: {
      defaultVoice: string;
    };
    breezeblue: {
      apiBase: string;
      apiKey: string;
      defaultModel: string;
      defaultVoiceId: string;
      defaultInstructions: string;
    };
    fish: {
      apiBase: string;
      apiKey: string;
      defaultReferenceId: string;
      defaultModel: string;
    };
    openai: {
      apiBase: string;
      apiKey: string;
      ttsModel: string;
      ttsVoice: string;
      whisperModel: string;
    };
  };
  stock: {
    pexels: {
      apiKey: string;
    };
    pixabay: {
      apiKey: string;
    };
    freesound: {
      apiKey: string;
    };
  };
  aiMedia: {
    openaiImage: {
      apiBase: string;
      apiKey: string;
      model: string;
    };
    gemini: {
      apiBase: string;
      apiKey: string;
      imageModel: string;
      veoModel: string;
    };
    kling: {
      apiBase: string;
      apiKey: string;
      accessKey: string;
      secretKey: string;
      model: string;
    };
    seedance: {
      apiBase: string;
      apiKey: string;
      model: string;
    };
  };
}

const SETTINGS_KEY = "providers_v1";
const MASK_PREFIX = "••••••••";

function envStr(name: string, fallback = ""): string {
  return (process.env[name] || fallback).trim();
}

export function getEnvDefaultSettings(): StudioProviderSettings {
  return {
    network: {
      lanBaseUrl: envStr("LAN_BASE_URL").replace(/\/+$/, ""),
      publicBaseUrl: envStr("PUBLIC_BASE_URL").replace(/\/+$/, ""),
      preferLan: envStr("PREFER_LAN", "true").toLowerCase() !== "false",
    },
    director: {
      apiBase: envStr("DIRECTOR_LLM_API_BASE", envStr("OPENAI_API_BASE", "https://api.openai.com/v1")),
      apiKey: envStr("DIRECTOR_LLM_API_KEY", envStr("OPENAI_API_KEY")),
      model: envStr("DIRECTOR_LLM_MODEL", "gpt-4o"),
      maxSteps: Math.max(3, Math.min(25, Number(process.env.DIRECTOR_LLM_MAX_STEPS || 12))),
      reasoningEffort: (VALID_REASONING_EFFORTS.has(envStr("DIRECTOR_LLM_REASONING_EFFORT"))
        ? envStr("DIRECTOR_LLM_REASONING_EFFORT")
        : "") as ReasoningEffortLevel,
    },
    tts: {
      defaultProvider: (envStr("DEFAULT_TTS_PROVIDER", "edge") as TtsProviderId) || "edge",
      edge: {
        defaultVoice: envStr("EDGE_TTS_VOICE", "zh-CN-XiaoxiaoNeural"),
      },
      breezeblue: {
        apiBase: envStr("BREEZEBLUE_API_BASE", "https://api.breeze.blue/v1"),
        apiKey: envStr("BREEZEBLUE_API_KEY"),
        defaultModel: envStr("BREEZEBLUE_TTS_MODEL", "breeze-tts-2"),
        defaultVoiceId: envStr("BREEZEBLUE_VOICE_ID"),
        defaultInstructions: envStr(
          "BREEZEBLUE_INSTRUCTIONS",
          "声音温暖自然、咬字清晰、节奏流畅，适合中文科技与产品讲解。",
        ),
      },
      fish: {
        apiBase: envStr("FISH_AUDIO_API_BASE", "https://api.fish.audio"),
        apiKey: envStr("FISH_AUDIO_API_KEY"),
        defaultReferenceId: envStr("FISH_AUDIO_REFERENCE_ID"),
        defaultModel: envStr("FISH_AUDIO_MODEL", "speech-1.6"),
      },
      openai: {
        apiBase: envStr("OPENAI_API_BASE", "https://api.openai.com/v1"),
        apiKey: envStr("OPENAI_API_KEY"),
        ttsModel: envStr("OPENAI_TTS_MODEL", "gpt-4o-mini-tts"),
        ttsVoice: envStr("OPENAI_TTS_VOICE", "alloy"),
        whisperModel: envStr("OPENAI_WHISPER_MODEL", "whisper-1"),
      },
    },
    stock: {
      pexels: {
        apiKey: envStr("PEXELS_API_KEY"),
      },
      pixabay: {
        apiKey: envStr("PIXABAY_API_KEY"),
      },
      freesound: {
        apiKey: envStr("FREESOUND_API_KEY"),
      },
    },
    aiMedia: {
      openaiImage: {
        apiBase: envStr("OPENAI_IMAGE_API_BASE", envStr("OPENAI_API_BASE", "https://api.openai.com/v1")),
        apiKey: envStr("OPENAI_IMAGE_API_KEY", envStr("OPENAI_API_KEY")),
        model: envStr("OPENAI_IMAGE_MODEL", "gpt-image-1"),
      },
      gemini: {
        apiBase: envStr("GEMINI_API_BASE", "https://generativelanguage.googleapis.com/v1beta"),
        apiKey: envStr("GEMINI_API_KEY"),
        imageModel: envStr("GEMINI_IMAGE_MODEL", "gemini-2.5-flash-image"),
        veoModel: envStr("GEMINI_VEO_MODEL", "veo-2.0-generate-001"),
      },
      kling: {
        apiBase: envStr("KLING_API_BASE", "https://api.klingai.com"),
        apiKey: envStr("KLING_API_KEY"),
        accessKey: envStr("KLING_ACCESS_KEY"),
        secretKey: envStr("KLING_SECRET_KEY"),
        model: envStr("KLING_MODEL", "kling-v2-master"),
      },
      seedance: {
        apiBase: envStr("SEEDANCE_API_BASE", "https://ark.cn-beijing.volces.com/api/v3"),
        apiKey: envStr("SEEDANCE_API_KEY", envStr("ARK_API_KEY")),
        model: envStr("SEEDANCE_MODEL", "doubao-seedance-1-0-pro-250528"),
      },
    },
  };
}

function isMaskedSecret(val: unknown): boolean {
  return typeof val === "string" && val.startsWith(MASK_PREFIX);
}

export function maskSecret(secret: string): string {
  const s = secret.trim();
  if (!s) return "";
  if (s.length <= 6) return `${MASK_PREFIX}${s.slice(-2)}`;
  return `${MASK_PREFIX}${s.slice(-4)}`;
}

function mergeLeafString(
  current: string,
  incoming: unknown,
  isSecret = false,
): string {
  if (incoming === undefined) return current;
  if (incoming === null) return "";
  if (typeof incoming !== "string") return current;
  if (isSecret && isMaskedSecret(incoming)) return current;
  return incoming.trim();
}

function deepMergeSettings(
  base: StudioProviderSettings,
  patch: Record<string, unknown> | null | undefined,
): StudioProviderSettings {
  if (!patch || typeof patch !== "object") return structuredClone(base);
  const next = structuredClone(base);

  const pNet = (patch.network ?? {}) as Record<string, unknown>;
  next.network.lanBaseUrl = mergeLeafString(next.network.lanBaseUrl, pNet.lanBaseUrl).replace(/\/+$/, "");
  next.network.publicBaseUrl = mergeLeafString(next.network.publicBaseUrl, pNet.publicBaseUrl).replace(/\/+$/, "");
  if (typeof pNet.preferLan === "boolean") {
    next.network.preferLan = pNet.preferLan;
  }

  const pDir = (patch.director ?? {}) as Record<string, unknown>;
  next.director.apiBase = mergeLeafString(next.director.apiBase, pDir.apiBase);
  next.director.apiKey = mergeLeafString(next.director.apiKey, pDir.apiKey, true);
  next.director.model = mergeLeafString(next.director.model, pDir.model);
  if (typeof pDir.maxSteps === "number" && Number.isFinite(pDir.maxSteps)) {
    next.director.maxSteps = Math.max(3, Math.min(25, Math.round(pDir.maxSteps)));
  }
  if (typeof pDir.reasoningEffort === "string" && VALID_REASONING_EFFORTS.has(pDir.reasoningEffort)) {
    next.director.reasoningEffort = pDir.reasoningEffort as ReasoningEffortLevel;
  }

  const pTts = (patch.tts ?? {}) as Record<string, unknown>;
  if (typeof pTts.defaultProvider === "string") {
    if (["edge", "breezeblue", "fish", "openai"].includes(pTts.defaultProvider)) {
      next.tts.defaultProvider = pTts.defaultProvider as TtsProviderId;
    }
  }

  const pEdge = (pTts.edge ?? {}) as Record<string, unknown>;
  next.tts.edge.defaultVoice = mergeLeafString(next.tts.edge.defaultVoice, pEdge.defaultVoice);

  const pBreeze = (pTts.breezeblue ?? {}) as Record<string, unknown>;
  next.tts.breezeblue.apiBase = mergeLeafString(next.tts.breezeblue.apiBase, pBreeze.apiBase);
  next.tts.breezeblue.apiKey = mergeLeafString(next.tts.breezeblue.apiKey, pBreeze.apiKey, true);
  next.tts.breezeblue.defaultModel = mergeLeafString(next.tts.breezeblue.defaultModel, pBreeze.defaultModel);
  next.tts.breezeblue.defaultVoiceId = mergeLeafString(next.tts.breezeblue.defaultVoiceId, pBreeze.defaultVoiceId);
  next.tts.breezeblue.defaultInstructions = mergeLeafString(
    next.tts.breezeblue.defaultInstructions,
    pBreeze.defaultInstructions,
  );

  const pFish = (pTts.fish ?? {}) as Record<string, unknown>;
  next.tts.fish.apiBase = mergeLeafString(next.tts.fish.apiBase, pFish.apiBase);
  next.tts.fish.apiKey = mergeLeafString(next.tts.fish.apiKey, pFish.apiKey, true);
  next.tts.fish.defaultReferenceId = mergeLeafString(next.tts.fish.defaultReferenceId, pFish.defaultReferenceId);
  next.tts.fish.defaultModel = mergeLeafString(next.tts.fish.defaultModel, pFish.defaultModel);

  const pOpenai = (pTts.openai ?? {}) as Record<string, unknown>;
  next.tts.openai.apiBase = mergeLeafString(next.tts.openai.apiBase, pOpenai.apiBase);
  next.tts.openai.apiKey = mergeLeafString(next.tts.openai.apiKey, pOpenai.apiKey, true);
  next.tts.openai.ttsModel = mergeLeafString(next.tts.openai.ttsModel, pOpenai.ttsModel);
  next.tts.openai.ttsVoice = mergeLeafString(next.tts.openai.ttsVoice, pOpenai.ttsVoice);
  next.tts.openai.whisperModel = mergeLeafString(next.tts.openai.whisperModel, pOpenai.whisperModel);

  const pStock = (patch.stock ?? {}) as Record<string, unknown>;
  const pPexels = (pStock.pexels ?? {}) as Record<string, unknown>;
  next.stock.pexels.apiKey = mergeLeafString(next.stock.pexels.apiKey, pPexels.apiKey, true);
  const pPixabay = (pStock.pixabay ?? {}) as Record<string, unknown>;
  next.stock.pixabay.apiKey = mergeLeafString(next.stock.pixabay.apiKey, pPixabay.apiKey, true);
  const pFreesound = (pStock.freesound ?? {}) as Record<string, unknown>;
  next.stock.freesound.apiKey = mergeLeafString(next.stock.freesound.apiKey, pFreesound.apiKey, true);

  const pAi = (patch.aiMedia ?? {}) as Record<string, unknown>;
  const pOpenaiImg = (pAi.openaiImage ?? {}) as Record<string, unknown>;
  next.aiMedia.openaiImage.apiBase = mergeLeafString(next.aiMedia.openaiImage.apiBase, pOpenaiImg.apiBase);
  next.aiMedia.openaiImage.apiKey = mergeLeafString(next.aiMedia.openaiImage.apiKey, pOpenaiImg.apiKey, true);
  next.aiMedia.openaiImage.model = mergeLeafString(next.aiMedia.openaiImage.model, pOpenaiImg.model);

  const pGemini = (pAi.gemini ?? {}) as Record<string, unknown>;
  next.aiMedia.gemini.apiBase = mergeLeafString(next.aiMedia.gemini.apiBase, pGemini.apiBase);
  next.aiMedia.gemini.apiKey = mergeLeafString(next.aiMedia.gemini.apiKey, pGemini.apiKey, true);
  next.aiMedia.gemini.imageModel = mergeLeafString(next.aiMedia.gemini.imageModel, pGemini.imageModel);
  next.aiMedia.gemini.veoModel = mergeLeafString(next.aiMedia.gemini.veoModel, pGemini.veoModel);

  const pKling = (pAi.kling ?? {}) as Record<string, unknown>;
  next.aiMedia.kling.apiBase = mergeLeafString(next.aiMedia.kling.apiBase, pKling.apiBase);
  next.aiMedia.kling.apiKey = mergeLeafString(next.aiMedia.kling.apiKey, pKling.apiKey, true);
  next.aiMedia.kling.accessKey = mergeLeafString(next.aiMedia.kling.accessKey, pKling.accessKey, true);
  next.aiMedia.kling.secretKey = mergeLeafString(next.aiMedia.kling.secretKey, pKling.secretKey, true);
  next.aiMedia.kling.model = mergeLeafString(next.aiMedia.kling.model, pKling.model);

  const pSeedance = (pAi.seedance ?? {}) as Record<string, unknown>;
  next.aiMedia.seedance.apiBase = mergeLeafString(next.aiMedia.seedance.apiBase, pSeedance.apiBase);
  next.aiMedia.seedance.apiKey = mergeLeafString(next.aiMedia.seedance.apiKey, pSeedance.apiKey, true);
  next.aiMedia.seedance.model = mergeLeafString(next.aiMedia.seedance.model, pSeedance.model);

  return next;
}

export class SettingsManager {
  constructor(private readonly store: StudioStore) {}

  getEffective(): StudioProviderSettings {
    const envDefaults = getEnvDefaultSettings();
    const saved = this.store.getSettingRaw(SETTINGS_KEY) as Record<string, unknown> | null;
    return deepMergeSettings(envDefaults, saved);
  }

  update(patch: Record<string, unknown>): StudioProviderSettings {
    const current = this.getEffective();
    const next = deepMergeSettings(current, patch);
    this.store.setSettingRaw(SETTINGS_KEY, next);
    return next;
  }

  getSanitizedForClient() {
    const s = this.getEffective();
    return {
      network: {
        lanBaseUrl: s.network.lanBaseUrl,
        publicBaseUrl: s.network.publicBaseUrl,
        preferLan: s.network.preferLan,
        configured: Boolean(s.network.lanBaseUrl),
      },
      director: {
        apiBase: s.director.apiBase,
        apiKey: maskSecret(s.director.apiKey),
        configured: Boolean(s.director.apiKey),
        model: s.director.model,
        maxSteps: s.director.maxSteps,
        reasoningEffort: s.director.reasoningEffort,
      },
      tts: {
        defaultProvider: s.tts.defaultProvider,
        edge: { ...s.tts.edge, configured: true },
        breezeblue: {
          apiBase: s.tts.breezeblue.apiBase,
          apiKey: maskSecret(s.tts.breezeblue.apiKey),
          configured: Boolean(s.tts.breezeblue.apiKey),
          defaultModel: s.tts.breezeblue.defaultModel,
          defaultVoiceId: s.tts.breezeblue.defaultVoiceId,
          defaultInstructions: s.tts.breezeblue.defaultInstructions,
        },
        fish: {
          apiBase: s.tts.fish.apiBase,
          apiKey: maskSecret(s.tts.fish.apiKey),
          configured: Boolean(s.tts.fish.apiKey),
          defaultReferenceId: s.tts.fish.defaultReferenceId,
          defaultModel: s.tts.fish.defaultModel,
        },
        openai: {
          apiBase: s.tts.openai.apiBase,
          apiKey: maskSecret(s.tts.openai.apiKey),
          configured: Boolean(s.tts.openai.apiKey),
          ttsModel: s.tts.openai.ttsModel,
          ttsVoice: s.tts.openai.ttsVoice,
          whisperModel: s.tts.openai.whisperModel,
        },
      },
      stock: {
        pexels: {
          apiKey: maskSecret(s.stock.pexels.apiKey),
          configured: Boolean(s.stock.pexels.apiKey),
        },
        pixabay: {
          apiKey: maskSecret(s.stock.pixabay.apiKey),
          configured: Boolean(s.stock.pixabay.apiKey),
        },
        freesound: {
          apiKey: maskSecret(s.stock.freesound.apiKey),
          configured: Boolean(s.stock.freesound.apiKey),
        },
      },
      aiMedia: {
        openaiImage: {
          apiBase: s.aiMedia.openaiImage.apiBase,
          apiKey: maskSecret(s.aiMedia.openaiImage.apiKey),
          configured: Boolean(s.aiMedia.openaiImage.apiKey),
          model: s.aiMedia.openaiImage.model,
        },
        gemini: {
          apiBase: s.aiMedia.gemini.apiBase,
          apiKey: maskSecret(s.aiMedia.gemini.apiKey),
          configured: Boolean(s.aiMedia.gemini.apiKey),
          imageModel: s.aiMedia.gemini.imageModel,
          veoModel: s.aiMedia.gemini.veoModel,
        },
        kling: {
          apiBase: s.aiMedia.kling.apiBase,
          apiKey: maskSecret(s.aiMedia.kling.apiKey),
          accessKey: maskSecret(s.aiMedia.kling.accessKey),
          secretKey: maskSecret(s.aiMedia.kling.secretKey),
          configured: Boolean(
            s.aiMedia.kling.apiKey ||
              (s.aiMedia.kling.accessKey && s.aiMedia.kling.secretKey),
          ),
          model: s.aiMedia.kling.model,
        },
        seedance: {
          apiBase: s.aiMedia.seedance.apiBase,
          apiKey: maskSecret(s.aiMedia.seedance.apiKey),
          configured: Boolean(s.aiMedia.seedance.apiKey),
          model: s.aiMedia.seedance.model,
        },
      },
    };
  }

  async testConnection(
    provider: SettingsTestProviderId,
    overrides?: Record<string, unknown>,
  ): Promise<{ ok: boolean; latencyMs: number; message: string }> {
    const start = Date.now();
    const s = overrides ? deepMergeSettings(this.getEffective(), overrides) : this.getEffective();

    const fail = (message: string) => ({
      ok: false,
      latencyMs: Date.now() - start,
      message,
    });
    const pass = (message: string) => ({
      ok: true,
      latencyMs: Date.now() - start,
      message,
    });

    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 12_000);
      try {
        switch (provider) {
          case "lan": {
            const lanUrl = s.network.lanBaseUrl.replace(/\/+$/, "");
            if (!lanUrl) return fail("请先填写局域网直连地址（例如 http://192.168.1.103:3000）");
            if (!/^https?:\/\//i.test(lanUrl)) return fail("局域网地址必须以 http:// 或 https:// 开头");
            const res = await fetch(`${lanUrl}/health`, { signal: controller.signal });
            if (!res.ok) return fail(`局域网 /health 返回 HTTP ${res.status}`);
            const j = (await res.json().catch(() => ({}))) as { ok?: boolean; service?: string };
            if (!j.ok) return fail("目标地址响应不是 Agent Video Studio 服务");
            return pass(`局域网地址连通正常（${lanUrl}）`);
          }
          case "edge": {
            const { listEdgeVoicesCount } = await import("./tools/edge-tts-client.js");
            const count = await listEdgeVoicesCount();
            return pass(`Edge-TTS 免费语音服务可用（共 ${count} 个音色）`);
          }
          case "breezeblue": {
            const { apiBase, apiKey } = s.tts.breezeblue;
            if (!apiKey) return fail("尚未配置 BreezeBlue API Key");
            const url = `${apiBase.replace(/\/$/, "")}/voices`;
            const res = await fetch(url, {
              headers: { "xi-api-key": apiKey, Authorization: `Bearer ${apiKey}` },
              signal: controller.signal,
            });
            if (res.ok) return pass(`BreezeBlue 连接成功（HTTP ${res.status}）`);
            const text = (await res.text()).slice(0, 180);
            return fail(`BreezeBlue 返回 HTTP ${res.status}: ${text || res.statusText}`);
          }
          case "fish": {
            const { apiBase, apiKey } = s.tts.fish;
            if (!apiKey) return fail("尚未配置 Fish Audio API Key");
            const url = `${apiBase.replace(/\/$/, "")}/model?page_size=1`;
            const res = await fetch(url, {
              headers: { Authorization: `Bearer ${apiKey}` },
              signal: controller.signal,
            });
            if (res.ok) return pass(`Fish Audio 连接成功（HTTP ${res.status}）`);
            return fail(`Fish Audio 返回 HTTP ${res.status}: ${res.statusText}`);
          }
          case "openai": {
            const { apiBase, apiKey } = s.tts.openai;
            if (!apiKey) return fail("尚未配置 OpenAI 兼容接口 API Key");
            const url = `${apiBase.replace(/\/$/, "")}/models`;
            const res = await fetch(url, {
              headers: { Authorization: `Bearer ${apiKey}` },
              signal: controller.signal,
            });
            if (res.ok) return pass(`OpenAI 兼容接口连接成功（HTTP ${res.status}）`);
            return fail(`接口返回 HTTP ${res.status}: ${res.statusText}`);
          }
          case "pexels": {
            const { apiKey } = s.stock.pexels;
            if (!apiKey) return fail("尚未配置 Pexels API Key");
            const res = await fetch("https://api.pexels.com/v1/search?query=nature&per_page=1", {
              headers: { Authorization: apiKey },
              signal: controller.signal,
            });
            if (res.ok) return pass("Pexels 素材库连接成功");
            return fail(`Pexels 返回 HTTP ${res.status}`);
          }
          case "pixabay": {
            const { apiKey } = s.stock.pixabay;
            if (!apiKey) return fail("尚未配置 Pixabay API Key");
            const res = await fetch(
              `https://pixabay.com/api/?key=${encodeURIComponent(apiKey)}&q=tech&per_page=3`,
              { signal: controller.signal },
            );
            if (res.ok) return pass("Pixabay 素材库连接成功");
            return fail(`Pixabay 返回 HTTP ${res.status}`);
          }
          case "freesound": {
            const { apiKey } = s.stock.freesound;
            if (!apiKey) return fail("尚未配置 Freesound API Key");
            const res = await fetch(
              `https://freesound.org/apiv2/search/text/?query=whoosh&page_size=1&token=${encodeURIComponent(apiKey)}`,
              { signal: controller.signal },
            );
            if (res.ok) return pass("Freesound 音效库连接成功");
            return fail(`Freesound 返回 HTTP ${res.status}`);
          }
          case "openaiImage": {
            const { apiBase, apiKey } = s.aiMedia.openaiImage;
            if (!apiKey) return fail("尚未配置 AI 生图 API Key");
            const res = await fetch(`${apiBase.replace(/\/$/, "")}/models`, {
              headers: { Authorization: `Bearer ${apiKey}` },
              signal: controller.signal,
            });
            if (res.ok) return pass(`AI 生图接口连接成功（HTTP ${res.status}）`);
            return fail(`接口返回 HTTP ${res.status}: ${res.statusText}`);
          }
          case "gemini": {
            const { apiBase, apiKey } = s.aiMedia.gemini;
            if (!apiKey) return fail("尚未配置 Gemini API Key");
            const res = await fetch(
              `${apiBase.replace(/\/$/, "")}/models?pageSize=1&key=${encodeURIComponent(apiKey)}`,
              { signal: controller.signal },
            );
            if (res.ok) return pass("Google Gemini / Veo 连接成功");
            return fail(`Gemini 返回 HTTP ${res.status}: ${res.statusText}`);
          }
          case "kling": {
            const { apiBase, apiKey, accessKey, secretKey } = s.aiMedia.kling;
            if (!apiKey && !(accessKey && secretKey)) {
              return fail("尚未配置 Kling API Key 或 AccessKey/SecretKey");
            }
            const res = await fetch(`${apiBase.replace(/\/$/, "")}/v1/videos/text2video`, {
              method: "GET",
              headers: apiKey ? { Authorization: `Bearer ${apiKey}` } : {},
              signal: controller.signal,
            });
            if (res.status < 500) {
              return pass(`Kling 网关可达（HTTP ${res.status}）`);
            }
            return fail(`Kling 返回 HTTP ${res.status}`);
          }
          case "seedance": {
            const { apiBase, apiKey } = s.aiMedia.seedance;
            if (!apiKey) return fail("尚未配置 Seedance / 火山方舟 API Key");
            const res = await fetch(`${apiBase.replace(/\/$/, "")}/models`, {
              headers: { Authorization: `Bearer ${apiKey}` },
              signal: controller.signal,
            });
            if (res.ok || res.status === 404) {
              return pass(`Seedance / 火山方舟接口可达（HTTP ${res.status}）`);
            }
            return fail(`Seedance 返回 HTTP ${res.status}: ${res.statusText}`);
          }
          case "director": {
            const { apiBase, apiKey, model } = s.director;
            if (!apiKey) return fail("尚未配置 AI 导演大模型 API Key");
            const res = await fetch(`${apiBase.replace(/\/$/, "")}/chat/completions`, {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                Authorization: `Bearer ${apiKey}`,
              },
              body: JSON.stringify({
                model: model || "gpt-4o",
                messages: [{ role: "user", content: "hi" }],
                max_tokens: 5,
              }),
              signal: controller.signal,
            });
            if (res.ok) return pass(`AI 导演大脑 (${model}) 对话测试通过！`);
            const errTxt = (await res.text()).slice(0, 180);
            return fail(`大模型返回 HTTP ${res.status}: ${errTxt || res.statusText}`);
          }
        }
      } finally {
        clearTimeout(timer);
      }
    } catch (err) {
      return fail(err instanceof Error ? err.message : String(err));
    }
  }
}
