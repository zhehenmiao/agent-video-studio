import React, { useEffect, useState } from "react";
import {
  Bot,
  CheckCircle2,
  Image as ImageIcon,
  Loader2,
  Mic,
  Save,
  Search,
  Settings,
  Sparkles,
  UploadCloud,
  Wifi,
  X,
  XCircle,
} from "lucide-react";
import { studioApi, type StudioClientSettings } from "../api";

interface SettingsModalProps {
  onClose: () => void;
  onSaved?: () => void;
}

type TestResult = { ok: boolean; latencyMs: number; message: string };

export const SettingsModal: React.FC<SettingsModalProps> = ({ onClose, onSaved }) => {
  const [tab, setTab] = useState<"director" | "tts" | "stock" | "ai" | "upload">("director");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saveMsg, setSaveMsg] = useState<string | null>(null);
  const [errMsg, setErrMsg] = useState<string | null>(null);
  const [data, setData] = useState<StudioClientSettings | null>(null);
  const [edgeVoices, setEdgeVoices] = useState<Array<{ id: string; label: string }>>([]);
  const [testing, setTesting] = useState<Record<string, boolean>>({});
  const [testResults, setTestResults] = useState<Record<string, TestResult>>({});

  useEffect(() => {
    void (async () => {
      try {
        const res = await studioApi.getSettings();
        setData(res.settings);
        setEdgeVoices(res.edgeVoices);
      } catch (err) {
        setErrMsg(err instanceof Error ? err.message : String(err));
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  const handleSave = async () => {
    if (!data) return;
    setSaving(true);
    setErrMsg(null);
    setSaveMsg(null);
    try {
      const res = await studioApi.saveSettings(data as unknown as Record<string, unknown>);
      setData(res.settings);
      setSaveMsg("配置已保存到服务器数据库，所有 Agent 与工作台工具立即生效！");
      onSaved?.();
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  const handleTest = async (provider: string) => {
    if (!data) return;
    setTesting((t) => ({ ...t, [provider]: true }));
    try {
      const res = await studioApi.testSettings(
        provider,
        data as unknown as Record<string, unknown>,
      );
      setTestResults((r) => ({ ...r, [provider]: res }));
    } catch (err) {
      setTestResults((r) => ({
        ...r,
        [provider]: {
          ok: false,
          latencyMs: 0,
          message: err instanceof Error ? err.message : String(err),
        },
      }));
    } finally {
      setTesting((t) => ({ ...t, [provider]: false }));
    }
  };

  const renderStatusBadge = (configured: boolean, alwaysReady?: boolean) => (
    <span
      className={`px-2 py-0.5 rounded-full text-xs font-medium ${
        configured || alwaysReady
          ? "bg-[var(--ba-soft)] text-[var(--ba-blue-text)] border border-[var(--ba-border)] font-bold"
          : "bg-[var(--ba-panel-2)] text-[var(--ba-muted)] border border-[var(--ba-border)]"
      }`}
    >
      {alwaysReady ? "免费免 Key" : configured ? "已配置" : "未配置"}
    </span>
  );

  const renderTestBtn = (provider: string) => {
    const busy = testing[provider];
    const result = testResults[provider];
    return (
      <div className="space-y-1.5">
        <button
          type="button"
          disabled={busy}
          onClick={() => void handleTest(provider)}
          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-[var(--ba-border)] bg-[var(--ba-soft)] hover:bg-[var(--ba-soft-hover)] text-[var(--ba-blue-text)] text-[0.8125rem] font-bold cursor-pointer disabled:opacity-50"
        >
          {busy ? <Loader2 className="w-3 h-3 animate-spin" /> : <Wifi className="w-3 h-3" />}
          测试连接
        </button>
        {result && (
          <div
            className={`text-[0.8125rem] flex items-start gap-1.5 px-2.5 py-1.5 rounded-md border ${
              result.ok
                ? "bg-[var(--ba-soft)] border-[var(--ba-border)] text-[var(--ba-blue-text)]"
                : "bg-[var(--ba-pink-bg)] border-[var(--ba-pink-border)] text-[var(--ba-pink-text)]"
            }`}
          >
            {result.ok ? (
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5" />
            ) : (
              <XCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
            )}
            <span>
              {result.message}
              {result.latencyMs > 0 ? `（${result.latencyMs}ms）` : ""}
            </span>
          </div>
        )}
      </div>
    );
  };

  const inputStyle = {
    backgroundColor: "var(--studio-bg)",
    borderColor: "var(--studio-border)",
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 bg-[var(--ba-backdrop)] backdrop-blur-xs flex items-center justify-center p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-3xl max-h-[88vh] flex flex-col rounded-2xl border border-[var(--ba-border)] bg-[var(--ba-panel)] ba-shadow-md overflow-hidden text-[var(--ba-text)]"
      >
        {/* Header */}
        <div
          className="px-5 py-4 border-b flex items-center justify-between shrink-0"
          style={{ borderColor: "var(--studio-border)" }}
        >
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-[var(--ba-soft)] border border-[var(--ba-border)] flex items-center justify-center text-[var(--ba-blue-text)]">
              <Settings className="w-4 h-4" />
            </div>
            <div>
              <h2 className="font-bold text-[0.9375rem]">设置中心 · API 密钥与第三方模型配置</h2>
              <p className="text-[0.8125rem] opacity-60">
                所有配置安全保存在服务器 SQLite 数据库中（支持自定义中转 Base URL，密钥自动脱敏显示）
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-[var(--ba-muted)] hover:text-[var(--ba-text)] hover:bg-[var(--ba-soft)] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Category Tabs */}
        <div
          className="px-5 pt-2 border-b flex gap-2 shrink-0"
          style={{ borderColor: "var(--studio-border)" }}
        >
          {(
            [
              ["director", "AI 导演大脑 (LLM)", Bot],
              ["tts", "配音与字幕 (TTS / Whisper)", Mic],
              ["stock", "免版权素材与音效", Search],
              ["ai", "AI 生图与生视频", Sparkles],
              ["upload", "切片上传", UploadCloud],
            ] as const
          ).map(([id, label, Icon]) => (
            <button
              key={id}
              onClick={() => setTab(id)}
              className={`px-3.5 py-2 text-sm font-medium inline-flex items-center gap-1.5 border-b-2 transition cursor-pointer ${
                tab === id
                  ? "border-[var(--ba-primary)] text-[var(--ba-blue-text)] font-bold"
                  : "border-transparent text-[var(--ba-muted)] hover:text-[var(--ba-text)]"
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {label}
            </button>
          ))}
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {loading || !data ? (
            <div className="py-16 text-center text-sm opacity-60 flex items-center justify-center gap-2">
              <Loader2 className="w-4 h-4 animate-spin" />
              正在加载配置...
            </div>
          ) : (
            <>
              {tab === "director" && (
                <div className="space-y-4">
                  <section
                    className="p-4 rounded-xl border space-y-3"
                    style={{ backgroundColor: "var(--studio-panel-2)", borderColor: "var(--studio-border)" }}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <div className="text-sm font-bold flex items-center gap-2">
                          <Bot className="w-4 h-4 text-[var(--ba-pink-text)]" />
                          网页内置 AI 现场副导大脑（OpenAI 兼容接口）
                          {renderStatusBadge(data.director.configured)}
                        </div>
                        <p className="text-[0.8125rem] opacity-65 mt-1 leading-relaxed">
                          配置后，直接在网页右侧「AI 导演」就能一句话让 AI 读着 SQLite 融合 Skill、自主调用抓图/配音/鼓点/生图/生视频 API，并直接编写 HyperFrames 动效代码（自动护栏质检 + FFmpeg 独立混音）实时预览！支持 GPT-4o、Claude 中转、DeepSeek、Gemini OpenAI 兼容或本地 Ollama。
                        </p>
                      </div>
                      {renderTestBtn("director")}
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-[0.8125rem] opacity-70 mb-1">API Base URL</label>
                        <input
                          type="text"
                          value={data.director.apiBase}
                          onChange={(e) =>
                            setData({
                              ...data,
                              director: { ...data.director, apiBase: e.target.value },
                            })
                          }
                          placeholder="https://api.openai.com/v1"
                          className="w-full rounded-lg px-2.5 py-1.5 border text-sm font-mono"
                          style={inputStyle}
                        />
                      </div>
                      <div>
                        <label className="block text-[0.8125rem] opacity-70 mb-1">API Key</label>
                        <input
                          type="password"
                          value={data.director.apiKey}
                          onChange={(e) =>
                            setData({
                              ...data,
                              director: { ...data.director, apiKey: e.target.value },
                            })
                          }
                          placeholder="sk-xxxxxxxx"
                          className="w-full rounded-lg px-2.5 py-1.5 border text-sm font-mono"
                          style={inputStyle}
                        />
                      </div>
                      <div>
                        <label className="block text-[0.8125rem] opacity-70 mb-1">
                          模型名称（推荐强代码/工具调用模型）
                        </label>
                        <input
                          type="text"
                          value={data.director.model}
                          onChange={(e) =>
                            setData({
                              ...data,
                              director: { ...data.director, model: e.target.value },
                            })
                          }
                          placeholder="gpt-4o / claude-sonnet-4-5 / deepseek-chat"
                          className="w-full rounded-lg px-2.5 py-1.5 border text-sm font-mono"
                          style={inputStyle}
                        />
                      </div>
                      <div>
                        <label className="block text-[0.8125rem] opacity-70 mb-1">
                          单轮自主工具调用上限（3–25 步）
                        </label>
                        <input
                          type="number"
                          min={3}
                          max={25}
                          value={data.director.maxSteps}
                          onChange={(e) =>
                            setData({
                              ...data,
                              director: {
                                ...data.director,
                                maxSteps: Math.max(3, Math.min(25, Number(e.target.value) || 12)),
                              },
                            })
                          }
                          className="w-full rounded-lg px-2.5 py-1.5 border text-sm font-mono"
                          style={inputStyle}
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <label className="block text-[0.8125rem] opacity-70 mb-1">
                          思考强度（透传 thinking + reasoning_effort，适配 DeepSeek V4 Pro / 推理模型）
                        </label>
                        <select
                          value={data.director.reasoningEffort ?? ""}
                          onChange={(e) =>
                            setData({
                              ...data,
                              director: {
                                ...data.director,
                                reasoningEffort: e.target.value as "" | "off" | "low" | "medium" | "high" | "max",
                              },
                            })
                          }
                          className="w-full rounded-lg px-2.5 py-1.5 border text-sm"
                          style={inputStyle}
                        >
                          <option value="">默认（不额外传参，由模型自动决定）</option>
                          <option value="off">关闭思考（disabled · 极速直出）</option>
                          <option value="low">轻度思考（low · 速度优先）</option>
                          <option value="medium">中度思考（medium · 均衡）</option>
                          <option value="high">深度思考（high · 复杂分镜/动效推荐）</option>
                          <option value="max">极限思考（max · 最强推理）</option>
                        </select>
                      </div>
                    </div>
                  </section>
                </div>
              )}

              {tab === "tts" && (
                <div className="space-y-4">
                  {/* Default TTS Selector */}
                  <div
                    className="p-3.5 rounded-xl border flex flex-wrap items-center justify-between gap-3"
                    style={{ backgroundColor: "var(--studio-panel-2)", borderColor: "var(--studio-border)" }}
                  >
                    <div>
                      <div className="text-sm font-semibold">默认配音引擎</div>
                      <div className="text-[0.8125rem] opacity-60">
                        Agent 调用 <code className="font-mono">tts_synthesize</code> 未指定引擎时默认使用
                      </div>
                    </div>
                    <select
                      value={data.tts.defaultProvider}
                      onChange={(e) =>
                        setData({
                          ...data,
                          tts: {
                            ...data.tts,
                            defaultProvider: e.target.value as StudioClientSettings["tts"]["defaultProvider"],
                          },
                        })
                      }
                      className="rounded-lg px-3 py-1.5 border text-sm font-medium"
                      style={inputStyle}
                    >
                      <option value="edge">Edge-TTS（免费免 Key，原生精准字词时间戳）</option>
                      <option value="breezeblue">BreezeBlue（Breeze TTS 2 · 声线设计/克隆）</option>
                      <option value="fish">Fish Audio（高表现力中文配音）</option>
                      <option value="openai">OpenAI 兼容 TTS</option>
                    </select>
                  </div>

                  {/* Edge-TTS */}
                  <section
                    className="p-4 rounded-xl border space-y-3"
                    style={{ backgroundColor: "var(--studio-panel-2)", borderColor: "var(--studio-border)" }}
                  >
                    <div className="flex items-center justify-between">
                      <div>
                        <div className="text-sm font-bold flex items-center gap-2">
                          Edge-TTS（微软免费语音）
                          {renderStatusBadge(true, true)}
                        </div>
                        <p className="text-[0.8125rem] opacity-60 mt-0.5">
                          零门槛开箱即用，自动返回精确到毫秒的字词时间戳，一键驱动同步卡拉OK字幕
                        </p>
                      </div>
                      {renderTestBtn("edge")}
                    </div>
                    <div>
                      <label className="block text-[0.8125rem] opacity-70 mb-1">默认中文/英文音色</label>
                      <select
                        value={data.tts.edge.defaultVoice}
                        onChange={(e) =>
                          setData({
                            ...data,
                            tts: { ...data.tts, edge: { ...data.tts.edge, defaultVoice: e.target.value } },
                          })
                        }
                        className="w-full rounded-lg px-2.5 py-1.5 border text-sm"
                        style={inputStyle}
                      >
                        {edgeVoices.map((v) => (
                          <option key={v.id} value={v.id}>
                            {v.label} ({v.id})
                          </option>
                        ))}
                      </select>
                    </div>
                  </section>

                  {/* BreezeBlue */}
                  <section
                    className="p-4 rounded-xl border space-y-3"
                    style={{ backgroundColor: "var(--studio-panel-2)", borderColor: "var(--studio-border)" }}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <div className="text-sm font-bold flex items-center gap-2">
                          BreezeBlue（Breeze TTS 2）
                          {renderStatusBadge(data.tts.breezeblue.configured)}
                        </div>
                        <p className="text-[0.8125rem] opacity-60 mt-0.5">
                          支持自然语言声线设计（Voice Design）、零样本音色克隆与中文情感提示词（如 [笑]、[叹气]），兼容云端与自建地址
                        </p>
                      </div>
                      {renderTestBtn("breezeblue")}
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-[0.8125rem] opacity-70 mb-1">API Base URL</label>
                        <input
                          type="text"
                          value={data.tts.breezeblue.apiBase}
                          onChange={(e) =>
                            setData({
                              ...data,
                              tts: {
                                ...data.tts,
                                breezeblue: { ...data.tts.breezeblue, apiBase: e.target.value },
                              },
                            })
                          }
                          placeholder="https://api.breeze.blue/v1"
                          className="w-full rounded-lg px-2.5 py-1.5 border text-sm font-mono"
                          style={inputStyle}
                        />
                      </div>
                      <div>
                        <label className="block text-[0.8125rem] opacity-70 mb-1">API Key（xi-api-key）</label>
                        <input
                          type="password"
                          value={data.tts.breezeblue.apiKey}
                          onChange={(e) =>
                            setData({
                              ...data,
                              tts: {
                                ...data.tts,
                                breezeblue: { ...data.tts.breezeblue, apiKey: e.target.value },
                              },
                            })
                          }
                          placeholder="brz_xxxxxxxx"
                          className="w-full rounded-lg px-2.5 py-1.5 border text-sm font-mono"
                          style={inputStyle}
                        />
                      </div>
                      <div>
                        <label className="block text-[0.8125rem] opacity-70 mb-1">默认模型 ID</label>
                        <input
                          type="text"
                          value={data.tts.breezeblue.defaultModel}
                          onChange={(e) =>
                            setData({
                              ...data,
                              tts: {
                                ...data.tts,
                                breezeblue: { ...data.tts.breezeblue, defaultModel: e.target.value },
                              },
                            })
                          }
                          placeholder="breeze-tts-2"
                          className="w-full rounded-lg px-2.5 py-1.5 border text-sm font-mono"
                          style={inputStyle}
                        />
                      </div>
                      <div>
                        <label className="block text-[0.8125rem] opacity-70 mb-1">默认 Voice ID（克隆音色可填，留空用声线设计）</label>
                        <input
                          type="text"
                          value={data.tts.breezeblue.defaultVoiceId}
                          onChange={(e) =>
                            setData({
                              ...data,
                              tts: {
                                ...data.tts,
                                breezeblue: { ...data.tts.breezeblue, defaultVoiceId: e.target.value },
                              },
                            })
                          }
                          placeholder="可选，如 saved_voice_xxx"
                          className="w-full rounded-lg px-2.5 py-1.5 border text-sm font-mono"
                          style={inputStyle}
                        />
                      </div>
                    </div>
                    <div>
                      <label className="block text-[0.8125rem] opacity-70 mb-1">默认声线描述 / 情绪指令（instructions）</label>
                      <input
                        type="text"
                        value={data.tts.breezeblue.defaultInstructions}
                        onChange={(e) =>
                          setData({
                            ...data,
                            tts: {
                              ...data.tts,
                              breezeblue: { ...data.tts.breezeblue, defaultInstructions: e.target.value },
                            },
                          })
                        }
                        className="w-full rounded-lg px-2.5 py-1.5 border text-sm"
                        style={inputStyle}
                      />
                    </div>
                  </section>

                  {/* Fish Audio */}
                  <section
                    className="p-4 rounded-xl border space-y-3"
                    style={{ backgroundColor: "var(--studio-panel-2)", borderColor: "var(--studio-border)" }}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <div className="text-sm font-bold flex items-center gap-2">
                          Fish Audio
                          {renderStatusBadge(data.tts.fish.configured)}
                        </div>
                        <p className="text-[0.8125rem] opacity-60 mt-0.5">
                          自然拟人中文配音，支持填写 Reference ID 指定克隆音色
                        </p>
                      </div>
                      {renderTestBtn("fish")}
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-[0.8125rem] opacity-70 mb-1">API Base URL</label>
                        <input
                          type="text"
                          value={data.tts.fish.apiBase}
                          onChange={(e) =>
                            setData({
                              ...data,
                              tts: { ...data.tts, fish: { ...data.tts.fish, apiBase: e.target.value } },
                            })
                          }
                          className="w-full rounded-lg px-2.5 py-1.5 border text-sm font-mono"
                          style={inputStyle}
                        />
                      </div>
                      <div>
                        <label className="block text-[0.8125rem] opacity-70 mb-1">API Key</label>
                        <input
                          type="password"
                          value={data.tts.fish.apiKey}
                          onChange={(e) =>
                            setData({
                              ...data,
                              tts: { ...data.tts, fish: { ...data.tts.fish, apiKey: e.target.value } },
                            })
                          }
                          placeholder="fish_xxxxxxxx"
                          className="w-full rounded-lg px-2.5 py-1.5 border text-sm font-mono"
                          style={inputStyle}
                        />
                      </div>
                      <div>
                        <label className="block text-[0.8125rem] opacity-70 mb-1">默认 Reference ID</label>
                        <input
                          type="text"
                          value={data.tts.fish.defaultReferenceId}
                          onChange={(e) =>
                            setData({
                              ...data,
                              tts: {
                                ...data.tts,
                                fish: { ...data.tts.fish, defaultReferenceId: e.target.value },
                              },
                            })
                          }
                          placeholder="可选，音色模型 ID"
                          className="w-full rounded-lg px-2.5 py-1.5 border text-sm font-mono"
                          style={inputStyle}
                        />
                      </div>
                      <div>
                        <label className="block text-[0.8125rem] opacity-70 mb-1">模型版本</label>
                        <input
                          type="text"
                          value={data.tts.fish.defaultModel}
                          onChange={(e) =>
                            setData({
                              ...data,
                              tts: { ...data.tts, fish: { ...data.tts.fish, defaultModel: e.target.value } },
                            })
                          }
                          className="w-full rounded-lg px-2.5 py-1.5 border text-sm font-mono"
                          style={inputStyle}
                        />
                      </div>
                    </div>
                  </section>

                  {/* OpenAI Compatible TTS + Whisper */}
                  <section
                    className="p-4 rounded-xl border space-y-3"
                    style={{ backgroundColor: "var(--studio-panel-2)", borderColor: "var(--studio-border)" }}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <div className="text-sm font-bold flex items-center gap-2">
                          OpenAI 兼容接口（TTS 配音 + Whisper 人声转字级字幕）
                          {renderStatusBadge(data.tts.openai.configured)}
                        </div>
                        <p className="text-[0.8125rem] opacity-60 mt-0.5">
                          可填 OpenAI 官方或任意 One-API / New-API / 硅基流动 / Groq Whisper 中转地址
                        </p>
                      </div>
                      {renderTestBtn("openai")}
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-[0.8125rem] opacity-70 mb-1">API Base URL</label>
                        <input
                          type="text"
                          value={data.tts.openai.apiBase}
                          onChange={(e) =>
                            setData({
                              ...data,
                              tts: { ...data.tts, openai: { ...data.tts.openai, apiBase: e.target.value } },
                            })
                          }
                          className="w-full rounded-lg px-2.5 py-1.5 border text-sm font-mono"
                          style={inputStyle}
                        />
                      </div>
                      <div>
                        <label className="block text-[0.8125rem] opacity-70 mb-1">API Key</label>
                        <input
                          type="password"
                          value={data.tts.openai.apiKey}
                          onChange={(e) =>
                            setData({
                              ...data,
                              tts: { ...data.tts, openai: { ...data.tts.openai, apiKey: e.target.value } },
                            })
                          }
                          placeholder="sk-xxxxxxxx"
                          className="w-full rounded-lg px-2.5 py-1.5 border text-sm font-mono"
                          style={inputStyle}
                        />
                      </div>
                      <div>
                        <label className="block text-[0.8125rem] opacity-70 mb-1">TTS 模型 / 音色</label>
                        <div className="grid grid-cols-2 gap-2">
                          <input
                            type="text"
                            value={data.tts.openai.ttsModel}
                            onChange={(e) =>
                              setData({
                                ...data,
                                tts: { ...data.tts, openai: { ...data.tts.openai, ttsModel: e.target.value } },
                              })
                            }
                            placeholder="gpt-4o-mini-tts"
                            className="rounded-lg px-2 py-1.5 border text-sm font-mono"
                            style={inputStyle}
                          />
                          <input
                            type="text"
                            value={data.tts.openai.ttsVoice}
                            onChange={(e) =>
                              setData({
                                ...data,
                                tts: { ...data.tts, openai: { ...data.tts.openai, ttsVoice: e.target.value } },
                              })
                            }
                            placeholder="alloy"
                            className="rounded-lg px-2 py-1.5 border text-sm font-mono"
                            style={inputStyle}
                          />
                        </div>
                      </div>
                      <div>
                        <label className="block text-[0.8125rem] opacity-70 mb-1">Whisper 转写模型</label>
                        <input
                          type="text"
                          value={data.tts.openai.whisperModel}
                          onChange={(e) =>
                            setData({
                              ...data,
                              tts: {
                                ...data.tts,
                                openai: { ...data.tts.openai, whisperModel: e.target.value },
                              },
                            })
                          }
                          placeholder="whisper-1"
                          className="w-full rounded-lg px-2.5 py-1.5 border text-sm font-mono"
                          style={inputStyle}
                        />
                      </div>
                    </div>
                  </section>
                </div>
              )}

              {tab === "stock" && (
                <div className="space-y-4">
                  {(
                    [
                      {
                        key: "pexels",
                        title: "Pexels 免费高清视频与图片库",
                        desc: "完全免费注册即可拿 Key，支持 4K 实拍空镜与高清摄影图",
                        val: data.stock.pexels.apiKey,
                        configured: data.stock.pexels.configured,
                        setVal: (v: string) =>
                          setData({
                            ...data,
                            stock: { ...data.stock, pexels: { ...data.stock.pexels, apiKey: v } },
                          }),
                      },
                      {
                        key: "pixabay",
                        title: "Pixabay 免版权素材库",
                        desc: "补充大量科技感动画、商业空镜与插画照片",
                        val: data.stock.pixabay.apiKey,
                        configured: data.stock.pixabay.configured,
                        setVal: (v: string) =>
                          setData({
                            ...data,
                            stock: { ...data.stock, pixabay: { ...data.stock.pixabay, apiKey: v } },
                          }),
                      },
                      {
                        key: "freesound",
                        title: "Freesound 免费音效库（SFX）",
                        desc: "搜索转场 Whoosh、按键 Click、数据弹出 Chime 等 CC 授权音效并一键导入",
                        val: data.stock.freesound.apiKey,
                        configured: data.stock.freesound.configured,
                        setVal: (v: string) =>
                          setData({
                            ...data,
                            stock: { ...data.stock, freesound: { ...data.stock.freesound, apiKey: v } },
                          }),
                      },
                    ] as const
                  ).map((item) => (
                    <section
                      key={item.key}
                      className="p-4 rounded-xl border space-y-3"
                      style={{ backgroundColor: "var(--studio-panel-2)", borderColor: "var(--studio-border)" }}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <div className="text-sm font-bold flex items-center gap-2">
                            {item.title}
                            {renderStatusBadge(item.configured)}
                          </div>
                          <p className="text-[0.8125rem] opacity-60 mt-0.5">{item.desc}</p>
                        </div>
                        {renderTestBtn(item.key)}
                      </div>
                      <input
                        type="password"
                        value={item.val}
                        onChange={(e) => item.setVal(e.target.value)}
                        placeholder={`粘贴 ${item.title} API Key`}
                        className="w-full rounded-lg px-2.5 py-1.5 border text-sm font-mono"
                        style={inputStyle}
                      />
                    </section>
                  ))}
                </div>
              )}

              {tab === "ai" && (
                <div className="space-y-4">
                  {/* Gemini / Veo */}
                  <section
                    className="p-4 rounded-xl border space-y-3"
                    style={{ backgroundColor: "var(--studio-panel-2)", borderColor: "var(--studio-border)" }}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <div className="text-sm font-bold flex items-center gap-2">
                          <ImageIcon className="w-3.5 h-3.5 text-[var(--ba-icon)]" />
                          Google Gemini 生图 &amp; Veo 生视频
                          {renderStatusBadge(data.aiMedia.gemini.configured)}
                        </div>
                        <p className="text-[0.8125rem] opacity-60 mt-0.5">
                          一个 Key 同时驱动 Nano Banana / Gemini 原生生图与 Veo 异步视频生成（支持自定义代理 Base URL）
                        </p>
                      </div>
                      {renderTestBtn("gemini")}
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-[0.8125rem] opacity-70 mb-1">API Base URL</label>
                        <input
                          type="text"
                          value={data.aiMedia.gemini.apiBase}
                          onChange={(e) =>
                            setData({
                              ...data,
                              aiMedia: {
                                ...data.aiMedia,
                                gemini: { ...data.aiMedia.gemini, apiBase: e.target.value },
                              },
                            })
                          }
                          className="w-full rounded-lg px-2.5 py-1.5 border text-sm font-mono"
                          style={inputStyle}
                        />
                      </div>
                      <div>
                        <label className="block text-[0.8125rem] opacity-70 mb-1">API Key</label>
                        <input
                          type="password"
                          value={data.aiMedia.gemini.apiKey}
                          onChange={(e) =>
                            setData({
                              ...data,
                              aiMedia: {
                                ...data.aiMedia,
                                gemini: { ...data.aiMedia.gemini, apiKey: e.target.value },
                              },
                            })
                          }
                          placeholder="AIza..."
                          className="w-full rounded-lg px-2.5 py-1.5 border text-sm font-mono"
                          style={inputStyle}
                        />
                      </div>
                      <div>
                        <label className="block text-[0.8125rem] opacity-70 mb-1">生图模型</label>
                        <input
                          type="text"
                          value={data.aiMedia.gemini.imageModel}
                          onChange={(e) =>
                            setData({
                              ...data,
                              aiMedia: {
                                ...data.aiMedia,
                                gemini: { ...data.aiMedia.gemini, imageModel: e.target.value },
                              },
                            })
                          }
                          className="w-full rounded-lg px-2.5 py-1.5 border text-sm font-mono"
                          style={inputStyle}
                        />
                      </div>
                      <div>
                        <label className="block text-[0.8125rem] opacity-70 mb-1">Veo 视频模型</label>
                        <input
                          type="text"
                          value={data.aiMedia.gemini.veoModel}
                          onChange={(e) =>
                            setData({
                              ...data,
                              aiMedia: {
                                ...data.aiMedia,
                                gemini: { ...data.aiMedia.gemini, veoModel: e.target.value },
                              },
                            })
                          }
                          className="w-full rounded-lg px-2.5 py-1.5 border text-sm font-mono"
                          style={inputStyle}
                        />
                      </div>
                    </div>
                  </section>

                  {/* OpenAI Compatible Image */}
                  <section
                    className="p-4 rounded-xl border space-y-3"
                    style={{ backgroundColor: "var(--studio-panel-2)", borderColor: "var(--studio-border)" }}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <div className="text-sm font-bold flex items-center gap-2">
                          OpenAI 兼容 AI 生图（GPT Image / FLUX / 中转站）
                          {renderStatusBadge(data.aiMedia.openaiImage.configured)}
                        </div>
                        <p className="text-[0.8125rem] opacity-60 mt-0.5">
                          遵循标准 /images/generations 协议，兼容各类国内外生图中转服务
                        </p>
                      </div>
                      {renderTestBtn("openaiImage")}
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div>
                        <label className="block text-[0.8125rem] opacity-70 mb-1">API Base URL</label>
                        <input
                          type="text"
                          value={data.aiMedia.openaiImage.apiBase}
                          onChange={(e) =>
                            setData({
                              ...data,
                              aiMedia: {
                                ...data.aiMedia,
                                openaiImage: { ...data.aiMedia.openaiImage, apiBase: e.target.value },
                              },
                            })
                          }
                          className="w-full rounded-lg px-2.5 py-1.5 border text-sm font-mono"
                          style={inputStyle}
                        />
                      </div>
                      <div>
                        <label className="block text-[0.8125rem] opacity-70 mb-1">API Key</label>
                        <input
                          type="password"
                          value={data.aiMedia.openaiImage.apiKey}
                          onChange={(e) =>
                            setData({
                              ...data,
                              aiMedia: {
                                ...data.aiMedia,
                                openaiImage: { ...data.aiMedia.openaiImage, apiKey: e.target.value },
                              },
                            })
                          }
                          placeholder="sk-..."
                          className="w-full rounded-lg px-2.5 py-1.5 border text-sm font-mono"
                          style={inputStyle}
                        />
                      </div>
                      <div>
                        <label className="block text-[0.8125rem] opacity-70 mb-1">默认模型</label>
                        <input
                          type="text"
                          value={data.aiMedia.openaiImage.model}
                          onChange={(e) =>
                            setData({
                              ...data,
                              aiMedia: {
                                ...data.aiMedia,
                                openaiImage: { ...data.aiMedia.openaiImage, model: e.target.value },
                              },
                            })
                          }
                          className="w-full rounded-lg px-2.5 py-1.5 border text-sm font-mono"
                          style={inputStyle}
                        />
                      </div>
                    </div>
                  </section>

                  {/* Seedance / Ark */}
                  <section
                    className="p-4 rounded-xl border space-y-3"
                    style={{ backgroundColor: "var(--studio-panel-2)", borderColor: "var(--studio-border)" }}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <div className="text-sm font-bold flex items-center gap-2">
                          Seedance / 火山方舟（即梦视频生成）
                          {renderStatusBadge(data.aiMedia.seedance.configured)}
                        </div>
                        <p className="text-[0.8125rem] opacity-60 mt-0.5">
                          自动携带公网 Webhook 回调地址，也支持轮询拉取成片入库
                        </p>
                      </div>
                      {renderTestBtn("seedance")}
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div>
                        <label className="block text-[0.8125rem] opacity-70 mb-1">API Base URL</label>
                        <input
                          type="text"
                          value={data.aiMedia.seedance.apiBase}
                          onChange={(e) =>
                            setData({
                              ...data,
                              aiMedia: {
                                ...data.aiMedia,
                                seedance: { ...data.aiMedia.seedance, apiBase: e.target.value },
                              },
                            })
                          }
                          className="w-full rounded-lg px-2.5 py-1.5 border text-sm font-mono"
                          style={inputStyle}
                        />
                      </div>
                      <div>
                        <label className="block text-[0.8125rem] opacity-70 mb-1">API Key</label>
                        <input
                          type="password"
                          value={data.aiMedia.seedance.apiKey}
                          onChange={(e) =>
                            setData({
                              ...data,
                              aiMedia: {
                                ...data.aiMedia,
                                seedance: { ...data.aiMedia.seedance, apiKey: e.target.value },
                              },
                            })
                          }
                          className="w-full rounded-lg px-2.5 py-1.5 border text-sm font-mono"
                          style={inputStyle}
                        />
                      </div>
                      <div>
                        <label className="block text-[0.8125rem] opacity-70 mb-1">视频模型 / Endpoint ID</label>
                        <input
                          type="text"
                          value={data.aiMedia.seedance.model}
                          onChange={(e) =>
                            setData({
                              ...data,
                              aiMedia: {
                                ...data.aiMedia,
                                seedance: { ...data.aiMedia.seedance, model: e.target.value },
                              },
                            })
                          }
                          className="w-full rounded-lg px-2.5 py-1.5 border text-sm font-mono"
                          style={inputStyle}
                        />
                      </div>
                    </div>
                  </section>

                  {/* Kling */}
                  <section
                    className="p-4 rounded-xl border space-y-3"
                    style={{ backgroundColor: "var(--studio-panel-2)", borderColor: "var(--studio-border)" }}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <div className="text-sm font-bold flex items-center gap-2">
                          Kling 可灵 AI 视频生成
                          {renderStatusBadge(data.aiMedia.kling.configured)}
                        </div>
                        <p className="text-[0.8125rem] opacity-60 mt-0.5">
                          支持中转 API Key 或官方 AccessKey + SecretKey 自动签名 JWT，支持公网 Webhook 回调
                        </p>
                      </div>
                      {renderTestBtn("kling")}
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-[0.8125rem] opacity-70 mb-1">API Base URL</label>
                        <input
                          type="text"
                          value={data.aiMedia.kling.apiBase}
                          onChange={(e) =>
                            setData({
                              ...data,
                              aiMedia: {
                                ...data.aiMedia,
                                kling: { ...data.aiMedia.kling, apiBase: e.target.value },
                              },
                            })
                          }
                          className="w-full rounded-lg px-2.5 py-1.5 border text-sm font-mono"
                          style={inputStyle}
                        />
                      </div>
                      <div>
                        <label className="block text-[0.8125rem] opacity-70 mb-1">模型名称</label>
                        <input
                          type="text"
                          value={data.aiMedia.kling.model}
                          onChange={(e) =>
                            setData({
                              ...data,
                              aiMedia: {
                                ...data.aiMedia,
                                kling: { ...data.aiMedia.kling, model: e.target.value },
                              },
                            })
                          }
                          className="w-full rounded-lg px-2.5 py-1.5 border text-sm font-mono"
                          style={inputStyle}
                        />
                      </div>
                      <div>
                        <label className="block text-[0.8125rem] opacity-70 mb-1">中转 API Key（与下方 AK/SK 二选一）</label>
                        <input
                          type="password"
                          value={data.aiMedia.kling.apiKey}
                          onChange={(e) =>
                            setData({
                              ...data,
                              aiMedia: {
                                ...data.aiMedia,
                                kling: { ...data.aiMedia.kling, apiKey: e.target.value },
                              },
                            })
                          }
                          className="w-full rounded-lg px-2.5 py-1.5 border text-sm font-mono"
                          style={inputStyle}
                        />
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className="block text-[0.8125rem] opacity-70 mb-1">Access Key</label>
                          <input
                            type="password"
                            value={data.aiMedia.kling.accessKey}
                            onChange={(e) =>
                              setData({
                                ...data,
                                aiMedia: {
                                  ...data.aiMedia,
                                  kling: { ...data.aiMedia.kling, accessKey: e.target.value },
                                },
                              })
                            }
                            className="w-full rounded-lg px-2 py-1.5 border text-sm font-mono"
                            style={inputStyle}
                          />
                        </div>
                        <div>
                          <label className="block text-[0.8125rem] opacity-70 mb-1">Secret Key</label>
                          <input
                            type="password"
                            value={data.aiMedia.kling.secretKey}
                            onChange={(e) =>
                              setData({
                                ...data,
                                aiMedia: {
                                  ...data.aiMedia,
                                  kling: { ...data.aiMedia.kling, secretKey: e.target.value },
                                },
                              })
                            }
                            className="w-full rounded-lg px-2 py-1.5 border text-sm font-mono"
                            style={inputStyle}
                          />
                        </div>
                      </div>
                    </div>
                  </section>
                </div>
              )}

              {tab === "upload" && (
                <div className="space-y-4">
                  <section
                    className="p-4 rounded-2xl border space-y-4"
                    style={{ backgroundColor: "var(--ba-panel-2)", borderColor: "var(--studio-border)" }}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <h3 className="font-bold text-sm">云端切片上传参数（Worker / 网页手动上传 / Agent 共用）</h3>
                        <p className="text-xs opacity-70 mt-0.5">
                          通过 Cloudflare Tunnel 上传大体积 2K/4K 视频或图片时，较小的分片能有效防止断流和超时；支持断点续传。
                        </p>
                      </div>
                      <span className="px-2.5 py-0.5 rounded-full bg-[var(--ba-soft)] border border-[var(--ba-border)] text-xs font-mono font-bold text-[var(--ba-blue-text)] shrink-0">
                        默认 1 MB / 1 MB
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {[
                        { label: "512 KB 最稳（弱网）", th: 512, sz: 512 },
                        { label: "1 MB 均衡（推荐）", th: 1024, sz: 1024 },
                        { label: "2 MB 较快", th: 2048, sz: 2048 },
                        { label: "4 MB 高速", th: 4096, sz: 4096 },
                      ].map((p) => {
                        const curTh = data.upload?.chunkThresholdKb ?? 1024;
                        const curSz = data.upload?.chunkSizeKb ?? 1024;
                        const active = curTh === p.th && curSz === p.sz;
                        return (
                          <button
                            key={p.label}
                            type="button"
                            onClick={() =>
                              setData({
                                ...data,
                                upload: { chunkThresholdKb: p.th, chunkSizeKb: p.sz },
                              })
                            }
                            className={`px-3 py-1.5 rounded-xl border text-xs font-bold cursor-pointer transition ${
                              active
                                ? "border-[var(--ba-primary)] bg-[var(--ba-soft)] text-[var(--ba-blue-text)]"
                                : "border-[var(--ba-border)] bg-[var(--ba-panel)] text-[var(--ba-text)] hover:border-[var(--ba-primary)]"
                            }`}
                          >
                            {p.label}
                          </button>
                        );
                      })}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label className="block text-xs font-bold mb-1">
                          切片触发阈值（KB，范围 256 ~ 20480）
                        </label>
                        <input
                          type="number"
                          min={256}
                          max={20480}
                          step={256}
                          value={data.upload?.chunkThresholdKb ?? 1024}
                          onChange={(e) =>
                            setData({
                              ...data,
                              upload: {
                                chunkThresholdKb: Math.max(256, Math.min(20480, Number(e.target.value) || 1024)),
                                chunkSizeKb: data.upload?.chunkSizeKb ?? 1024,
                              },
                            })
                          }
                          className="w-full rounded-lg px-3 py-2 border text-sm font-mono"
                          style={inputStyle}
                        />
                        <p className="text-xs opacity-65 mt-1">
                          超过此大小的文件自动启用分片断点续传（当前约 {((data.upload?.chunkThresholdKb ?? 1024) / 1024).toFixed(2)} MB）
                        </p>
                      </div>

                      <div>
                        <label className="block text-xs font-bold mb-1">
                          单个切片大小（KB，范围 256 ~ 10240）
                        </label>
                        <input
                          type="number"
                          min={256}
                          max={10240}
                          step={256}
                          value={data.upload?.chunkSizeKb ?? 1024}
                          onChange={(e) =>
                            setData({
                              ...data,
                              upload: {
                                chunkThresholdKb: data.upload?.chunkThresholdKb ?? 1024,
                                chunkSizeKb: Math.max(256, Math.min(10240, Number(e.target.value) || 1024)),
                              },
                            })
                          }
                          className="w-full rounded-lg px-3 py-2 border text-sm font-mono"
                          style={inputStyle}
                        />
                        <p className="text-xs opacity-65 mt-1">
                          每一片单独发送并在失败时重试 5 次（当前约 {((data.upload?.chunkSizeKb ?? 1024) / 1024).toFixed(2)} MB / 片）
                        </p>
                      </div>
                    </div>
                  </section>
                </div>
              )}

              {errMsg && (
                <div className="p-3 rounded-xl bg-[var(--ba-pink-bg)] border border-[var(--ba-pink-border)] text-[var(--ba-pink-text)] text-sm font-medium">
                  {errMsg}
                </div>
              )}
              {saveMsg && (
                <div className="p-3 rounded-xl bg-[var(--ba-soft)] border border-[var(--ba-border)] text-[var(--ba-blue-text)] text-sm font-semibold">
                  {saveMsg}
                </div>
              )}
            </>
          )}
        </div>

        {/* Footer */}
        <div
          className="px-5 py-3.5 border-t flex items-center justify-between shrink-0"
          style={{ borderColor: "var(--studio-border)" }}
        >
          <span className="text-[0.8125rem] opacity-55">
            提示：留空脱敏密码框会保留已存密钥，不会被覆盖
          </span>
          <div className="flex items-center gap-2">
            <button
              onClick={onClose}
              className="px-3.5 py-1.5 rounded-xl border border-[var(--ba-border)] bg-[var(--ba-panel)] hover:bg-[var(--ba-soft)] text-[var(--ba-text)] font-semibold text-sm cursor-pointer"
            >
              关闭
            </button>
            <button
              disabled={saving || loading}
              onClick={() => void handleSave()}
              className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-xl bg-[var(--ba-primary)] hover:bg-[var(--ba-primary-hover)] text-white text-sm font-bold cursor-pointer disabled:opacity-50 shadow-xs"
            >
              {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
              保存全部配置
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
