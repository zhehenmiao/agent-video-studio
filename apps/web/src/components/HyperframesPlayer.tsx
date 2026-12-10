import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Code2,
  Crosshair,
  Grid,
  Loader2,
  Palette,
  Pause,
  Play,
  RefreshCw,
  Send,
  ShieldCheck,
  SkipBack,
  Sparkles,
  Volume2,
  VolumeX,
  Wrench,
  X,
} from "lucide-react";
import {
  createHyperframesStarter,
  type CaptionStylePreset,
  type ThemeSkinPreset,
  type TimelineOperation,
  type TimelineProject,
} from "@studio/schema";
import { getSavedToken, studioApi, type ReviewCommentItem } from "../api";

interface HyperframesPlayerProps {
  project: TimelineProject;
  comments: ReviewCommentItem[];
  currentFrame: number;
  onFrameChange: (frame: number) => void;
  onApplyOp: (op: TimelineOperation, toolName?: string) => Promise<void>;
  onProjectUpdated: (project: TimelineProject) => void;
  onAskDirector: (prompt: string) => void;
  onToast: (text: string, tone?: "info" | "agent" | "error") => void;
}

const RES_PRESETS = [
  { label: "16:9 · 1080p 横屏", width: 1920, height: 1080 },
  { label: "16:9 · 2K 横屏", width: 2560, height: 1440 },
  { label: "16:9 · 4K 超清", width: 3840, height: 2160 },
  { label: "9:16 · 1080p 竖屏", width: 1080, height: 1920 },
  { label: "9:16 · 4K 竖屏", width: 2160, height: 3840 },
  { label: "3:4 · 小红书竖屏", width: 1080, height: 1440 },
  { label: "1:1 · 社交方屏", width: 1080, height: 1080 },
  { label: "4:3 · 经典横屏", width: 1440, height: 1080 },
  { label: "21:9 · 电影宽屏", width: 2560, height: 1080 },
];

function clampEvenDim(v: number, fallback: number): number {
  const n = Math.round(Number.isFinite(v) ? v : fallback);
  const clamped = Math.max(320, Math.min(4096, n));
  return clamped % 2 === 0 ? clamped : clamped - 1;
}

const THEME_OPTIONS: Array<{ id: ThemeSkinPreset; name: string; swatch: string }> = [
  { id: "default", name: "默认原片", swatch: "#1e293b" },
  { id: "midnight-indigo", name: "午夜靛蓝", swatch: "#4f46e5" },
  { id: "apple-light", name: "苹果极简白", swatch: "#f1f5f9" },
  { id: "warm-paper", name: "暖纸科普", swatch: "#f5e6d3" },
  { id: "cyber-neon", name: "赛博霓虹", swatch: "#c026d3" },
  { id: "cinema-gold", name: "电影黑金", swatch: "#d97706" },
  { id: "finance-navy", name: "财经深蓝", swatch: "#059669" },
];

const CAPTION_OPTIONS: Array<{ id: CaptionStylePreset; name: string }> = [
  { id: "glass-pill", name: "毛玻璃胶囊" },
  { id: "karaoke-bold", name: "爆款黄底高亮" },
  { id: "cinema-bar", name: "电影宽银幕条" },
  { id: "minimal-clean", name: "极简白字描边" },
  { id: "neon-pop", name: "霓虹渐变弹幕" },
];

const SCENE_COLORS = [
  "bg-indigo-500/22 border-indigo-400/45 text-indigo-200",
  "bg-cyan-500/20 border-cyan-400/45 text-cyan-200",
  "bg-purple-500/22 border-purple-400/45 text-purple-200",
  "bg-emerald-500/20 border-emerald-400/45 text-emerald-200",
  "bg-amber-500/20 border-amber-400/45 text-amber-200",
];

interface ParsedSceneClip {
  index: number;
  label: string;
  startSec: number;
  durationSec: number;
}

function parseScenesFromHtml(html: string, totalSec: number): ParsedSceneClip[] {
  if (!html.trim() || typeof DOMParser === "undefined") return [];
  try {
    const doc = new DOMParser().parseFromString(`<div>${html}</div>`, "text/html");
    const nodes = Array.from(doc.querySelectorAll(".clip[data-start][data-duration]"));
    return nodes
      .map((el, idx) => {
        const startSec = Math.max(0, parseFloat(el.getAttribute("data-start") || "0") || 0);
        const durationSec = Math.max(
          0.2,
          parseFloat(el.getAttribute("data-duration") || String(totalSec)) || 2,
        );
        const explicitLabel = el.getAttribute("data-label")?.trim();
        const headingText = el.querySelector("h1,h2,h3,.title,.headline,.badge")?.textContent?.trim();
        const idLabel = el.getAttribute("id")?.trim();
        const rawLabel = explicitLabel || headingText || idLabel || `第 ${idx + 1} 幕`;
        const cleanLabel = rawLabel.replace(/\s+/g, " ").slice(0, 14);
        return { index: idx + 1, label: cleanLabel, startSec, durationSec };
      })
      .sort((a, b) => a.startSec - b.startSec);
  } catch {
    return [];
  }
}

