import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Code2,
  Grid,
  Loader2,
  Pause,
  Play,
  RefreshCw,
  ShieldCheck,
  SkipBack,
  Volume2,
  VolumeX,
  Wrench,
  X,
} from "lucide-react";
import { createHyperframesStarter, type TimelineOperation, type TimelineProject } from "@studio/schema";
import { getSavedToken, studioApi } from "../api";

interface HyperframesPlayerProps {
  project: TimelineProject;
  currentFrame: number;
  onFrameChange: (frame: number) => void;
  onApplyOp: (op: TimelineOperation, toolName?: string) => Promise<void>;
  onProjectUpdated: (project: TimelineProject) => void;
  onAskDirector: (prompt: string) => void;
  onToast: (text: string, tone?: "info" | "agent" | "error") => void;
}

const RES_PRESETS = [
  { label: "1080p 横屏", width: 1920, height: 1080 },
  { label: "2K 横屏", width: 2560, height: 1440 },
  { label: "4K 超清", width: 3840, height: 2160 },
  { label: "竖屏 9:16", width: 1080, height: 1920 },
];

function formatClock(sec: number): string {
  const safe = Math.max(0, sec);
  const m = Math.floor(safe / 60);
  const s = Math.floor(safe % 60);
  const cs = Math.floor((safe - Math.floor(safe)) * 100);
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}.${String(cs).padStart(2, "0")}`;
}

export const HyperframesPlayer: React.FC<HyperframesPlayerProps> = ({
  project,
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
  const [auditing, setAuditing] = useState(false);
  const [runtimeScriptError, setRuntimeScriptError] = useState<string | null>(null);
  const [showSourceModal, setShowSourceModal] = useState(false);
  const [reloadNonce, setReloadNonce] = useState(0);

  // Source drawer draft state (only loaded if advanced user opens </>)
  const [draftHtml, setDraftHtml] = useState("");
  const [draftCss, setDraftCss] = useState("");
  const [draftScript, setDraftScript] = useState("");
  const [savingCode, setSavingCode] = useState(false);

  const iframeRef = useRef<HTMLIFrameElement>(null);
  const frameRef = useRef(currentFrame);
  frameRef.current = currentFrame;
  const audioRefs = useRef<Map<string, HTMLAudioElement>>(new Map());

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

  // Sync HTML5 preview audio tracks with current playhead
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

  // Listen for iframe hf:ready and sync initial playhead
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

  // Seek iframe whenever frame changes externally
  useEffect(() => {
    sendSeek(currentFrame / fps);
    if (!isPlaying) {
      syncAudioElements(currentFrame / fps, false);
    }
  }, [currentFrame, fps, isPlaying, sendSeek, syncAudioElements]);

  // Real-time 60fps host playback loop
  useEffect(() => {
    if (!isPlaying) {
      syncAudioElements(frameRef.current / fps, false);
      return;
    }

    let rafId = 0;
    let startWall = performance.now();
    let startMediaSec = frameRef.current / fps;
    if (startMediaSec >= totalSec - 0.04) {
      startMediaSec = 0;
    }

    const tick = (now: number) => {
      const elapsed = (now - startWall) / 1000;
      let nextSec = startMediaSec + elapsed;
      if (nextSec >= totalSec) {
        // Loop seamlessly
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

  // Keyboard shortcuts (Space, Left/Right, Home)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag && ["INPUT", "TEXTAREA", "SELECT"].includes(tag)) return;
      if (e.code === "Space") {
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
  }, [onFrameChange, totalFrames]);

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
    const comp =
      project.composition ??
      createHyperframesStarter(project.workflow?.workflowId ?? "product-promo");
    setDraftHtml(comp.html);
    setDraftCss(comp.css);
    setDraftScript(comp.script);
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

  const lastLint = project.composition?.lastLint;
  const lintErrors = [
    ...(lastLint?.errors ?? []),
    ...(runtimeScriptError ? [`预览运行时错误: ${runtimeScriptError}`] : []),
  ];
  const lintWarnings = lastLint?.warnings ?? [];
  const lintOk = lintErrors.length === 0;
  const beats = project.beats ?? [];
  const currentSec = currentFrame / fps;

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

      {/* Top Subtle Review Status Strip */}
      <div
        className="h-9 shrink-0 px-4 border-b flex items-center justify-between gap-2 text-[11px]"
        style={{
          backgroundColor: "var(--studio-panel-2)",
          borderColor: "var(--studio-border)",
        }}
      >
        <div className="flex items-center gap-2 min-w-0">
          <span className="px-2 py-0.5 rounded bg-indigo-500/15 text-indigo-300 font-semibold border border-indigo-500/30">
            HyperFrames 实时审片台
          </span>
          {beats.length > 0 && (
            <span className="px-2 py-0.5 rounded bg-amber-500/12 text-amber-300 border border-amber-500/30 font-mono">
              已同步 {beats.length} 个音乐鼓点
            </span>
          )}
          {(project.audioTracks?.length ?? 0) > 0 && (
            <span className="hidden sm:inline-flex px-2 py-0.5 rounded bg-emerald-500/10 text-emerald-300 border border-emerald-500/25">
              FFmpeg 独立混音轨 × {project.audioTracks?.length}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5 relative">
          {/* Guardrail #1 Status Badge */}
          <button
            onClick={() => setShowLintPopover((v) => !v)}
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
            {auditing ? (
              <Loader2 className="w-3 h-3 animate-spin" />
            ) : (
              <RefreshCw className="w-3 h-3" />
            )}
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

          {/* Guardrail Lint Popover */}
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
                  当前 HyperFrames 画面 100% 符合逐帧确定性规范（无 setTimeout、无野生 CSS 动画、GSAP 暂停态已正确注册），4K 导出不会错位或白屏。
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
      <div className="flex-1 flex items-center justify-center p-5 overflow-hidden relative">
        <div
          className="relative rounded-2xl overflow-hidden shadow-[0_28px_90px_rgba(0,0,0,0.65)] border border-white/10 bg-[#050914]"
          style={{
            aspectRatio: `${project.meta.width} / ${project.meta.height}`,
            maxHeight: "100%",
            maxWidth: "100%",
            width: project.meta.width >= project.meta.height ? "min(100%, 980px)" : "auto",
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
        </div>
      </div>

      {/* Clean Director Scrubber & Transport Controls */}
      <div
        className="shrink-0 px-4 pt-2.5 pb-3 border-t space-y-2"
        style={{
          backgroundColor: "var(--studio-panel)",
          borderColor: "var(--studio-border)",
        }}
      >
        {/* Scrubbable Progress Bar with Beat Ticks */}
        <div className="relative flex items-center h-5">
          {/* Beat markers behind scrubber */}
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

          <div className="flex items-center gap-1.5">
            <select
              value={`${project.meta.width}x${project.meta.height}`}
              onChange={(e) => {
                const [w, h] = e.target.value.split("x").map(Number);
                if (w && h) {
                  void onApplyOp(
                    { type: "project.updateMeta", meta: { width: w, height: h } },
                    "ui_resolution",
                  );
                }
              }}
              title="快速切换画布分辨率"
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
                  {project.meta.width}×{project.meta.height}
                </option>
              )}
            </select>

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

      {/* Optional Advanced Source Modal (hidden unless clicked </>) */}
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
