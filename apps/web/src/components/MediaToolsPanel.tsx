import React, { useEffect, useState } from "react";
import {
  Camera,
  Download,
  Globe,
  Image as ImageIcon,
  Loader2,
  Mic,
  Music,
  RefreshCw,
  Search,
  Settings,
  Sparkles,
  Video,
} from "lucide-react";
import type { TimelineProject } from "@studio/schema";
import { studioApi, type AiMediaTask } from "../api";

interface MediaToolsPanelProps {
  project: TimelineProject;
  currentFrame: number;
  onProjectUpdated: (project: TimelineProject) => void;
  onOpenSettings: () => void;
  requestedTool?: "tts" | "capture" | "stock" | "ai";
  requestedAiKind?: "image" | "video";
  navNonce?: number;
}

export const MediaToolsPanel: React.FC<MediaToolsPanelProps> = ({
  project,
  currentFrame,
  onProjectUpdated,
  onOpenSettings,
  requestedTool,
  requestedAiKind,
  navNonce,
}) => {
  const [tool, setTool] = useState<"tts" | "capture" | "stock" | "ai">(requestedTool ?? "tts");
  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{ tone: "ok" | "err"; text: string } | null>(null);

  const [ttsProvider, setTtsProvider] = useState<"edge" | "breezeblue" | "fish" | "openai">("edge");
  const [ttsVoice, setTtsVoice] = useState("zh-CN-XiaoxiaoNeural");
  const [ttsInstructions, setTtsInstructions] = useState("");
  const [ttsText, setTtsText] = useState("");
  const [transcribeAssetId, setTranscribeAssetId] = useState("");

  const [captureUrl, setCaptureUrl] = useState("");
  const [captureFullPage, setCaptureFullPage] = useState(false);
  const [captureSelectors, setCaptureSelectors] = useState("h1, button, nav");
  const [capturedBoxes, setCapturedBoxes] = useState<
    Array<{
      selector: string;
      found: boolean;
      text?: string;
      centerXPercent?: number;
      centerYPercent?: number;
    }>
  >([]);

  const [stockKind, setStockKind] = useState<"video" | "image" | "sfx">("video");
  const [stockQuery, setStockQuery] = useState("");
  const [stockResults, setStockResults] = useState<
    Array<{
      id: string;
      title: string;
      meta: string;
      previewUrl: string;
      downloadUrl: string;
      isAudio?: boolean;
    }>
  >([]);
  const [importingId, setImportingId] = useState<string | null>(null);

  const [aiKind, setAiKind] = useState<"image" | "video">("image");
  const [aiImageProvider, setAiImageProvider] = useState<"auto" | "gemini" | "openai">("auto");
  const [aiVideoProvider, setAiVideoProvider] = useState<"auto" | "seedance" | "kling" | "veo">(
    "auto",
  );
  const [aiPrompt, setAiPrompt] = useState("");
  const [aiAspect, setAiAspect] = useState<"16:9" | "9:16" | "1:1">("16:9");
  const [aiTasks, setAiTasks] = useState<AiMediaTask[]>([]);

  const audioAssets = Object.values(project.assets).filter((a) => a.kind === "audio");

  useEffect(() => {
    if (requestedTool) setTool(requestedTool);
    if (requestedAiKind) setAiKind(requestedAiKind);
  }, [requestedTool, requestedAiKind, navNonce]);

  useEffect(() => {
    if (tool === "ai") {
      void studioApi
        .listAiMediaTasks(project.id)
        .then((r) => setAiTasks(r.tasks))
        .catch(() => undefined);
    }
  }, [tool, project.id]);

  const fieldCls =
    "w-full rounded-lg px-2.5 py-1.5 border border-[var(--ba-border)] bg-[var(--ba-panel)] text-sm text-[var(--ba-text)] placeholder:text-[var(--ba-muted)]/80";

  const handleSynthesize = async () => {
    if (!ttsText.trim()) return;
    setBusy(true);
    setStatusMsg(null);
    try {
      const res = await studioApi.ttsSynthesize(project.id, {
        text: ttsText.trim(),
        provider: ttsProvider,
        voice: ttsProvider === "edge" ? ttsVoice : undefined,
        instructions:
          ttsProvider === "breezeblue" && ttsInstructions.trim()
            ? ttsInstructions.trim()
            : undefined,
        startFrame: currentFrame,
        addToTimeline: true,
        updateCaptions: true,
      });
      onProjectUpdated(res.project);
      setStatusMsg({
        tone: "ok",
        text: `配音完成（${res.durationSec}秒），已加入音频轨并同步 ${res.captions.length} 条字级字幕！`,
      });
    } catch (err) {
      setStatusMsg({ tone: "err", text: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(false);
    }
  };

  const handleTranscribe = async () => {
    const target = transcribeAssetId || audioAssets[0]?.id;
    if (!target) return;
    setBusy(true);
    setStatusMsg(null);
    try {
      const res = await studioApi.transcribeAsset(project.id, {
        assetId: target,
        language: "zh",
        updateCaptions: true,
      });
      onProjectUpdated(res.project);
      setStatusMsg({
        tone: "ok",
        text: `Whisper 转写完成，已写入 ${res.captions.length} 条同步字幕！`,
      });
    } catch (err) {
      setStatusMsg({ tone: "err", text: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(false);
    }
  };

  const handleCapture = async () => {
    if (!captureUrl.trim()) return;
    setBusy(true);
    setStatusMsg(null);
    setCapturedBoxes([]);
    try {
      const selectors = captureSelectors
        .split(/[,\n]/)
        .map((s) => s.trim())
        .filter(Boolean);
      const res = await studioApi.captureWebpage(project.id, {
        url: captureUrl.trim(),
        fullPage: captureFullPage,
        deviceScaleFactor: 2,
        selectors,
      });
      onProjectUpdated(res.project);
      setCapturedBoxes(res.elements);
      setStatusMsg({
        tone: "ok",
        text: `2× 高清截图已存入素材库「${res.asset.name}」`,
      });
    } catch (err) {
      setStatusMsg({ tone: "err", text: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(false);
    }
  };

  const handleSearchStock = async () => {
    if (!stockQuery.trim()) return;
    setBusy(true);
    setStatusMsg(null);
    setStockResults([]);
    try {
      if (stockKind === "sfx") {
        const res = await studioApi.searchSfx({ query: stockQuery.trim(), limit: 8 });
        setStockResults(
          res.items.map((i) => ({
            id: i.id,
            title: i.name,
            meta: `${i.durationSec}s · ${i.author}`,
            previewUrl: i.previewUrl,
            downloadUrl: i.previewUrl,
            isAudio: true,
          })),
        );
        if (res.items.length === 0)
          setStatusMsg({ tone: "err", text: "未搜到相关音效，请尝试英文关键词如 whoosh / click" });
      } else {
        const res = await studioApi.searchStock({
          query: stockQuery.trim(),
          kind: stockKind,
          limit: 6,
        });
        setStockResults(
          res.items.map((i) => ({
            id: i.id,
            title: i.title,
            meta: `${i.provider} · ${i.width}×${i.height}${i.durationSec ? ` · ${i.durationSec}s` : ""}`,
            previewUrl: i.previewUrl,
            downloadUrl: i.downloadUrl,
          })),
        );
        if (res.items.length === 0) {
          setStatusMsg({
            tone: "err",
            text: res.warnings[0] || "未找到匹配素材，建议改用英文关键词搜索",
          });
        }
      }
    } catch (err) {
      setStatusMsg({ tone: "err", text: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(false);
    }
  };

  const handleImportStock = async (item: { id: string; title: string; downloadUrl: string }) => {
    setImportingId(item.id);
    setStatusMsg(null);
    try {
      await studioApi.importUrlAsset(project.id, item.downloadUrl, item.title.slice(0, 40));
      setStatusMsg({ tone: "ok", text: `已导入「${item.title.slice(0, 22)}」到工程素材库` });
    } catch (err) {
      setStatusMsg({ tone: "err", text: err instanceof Error ? err.message : String(err) });
    } finally {
      setImportingId(null);
    }
  };

  const handleGenerateAi = async () => {
    if (!aiPrompt.trim()) return;
    setBusy(true);
    setStatusMsg(null);
    try {
      if (aiKind === "image") {
        const res = await studioApi.generateAiImage(project.id, {
          prompt: aiPrompt.trim(),
          provider: aiImageProvider,
          aspectRatio: aiAspect,
        });
        onProjectUpdated(res.project);
        setAiTasks((prev) => [res.task, ...prev]);
        setStatusMsg({ tone: "ok", text: `AI 生图完成，已入库「${res.asset.name}」` });
      } else {
        const res = await studioApi.generateAiVideo(project.id, {
          prompt: aiPrompt.trim(),
          provider: aiVideoProvider,
          aspectRatio: aiAspect,
          durationSec: 5,
        });
        setAiTasks((prev) => [res.task, ...prev]);
        setStatusMsg({
          tone: "ok",
          text: `AI 视频任务已提交（${res.task.provider}），支持 Webhook 自动回传或手动刷新进度`,
        });
      }
    } catch (err) {
      setStatusMsg({ tone: "err", text: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(false);
    }
  };

  const handlePollTask = async (taskId: string) => {
    try {
      const res = await studioApi.pollAiMediaTask(taskId);
      setAiTasks((prev) => prev.map((t) => (t.id === taskId ? res.task : t)));
      if (res.task.status === "completed") {
        setStatusMsg({ tone: "ok", text: "AI 视频已生成并自动加入工程素材库！" });
      }
    } catch (err) {
      setStatusMsg({ tone: "err", text: err instanceof Error ? err.message : String(err) });
    }
  };

  return (
    <div className="flex-1 flex flex-col overflow-hidden bg-[var(--ba-panel-2)] text-[var(--ba-text)]">
      <div className="p-2.5 border-b border-[var(--ba-border)] bg-[var(--ba-panel)] space-y-2">
        <div className="grid grid-cols-4 gap-1">
          {(
            [
              ["tts", "配音", Mic],
              ["capture", "截图", Camera],
              ["stock", "素材库", Search],
              ["ai", "AI生成", Sparkles],
            ] as const
          ).map(([id, label, Icon]) => (
            <button
              key={id}
              onClick={() => {
                setTool(id);
                setStatusMsg(null);
              }}
              className={`py-1.5 rounded-lg text-xs font-bold flex flex-col items-center gap-0.5 cursor-pointer transition border ${
                tool === id
                  ? "bg-[var(--ba-primary)] text-white border-[var(--ba-primary)] shadow-2xs"
                  : "bg-[var(--ba-panel-2)] text-[var(--ba-muted)] border-[var(--ba-border)] hover:text-[var(--ba-text)] hover:bg-[var(--ba-soft)]"
              }`}
            >
              <Icon className={`w-3.5 h-3.5 ${tool === id ? "text-white" : "text-[var(--ba-icon)]"}`} />
              {label}
            </button>
          ))}
        </div>

        <button
          onClick={onOpenSettings}
          className="w-full py-1.5 px-2 rounded-lg border border-[var(--ba-border)] bg-[var(--ba-panel-2)] hover:bg-[var(--ba-soft)] text-xs font-semibold text-[var(--ba-text)] flex items-center justify-center gap-1.5 cursor-pointer transition"
        >
          <Settings className="w-3 h-3 text-[var(--ba-icon)]" />
          配置 BreezeBlue / Pexels / Veo / Kling 密钥
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-3 space-y-3 text-sm">
        {statusMsg && (
          <div
            className={`p-2.5 rounded-xl text-[0.8125rem] border font-medium ${
              statusMsg.tone === "ok"
                ? "bg-[var(--ba-soft)] border-[var(--ba-border)] text-[var(--ba-blue-text)]"
                : "bg-[var(--ba-pink-bg)] border-[var(--ba-pink-border)] text-[var(--ba-pink-text)]"
            }`}
          >
            {statusMsg.text}
          </div>
        )}

        {tool === "tts" && (
          <div className="space-y-2.5">
            <div>
              <label className="block text-xs text-[var(--ba-muted)] font-semibold mb-1">配音引擎</label>
              <select
                value={ttsProvider}
                onChange={(e) => setTtsProvider(e.target.value as typeof ttsProvider)}
                className={fieldCls}
              >
                <option value="edge">Edge-TTS（免费免 Key · 原生精准字幕）</option>
                <option value="breezeblue">BreezeBlue（Breeze TTS 2 · 声线设计）</option>
                <option value="fish">Fish Audio</option>
                <option value="openai">OpenAI 兼容 TTS</option>
              </select>
            </div>

            {ttsProvider === "edge" && (
              <div>
                <label className="block text-xs text-[var(--ba-muted)] font-semibold mb-1">音色</label>
                <select
                  value={ttsVoice}
                  onChange={(e) => setTtsVoice(e.target.value)}
                  className={fieldCls}
                >
                  <option value="zh-CN-XiaoxiaoNeural">晓晓（女声 · 温暖自然）</option>
                  <option value="zh-CN-YunxiNeural">云希（男声 · 阳光解说）</option>
                  <option value="zh-CN-YunjianNeural">云健（男声 · 沉稳播报）</option>
                  <option value="zh-CN-XiaoyiNeural">晓伊（女声 · 活泼轻快）</option>
                  <option value="en-US-AriaNeural">Aria（英文女声）</option>
                </select>
              </div>
            )}

            {ttsProvider === "breezeblue" && (
              <div>
                <label className="block text-xs text-[var(--ba-muted)] font-semibold mb-1">
                  声线描述 / 情绪指令（可选）
                </label>
                <input
                  type="text"
                  value={ttsInstructions}
                  onChange={(e) => setTtsInstructions(e.target.value)}
                  placeholder="如：温暖自信的年轻女声，节奏明快"
                  className={fieldCls}
                />
              </div>
            )}

            <div>
              <label className="block text-xs text-[var(--ba-muted)] font-semibold mb-1">
                口播文案（自动从第 {currentFrame} 帧插入音频轨并同步字幕）
              </label>
              <textarea
                rows={4}
                value={ttsText}
                onChange={(e) => setTtsText(e.target.value)}
                placeholder="输入中文或英文旁白文案，点击下方一键合成配音与同步字幕..."
                className={`${fieldCls} resize-none`}
              />
            </div>

            <button
              disabled={busy || !ttsText.trim()}
              onClick={() => void handleSynthesize()}
              className="w-full py-2 rounded-xl bg-[var(--ba-primary)] hover:bg-[var(--ba-primary-hover)] text-white font-bold text-sm flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 shadow-xs"
            >
              {busy ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Mic className="w-3.5 h-3.5" />
              )}
              一键合成配音 + 同步字幕
            </button>

            <div className="pt-3 border-t border-[var(--ba-border)] space-y-2">
              <div className="text-[0.8125rem] font-bold text-[var(--ba-text)]">
                已有成品配音？Whisper 提取字级字幕
              </div>
              {audioAssets.length === 0 ? (
                <div className="text-xs text-[var(--ba-muted)]">
                  请先在「素材箱」标签上传 MP3/WAV 配音文件
                </div>
              ) : (
                <>
                  <select
                    value={transcribeAssetId || audioAssets[0].id}
                    onChange={(e) => setTranscribeAssetId(e.target.value)}
                    className={fieldCls}
                  >
                    {audioAssets.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                  </select>
                  <button
                    disabled={busy}
                    onClick={() => void handleTranscribe()}
                    className="w-full py-1.5 rounded-lg border border-[var(--ba-border)] bg-[var(--ba-panel)] hover:bg-[var(--ba-soft)] text-[var(--ba-blue-text)] text-[0.8125rem] font-bold cursor-pointer disabled:opacity-50"
                  >
                    提取精准字级字幕
                  </button>
                </>
              )}
            </div>
          </div>
        )}

        {tool === "capture" && (
          <div className="space-y-2.5">
            <div>
              <label className="block text-xs text-[var(--ba-muted)] font-semibold mb-1">
                目标网页地址（支持公网 HTTPS）
              </label>
              <input
                type="url"
                value={captureUrl}
                onChange={(e) => setCaptureUrl(e.target.value)}
                placeholder="https://example.com"
                className={`${fieldCls} font-mono`}
              />
            </div>

            <div>
              <label className="block text-xs text-[var(--ba-muted)] font-semibold mb-1">
                提取 DOM 坐标选择器（逗号分隔，自动换算聚光灯 X%/Y%）
              </label>
              <input
                type="text"
                value={captureSelectors}
                onChange={(e) => setCaptureSelectors(e.target.value)}
                placeholder="h1, .hero-cta, nav"
                className={`${fieldCls} font-mono`}
              />
            </div>

            <label className="flex items-center gap-2 text-[0.8125rem] text-[var(--ba-text)] cursor-pointer">
              <input
                type="checkbox"
                checked={captureFullPage}
                onChange={(e) => setCaptureFullPage(e.target.checked)}
                className="accent-[#128AFA]"
              />
              截取完整长图（适合「网页长图滚动导览」卡片）
            </label>

            <button
              disabled={busy || !captureUrl.trim()}
              onClick={() => void handleCapture()}
              className="w-full py-2 rounded-xl bg-[var(--ba-primary)] hover:bg-[var(--ba-primary-hover)] text-white font-bold text-sm flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 shadow-xs"
            >
              {busy ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Globe className="w-3.5 h-3.5" />
              )}
              抓取 2× 高清截图并提取坐标
            </button>

            {capturedBoxes.length > 0 && (
              <div className="space-y-1.5 pt-2 border-t border-[var(--ba-border)]">
                <div className="text-xs font-bold text-[var(--ba-text)]">
                  已提取的 DOM 百分比坐标：
                </div>
                {capturedBoxes.map((b, i) => (
                  <div
                    key={i}
                    className="p-2 rounded-lg border border-[var(--ba-border)] bg-[var(--ba-panel)] text-xs font-mono space-y-0.5"
                  >
                    <div className="text-[var(--ba-blue-text)] font-bold truncate">{b.selector}</div>
                    {b.found ? (
                      <div className="text-[var(--ba-text)]">
                        中心点: X {b.centerXPercent}% · Y {b.centerYPercent}%
                      </div>
                    ) : (
                      <div className="text-[var(--ba-yellow-text)]">未匹配到可见元素</div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {tool === "stock" && (
          <div className="space-y-2.5">
            <div className="grid grid-cols-3 gap-1">
              {(
                [
                  ["video", "视频", Video],
                  ["image", "图片", ImageIcon],
                  ["sfx", "音效", Music],
                ] as const
              ).map(([k, label, Icon]) => (
                <button
                  key={k}
                  onClick={() => {
                    setStockKind(k);
                    setStockResults([]);
                  }}
                  className={`py-1.5 rounded-lg text-[0.8125rem] font-semibold flex items-center justify-center gap-1 cursor-pointer border transition ${
                    stockKind === k
                      ? "bg-[var(--ba-soft)] text-[var(--ba-blue-text)] border-[var(--ba-primary)]"
                      : "bg-[var(--ba-panel)] text-[var(--ba-muted)] border-[var(--ba-border)] hover:bg-[var(--ba-soft)]/80"
                  }`}
                >
                  <Icon className="w-3 h-3 text-[var(--ba-icon)]" />
                  {label}
                </button>
              ))}
            </div>

            <div className="flex gap-1.5">
              <input
                type="text"
                value={stockQuery}
                onChange={(e) => setStockQuery(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && void handleSearchStock()}
                placeholder={
                  stockKind === "sfx" ? "搜音效如 whoosh / click..." : "搜免版权素材如 tech city..."
                }
                className={`${fieldCls} flex-1 min-w-0`}
              />
              <button
                disabled={busy || !stockQuery.trim()}
                onClick={() => void handleSearchStock()}
                className="px-3 rounded-lg bg-[var(--ba-primary)] hover:bg-[var(--ba-primary-hover)] text-white font-bold text-sm cursor-pointer disabled:opacity-50"
              >
                {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : "搜索"}
              </button>
            </div>

            <div className="space-y-2">
              {stockResults.map((item) => (
                <div
                  key={item.id}
                  className="p-2.5 rounded-xl border border-[var(--ba-border)] bg-[var(--ba-panel)] ba-shadow-sm space-y-1.5"
                >
                  {item.isAudio ? (
                    <audio controls src={item.previewUrl} className="w-full h-7" />
                  ) : item.previewUrl ? (
                    <img
                      src={item.previewUrl}
                      alt={item.title}
                      className="w-full h-24 object-cover rounded-lg border border-[var(--ba-border)]"
                    />
                  ) : null}
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-[0.8125rem] font-semibold text-[var(--ba-text)] truncate">
                        {item.title}
                      </div>
                      <div className="text-xs text-[var(--ba-muted)] truncate">{item.meta}</div>
                    </div>
                    <button
                      disabled={importingId === item.id}
                      onClick={() => void handleImportStock(item)}
                      className="shrink-0 px-2.5 py-1 rounded-lg bg-[var(--ba-soft)] hover:bg-[var(--ba-soft-hover)] border border-[var(--ba-border)] text-[var(--ba-blue-text)] text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                    >
                      {importingId === item.id ? (
                        <Loader2 className="w-3 h-3 animate-spin" />
                      ) : (
                        <Download className="w-3 h-3" />
                      )}
                      导入
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {tool === "ai" && (
          <div className="space-y-2.5">
            <div className="grid grid-cols-2 gap-1.5">
              <button
                onClick={() => setAiKind("image")}
                className={`py-1.5 rounded-lg text-[0.8125rem] font-bold border cursor-pointer transition ${
                  aiKind === "image"
                    ? "bg-[var(--ba-primary)] text-white border-[var(--ba-primary)]"
                    : "bg-[var(--ba-panel)] text-[var(--ba-muted)] border-[var(--ba-border)] hover:bg-[var(--ba-soft)]"
                }`}
              >
                AI 生图（直接入库）
              </button>
              <button
                onClick={() => setAiKind("video")}
                className={`py-1.5 rounded-lg text-[0.8125rem] font-bold border cursor-pointer transition ${
                  aiKind === "video"
                    ? "bg-[var(--ba-primary)] text-white border-[var(--ba-primary)]"
                    : "bg-[var(--ba-panel)] text-[var(--ba-muted)] border-[var(--ba-border)] hover:bg-[var(--ba-soft)]"
                }`}
              >
                AI 生视频（异步）
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-xs text-[var(--ba-muted)] font-semibold mb-1">
                  模型服务
                </label>
                {aiKind === "image" ? (
                  <select
                    value={aiImageProvider}
                    onChange={(e) => setAiImageProvider(e.target.value as typeof aiImageProvider)}
                    className={fieldCls}
                  >
                    <option value="auto">自动选择已配置</option>
                    <option value="gemini">Google Gemini 生图</option>
                    <option value="openai">OpenAI 兼容生图</option>
                  </select>
                ) : (
                  <select
                    value={aiVideoProvider}
                    onChange={(e) => setAiVideoProvider(e.target.value as typeof aiVideoProvider)}
                    className={fieldCls}
                  >
                    <option value="auto">自动选择已配置</option>
                    <option value="seedance">Seedance / 火山方舟</option>
                    <option value="kling">Kling 可灵</option>
                    <option value="veo">Google Veo</option>
                  </select>
                )}
              </div>
              <div>
                <label className="block text-xs text-[var(--ba-muted)] font-semibold mb-1">
                  画幅比例
                </label>
                <select
                  value={aiAspect}
                  onChange={(e) => setAiAspect(e.target.value as typeof aiAspect)}
                  className={fieldCls}
                >
                  <option value="16:9">16:9 横屏</option>
                  <option value="9:16">9:16 竖屏</option>
                  <option value="1:1">1:1 方形</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs text-[var(--ba-muted)] font-semibold mb-1">
                画面提示词（Prompt）
              </label>
              <textarea
                rows={3}
                value={aiPrompt}
                onChange={(e) => setAiPrompt(e.target.value)}
                placeholder="描述你想要的视觉画面、光影风格与构图..."
                className={`${fieldCls} resize-none`}
              />
            </div>

            <button
              disabled={busy || !aiPrompt.trim()}
              onClick={() => void handleGenerateAi()}
              className="w-full py-2 rounded-xl bg-[var(--ba-primary)] hover:bg-[var(--ba-primary-hover)] text-white font-bold text-sm flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 shadow-xs"
            >
              {busy ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Sparkles className="w-3.5 h-3.5" />
              )}
              {aiKind === "image" ? "立即生成图片" : "提交 AI 视频任务"}
            </button>

            {aiTasks.length > 0 && (
              <div className="space-y-1.5 pt-2 border-t border-[var(--ba-border)]">
                <div className="text-xs font-bold text-[var(--ba-muted)]">近期 AI 生成任务</div>
                {aiTasks.slice(0, 6).map((t) => (
                  <div
                    key={t.id}
                    className="p-2 rounded-xl border border-[var(--ba-border)] bg-[var(--ba-panel)] space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-mono uppercase text-[var(--ba-text)] font-semibold">
                        {t.provider} · {t.kind === "image" ? "图片" : "视频"}
                      </span>
                      <span
                        className={`text-xs px-1.5 py-0.5 rounded-full font-bold ${
                          t.status === "completed"
                            ? "bg-[var(--ba-soft)] text-[var(--ba-blue-text)]"
                            : t.status === "failed"
                              ? "bg-[var(--ba-pink-bg)] text-[var(--ba-pink-text)]"
                              : "bg-[var(--ba-yellow-bg)] text-[var(--ba-yellow-text)]"
                        }`}
                      >
                        {t.status === "completed"
                          ? "已完成"
                          : t.status === "failed"
                            ? "失败"
                            : "生成中"}
                      </span>
                    </div>
                    <div className="text-xs text-[var(--ba-muted)] truncate">{t.prompt}</div>
                    {t.status === "running" && (
                      <button
                        onClick={() => void handlePollTask(t.id)}
                        className="inline-flex items-center gap-1 text-xs text-[var(--ba-blue-text)] font-semibold hover:underline cursor-pointer"
                      >
                        <RefreshCw className="w-3 h-3" />
                        刷新生成进度
                      </button>
                    )}
                    {t.error && <div className="text-xs text-[var(--ba-pink-text)]">{t.error}</div>}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
