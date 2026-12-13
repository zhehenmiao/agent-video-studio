import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardPlus,
  Code2,
  Crosshair,
  Grid,
  Keyboard,
  Loader2,
  Maximize2,
  Minimize2,
  Palette,
  Pause,
  Play,
  RefreshCw,
  Repeat,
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
  type AudioTrackItem,
  type CaptionStylePreset,
  type MediaAsset,
  type ThemeSkinPreset,
  type TimelineOperation,
  type TimelineProject,
} from "@studio/schema";
import { getSavedToken, studioApi, type ReviewCommentItem } from "../api";

interface HyperframesPlayerProps {
  project: TimelineProject;
  sharedAssets?: Record<string, MediaAsset>;
  comments: ReviewCommentItem[];
  currentFrame: number;
  onFrameChange: (frame: number) => void;
  onApplyOp: (op: TimelineOperation, toolName?: string) => Promise<void>;
  onProjectUpdated: (project: TimelineProject) => void;
  onAskDirector: (prompt: string) => void;
  onDispatchHandoff: (input: {
    title: string;
    details: string;
    priority?: "low" | "normal" | "high";
    timeSec?: number;
    xPct?: number;
    yPct?: number;
  }) => Promise<void>;
  onToast: (text: string, tone?: "info" | "agent" | "error") => void;
}

type SafeOverlayMode = "off" | "grid" | "douyin" | "xhs";

const SAFE_OVERLAY_LABELS: Record<SafeOverlayMode, string> = {
  off: "安全区：关",
  grid: "参考网格",
  douyin: "抖音 9:16",
  xhs: "小红书 3:4",
};

const SPEED_OPTIONS = [0.5, 1, 1.5, 2] as const;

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
  { id: "default", name: "默认原片", swatch: "#2B3B5E" },
  { id: "blue-archive", name: "碧蓝晴空", swatch: "#128AFA" },
  { id: "apple-light", name: "苹果极简白", swatch: "#F1F5F9" },
  { id: "warm-paper", name: "暖纸科普", swatch: "#F5E6D3" },
  { id: "midnight-indigo", name: "午夜靛蓝", swatch: "#4F46E5" },
  { id: "cyber-neon", name: "赛博霓虹", swatch: "#C026D3" },
  { id: "cinema-gold", name: "电影黑金", swatch: "#D97706" },
  { id: "finance-navy", name: "财经深蓝", swatch: "#059669" },
];