function formatClock(sec: number): string {
  const safe = Math.max(0, sec);
  const m = Math.floor(safe / 60);
  const s = Math.floor(safe % 60);
  const cs = Math.floor((safe - Math.floor(safe)) * 100);
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}.${String(cs).padStart(2, "0")}`;
}

export const HyperframesPlayer: React.FC<HyperframesPlayerProps> = ({
  project,
  comments,
  currentFrame,
  onFrameChange,
  onApplyOp,
  onProjectUpdated,
  onAskDirector,
  onToast,
}) => {
  const fps = Math.max(1, project.meta.fps || 30);
  const totalFrames = Math.max(1, project.meta.durationInFrames || 450);
  const totalSec = totalFrames / fps;

  const [isPlaying, setIsPlaying] = useState(false);
  const [mutedPreview, setMutedPreview] = useState(false);
  const [showSafeGrid, setShowSafeGrid] = useState(false);
  const [showLintPopover, setShowLintPopover] = useState(false);
  const [showStylePopover, setShowStylePopover] = useState(false);
  const [showCustomResPopover, setShowCustomResPopover] = useState(false);
  const [customW, setCustomW] = useState(project.meta.width || 1920);
  const [customH, setCustomH] = useState(project.meta.height || 1080);
  const [auditing, setAuditing] = useState(false);
  const [runtimeScriptError, setRuntimeScriptError] = useState<string | null>(null);
  const [showSourceModal, setShowSourceModal] = useState(false);
  const [reloadNonce, setReloadNonce] = useState(0);

  // Click-to-Annotate ("指哪改哪") state
  const [annotateMode, setAnnotateMode] = useState(false);
  const [pinDraft, setPinDraft] = useState<{ x: number; y: number; text: string } | null>(null);

  // Source drawer draft state (only loaded if advanced user opens </>)
  const [draftHtml, setDraftHtml] = useState("");
  const [draftCss, setDraftCss] = useState("");
  const [draftScript, setDraftScript] = useState("");
  const [savingCode, setSavingCode] = useState(false);

  const iframeRef = useRef<HTMLIFrameElement>(null);
  const frameRef = useRef(currentFrame);
  frameRef.current = currentFrame;
  const audioRefs = useRef<Map<string, HTMLAudioElement>>(new Map());

  const effectiveComp = useMemo(
    () =>
      project.composition && project.composition.html.trim()
        ? project.composition
        : createHyperframesStarter(project.workflow?.workflowId ?? "product-promo"),
    [project.composition, project.workflow?.workflowId],
  );

  const scenes = useMemo(
    () => parseScenesFromHtml(effectiveComp.html, totalSec),
    [effectiveComp.html, totalSec],
  );

  const previewUrl = useMemo(() => {
    const token = getSavedToken();
    const qs = new URLSearchParams({
      v: String(project.version),
      r: String(reloadNonce),
    });
    if (token) qs.set("token", token);
    return `/api/v1/projects/${encodeURIComponent(project.id)}/preview.html?${qs.toString()}`;
  }, [project.id, project.version, reloadNonce]);

  const sendSeek = useCallback(
    (timeSec: number) => {
      const clamped = Math.max(0, Math.min(totalSec, timeSec));
      iframeRef.current?.contentWindow?.postMessage({ type: "hf:seek", timeSec: clamped }, "*");
    },
    [totalSec],
  );

  const syncAudioElements = useCallback(
    (timeSec: number, playing: boolean) => {
      const tracks = project.audioTracks ?? [];
      for (const t of tracks) {
        const el = audioRefs.current.get(t.id);
        if (!el) continue;
        const asset = project.assets[t.assetId];
        if (!asset) continue;

        const dur = t.durationSec ?? asset.durationSec ?? totalSec;
        const inRange = timeSec >= t.startSec && timeSec < t.startSec + dur;
        const targetOffset = Math.max(0, (t.trimStartSec ?? 0) + (timeSec - t.startSec));

        el.muted = mutedPreview || Boolean(t.muted);
        el.volume = Math.max(0, Math.min(1, t.volume ?? 1));

        if (!inRange || !playing) {
          if (!el.paused) el.pause();
          if (inRange && Math.abs(el.currentTime - targetOffset) > 0.15) {
            try {
              el.currentTime = targetOffset;
            } catch {}
          }
        } else {
          if (Math.abs(el.currentTime - targetOffset) > 0.25) {
            try {
              el.currentTime = targetOffset;
            } catch {}
          }
          if (el.paused) {
            void el.play().catch(() => undefined);
          }
        }
      }
    },
    [mutedPreview, project.assets, project.audioTracks, totalSec],
  );

  // Stop playback & clear annotation draft cleanly whenever switching projects
  useEffect(() => {
    setIsPlaying(false);
    setPinDraft(null);
    setAnnotateMode(false);
    setShowCustomResPopover(false);
  }, [project.id]);

  useEffect(() => {
    setCustomW(project.meta.width || 1920);
    setCustomH(project.meta.height || 1080);
  }, [project.meta.width, project.meta.height]);

  useEffect(() => {
    const onMsg = (evt: MessageEvent) => {
      if (!evt.data || typeof evt.data !== "object") return;
      if (evt.data.type === "hf:ready") {
        setRuntimeScriptError(evt.data.error ? String(evt.data.error) : null);
        sendSeek(frameRef.current / fps);
      }
    };
    window.addEventListener("message", onMsg);
    return () => window.removeEventListener("message", onMsg);
  }, [fps, sendSeek]);

  useEffect(() => {
    sendSeek(currentFrame / fps);
    if (!isPlaying) {
      syncAudioElements(currentFrame / fps, false);
    }
  }, [currentFrame, fps, isPlaying, sendSeek, syncAudioElements]);

  useEffect(() => {
    if (!isPlaying) {
      syncAudioElements(frameRef.current / fps, false);
      return;
    }

    let rafId = 0;
    let startWall = performance.now();
    let startMediaSec = frameRef.current / fps;
    if (startMediaSec >= totalSec - 0.04) startMediaSec = 0;

    const tick = (now: number) => {
      const elapsed = (now - startWall) / 1000;
      let nextSec = startMediaSec + elapsed;
      if (nextSec >= totalSec) {
        startWall = now;
        startMediaSec = 0;
        nextSec = 0;
      }
      const nextFrame = Math.min(totalFrames - 1, Math.floor(nextSec * fps));
      sendSeek(nextSec);
      syncAudioElements(nextSec, true);
      if (nextFrame !== frameRef.current) {
        frameRef.current = nextFrame;
        onFrameChange(nextFrame);
      }
      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => {
      window.cancelAnimationFrame(rafId);
      syncAudioElements(frameRef.current / fps, false);
    };
  }, [fps, isPlaying, onFrameChange, sendSeek, syncAudioElements, totalFrames, totalSec]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag && ["INPUT", "TEXTAREA", "SELECT"].includes(tag)) return;
      if (e.key === "Escape" && (annotateMode || pinDraft)) {
        setAnnotateMode(false);
        setPinDraft(null);
      } else if (e.code === "Space") {
        e.preventDefault();
        setIsPlaying((p) => !p);
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        setIsPlaying(false);
        onFrameChange(Math.max(0, frameRef.current - 1));
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        setIsPlaying(false);
        onFrameChange(Math.min(totalFrames - 1, frameRef.current + 1));
      } else if (e.key === "Home") {
        e.preventDefault();
        setIsPlaying(false);
        onFrameChange(0);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [annotateMode, onFrameChange, pinDraft, totalFrames]);

  const handleRunAudit = async () => {
    setAuditing(true);
    try {
      const res = await studioApi.auditComposition(project.id);
      onProjectUpdated(res.project);
      if (res.lint.ok) {
        onToast("护栏 #1 实机无头浏览器审计通过（0 报错）", "info");
      } else {
        setShowLintPopover(true);
        onToast(`护栏检出 ${res.lint.errors.length} 处隐患，可一键交给 AI 自动修复`, "error");
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : "审计失败", "error");
    } finally {
      setAuditing(false);
    }
  };

  const openSourceDrawer = () => {
    setDraftHtml(effectiveComp.html);
    setDraftCss(effectiveComp.css);
    setDraftScript(effectiveComp.script);
    setShowSourceModal(true);
  };

  const handleSaveSource = async () => {
    setSavingCode(true);
    try {
      const res = await studioApi.setComposition(project.id, {
        html: draftHtml,
        css: draftCss,
        script: draftScript,
        runRuntimeAudit: true,
      });
      onProjectUpdated(res.project);
      if (res.lint.ok) {
        onToast("HyperFrames 代码已保存并通过护栏校验", "info");
        setShowSourceModal(false);
      } else {
        onToast(`已保存，但护栏检出 ${res.lint.errors.length} 条错误`, "error");
        setShowLintPopover(true);
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : "保存失败", "error");
    } finally {
      setSavingCode(false);
    }
  };

  const currentSec = currentFrame / fps;
  const activeScene = scenes.find(
    (s) => currentSec >= s.startSec - 0.01 && currentSec < s.startSec + s.durationSec,
  );
  const visibleCommentPins = comments.filter(
    (c) => !c.resolved && c.xPercent !== null && c.yPercent !== null && Math.abs(c.timeSec - currentSec) <= 1.2,
  );

  const lastLint = project.composition?.lastLint;
  const lintErrors = [
    ...(lastLint?.errors ?? []),
    ...(runtimeScriptError ? [`预览运行时错误: ${runtimeScriptError}`] : []),
  ];
  const lintWarnings = lastLint?.warnings ?? [];
  const lintOk = lintErrors.length === 0;
  const beats = project.beats ?? [];
  const activeTheme = project.composition?.themePreset ?? "default";
  const activeCaption = project.composition?.captionStyle ?? "glass-pill";

  const sendPinToDirector = () => {
    if (!pinDraft || !pinDraft.text.trim()) return;
    const sceneCtx = activeScene ? `（当前所在第 ${activeScene.index} 幕「${activeScene.label}」）` : "";
    onAskDirector(
      `请修改第 ${currentSec.toFixed(2)} 秒${sceneCtx}、画面坐标 (X=${pinDraft.x}%, Y=${pinDraft.y}%) 附近的内容：${pinDraft.text.trim()}。改完请自动通过护栏质检，并用 qa_visual_inspect 亲眼确认效果！`,
    );
    setPinDraft(null);
    setAnnotateMode(false);
  };

  return (
    <main className="flex-1 flex flex-col overflow-hidden relative">
      {/* Hidden synchronized HTML5 audio preview elements */}
      <div className="hidden" aria-hidden="true">
        {(project.audioTracks ?? []).map((t) => {
          const asset = project.assets[t.assetId];
          if (!asset) return null;
          return (
            <audio
              key={t.id}
              src={asset.url}
              preload="auto"
              ref={(el) => {
                if (el) audioRefs.current.set(t.id, el);
                else audioRefs.current.delete(t.id);
              }}
            />
          );
        })}
      </div>

      {/* Top Review Strip: Click-to-Annotate + Style/Caption Popover + Guardrail Status */}
      <div
        className="h-9 shrink-0 px-3.5 border-b flex items-center justify-between gap-2 text-[11px]"
        style={{
          backgroundColor: "var(--studio-panel-2)",
          borderColor: "var(--studio-border)",
        }}
      >
        <div className="flex items-center gap-1.5 min-w-0">
          <button
            onClick={() => {
              setIsPlaying(false);
              setPinDraft(null);
              setAnnotateMode((v) => !v);
            }}
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full border text-[11px] font-semibold transition cursor-pointer ${
              annotateMode
                ? "border-cyan-400 bg-cyan-500/22 text-cyan-200 shadow"
                : "border-white/15 hover:border-cyan-400/50 opacity-85 hover:opacity-100"
            }`}
            title="开启后直接点击视频画面任意位置，带精确秒数和坐标发给 AI 导演修改"
          >
            <Crosshair className="w-3 h-3" />
            {annotateMode ? "退出指哪改哪" : "指哪改哪"}
          </button>

          {/* Style & Caption Popover trigger */}
          <div className="relative">
            <button
              onClick={() => {
                setShowLintPopover(false);
                setShowStylePopover((v) => !v);
              }}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full border text-[11px] font-medium transition cursor-pointer ${
                showStylePopover
                  ? "border-indigo-400 bg-indigo-500/20 text-indigo-200"
                  : "border-white/15 hover:border-indigo-400/50 opacity-85 hover:opacity-100"
              }`}
              title="一键切换全片主题配色皮肤与字幕样式"
            >
              <Palette className="w-3 h-3 text-indigo-300" />
              风格 / 字幕
            </button>

            {showStylePopover && (
              <div
                className="absolute left-0 top-8 z-40 w-80 rounded-xl border shadow-2xl p-3.5 space-y-3 text-xs"
                style={{
                  backgroundColor: "var(--studio-panel)",
                  borderColor: "var(--studio-border)",
                }}
              >
                <div className="flex items-center justify-between">
                  <span className="font-bold text-xs">一键换肤与字幕样式（实时生效）</span>
                  <button
                    onClick={() => setShowStylePopover(false)}
                    className="p-0.5 opacity-60 hover:opacity-100 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="space-y-1.5">
                  <div className="text-[10px] opacity-60 font-semibold">画面配色皮肤</div>
                  <div className="grid grid-cols-2 gap-1.5">
                    {THEME_OPTIONS.map((t) => {
                      const active = activeTheme === t.id;
                      return (
                        <button
                          key={t.id}
                          onClick={() =>
                            void onApplyOp(
                              { type: "composition.setStyle", themePreset: t.id },
                              "ui_theme_skin",
                            )
                          }
                          className={`flex items-center gap-2 px-2 py-1.5 rounded-lg border text-[11px] cursor-pointer transition ${
                            active
                              ? "border-indigo-400 bg-indigo-500/20 text-indigo-200 font-semibold"
                              : "border-white/10 hover:border-indigo-400/45 opacity-80"
                          }`}
                        >
                          <span
                            className="w-3.5 h-3.5 rounded-full border border-white/25 shrink-0"
                            style={{ backgroundColor: t.swatch }}
                          />
                          <span className="truncate">{t.name}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="text-[10px] opacity-60 font-semibold">自动同步字幕样式</div>
                  <div className="flex flex-wrap gap-1.5">
                    {CAPTION_OPTIONS.map((c) => {
                      const active = activeCaption === c.id;
                      return (
                        <button
                          key={c.id}
                          onClick={() =>
                            void onApplyOp(
                              { type: "composition.setStyle", captionStyle: c.id },
                              "ui_caption_style",
                            )
                          }
                          className={`px-2.5 py-1 rounded-lg border text-[11px] cursor-pointer transition ${
                            active
                              ? "border-cyan-400 bg-cyan-500/20 text-cyan-200 font-semibold"
                              : "border-white/10 hover:border-cyan-400/45 opacity-80"
                          }`}
                        >
                          {c.name}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}
          </div>

          {beats.length > 0 && (
            <span className="hidden lg:inline-flex px-2 py-0.5 rounded bg-amber-500/12 text-amber-300 border border-amber-500/30 font-mono text-[10px]">
              {beats.length} 鼓点
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5 relative">
          <button
            onClick={() => {
              setShowStylePopover(false);
              setShowLintPopover((v) => !v);
            }}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[11px] font-medium transition cursor-pointer ${
              lintOk
                ? "border-emerald-500/35 bg-emerald-500/12 text-emerald-300 hover:bg-emerald-500/20"
                : "border-rose-500/50 bg-rose-500/18 text-rose-200 hover:bg-rose-500/28 animate-pulse"
            }`}
            title="查看防翻车护栏 #1 质检报告"
          >
            {lintOk ? (
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
            ) : (
              <AlertTriangle className="w-3.5 h-3.5 text-rose-400" />
            )}
            {lintOk ? "护栏质检通过" : `发现 ${lintErrors.length} 处隐患`}
          </button>

          <button
            onClick={() => void handleRunAudit()}
            disabled={auditing}
            title="运行无头浏览器 3 帧实机防错位审计"
            className="inline-flex items-center gap-1 px-2 py-1 rounded border hover:border-cyan-400/50 opacity-75 hover:opacity-100 cursor-pointer disabled:opacity-40"
            style={{ borderColor: "var(--studio-border)" }}
          >
            {auditing ? <Loader2 className="w-3 h-3 animate-spin" /> : <RefreshCw className="w-3 h-3" />}
            <span className="hidden md:inline">实机审计</span>
          </button>

          <button
            onClick={openSourceDrawer}
            title="高级选项：查看或手动微调 HyperFrames 源码（一般无需碰，交给右侧 AI 即可）"
            className="p-1 rounded border opacity-45 hover:opacity-100 cursor-pointer"
            style={{ borderColor: "var(--studio-border)" }}
          >
            <Code2 className="w-3.5 h-3.5" />
          </button>

          {showLintPopover && (
            <div
              className="absolute right-0 top-9 z-40 w-96 rounded-xl border shadow-2xl p-3.5 space-y-2.5 text-xs"
              style={{
                backgroundColor: "var(--studio-panel)",
                borderColor: "var(--studio-border)",
              }}
            >
              <div className="flex items-center justify-between">
                <div className="font-bold flex items-center gap-1.5">
                  {lintOk ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                  ) : (
                    <AlertTriangle className="w-4 h-4 text-rose-400" />
                  )}
                  防翻车护栏 #1 质检报告
                </div>
                <button
                  onClick={() => setShowLintPopover(false)}
                  className="p-1 opacity-60 hover:opacity-100 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>

              {lintOk ? (
                <div className="text-[11px] text-emerald-300/90 leading-relaxed">
                  当前 HyperFrames 画面 100% 符合逐帧确定性规范，4K 导出不会错位或白屏。
                </div>
              ) : (
                <div className="space-y-2">
                  <div className="max-h-44 overflow-y-auto space-y-1.5">
                    {lintErrors.map((err, idx) => (
                      <div
                        key={idx}
                        className="p-2 rounded-lg bg-rose-500/12 border border-rose-500/35 text-rose-200 text-[11px] leading-snug"
                      >
                        {err}
                      </div>
                    ))}
                  </div>
                  <button
                    onClick={() => {
                      setShowLintPopover(false);
                      onAskDirector(
                        `防翻车护栏 #1 检出了以下问题，请立即帮我自动修复 HyperFrames 代码并重新通过质检：\n${lintErrors.join("\n")}`,
                      );
                    }}
                    className="w-full py-2 rounded-lg bg-gradient-to-r from-rose-500 to-amber-500 hover:opacity-95 text-white font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Wrench className="w-3.5 h-3.5" />
                    一键交给 AI 导演自动修复（无需碰代码）
                  </button>
                </div>
              )}

              {lintWarnings.length > 0 && (
                <div className="space-y-1 pt-1 border-t" style={{ borderColor: "var(--studio-border)" }}>
                  <div className="text-[10px] opacity-60 font-semibold">优化建议：</div>
                  {lintWarnings.map((w, i) => (
                    <div key={i} className="text-[11px] text-amber-300/90">
                      • {w}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Main Cinema Review Stage */}
      <div className="flex-1 flex items-center justify-center p-4 overflow-hidden relative">
        <div
          className="relative rounded-2xl overflow-hidden shadow-[0_28px_90px_rgba(0,0,0,0.65)] border border-white/10 bg-[#050914]"
          style={{
            aspectRatio: `${project.meta.width} / ${project.meta.height}`,
            maxHeight: "100%",
            maxWidth: "100%",
            width: project.meta.width >= project.meta.height ? "min(100%, 960px)" : "auto",
            height: project.meta.width < project.meta.height ? "100%" : "auto",
          }}
        >
          <iframe
            ref={iframeRef}
            title="HyperFrames 审片预览"
            src={previewUrl}
            sandbox="allow-scripts allow-same-origin"
            className="w-full h-full border-0 block"
          />

          {showSafeGrid && (
            <div className="pointer-events-none absolute inset-0">
              <div className="absolute inset-[5%] border border-dashed border-cyan-400/50" />
              <div className="absolute inset-[10%] border border-dashed border-amber-400/50" />
            </div>
          )}

          {/* Client Review Unresolved Pins Near Current Timestamp */}
          {visibleCommentPins.map((c) => (
            <button
              key={c.id}
              onClick={() =>
                onAskDirector(
                  `请处理客户「${c.authorName}」在第 ${c.timeSec} 秒（坐标 X=${c.xPercent}%, Y=${c.yPercent}%）留下的审片意见：${c.content}`,
                )
              }
              title={`${c.authorName}: ${c.content}（点击一键交给 AI 修改）`}
              style={{ left: `${c.xPercent}%`, top: `${c.yPercent}%` }}
              className="absolute -translate-x-1/2 -translate-y-1/2 z-20 px-2 py-0.5 rounded-full bg-amber-500 text-slate-950 font-bold text-[10px] shadow-lg border border-white/70 hover:scale-110 transition cursor-pointer max-w-44 truncate"
            >
              💬 {c.content}
            </button>
          ))}

          {/* Click-to-Annotate ("指哪改哪") Overlay */}
          {annotateMode && (
            <div
              onClick={(e) => {
                const rect = e.currentTarget.getBoundingClientRect();
                const x = Number((((e.clientX - rect.left) / rect.width) * 100).toFixed(1));
                const y = Number((((e.clientY - rect.top) / rect.height) * 100).toFixed(1));
                setIsPlaying(false);
                setPinDraft({ x, y, text: "" });
              }}
              className="absolute inset-0 z-30 cursor-crosshair bg-cyan-500/8 border-2 border-cyan-400/80"
            >
              <div className="absolute top-3 left-1/2 -translate-x-1/2 px-3 py-1 rounded-full bg-slate-950/90 border border-cyan-400/55 text-cyan-200 text-xs font-medium shadow-lg pointer-events-none">
                点击画面任意位置即可「指哪改哪」（按 ESC 退出）
              </div>
            </div>
          )}

          {/* Active Click-to-Annotate Pin Popover */}
          {pinDraft && (
            <>
              <div
                style={{ left: `${pinDraft.x}%`, top: `${pinDraft.y}%` }}
                className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 z-40 w-6 h-6 rounded-full border-2 border-cyan-300 bg-cyan-400/35 shadow-[0_0_24px_rgba(34,211,238,0.9)]"
              />
              <div
                style={{
                  left: `${Math.min(68, Math.max(8, pinDraft.x))}%`,
                  top: `${Math.min(68, Math.max(12, pinDraft.y + 4))}%`,
                }}
                onClick={(e) => e.stopPropagation()}
                className="absolute z-40 w-72 rounded-xl border border-cyan-400/60 bg-slate-950/95 p-3 shadow-2xl space-y-2 text-xs"
              >
                <div className="flex items-center justify-between text-[11px] text-cyan-300 font-mono">
                  <span>
                    {formatClock(currentSec)} · ({pinDraft.x}%, {pinDraft.y}%)
                  </span>
                  <button
                    onClick={() => setPinDraft(null)}
                    className="opacity-65 hover:opacity-100 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
                <textarea
                  autoFocus
                  rows={2}
                  value={pinDraft.text}
                  onChange={(e) => setPinDraft({ ...pinDraft, text: e.target.value })}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.shiftKey) {
                      e.preventDefault();
                      sendPinToDirector();
                    }
                  }}
                  placeholder="说一下这里怎么改（如：标题放大、换高亮色、加点击波纹）..."
                  className="w-full rounded-lg px-2.5 py-1.5 bg-slate-900 border border-white/15 text-xs text-slate-100 resize-none"
                />
                <button
                  disabled={!pinDraft.text.trim()}
                  onClick={sendPinToDirector}
                  className="w-full py-1.5 rounded-lg bg-gradient-to-r from-cyan-500 to-indigo-500 hover:opacity-95 text-white font-semibold text-xs flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-40"
                >
                  <Send className="w-3 h-3" />
                  精准发给 AI 导演修改
                </button>
              </div>
            </>
          )}
        </div>
      </div>

      {/* Bottom Scrubber + Visual Scene Beat Strip + Transport Controls */}
      <div
        className="shrink-0 px-4 pt-2 pb-2.5 border-t space-y-2"
        style={{
          backgroundColor: "var(--studio-panel)",
          borderColor: "var(--studio-border)",
        }}
      >
        {/* Scrubbable Progress Bar with Beat Ticks */}
        <div className="relative flex items-center h-4">
          <div className="pointer-events-none absolute inset-x-0 top-1/2 -translate-y-1/2 h-2.5">
            {beats.map((b, idx) => {
              const pct = Math.min(100, Math.max(0, (b / Math.max(0.01, totalSec)) * 100));
              return (
                <div
                  key={`${b}-${idx}`}
                  style={{ left: `${pct}%` }}
                  className="absolute top-0 bottom-0 w-[2px] bg-amber-400/65 rounded-full"
                />
              );
            })}
          </div>
          <input
            type="range"
            min={0}
            max={Math.max(0, totalFrames - 1)}
            value={Math.min(totalFrames - 1, currentFrame)}
            onChange={(e) => {
              setIsPlaying(false);
              onFrameChange(Number(e.target.value));
            }}
            className="w-full accent-indigo-500 cursor-pointer relative z-10 h-1.5"
            aria-label="审片进度条"
          />
        </div>

        {/* Visual Scene Pill Strip (Click to jump / Brush icon to ask AI to edit ONLY this scene!) */}
        {scenes.length > 0 && (
          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
            {scenes.map((sc, idx) => {
              const isCurrent = activeScene?.index === sc.index;
              const tone = SCENE_COLORS[idx % SCENE_COLORS.length];
              return (
                <div
                  key={`${sc.index}-${sc.startSec}`}
                  style={{ flexGrow: Math.max(1, Math.round(sc.durationSec)) }}
                  className={`min-w-28 flex items-center justify-between gap-1 px-2 py-1 rounded-lg border text-[10px] transition ${tone} ${
                    isCurrent ? "ring-1 ring-white/75 brightness-125 font-bold" : "opacity-75 hover:opacity-100"
                  }`}
                >
                  <button
                    onClick={() => {
                      setIsPlaying(false);
                      onFrameChange(Math.min(totalFrames - 1, Math.round(sc.startSec * fps)));
                    }}
                    className="flex items-center gap-1 min-w-0 flex-1 text-left cursor-pointer"
                    title={`跳转到第 ${sc.index} 幕（${sc.startSec}s – ${(sc.startSec + sc.durationSec).toFixed(1)}s）`}
                  >
                    <span className="font-mono opacity-75 shrink-0">#{sc.index}</span>
                    <span className="truncate">{sc.label}</span>
                  </button>
                  <button
                    onClick={() =>
                      onAskDirector(
                        `请只优化第 ${sc.index} 幕「${sc.label}」（${sc.startSec}s 到 ${(sc.startSec + sc.durationSec).toFixed(1)}s）的构图和动效表现，保持其他幕不变：`,
                      )
                    }
                    title={`只让 AI 修改第 ${sc.index} 幕`}
                    className="p-0.5 rounded hover:bg-white/20 shrink-0 cursor-pointer"
                  >
                    <Sparkles className="w-2.5 h-2.5" />
                  </button>
                </div>
              );
            })}
          </div>
        )}

        {/* Transport Buttons + Quick Resolution Picker */}
        <div className="flex items-center justify-between gap-2 text-xs">
          <div className="font-mono text-[11px] tabular-nums opacity-85 min-w-32">
            {formatClock(currentSec)}
            <span className="opacity-45"> / {formatClock(totalSec)}</span>
            <span className="ml-2 opacity-45 hidden sm:inline">#{currentFrame}</span>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              onClick={() => {
                setIsPlaying(false);
                onFrameChange(0);
              }}
              title="回到第 0 秒 (Home)"
              className="p-1.5 rounded-lg hover:bg-white/10 cursor-pointer"
            >
              <SkipBack className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={() => {
                setIsPlaying(false);
                onFrameChange(Math.max(0, currentFrame - 1));
              }}
              title="上一帧 (←)"
              className="p-1.5 rounded-lg hover:bg-white/10 cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              onClick={() => setIsPlaying((p) => !p)}
              title="播放 / 暂停 (空格)"
              className="w-9 h-9 rounded-full bg-indigo-500 hover:bg-indigo-400 text-white flex items-center justify-center shadow cursor-pointer transition"
            >
              {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 ml-0.5" />}
            </button>
            <button
              onClick={() => {
                setIsPlaying(false);
                onFrameChange(Math.min(totalFrames - 1, currentFrame + 1));
              }}
              title="下一帧 (→)"
              className="p-1.5 rounded-lg hover:bg-white/10 cursor-pointer"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
            <button
              onClick={() => setReloadNonce((n) => n + 1)}
              title="刷新预览画面"
              className="p-1.5 rounded-lg hover:bg-white/10 opacity-65 hover:opacity-100 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="flex items-center gap-1.5 relative">
            <select
              value={`${project.meta.width}x${project.meta.height}`}
              onChange={(e) => {
                if (e.target.value === "__custom__") {
                  setCustomW(project.meta.width);
                  setCustomH(project.meta.height);
                  setShowCustomResPopover(true);
                  return;
                }
                const [w, h] = e.target.value.split("x").map(Number);
                if (w && h) {
                  void onApplyOp(
                    { type: "project.updateMeta", meta: { width: w, height: h } },
                    "ui_resolution",
                  );
                }
              }}
              title="快速切换画布比例与分辨率"
              className="rounded-md px-2 py-1 border text-[11px] font-medium cursor-pointer"
              style={{
                backgroundColor: "var(--studio-panel-2)",
                borderColor: "var(--studio-border)",
              }}
            >
              {RES_PRESETS.map((p) => (
                <option key={p.label} value={`${p.width}x${p.height}`}>
                  {p.label}
                </option>
              ))}
              {!RES_PRESETS.some(
                (p) => p.width === project.meta.width && p.height === project.meta.height,
              ) && (
                <option value={`${project.meta.width}x${project.meta.height}`}>
                  自定义 {project.meta.width}×{project.meta.height}
                </option>
              )}
              <option value="__custom__">＋ 自定义宽×高…</option>
            </select>

            <button
              onClick={() => {
                setCustomW(project.meta.width);
                setCustomH(project.meta.height);
                setShowCustomResPopover((v) => !v);
              }}
              title="手动自定义视频比例与宽高像素"
              className={`px-1.5 py-1 rounded-md border text-[10px] font-mono cursor-pointer transition ${
                showCustomResPopover
                  ? "border-cyan-400/60 bg-cyan-500/20 text-cyan-200"
                  : "opacity-70 hover:opacity-100 hover:bg-white/8"
              }`}
              style={!showCustomResPopover ? { borderColor: "var(--studio-border)" } : undefined}
            >
              自定义
            </button>

            {showCustomResPopover && (
              <div
                className="absolute right-0 bottom-9 z-40 w-64 p-3 rounded-xl border shadow-2xl space-y-2.5 text-[11px]"
                style={{
                  backgroundColor: "var(--studio-panel)",
                  borderColor: "var(--studio-border)",
                }}
              >
                <div className="flex items-center justify-between">
                  <span className="font-bold text-xs">自定义画布尺寸</span>
                  <button
                    onClick={() => setShowCustomResPopover(false)}
                    className="p-0.5 opacity-60 hover:opacity-100 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
                <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-1.5">
                  <label className="space-y-0.5">
                    <span className="text-[10px] opacity-60">宽 (px)</span>
                    <input
                      type="number"
                      min={320}
                      max={4096}
                      step={2}
                      value={customW}
                      onChange={(e) => setCustomW(Number(e.target.value))}
                      className="w-full rounded-md px-2 py-1 border font-mono text-xs"
                      style={{
                        backgroundColor: "var(--studio-bg)",
                        borderColor: "var(--studio-border)",
                      }}
                    />
                  </label>
                  <button
                    type="button"
                    title="横竖互换"
                    onClick={() => {
                      const prevW = customW;
                      setCustomW(customH);
                      setCustomH(prevW);
                    }}
                    className="mt-4 px-1.5 py-1 rounded border text-[11px] hover:bg-white/10 cursor-pointer"
                    style={{ borderColor: "var(--studio-border)" }}
                  >
                    ⇄
                  </button>
                  <label className="space-y-0.5">
                    <span className="text-[10px] opacity-60">高 (px)</span>
                    <input
                      type="number"
                      min={320}
                      max={4096}
                      step={2}
                      value={customH}
                      onChange={(e) => setCustomH(Number(e.target.value))}
                      className="w-full rounded-md px-2 py-1 border font-mono text-xs"
                      style={{
                        backgroundColor: "var(--studio-bg)",
                        borderColor: "var(--studio-border)",
                      }}
                    />
                  </label>
                </div>
                <div className="text-[10px] opacity-55">
                  范围 320–4096，自动偶数对齐防编码报错
                </div>
                <button
                  onClick={() => {
                    const w = clampEvenDim(customW, 1920);
                    const h = clampEvenDim(customH, 1080);
                    setCustomW(w);
                    setCustomH(h);
                    setShowCustomResPopover(false);
                    void onApplyOp(
                      { type: "project.updateMeta", meta: { width: w, height: h } },
                      "ui_resolution_custom",
                    );
                    onToast(`已切换画布为 ${w}×${h}`, "info");
                  }}
                  className="w-full py-1.5 rounded-lg bg-indigo-500 hover:bg-indigo-400 text-white font-semibold text-xs cursor-pointer"
                >
                  应用尺寸
                </button>
              </div>
            )}

            <button
              onClick={() => setMutedPreview((m) => !m)}
              title={mutedPreview ? "取消静音预览" : "静音预览"}
              className={`p-1.5 rounded-lg cursor-pointer ${
                mutedPreview ? "text-rose-400 bg-rose-500/15" : "opacity-70 hover:opacity-100"
              }`}
            >
              {mutedPreview ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
            </button>

            <button
              onClick={() => setShowSafeGrid((v) => !v)}
              title="显示 / 隐藏安全区参考线"
              className={`p-1.5 rounded-lg cursor-pointer ${
                showSafeGrid ? "bg-cyan-500/20 text-cyan-300" : "opacity-60 hover:opacity-100"
              }`}
            >
              <Grid className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Optional Advanced Source Modal */}
      {showSourceModal && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div
            className="w-full max-w-4xl rounded-2xl border shadow-2xl flex flex-col max-h-[88vh] overflow-hidden"
            style={{
              backgroundColor: "var(--studio-panel)",
              borderColor: "var(--studio-border)",
            }}
          >
            <div
              className="px-5 py-3 border-b flex items-center justify-between"
              style={{ borderColor: "var(--studio-border)" }}
            >
              <div className="font-semibold text-sm flex items-center gap-2">
                <Code2 className="w-4 h-4 text-indigo-400" />
                高级查看：HyperFrames 画面源码（平时直接指挥右侧 AI 改即可）
              </div>
              <button
                onClick={() => setShowSourceModal(false)}
                className="p-1 opacity-60 hover:opacity-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 grid grid-cols-1 lg:grid-cols-3 gap-3 overflow-y-auto flex-1 text-xs">
              <div className="flex flex-col gap-1">
                <label className="font-semibold opacity-75">HTML 分幕结构 (.clip)</label>
                <textarea
                  value={draftHtml}
                  onChange={(e) => setDraftHtml(e.target.value)}
                  className="flex-1 min-h-72 p-2.5 rounded-lg border font-mono text-[11px] resize-none"
                  style={{
                    backgroundColor: "var(--studio-bg)",
                    borderColor: "var(--studio-border)",
                  }}
                />
              </div>
              <div className="flex flex-col gap-1">
                <label className="font-semibold opacity-75">CSS 视觉样式（禁动画）</label>
                <textarea
                  value={draftCss}
                  onChange={(e) => setDraftCss(e.target.value)}
                  className="flex-1 min-h-72 p-2.5 rounded-lg border font-mono text-[11px] resize-none"
                  style={{
                    backgroundColor: "var(--studio-bg)",
                    borderColor: "var(--studio-border)",
                  }}
                />
              </div>
              <div className="flex flex-col gap-1">
                <label className="font-semibold opacity-75">GSAP 暂停态时间线脚本</label>
                <textarea
                  value={draftScript}
                  onChange={(e) => setDraftScript(e.target.value)}
                  className="flex-1 min-h-72 p-2.5 rounded-lg border font-mono text-[11px] resize-none"
                  style={{
                    backgroundColor: "var(--studio-bg)",
                    borderColor: "var(--studio-border)",
                  }}
                />
              </div>
            </div>
            <div
              className="px-5 py-3 border-t flex items-center justify-end gap-2"
              style={{ borderColor: "var(--studio-border)" }}
            >
              <button
                onClick={() => setShowSourceModal(false)}
                className="px-3 py-1.5 rounded-lg border text-xs cursor-pointer"
                style={{ borderColor: "var(--studio-border)" }}
              >
                关闭
              </button>
              <button
                disabled={savingCode}
                onClick={() => void handleSaveSource()}
                className="px-4 py-1.5 rounded-lg bg-indigo-500 hover:bg-indigo-400 text-white font-semibold text-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {savingCode && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                保存并运行护栏质检
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
};