const CAPTION_OPTIONS: Array<{ id: CaptionStylePreset; name: string }> = [
  { id: "glass-pill", name: "毛玻璃胶囊" },
  { id: "karaoke-bold", name: "爆款黄底高亮" },
  { id: "cinema-bar", name: "电影宽银幕条" },
  { id: "minimal-clean", name: "极简白字描边" },
  { id: "neon-pop", name: "霓虹渐变弹幕" },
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

const VOICE_NAME_RE = /voice|配音|人声|口播|narration|vocal|dub|speech|tts/i;
const SFX_NAME_RE = /(?:^|[\W_])(sfx|se)(?:$|[\W_])|音效|sound[_\s-]?effect/i;
const BGM_NAME_RE = /(?:^|[\W_])bgm(?:$|[\W_])|配乐|背景音|music/i;

function getEffectiveTrackDuration(
  t: AudioTrackItem,
  asset: MediaAsset | undefined,
  el: HTMLAudioElement | undefined,
  fallbackSec: number,
): number {
  const trim = t.trimStartSec ?? 0;
  if (typeof t.durationSec === "number" && Number.isFinite(t.durationSec) && t.durationSec > 0) {
    return t.durationSec;
  }
  if (typeof asset?.durationSec === "number" && Number.isFinite(asset.durationSec) && asset.durationSec > 0) {
    return Math.max(0.05, asset.durationSec - trim);
  }
  if (el && Number.isFinite(el.duration) && el.duration > 0) {
    return Math.max(0.05, el.duration - trim);
  }
  return fallbackSec;
}

function isLongAudioTrack(t: AudioTrackItem, asset: MediaAsset | undefined): boolean {
  const dur = t.durationSec ?? asset?.durationSec;
  if (typeof dur === "number" && Number.isFinite(dur) && dur > 0) {
    return dur >= 5;
  }
  if (t.kind === "sfx") return false;
  const label = `${t.id} ${t.name}`;
  if (SFX_NAME_RE.test(label)) return false;
  return t.kind === "voice" || t.kind === "bgm" || VOICE_NAME_RE.test(label) || BGM_NAME_RE.test(label);
}

function scoreMasterAudioTrack(t: AudioTrackItem, dur: number): number {
  const label = `${t.id} ${t.name}`;
  const looksSfx = t.kind === "sfx" || SFX_NAME_RE.test(label);
  const looksBgm = t.kind === "bgm" || BGM_NAME_RE.test(label);
  const looksVoice = VOICE_NAME_RE.test(label) && !looksSfx && !looksBgm;
  let tier = 0;
  if (looksVoice) {
    tier = 3;
  } else if (t.kind === "voice" && !looksSfx && !looksBgm && dur >= 5) {
    tier = 2;
  } else if (!looksSfx && dur >= 5) {
    tier = 1;
  } else if (!looksSfx) {
    tier = 0.5;
  }
  return tier * 1_000_000 + Math.min(dur, 999_999);
}

export const HyperframesPlayer: React.FC<HyperframesPlayerProps> = ({
  project,
  sharedAssets,
  comments,
  currentFrame,
  onFrameChange,
  onApplyOp,
  onProjectUpdated,
  onAskDirector,
  onDispatchHandoff,
  onToast,
}) => {
  const fps = Math.max(1, project.meta.fps || 30);
  const totalFrames = Math.max(1, project.meta.durationInFrames || 450);
  const totalSec = totalFrames / fps;

  const [isPlaying, setIsPlaying] = useState(false);
  const [playbackRate, setPlaybackRate] = useState<(typeof SPEED_OPTIONS)[number]>(1);
  const [loopPlay, setLoopPlay] = useState(true);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [mutedPreview, setMutedPreview] = useState(false);
  const [safeOverlay, setSafeOverlay] = useState<SafeOverlayMode>("off");
  const [showLintPopover, setShowLintPopover] = useState(false);
  const [showStylePopover, setShowStylePopover] = useState(false);
  const [showCustomResPopover, setShowCustomResPopover] = useState(false);
  const [showShortcutPopover, setShowShortcutPopover] = useState(false);
  const [customW, setCustomW] = useState(project.meta.width || 1920);
  const [customH, setCustomH] = useState(project.meta.height || 1080);
  const [auditing, setAuditing] = useState(false);
  const [runtimeScriptError, setRuntimeScriptError] = useState<string | null>(null);
  const [showSourceModal, setShowSourceModal] = useState(false);
  const [reloadNonce, setReloadNonce] = useState(0);
  const [dispatchingPin, setDispatchingPin] = useState(false);

  // Click-or-Drag Annotate ("指哪改哪"：单击标点 / 拖拽框选区域)
  const [annotateMode, setAnnotateMode] = useState(false);
  const [dragBox, setDragBox] = useState<{
    startX: number;
    startY: number;
    curX: number;
    curY: number;
  } | null>(null);
  const [pinDraft, setPinDraft] = useState<{
    kind: "point" | "box";
    x: number;
    y: number;
    x1?: number;
    y1?: number;
    x2?: number;
    y2?: number;
    text: string;
  } | null>(null);

  // Source drawer draft state (only loaded if advanced user opens </>)
  const [draftHtml, setDraftHtml] = useState("");
  const [draftCss, setDraftCss] = useState("");
  const [draftScript, setDraftScript] = useState("");
  const [savingCode, setSavingCode] = useState(false);

  const stageRef = useRef<HTMLDivElement>(null);
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const stylePopoverRef = useRef<HTMLDivElement>(null);
  const lintPopoverRef = useRef<HTMLDivElement>(null);
  const customResPopoverRef = useRef<HTMLDivElement>(null);
  const shortcutPopoverRef = useRef<HTMLDivElement>(null);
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

  const mergedAssets = useMemo(
    () => ({ ...(sharedAssets ?? {}), ...project.assets }),
    [sharedAssets, project.assets],
  );

  // Hash ONLY visual inputs so audio volume/mute, workflow step toggles, or project renames
  // never trigger a full HyperFrames + Three.js WebGL iframe reload.
  const visualSignature = useMemo(() => {
    const assetSig = Object.values(mergedAssets)
      .map((a) => `${a.id}:${a.url}`)
      .sort()
      .join("|");
    const beats = project.beats ?? [];
    const payload = JSON.stringify({
      w: project.meta.width,
      h: project.meta.height,
      fps: project.meta.fps,
      dur: project.meta.durationInFrames,
      theme: project.meta.theme,
      comp: effectiveComp,
      assets: assetSig,
      beatsLen: beats.length,
      beatsHead: beats[0] ?? null,
    });
    let hash = 2166136261;
    for (let i = 0; i < payload.length; i++) {
      hash ^= payload.charCodeAt(i);
      hash = Math.imul(hash, 16777619);
    }
    return (hash >>> 0).toString(36);
  }, [
    effectiveComp,
    mergedAssets,
    project.beats,
    project.meta.theme,
    project.meta.durationInFrames,
    project.meta.fps,
    project.meta.height,
    project.meta.width,
  ]);

  const previewUrl = useMemo(() => {
    const token = getSavedToken();
    const qs = new URLSearchParams({
      v: visualSignature,
      r: String(reloadNonce),
    });
    if (token) qs.set("token", token);
    return `/api/v1/projects/${encodeURIComponent(project.id)}/preview.html?${qs.toString()}`;
  }, [project.id, visualSignature, reloadNonce]);

  // Close open popovers when clicking outside
  useEffect(() => {
    if (!showStylePopover && !showLintPopover && !showCustomResPopover && !showShortcutPopover) {
      return;
    }
    const onDocDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (showStylePopover && stylePopoverRef.current && !stylePopoverRef.current.contains(target)) {
        setShowStylePopover(false);
      }
      if (showLintPopover && lintPopoverRef.current && !lintPopoverRef.current.contains(target)) {
        setShowLintPopover(false);
      }
      if (
        showCustomResPopover &&
        customResPopoverRef.current &&
        !customResPopoverRef.current.contains(target)
      ) {
        setShowCustomResPopover(false);
      }
      if (
        showShortcutPopover &&
        shortcutPopoverRef.current &&
        !shortcutPopoverRef.current.contains(target)
      ) {
        setShowShortcutPopover(false);
      }
    };
    document.addEventListener("mousedown", onDocDown);
    return () => document.removeEventListener("mousedown", onDocDown);
  }, [showStylePopover, showLintPopover, showCustomResPopover, showShortcutPopover]);

  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener("fullscreenchange", onFsChange);
    return () => document.removeEventListener("fullscreenchange", onFsChange);
  }, []);

  const toggleFullscreen = () => {
    if (!stageRef.current) return;
    if (document.fullscreenElement) {
      void document.exitFullscreen().catch(() => undefined);
    } else {
      void stageRef.current.requestFullscreen().catch(() => undefined);
    }
  };

  const sendSeek = useCallback(
    (timeSec: number) => {
      const clamped = Math.max(0, Math.min(totalSec, timeSec));
      iframeRef.current?.contentWindow?.postMessage({ type: "hf:seek", timeSec: clamped }, "*");
    },
    [totalSec],
  );

  const pickMasterAudioTrack = useCallback(
    (
      timeSec: number,
    ): {
      track: AudioTrackItem;
      el: HTMLAudioElement;
      dur: number;
      targetOffset: number;
    } | null => {
      if (mutedPreview) return null;
      const tracks = project.audioTracks ?? [];
      let best: {
        track: AudioTrackItem;
        el: HTMLAudioElement;
        dur: number;
        targetOffset: number;
        score: number;
      } | null = null;

      for (const t of tracks) {
        if (t.muted) continue;
        const el = audioRefs.current.get(t.id);
        if (!el || el.error) continue;
        const asset = mergedAssets[t.assetId];
        if (!asset) continue;

        const dur = getEffectiveTrackDuration(t, asset, el, totalSec);
        const inRange = timeSec >= t.startSec && timeSec < t.startSec + dur;
        if (!inRange) continue;

        const targetOffset = Math.max(0, (t.trimStartSec ?? 0) + (timeSec - t.startSec));
        const mediaDur = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : Infinity;
        if (Number.isFinite(mediaDur) && targetOffset >= mediaDur - 0.02) continue;

        const score = scoreMasterAudioTrack(t, dur);
        if (!best || score > best.score) {
          best = { track: t, el, dur, targetOffset, score };
        }
      }
      return best;
    },
    [mergedAssets, mutedPreview, project.audioTracks, totalSec],
  );

  const syncAudioElements = useCallback(
    (
      timeSec: number,
      playing: boolean,
      opts?: {
        masterTrackId?: string | null;
        forceAlign?: boolean;
        holdForMasterBuffer?: boolean;
      },
    ) => {
      const tracks = project.audioTracks ?? [];
      const masterTrackId = opts?.masterTrackId ?? null;
      const forceAlign = Boolean(opts?.forceAlign);
      const holdForMasterBuffer = Boolean(opts?.holdForMasterBuffer);

      for (const t of tracks) {
        const el = audioRefs.current.get(t.id);
        if (!el) continue;
        const asset = mergedAssets[t.assetId];
        if (!asset) continue;

        const dur = getEffectiveTrackDuration(t, asset, el, totalSec);
        const inRange = timeSec >= t.startSec && timeSec < t.startSec + dur;
        const targetOffset = Math.max(0, (t.trimStartSec ?? 0) + (timeSec - t.startSec));
        const mediaDur = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : Infinity;
        const pastMediaEnd = Number.isFinite(mediaDur) && targetOffset >= mediaDur - 0.02;

        // Upgrade short SFX tracks from metadata -> auto 5s ahead of playhead so they don't compete on initial load
        if (
          el.preload !== "auto" &&
          timeSec >= t.startSec - 5 &&
          timeSec < t.startSec + dur &&
          !pastMediaEnd
        ) {
          el.preload = "auto";
          if (el.paused && !inRange && el.readyState < 2) {
            try {
              el.load();
            } catch {}
          }
        }

        el.muted = mutedPreview || Boolean(t.muted);
        el.volume = Math.max(0, Math.min(1, t.volume ?? 1));

        const isMaster = masterTrackId !== null && t.id === masterTrackId;

        if (!inRange || pastMediaEnd || !playing || (holdForMasterBuffer && !isMaster)) {
          if (!el.paused) el.pause();
          if (el.playbackRate !== playbackRate) {
            el.playbackRate = playbackRate;
          }
          if (inRange && !pastMediaEnd && (forceAlign || Math.abs(el.currentTime - targetOffset) > 0.08)) {
            try {
              el.currentTime = targetOffset;
            } catch {}
          }
          continue;
        }

        if (el.paused) {
          // Align currentTime BEFORE calling play() to avoid frame-one audio/visual offset
          if (forceAlign || Math.abs(el.currentTime - targetOffset) > 0.015) {
            try {
              el.currentTime = targetOffset;
            } catch {}
          }
          if (el.playbackRate !== playbackRate) {
            el.playbackRate = playbackRate;
          }
          if (!el.ended || targetOffset < mediaDur - 0.05) {
            void el.play().catch(() => undefined);
          }
          continue;
        }

        if (isMaster) {
          if (el.playbackRate !== playbackRate) {
            el.playbackRate = playbackRate;
          }
          if (forceAlign && Math.abs(el.currentTime - targetOffset) > 0.05) {
            try {
              el.currentTime = targetOffset;
            } catch {}
          }
          continue;
        }

        // Slave track synchronization: hard seek > 0.08s, smooth ±3% playbackRate catch-up in (0.025s, 0.08s]
        const drift = targetOffset - el.currentTime;
        const absDrift = Math.abs(drift);
        if (forceAlign || absDrift > 0.08) {
          try {
            el.currentTime = targetOffset;
          } catch {}
          if (el.playbackRate !== playbackRate) {
            el.playbackRate = playbackRate;
          }
        } else if (absDrift > 0.025) {
          const nudged = Number((playbackRate * (drift > 0 ? 1.03 : 0.97)).toFixed(4));
          if (Math.abs(el.playbackRate - nudged) > 0.001) {
            el.playbackRate = nudged;
          }
        } else if (el.playbackRate !== playbackRate) {
          el.playbackRate = playbackRate;
        }
      }
    },
    [mutedPreview, playbackRate, mergedAssets, project.audioTracks, totalSec],
  );

  // Stop playback & clear annotation draft cleanly whenever switching projects
  useEffect(() => {
    setIsPlaying(false);
    setPinDraft(null);
    setDragBox(null);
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
    // During active playback, the RAF tick() loop is the single source of truth for smooth sendSeek(nextSec).
    // Sending quantized currentFrame/fps here while playing causes double postMessage micro-stutter.
    if (!isPlaying) {
      sendSeek(currentFrame / fps);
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
    let lastRenderedSec = startMediaSec;
    let bufferingSinceWall: number | null = null;
    let masterBlockedPlay = false;

    // Pre-align active audio tracks and start Master audio immediately on play trigger
    const initialMaster = pickMasterAudioTrack(startMediaSec);
    if (initialMaster) {
      const el = initialMaster.el;
      if (el.preload !== "auto") el.preload = "auto";
      el.muted = mutedPreview || Boolean(initialMaster.track.muted);
      el.volume = Math.max(0, Math.min(1, initialMaster.track.volume ?? 1));
      el.playbackRate = playbackRate;
      if (Math.abs(el.currentTime - initialMaster.targetOffset) > 0.015) {
        try {
          el.currentTime = initialMaster.targetOffset;
        } catch {}
      }
      if (el.paused) {
        void el.play().catch((err) => {
          if (err && (err.name === "NotAllowedError" || err.name === "NotSupportedError")) {
            masterBlockedPlay = true;
          }
        });
      }
      const needBufferHold = !masterBlockedPlay && !el.error && (el.readyState < 3 || el.seeking);
      syncAudioElements(startMediaSec, true, {
        masterTrackId: initialMaster.track.id,
        forceAlign: true,
        holdForMasterBuffer: needBufferHold,
      });
    } else {
      syncAudioElements(startMediaSec, true, { forceAlign: true });
    }

    const tick = (now: number) => {
      const wallSec = startMediaSec + ((now - startWall) / 1000) * playbackRate;
      const master = pickMasterAudioTrack(lastRenderedSec) ?? pickMasterAudioTrack(wallSec);

      // Freeze wall clock while Master audio is buffering/seeking (readyState < 3) so visuals never run ahead of voice
      if (
        master &&
        !masterBlockedPlay &&
        !master.el.error &&
        !master.el.ended &&
        (master.el.readyState < 3 || master.el.seeking)
      ) {
        if (bufferingSinceWall === null) bufferingSinceWall = now;
        if (now - bufferingSinceWall < 5000) {
          startWall = now;
          startMediaSec = lastRenderedSec;
          if (master.el.preload !== "auto") master.el.preload = "auto";
          if (master.el.paused && !master.el.seeking) {
            if (Math.abs(master.el.currentTime - master.targetOffset) > 0.05) {
              try {
                master.el.currentTime = master.targetOffset;
              } catch {}
            }
            void master.el.play().catch((err) => {
              if (err && (err.name === "NotAllowedError" || err.name === "NotSupportedError")) {
                masterBlockedPlay = true;
              }
            });
          }
          syncAudioElements(lastRenderedSec, true, {
            masterTrackId: master.track.id,
            holdForMasterBuffer: true,
          });
          rafId = window.requestAnimationFrame(tick);
          return;
        }
      } else {
        bufferingSinceWall = null;
      }

      // Audio-Master Clock: drive visuals directly from playing Master audio, calibrating wall clock for seamless fallback
      let nextSec = wallSec;
      let activeMasterId: string | null = null;
      let looped = false;

      if (
        master &&
        !master.el.paused &&
        master.el.readyState >= 2 &&
        !master.el.ended &&
        !master.el.seeking
      ) {
        const audioSec =
          master.track.startSec + (master.el.currentTime - (master.track.trimStartSec ?? 0));
        if (Number.isFinite(audioSec)) {
          nextSec = Math.max(0, Math.min(totalSec, audioSec));
          activeMasterId = master.track.id;
          startWall = now;
          startMediaSec = nextSec;
        }
      }

      if (nextSec >= totalSec) {
        if (loopPlay) {
          startWall = now;
          startMediaSec = 0;
          nextSec = 0;
          lastRenderedSec = 0;
          looped = true;
          activeMasterId = null;
        } else {
          const endFrame = totalFrames - 1;
          frameRef.current = endFrame;
          onFrameChange(endFrame);
          sendSeek(totalSec);
          syncAudioElements(totalSec, false);
          setIsPlaying(false);
          return;
        }
      }

      lastRenderedSec = nextSec;
      const nextFrame = Math.min(totalFrames - 1, Math.floor(nextSec * fps));
      sendSeek(nextSec);
      syncAudioElements(nextSec, true, {
        masterTrackId: activeMasterId,
        forceAlign: looped,
      });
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
  }, [
    fps,
    isPlaying,
    loopPlay,
    mutedPreview,
    onFrameChange,
    pickMasterAudioTrack,
    playbackRate,
    sendSeek,
    syncAudioElements,
    totalFrames,
    totalSec,
  ]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag && ["INPUT", "TEXTAREA", "SELECT"].includes(tag)) return;
      if (e.key === "Escape" && (annotateMode || pinDraft || dragBox)) {
        setAnnotateMode(false);
        setPinDraft(null);
        setDragBox(null);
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
      } else if (e.key.toLowerCase() === "l" && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        setLoopPlay((v) => !v);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [annotateMode, dragBox, onFrameChange, pinDraft, totalFrames]);

  const handleRunAudit = async () => {
    setAuditing(true);
    try {
      const res = await studioApi.auditComposition(project.id);
      onProjectUpdated(res.project);
      if (res.lint.ok) {
        onToast("护栏 #1 实机无头浏览器审计通过（0 报错）", "info");
      } else {
        setShowLintPopover(true);
        onToast(`护栏检出 ${res.lint.errors.length} 处隐患，可一键派单或交给 AI 自动修复`, "error");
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
    (c) =>
      !c.resolved &&
      c.xPercent !== null &&
      c.yPercent !== null &&
      Math.abs(c.timeSec - currentSec) <= 1.2,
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

  const formatPinLocation = (
    draft: NonNullable<typeof pinDraft>,
  ): { shortLabel: string; detailLine: string } => {
    if (
      draft.kind === "box" &&
      draft.x1 !== undefined &&
      draft.y1 !== undefined &&
      draft.x2 !== undefined &&
      draft.y2 !== undefined
    ) {
      const w = Number((draft.x2 - draft.x1).toFixed(1));
      const h = Number((draft.y2 - draft.y1).toFixed(1));
      return {
        shortLabel: `框选 X:${draft.x1}%~${draft.x2}% · Y:${draft.y1}%~${draft.y2}%`,
        detailLine: `框选区域：X=${draft.x1}%~${draft.x2}%, Y=${draft.y1}%~${draft.y2}%（宽 ${w}% × 高 ${h}%，中心点 X=${draft.x}%, Y=${draft.y}%）`,
      };
    }
    return {
      shortLabel: `点选 (${draft.x}%, ${draft.y}%)`,
      detailLine: `画布坐标：X=${draft.x}%, Y=${draft.y}%`,
    };
  };

  const sendPinToDirector = () => {
    if (!pinDraft || !pinDraft.text.trim()) return;
    const sceneCtx = activeScene ? `（当前所在第 ${activeScene.index} 幕「${activeScene.label}」）` : "";
    const loc = formatPinLocation(pinDraft);
    onAskDirector(
      `请修改第 ${currentSec.toFixed(2)} 秒${sceneCtx}、${loc.detailLine} 区域/位置的内容：${pinDraft.text.trim()}。改完请自动通过护栏质检，并用 qa_visual_inspect 亲眼确认效果！`,
    );
    setPinDraft(null);
    setDragBox(null);
    setAnnotateMode(false);
  };

  const sendPinToExternalAgent = async () => {
    if (!pinDraft || !pinDraft.text.trim() || dispatchingPin) return;
    setDispatchingPin(true);
    try {
      const sceneCtx = activeScene ? `第 ${activeScene.index} 幕「${activeScene.label}」` : "";
      const text = pinDraft.text.trim();
      const loc = formatPinLocation(pinDraft);
      await onDispatchHandoff({
        title: `${currentSec.toFixed(1)}s ${pinDraft.kind === "box" ? "[框选] " : ""}${sceneCtx ? `[${sceneCtx}] ` : ""}${text.slice(0, 24)}`,
        details: `定位时间：${currentSec.toFixed(2)}s（${sceneCtx || "全片"}）\n${loc.detailLine}\n修改要求：${text}\n\n请改完后通过 Guardrail #1 质检并用 qa_render_contact_sheet 核对画面。`,
        priority: "high",
        timeSec: Number(currentSec.toFixed(2)),
        xPct: pinDraft.x,
        yPct: pinDraft.y,
      });
      setPinDraft(null);
      setDragBox(null);
      setAnnotateMode(false);
    } finally {
      setDispatchingPin(false);
    }
  };

  const cycleSafeOverlay = () => {
    const order: SafeOverlayMode[] = ["off", "douyin", "xhs", "grid"];
    const next = order[(order.indexOf(safeOverlay) + 1) % order.length];
    setSafeOverlay(next);
  };

  const cyclePlaybackRate = () => {
    const idx = SPEED_OPTIONS.indexOf(playbackRate);
    setPlaybackRate(SPEED_OPTIONS[(idx + 1) % SPEED_OPTIONS.length]);
  };

  return (
    <main className="flex-1 flex flex-col overflow-hidden relative bg-[var(--ba-soft)] text-[var(--ba-text)]">
      {/* Hidden synchronized HTML5 audio preview elements */}
      <div className="hidden" aria-hidden="true">
        {(project.audioTracks ?? []).map((t) => {
          const asset = mergedAssets[t.assetId];
          if (!asset) return null;
          return (
            <audio
              key={t.id}
              src={asset.url}
              preload={isLongAudioTrack(t, asset) ? "auto" : "metadata"}
              ref={(el) => {
                if (el) audioRefs.current.set(t.id, el);
                else audioRefs.current.delete(t.id);
              }}
            />
          );
        })}
      </div>

      {/* Top Review Strip */}
      <div className="h-10 shrink-0 px-3.5 border-b border-[var(--ba-border)] bg-[var(--ba-panel)] flex items-center justify-between gap-2 text-[0.8125rem]">
        <div className="flex items-center gap-1.5 min-w-0">
          <button
            onClick={() => {
              setIsPlaying(false);
              setPinDraft(null);
              setDragBox(null);
              setAnnotateMode((v) => !v);
            }}
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full border text-[0.8125rem] font-semibold transition cursor-pointer ${
              annotateMode
                ? "border-[var(--ba-primary)] bg-[var(--ba-primary)] text-white shadow-xs"
                : "border-[var(--ba-border)] bg-[var(--ba-panel-2)] text-[var(--ba-text)] hover:bg-[var(--ba-soft)]"
            }`}
            title="开启后可在画面单击标点或按住拖拽框选区域，填写修改说明直派外部 Agent 或现场副导"
          >
            <Crosshair className={`w-3 h-3 ${annotateMode ? "text-white" : "text-[var(--ba-icon)]"}`} />
            {annotateMode ? "退出指哪改哪" : "指哪改哪"}
          </button>

          {/* Style & Caption Popover */}
          <div ref={stylePopoverRef} className="relative">
            <button
              onClick={() => {
                setShowLintPopover(false);
                setShowShortcutPopover(false);
                setShowStylePopover((v) => !v);
              }}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full border text-[0.8125rem] font-semibold transition cursor-pointer ${
                showStylePopover
                  ? "border-[var(--ba-primary)] bg-[var(--ba-soft)] text-[var(--ba-blue-text)]"
                  : "border-[var(--ba-border)] bg-[var(--ba-panel)] text-[var(--ba-text)] hover:bg-[var(--ba-panel-2)]"
              }`}
              title="一键切换全片主题配色皮肤（含碧蓝晴空）与字幕样式"
            >
              <Palette className="w-3 h-3 text-[var(--ba-icon)]" />
              风格 / 字幕
            </button>

            {showStylePopover && (
              <div className="absolute left-0 top-9 z-40 w-80 rounded-2xl border border-[var(--ba-border)] bg-[var(--ba-panel)] ba-shadow-md p-3.5 space-y-3 text-sm text-[var(--ba-text)]">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-sm">一键换肤与字幕样式（实时生效）</span>
                  <button
                    onClick={() => setShowStylePopover(false)}
                    className="p-0.5 text-[var(--ba-muted)] hover:text-[var(--ba-text)] cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="space-y-1.5">
                  <div className="text-xs text-[var(--ba-muted)] font-semibold">画面配色皮肤</div>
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
                          className={`flex items-center gap-2 px-2.5 py-1.5 rounded-lg border text-[0.8125rem] cursor-pointer transition ${
                            active
                              ? "border-[var(--ba-primary)] bg-[var(--ba-soft)] text-[var(--ba-blue-text)] font-bold"
                              : "border-[var(--ba-border)] bg-[var(--ba-panel)] hover:bg-[var(--ba-panel-2)] text-[var(--ba-text)]"
                          }`}
                        >
                          <span
                            className="w-3.5 h-3.5 rounded-full border border-[var(--ba-border)] shrink-0"
                            style={{ backgroundColor: t.swatch }}
                          />
                          <span className="truncate">{t.name}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="text-xs text-[var(--ba-muted)] font-semibold">自动同步字幕样式</div>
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
                          className={`px-2.5 py-1 rounded-lg border text-[0.8125rem] cursor-pointer transition ${
                            active
                              ? "border-[var(--ba-primary)] bg-[var(--ba-soft)] text-[var(--ba-blue-text)] font-bold"
                              : "border-[var(--ba-border)] bg-[var(--ba-panel)] hover:bg-[var(--ba-panel-2)] text-[var(--ba-text)]"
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

          {/* Platform Safe-Zone Overlay Cycle Button */}
          <button
            onClick={cycleSafeOverlay}
            title="切换抖音 9:16 / 小红书 3:4 / 参考网格安全区避让遮罩"
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full border text-[0.8125rem] font-medium transition cursor-pointer ${
              safeOverlay !== "off"
                ? "border-[var(--ba-border-strong)] bg-[var(--ba-soft)] text-[var(--ba-blue-text)] font-semibold"
                : "border-[var(--ba-border)] bg-[var(--ba-panel)] text-[var(--ba-muted)] hover:text-[var(--ba-text)] hover:bg-[var(--ba-panel-2)]"
            }`}
          >
            <Grid className="w-3 h-3 text-[var(--ba-icon)]" />
            <span className="hidden md:inline">{SAFE_OVERLAY_LABELS[safeOverlay]}</span>
          </button>

          {beats.length > 0 && (
            <span className="hidden lg:inline-flex px-2 py-0.5 rounded-full bg-[var(--ba-yellow-bg)] text-[var(--ba-yellow-text)] border border-[var(--ba-yellow-border)] font-mono text-xs font-semibold">
              {beats.length} 鼓点
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5 relative">
          <div ref={lintPopoverRef} className="relative">
            <button
              onClick={() => {
                setShowStylePopover(false);
                setShowShortcutPopover(false);
                setShowLintPopover((v) => !v);
              }}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[0.8125rem] font-semibold transition cursor-pointer ${
                lintOk
                  ? "border-[var(--ba-border)] bg-[var(--ba-soft)] text-[var(--ba-blue-text)] hover:bg-[var(--ba-soft-hover)]"
                  : "border-[var(--ba-yellow-border)] bg-[var(--ba-yellow-bg)] text-[var(--ba-yellow-text)] hover:bg-[var(--ba-yellow-hover)] animate-pulse"
              }`}
              title="查看防翻车护栏 #1 质检报告"
            >
              {lintOk ? (
                <ShieldCheck className="w-3.5 h-3.5 text-[var(--ba-blue-text)]" />
              ) : (
                <AlertTriangle className="w-3.5 h-3.5 text-[var(--ba-yellow-text)]" />
              )}
              {lintOk ? "护栏通过" : `${lintErrors.length} 处隐患`}
            </button>

            {showLintPopover && (
              <div className="absolute right-0 top-9 z-40 w-96 rounded-2xl border border-[var(--ba-border)] bg-[var(--ba-panel)] ba-shadow-md p-3.5 space-y-2.5 text-sm text-[var(--ba-text)]">
                <div className="flex items-center justify-between">
                  <div className="font-bold flex items-center gap-1.5">
                    {lintOk ? (
                      <CheckCircle2 className="w-4 h-4 text-[var(--ba-blue-text)]" />
                    ) : (
                      <AlertTriangle className="w-4 h-4 text-[var(--ba-yellow-text)]" />
                    )}
                    防翻车护栏 #1 质检报告
                  </div>
                  <button
                    onClick={() => setShowLintPopover(false)}
                    className="p-1 text-[var(--ba-muted)] hover:text-[var(--ba-text)] cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>

                {lintOk ? (
                  <div className="text-[0.8125rem] text-[var(--ba-blue-text)] bg-[var(--ba-soft)] border border-[var(--ba-border)] rounded-lg p-2.5 leading-relaxed">
                    当前 HyperFrames 画面 100% 符合逐帧确定性规范，4K 导出不会错位或白屏。
                  </div>
                ) : (
                  <div className="space-y-2">
                    <div className="max-h-44 overflow-y-auto space-y-1.5">
                      {lintErrors.map((err, idx) => (
                        <div
                          key={idx}
                          className="p-2 rounded-lg bg-[var(--ba-yellow-bg)] border border-[var(--ba-yellow-border)] text-[var(--ba-yellow-text)] text-[0.8125rem] leading-snug"
                        >
                          {err}
                        </div>
                      ))}
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        onClick={() => {
                          setShowLintPopover(false);
                          void onDispatchHandoff({
                            title: `修复护栏 #1 检出的 ${lintErrors.length} 处导出隐患`,
                            details: `防翻车护栏 #1 检出了以下问题，请修复 HyperFrames 代码并重新通过质检：\n${lintErrors.join("\n")}`,
                            priority: "high",
                          });
                        }}
                        className="py-2 rounded-lg bg-[var(--ba-primary)] hover:bg-[var(--ba-primary-hover)] text-white font-bold text-[0.8125rem] flex items-center justify-center gap-1 cursor-pointer"
                      >
                        <ClipboardPlus className="w-3.5 h-3.5" />
                        派给外部 Agent 修
                      </button>
                      <button
                        onClick={() => {
                          setShowLintPopover(false);
                          onAskDirector(
                            `防翻车护栏 #1 检出了以下问题，请立即帮我自动修复 HyperFrames 代码并重新通过质检：\n${lintErrors.join("\n")}`,
                          );
                        }}
                        className="py-2 rounded-lg bg-[var(--ba-pink-bg)] border border-[var(--ba-pink-border)] text-[var(--ba-pink-text)] hover:bg-[var(--ba-pink-hover)] font-bold text-[0.8125rem] flex items-center justify-center gap-1 cursor-pointer"
                      >
                        <Wrench className="w-3.5 h-3.5" />
                        让现场副导修复
                      </button>
                    </div>
                  </div>
                )}

                {lintWarnings.length > 0 && (
                  <div className="space-y-1 pt-2 border-t border-[var(--ba-border)]">
                    <div className="text-xs text-[var(--ba-muted)] font-semibold">优化建议：</div>
                    {lintWarnings.map((w, i) => (
                      <div key={i} className="text-[0.8125rem] text-[var(--ba-yellow-text)]">
                        • {w}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          <button
            onClick={() => void handleRunAudit()}
            disabled={auditing}
            title="运行无头浏览器 3 帧实机防错位审计"
            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-[var(--ba-border)] bg-[var(--ba-panel)] hover:bg-[var(--ba-soft)] text-[var(--ba-text)] cursor-pointer disabled:opacity-40 transition"
          >
            {auditing ? (
              <Loader2 className="w-3 h-3 animate-spin text-[var(--ba-blue-text)]" />
            ) : (
              <RefreshCw className="w-3 h-3 text-[var(--ba-icon)]" />
            )}
            <span className="hidden md:inline">实机审计</span>
          </button>

          {/* Keyboard Shortcuts Cheatsheet */}
          <div ref={shortcutPopoverRef} className="relative">
            <button
              onClick={() => {
                setShowStylePopover(false);
                setShowLintPopover(false);
                setShowShortcutPopover((v) => !v);
              }}
              title="审片快捷键速查"
              className="p-1.5 rounded-lg border border-[var(--ba-border)] bg-[var(--ba-panel)] hover:bg-[var(--ba-soft)] text-[var(--ba-muted)] hover:text-[var(--ba-blue-text)] cursor-pointer transition"
            >
              <Keyboard className="w-3.5 h-3.5" />
            </button>
            {showShortcutPopover && (
              <div className="absolute right-0 top-9 z-40 w-56 rounded-2xl border border-[var(--ba-border)] bg-[var(--ba-panel)] ba-shadow-md p-3 space-y-1.5 text-[0.8125rem] text-[var(--ba-text)]">
                <div className="font-bold text-sm mb-1">快捷键速查</div>
                {[
                  ["Space", "播放 / 暂停"],
                  ["← / →", "逐帧后退 / 前进"],
                  ["Home", "回到第 0 秒"],
                  ["L", "切换循环播放"],
                  ["Ctrl + Z", "撤销上一步修改"],
                  ["Esc", "退出指哪改哪"],
                ].map(([k, desc]) => (
                  <div key={k} className="flex items-center justify-between">
                    <span className="text-[var(--ba-muted)]">{desc}</span>
                    <kbd className="px-1.5 py-0.5 rounded bg-[var(--ba-soft)] border border-[var(--ba-border)] font-mono text-xs text-[var(--ba-blue-text)] font-semibold">
                      {k}
                    </kbd>
                  </div>
                ))}
              </div>
            )}
          </div>

          <button
            onClick={openSourceDrawer}
            title="高级选项：查看或手动微调 HyperFrames 源码（一般无需碰，交给外部 Agent 或右侧副导即可）"
            className="p-1.5 rounded-lg border border-[var(--ba-border)] bg-[var(--ba-panel)] hover:bg-[var(--ba-soft)] text-[var(--ba-muted)] hover:text-[var(--ba-blue-text)] cursor-pointer transition"
          >
            <Code2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Main Faceted Sky-Glass Review Stage */}
      <div
        ref={stageRef}
        className="flex-1 flex items-center justify-center p-5 overflow-hidden relative ba-stage-bg"
      >
        <div
          className="relative rounded-2xl overflow-hidden ba-shadow-stage bg-[#0F1B33]"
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

          {/* Platform Safe-Zone Overlays (Non-blocking) */}
          {safeOverlay === "grid" && (
            <div className="pointer-events-none absolute inset-0 z-10">
              <div className="absolute inset-[5%] border border-dashed border-[var(--ba-border-strong)]" />
              <div className="absolute inset-[10%] border border-dashed border-[var(--ba-yellow-border)]" />
              <div className="absolute left-1/2 top-0 bottom-0 border-l border-dashed border-[var(--ba-border)]" />
              <div className="absolute top-1/2 left-0 right-0 border-t border-dashed border-[var(--ba-border)]" />
            </div>
          )}

          {safeOverlay === "douyin" && (
            <div className="pointer-events-none absolute inset-0 z-10 text-xs font-bold">
              <div className="absolute top-0 inset-x-0 h-[11%] bg-[var(--ba-yellow-solid)]/25 border-b border-dashed border-[var(--ba-yellow-border)] flex items-center justify-center text-white drop-shadow">
                抖音顶部导航避让区
              </div>
              <div className="absolute right-0 top-[42%] bottom-[22%] w-[15%] bg-[var(--ba-pink-solid)]/25 border-l border-dashed border-[var(--ba-pink-border)] flex items-center justify-center text-white drop-shadow [writing-mode:vertical-rl]">
                右侧点赞/头像列
              </div>
              <div className="absolute bottom-0 inset-x-0 h-[22%] bg-[var(--ba-yellow-solid)]/25 border-t border-dashed border-[var(--ba-yellow-border)] flex items-center justify-center text-white drop-shadow">
                抖音底部文案与进度条避让区（字幕请放在此线上方）
              </div>
            </div>
          )}

          {safeOverlay === "xhs" && (
            <div className="pointer-events-none absolute inset-0 z-10 text-xs font-bold">
              <div className="absolute top-0 inset-x-0 h-[10%] bg-[var(--ba-primary)]/22 border-b border-dashed border-[var(--ba-border-strong)] flex items-center justify-center text-white drop-shadow">
                小红书顶部返回栏避让区
              </div>
              <div className="absolute bottom-0 inset-x-0 h-[18%] bg-[var(--ba-pink-solid)]/25 border-t border-dashed border-[var(--ba-pink-border)] flex items-center justify-center text-white drop-shadow">
                小红书底部标题 / 互动栏避让区
              </div>
            </div>
          )}

          {/* Client Review Unresolved Pins Near Current Timestamp */}
          {visibleCommentPins.map((c) => (
            <button
              key={c.id}
              onClick={() =>
                void onDispatchHandoff({
                  title: `处理审片意见（${c.timeSec}s · ${c.authorName}）`,
                  details: `客户「${c.authorName}」在第 ${c.timeSec} 秒（坐标 X=${c.xPercent}%, Y=${c.yPercent}%）留下审片意见：${c.content}`,
                  priority: "high",
                  timeSec: c.timeSec,
                  xPct: c.xPercent ?? undefined,
                  yPct: c.yPercent ?? undefined,
                })
              }
              title={`${c.authorName}: ${c.content}（点击一键派给外部 Agent）`}
              style={{ left: `${c.xPercent}%`, top: `${c.yPercent}%` }}
              className="absolute -translate-x-1/2 -translate-y-1/2 z-20 px-2.5 py-0.5 rounded-full bg-[var(--ba-yellow-solid)] text-[#142138] font-bold text-xs shadow-md border-2 border-white hover:scale-110 transition cursor-pointer max-w-48 truncate"
            >
              💬 {c.content}
            </button>
          ))}

          {/* Click-or-Drag Annotate ("指哪改哪"：单击标点 / 按住拖拽框选区域) */}
          {annotateMode && (
            <div
              onPointerDown={(e) => {
                if (e.button !== 0) return;
                const rect = e.currentTarget.getBoundingClientRect();
                const x = Number(
                  Math.max(0, Math.min(100, ((e.clientX - rect.left) / rect.width) * 100)).toFixed(
                    1,
                  ),
                );
                const y = Number(
                  Math.max(0, Math.min(100, ((e.clientY - rect.top) / rect.height) * 100)).toFixed(
                    1,
                  ),
                );
                e.currentTarget.setPointerCapture(e.pointerId);
                setIsPlaying(false);
                setPinDraft(null);
                setDragBox({ startX: x, startY: y, curX: x, curY: y });
              }}
              onPointerMove={(e) => {
                if (!dragBox) return;
                const rect = e.currentTarget.getBoundingClientRect();
                const x = Number(
                  Math.max(0, Math.min(100, ((e.clientX - rect.left) / rect.width) * 100)).toFixed(
                    1,
                  ),
                );
                const y = Number(
                  Math.max(0, Math.min(100, ((e.clientY - rect.top) / rect.height) * 100)).toFixed(
                    1,
                  ),
                );
                setDragBox((prev) => (prev ? { ...prev, curX: x, curY: y } : null));
              }}
              onPointerUp={(e) => {
                if (!dragBox) return;
                try {
                  e.currentTarget.releasePointerCapture(e.pointerId);
                } catch {}
                const dx = Math.abs(dragBox.curX - dragBox.startX);
                const dy = Math.abs(dragBox.curY - dragBox.startY);
                if (dx < 1.5 && dy < 1.5) {
                  setPinDraft({
                    kind: "point",
                    x: dragBox.startX,
                    y: dragBox.startY,
                    text: "",
                  });
                } else {
                  const x1 = Number(Math.min(dragBox.startX, dragBox.curX).toFixed(1));
                  const x2 = Number(Math.max(dragBox.startX, dragBox.curX).toFixed(1));
                  const y1 = Number(Math.min(dragBox.startY, dragBox.curY).toFixed(1));
                  const y2 = Number(Math.max(dragBox.startY, dragBox.curY).toFixed(1));
                  setPinDraft({
                    kind: "box",
                    x: Number(((x1 + x2) / 2).toFixed(1)),
                    y: Number(((y1 + y2) / 2).toFixed(1)),
                    x1,
                    y1,
                    x2,
                    y2,
                    text: "",
                  });
                }
                setDragBox(null);
              }}
              className="absolute inset-0 z-30 cursor-crosshair bg-[var(--ba-primary)]/10 border-2 border-[var(--ba-border-strong)] select-none touch-none"
            >
              <div className="absolute top-3 left-1/2 -translate-x-1/2 px-3.5 py-1 rounded-full bg-[var(--ba-elevated)]/95 border border-[var(--ba-border)] text-[var(--ba-text)] text-sm font-semibold ba-shadow-md pointer-events-none whitespace-nowrap">
                单击标点 或 按住拖拽框选区域，松手填修改说明（按 ESC 退出）
              </div>

              {/* Live Drag Selection Box */}
              {dragBox && (
                <div
                  style={{
                    left: `${Math.min(dragBox.startX, dragBox.curX)}%`,
                    top: `${Math.min(dragBox.startY, dragBox.curY)}%`,
                    width: `${Math.abs(dragBox.curX - dragBox.startX)}%`,
                    height: `${Math.abs(dragBox.curY - dragBox.startY)}%`,
                  }}
                  className="pointer-events-none absolute border-2 border-dashed border-[var(--ba-primary)] bg-[var(--ba-primary)]/20 rounded-md shadow-[0_0_0_1px_rgba(255,255,255,0.8)]"
                >
                  <span className="absolute -top-6 left-0 px-1.5 py-0.5 rounded bg-[var(--ba-primary)] text-white font-mono text-xs font-bold whitespace-nowrap">
                    {Math.abs(dragBox.curX - dragBox.startX).toFixed(0)}% ×{" "}
                    {Math.abs(dragBox.curY - dragBox.startY).toFixed(0)}%
                  </span>
                </div>
              )}
            </div>
          )}

          {/* Active Click/Box Annotate Popover (Dual Dispatch: External Agent + Copilot) */}
          {pinDraft && (
            <>
              {pinDraft.kind === "box" &&
              pinDraft.x1 !== undefined &&
              pinDraft.y1 !== undefined &&
              pinDraft.x2 !== undefined &&
              pinDraft.y2 !== undefined ? (
                <div
                  style={{
                    left: `${pinDraft.x1}%`,
                    top: `${pinDraft.y1}%`,
                    width: `${pinDraft.x2 - pinDraft.x1}%`,
                    height: `${pinDraft.y2 - pinDraft.y1}%`,
                  }}
                  className="pointer-events-none absolute z-35 border-2 border-[var(--ba-primary)] bg-[var(--ba-primary)]/18 rounded-lg shadow-[0_0_0_2px_rgba(255,255,255,0.85)]"
                >
                  <span className="absolute -top-1.5 -left-1.5 w-3 h-3 rounded-full bg-[var(--ba-panel)] border-2 border-[var(--ba-primary)]" />
                  <span className="absolute -top-1.5 -right-1.5 w-3 h-3 rounded-full bg-[var(--ba-panel)] border-2 border-[var(--ba-primary)]" />
                  <span className="absolute -bottom-1.5 -left-1.5 w-3 h-3 rounded-full bg-[var(--ba-panel)] border-2 border-[var(--ba-primary)]" />
                  <span className="absolute -bottom-1.5 -right-1.5 w-3 h-3 rounded-full bg-[var(--ba-panel)] border-2 border-[var(--ba-primary)]" />
                </div>
              ) : (
                <div
                  style={{ left: `${pinDraft.x}%`, top: `${pinDraft.y}%` }}
                  className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 z-40 w-6 h-6 rounded-full border-2 border-white bg-[var(--ba-primary)]/60 shadow-[0_0_20px_rgba(18,138,250,0.85)]"
                />
              )}
              <div
                style={{
                  left: `${Math.min(60, Math.max(4, pinDraft.kind === "box" ? (pinDraft.x1 ?? pinDraft.x) : pinDraft.x))}%`,
                  top: `${Math.min(58, Math.max(8, (pinDraft.kind === "box" ? (pinDraft.y2 ?? pinDraft.y) : pinDraft.y) + 3))}%`,
                }}
                onClick={(e) => e.stopPropagation()}
                onPointerDown={(e) => e.stopPropagation()}
                className="absolute z-40 w-80 rounded-2xl border border-[var(--ba-border)] bg-[var(--ba-panel)] ba-shadow-md p-3 space-y-2 text-sm text-[var(--ba-text)]"
              >
                <div className="flex items-center justify-between gap-2 text-[0.8125rem] text-[var(--ba-blue-text)] font-mono font-semibold">
                  <span className="truncate">
                    {formatClock(currentSec)} · {formatPinLocation(pinDraft).shortLabel}
                  </span>
                  <button
                    onClick={() => setPinDraft(null)}
                    className="text-[var(--ba-muted)] hover:text-[var(--ba-text)] cursor-pointer shrink-0"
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
                      void sendPinToExternalAgent();
                    }
                  }}
                  placeholder={
                    pinDraft.kind === "box"
                      ? "写下对这个框选区域的要求（如：重排卡片、换字号、加高亮边框/动效）..."
                      : "说一下这里怎么改（如：标题放大、换高亮色、加点击波纹）..."
                  }
                  className="w-full rounded-xl px-2.5 py-1.5 bg-[var(--ba-panel-2)] border border-[var(--ba-border)] text-sm text-[var(--ba-text)] placeholder:text-[var(--ba-muted)]/80 resize-none"
                />
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    disabled={!pinDraft.text.trim() || dispatchingPin}
                    onClick={() => void sendPinToExternalAgent()}
                    className="py-1.5 px-2 rounded-lg bg-[var(--ba-primary)] hover:bg-[var(--ba-primary-hover)] text-white font-bold text-[0.8125rem] flex items-center justify-center gap-1 cursor-pointer disabled:opacity-40"
                    title="直接写入外部 Agent 交接任务板（带精确时间码与点/框坐标）"
                  >
                    {dispatchingPin ? (
                      <Loader2 className="w-3 h-3 animate-spin" />
                    ) : (
                      <ClipboardPlus className="w-3 h-3" />
                    )}
                    派给外部 Agent
                  </button>
                  <button
                    disabled={!pinDraft.text.trim()}
                    onClick={sendPinToDirector}
                    className="py-1.5 px-2 rounded-lg bg-[var(--ba-pink-bg)] border border-[var(--ba-pink-border)] hover:bg-[var(--ba-pink-hover)] text-[var(--ba-pink-text)] font-bold text-[0.8125rem] flex items-center justify-center gap-1 cursor-pointer disabled:opacity-40"
                    title="交给右侧 MomoTalk 现场副导即时微调"
                  >
                    <Send className="w-3 h-3" />
                    现场副导微调
                  </button>
                </div>
              </div>
            </>
          )}
        </div>

        {/* Floating Fullscreen Exit Button when in Fullscreen */}
        {isFullscreen && (
          <button
            onClick={toggleFullscreen}
            className="absolute top-4 right-4 z-50 px-3 py-1.5 rounded-full bg-[var(--ba-elevated)]/95 border border-[var(--ba-border)] text-[var(--ba-text)] text-sm font-semibold flex items-center gap-1.5 ba-shadow-md cursor-pointer"
          >
            <Minimize2 className="w-3.5 h-3.5 text-[var(--ba-blue-text)]" />
            退出全屏
          </button>
        )}
      </div>

      {/* Bottom Scrubber + Visual Scene Beat Strip + Transport Controls */}
      <div className="shrink-0 px-4 pt-2.5 pb-3 border-t border-[var(--ba-border)] bg-[var(--ba-panel)] space-y-2">
        {/* Scrubbable Progress Bar with Vibrant Yellow Beat Ticks */}
        <div className="relative flex items-center h-4">
          <div className="pointer-events-none absolute inset-x-0 top-1/2 -translate-y-1/2 h-3">
            {beats.map((b, idx) => {
              const pct = Math.min(100, Math.max(0, (b / Math.max(0.01, totalSec)) * 100));
              return (
                <div
                  key={`${b}-${idx}`}
                  style={{ left: `${pct}%` }}
                  className="absolute top-0 bottom-0 w-[2.5px] bg-[var(--ba-yellow-solid)] rounded-full shadow-2xs"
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
            className="w-full accent-[#128AFA] cursor-pointer relative z-10 h-1.5"
            aria-label="审片进度条"
          />
        </div>

        {/* Visual Scene Pill Strip (Click to jump / Direct External Agent or Copilot edit) */}
        {scenes.length > 0 && (
          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
            {scenes.map((sc) => {
              const isCurrent = activeScene?.index === sc.index;
              return (
                <div
                  key={`${sc.index}-${sc.startSec}`}
                  style={{ flexGrow: Math.max(1, Math.round(sc.durationSec)) }}
                  className={`min-w-32 flex items-center justify-between gap-1 px-2.5 py-1 rounded-xl border text-[0.8125rem] transition ${
                    isCurrent
                      ? "bg-[var(--ba-soft)] border-[var(--ba-primary)] text-[var(--ba-blue-text)] font-bold shadow-2xs"
                      : "bg-[var(--ba-panel-2)] border-[var(--ba-border)] text-[var(--ba-text)] hover:border-[var(--ba-primary)]"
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
                    <span className="font-mono text-[var(--ba-icon)] shrink-0">#{sc.index}</span>
                    <span className="truncate">{sc.label}</span>
                  </button>
                  <div className="flex items-center gap-0.5 shrink-0">
                    <button
                      onClick={() =>
                        void onDispatchHandoff({
                          title: `优化第 ${sc.index} 幕「${sc.label}」`,
                          details: `请只优化第 ${sc.index} 幕「${sc.label}」（${sc.startSec}s 到 ${(sc.startSec + sc.durationSec).toFixed(1)}s）的构图、节奏和动效表现，保持其他幕不变。`,
                          priority: "normal",
                          timeSec: sc.startSec,
                        })
                      }
                      title={`将第 ${sc.index} 幕优化需求直接派给外部 Agent`}
                      className="p-0.5 rounded hover:bg-[var(--ba-soft-hover)] text-[var(--ba-icon)] hover:text-[var(--ba-blue-text)] cursor-pointer"
                    >
                      <ClipboardPlus className="w-3 h-3" />
                    </button>
                    <button
                      onClick={() =>
                        onAskDirector(
                          `请只优化第 ${sc.index} 幕「${sc.label}」（${sc.startSec}s 到 ${(sc.startSec + sc.durationSec).toFixed(1)}s）的构图和动效表现，保持其他幕不变：`,
                        )
                      }
                      title={`让现场副导微调第 ${sc.index} 幕`}
                      className="p-0.5 rounded hover:bg-[var(--ba-pink-bg)] text-[var(--ba-pink-text)] cursor-pointer"
                    >
                      <Sparkles className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Transport Buttons + Speed/Loop/Fullscreen + Quick Resolution Picker */}
        <div className="flex items-center justify-between gap-2 text-sm">
          <div className="font-mono text-[0.8125rem] tabular-nums text-[var(--ba-text)] font-semibold min-w-32">
            {formatClock(currentSec)}
            <span className="text-[var(--ba-muted)] font-normal"> / {formatClock(totalSec)}</span>
            <span className="ml-2 text-[var(--ba-muted)] hidden sm:inline font-normal">#{currentFrame}</span>
          </div>

          <div className="flex items-center gap-1">
            <button
              onClick={() => {
                setIsPlaying(false);
                onFrameChange(0);
              }}
              title="回到第 0 秒 (Home)"
              className="p-1.5 rounded-lg hover:bg-[var(--ba-soft)] text-[var(--ba-text)] cursor-pointer transition"
            >
              <SkipBack className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={() => {
                setIsPlaying(false);
                onFrameChange(Math.max(0, currentFrame - 1));
              }}
              title="上一帧 (←)"
              className="p-1.5 rounded-lg hover:bg-[var(--ba-soft)] text-[var(--ba-text)] cursor-pointer transition"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              onClick={() => setIsPlaying((p) => !p)}
              title="播放 / 暂停 (空格)"
              className="w-9 h-9 rounded-full bg-[var(--ba-primary)] hover:bg-[var(--ba-primary-hover)] text-white flex items-center justify-center shadow-sm cursor-pointer transition"
            >
              {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 ml-0.5" />}
            </button>
            <button
              onClick={() => {
                setIsPlaying(false);
                onFrameChange(Math.min(totalFrames - 1, currentFrame + 1));
              }}
              title="下一帧 (→)"
              className="p-1.5 rounded-lg hover:bg-[var(--ba-soft)] text-[var(--ba-text)] cursor-pointer transition"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
            <button
              onClick={cyclePlaybackRate}
              title="切换预览播放倍速（画面与配音同步）"
              className="px-2 py-1 rounded-lg border border-[var(--ba-border)] bg-[var(--ba-panel-2)] hover:bg-[var(--ba-soft)] text-[var(--ba-blue-text)] font-mono text-xs font-bold cursor-pointer transition"
            >
              {playbackRate}×
            </button>
            <button
              onClick={() => setLoopPlay((v) => !v)}
              title={loopPlay ? "循环播放：已开启 (L)" : "循环播放：已关闭 (L)"}
              className={`p-1.5 rounded-lg cursor-pointer transition ${
                loopPlay
                  ? "bg-[var(--ba-soft)] text-[var(--ba-blue-text)]"
                  : "text-[var(--ba-muted)] hover:bg-[var(--ba-soft)]"
              }`}
            >
              <Repeat className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={() => setReloadNonce((n) => n + 1)}
              title="刷新预览画面"
              className="p-1.5 rounded-lg hover:bg-[var(--ba-soft)] text-[var(--ba-muted)] hover:text-[var(--ba-blue-text)] cursor-pointer transition"
            >
              <RefreshCw className="w-3.5 h-3.5" />
            </button>
          </div>

          <div ref={customResPopoverRef} className="flex items-center gap-1.5 relative">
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
              className="rounded-lg px-2 py-1 border border-[var(--ba-border)] bg-[var(--ba-panel-2)] text-[var(--ba-text)] text-[0.8125rem] font-semibold cursor-pointer"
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
              className={`px-2 py-1 rounded-lg border text-xs font-semibold cursor-pointer transition ${
                showCustomResPopover
                  ? "border-[var(--ba-primary)] bg-[var(--ba-soft)] text-[var(--ba-blue-text)]"
                  : "border-[var(--ba-border)] bg-[var(--ba-panel)] text-[var(--ba-muted)] hover:text-[var(--ba-text)] hover:bg-[var(--ba-panel-2)]"
              }`}
            >
              自定义
            </button>

            {showCustomResPopover && (
              <div className="absolute right-0 bottom-9 z-40 w-64 p-3.5 rounded-2xl border border-[var(--ba-border)] bg-[var(--ba-panel)] ba-shadow-md space-y-2.5 text-[0.8125rem] text-[var(--ba-text)]">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-sm">自定义画布尺寸</span>
                  <button
                    onClick={() => setShowCustomResPopover(false)}
                    className="p-0.5 text-[var(--ba-muted)] hover:text-[var(--ba-text)] cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
                <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-1.5">
                  <label className="space-y-0.5">
                    <span className="text-xs text-[var(--ba-muted)]">宽 (px)</span>
                    <input
                      type="number"
                      min={320}
                      max={4096}
                      step={2}
                      value={customW}
                      onChange={(e) => setCustomW(Number(e.target.value))}
                      className="w-full rounded-lg px-2 py-1 border border-[var(--ba-border)] bg-[var(--ba-panel-2)] font-mono text-sm text-[var(--ba-text)]"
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
                    className="mt-4 px-1.5 py-1 rounded-lg border border-[var(--ba-border)] bg-[var(--ba-panel)] hover:bg-[var(--ba-soft)] text-[var(--ba-blue-text)] text-[0.8125rem] cursor-pointer"
                  >
                    ⇄
                  </button>
                  <label className="space-y-0.5">
                    <span className="text-xs text-[var(--ba-muted)]">高 (px)</span>
                    <input
                      type="number"
                      min={320}
                      max={4096}
                      step={2}
                      value={customH}
                      onChange={(e) => setCustomH(Number(e.target.value))}
                      className="w-full rounded-lg px-2 py-1 border border-[var(--ba-border)] bg-[var(--ba-panel-2)] font-mono text-sm text-[var(--ba-text)]"
                    />
                  </label>
                </div>
                <div className="text-xs text-[var(--ba-muted)]">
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
                  className="w-full py-1.5 rounded-lg bg-[var(--ba-primary)] hover:bg-[var(--ba-primary-hover)] text-white font-bold text-sm cursor-pointer"
                >
                  应用尺寸
                </button>
              </div>
            )}

            <button
              onClick={() => setMutedPreview((m) => !m)}
              title={mutedPreview ? "取消静音预览" : "静音预览"}
              className={`p-1.5 rounded-lg cursor-pointer transition ${
                mutedPreview
                  ? "text-[var(--ba-pink-text)] bg-[var(--ba-pink-bg)]"
                  : "text-[var(--ba-muted)] hover:text-[var(--ba-blue-text)] hover:bg-[var(--ba-soft)]"
              }`}
            >
              {mutedPreview ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
            </button>

            <button
              onClick={toggleFullscreen}
              title="纯净全屏审片"
              className="p-1.5 rounded-lg text-[var(--ba-muted)] hover:text-[var(--ba-blue-text)] hover:bg-[var(--ba-soft)] cursor-pointer transition"
            >
              {isFullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
            </button>
          </div>
        </div>
      </div>

      {/* Optional Advanced Source Modal */}
      {showSourceModal && (
        <div
          onClick={() => setShowSourceModal(false)}
          className="fixed inset-0 z-50 bg-[var(--ba-backdrop)] backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-4xl rounded-2xl border border-[var(--ba-border)] bg-[var(--ba-panel)] ba-shadow-md flex flex-col max-h-[88vh] overflow-hidden text-[var(--ba-text)]"
          >
            <div className="px-5 py-3 border-b border-[var(--ba-border)] flex items-center justify-between">
              <div className="font-bold text-[0.9375rem] flex items-center gap-2">
                <Code2 className="w-4 h-4 text-[var(--ba-blue-text)]" />
                高级查看：HyperFrames 画面源码（平时直接交给外部 Agent 或右侧副导即可）
              </div>
              <button
                onClick={() => setShowSourceModal(false)}
                className="p-1 text-[var(--ba-muted)] hover:text-[var(--ba-text)] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 grid grid-cols-1 lg:grid-cols-3 gap-3 overflow-y-auto flex-1 text-sm bg-[var(--ba-panel-2)]">
              <div className="flex flex-col gap-1">
                <label className="font-semibold text-[var(--ba-muted)]">HTML 分幕结构 (.clip)</label>
                <textarea
                  value={draftHtml}
                  onChange={(e) => setDraftHtml(e.target.value)}
                  className="flex-1 min-h-72 p-2.5 rounded-xl border border-[var(--ba-border)] bg-[var(--ba-panel)] font-mono text-[0.8125rem] text-[var(--ba-text)] resize-none"
                />
              </div>
              <div className="flex flex-col gap-1">
                <label className="font-semibold text-[var(--ba-muted)]">CSS 视觉样式（禁动画）</label>
                <textarea
                  value={draftCss}
                  onChange={(e) => setDraftCss(e.target.value)}
                  className="flex-1 min-h-72 p-2.5 rounded-xl border border-[var(--ba-border)] bg-[var(--ba-panel)] font-mono text-[0.8125rem] text-[var(--ba-text)] resize-none"
                />
              </div>
              <div className="flex flex-col gap-1">
                <label className="font-semibold text-[var(--ba-muted)]">GSAP 暂停态时间线脚本</label>
                <textarea
                  value={draftScript}
                  onChange={(e) => setDraftScript(e.target.value)}
                  className="flex-1 min-h-72 p-2.5 rounded-xl border border-[var(--ba-border)] bg-[var(--ba-panel)] font-mono text-[0.8125rem] text-[var(--ba-text)] resize-none"
                />
              </div>
            </div>
            <div className="px-5 py-3 border-t border-[var(--ba-border)] bg-[var(--ba-panel)] flex items-center justify-end gap-2">
              <button
                onClick={() => setShowSourceModal(false)}
                className="px-3.5 py-1.5 rounded-lg border border-[var(--ba-border)] bg-[var(--ba-panel)] hover:bg-[var(--ba-soft)] text-sm font-semibold cursor-pointer"
              >
                关闭
              </button>
              <button
                disabled={savingCode}
                onClick={() => void handleSaveSource()}
                className="px-4 py-1.5 rounded-lg bg-[var(--ba-primary)] hover:bg-[var(--ba-primary-hover)] text-white font-bold text-sm flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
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
