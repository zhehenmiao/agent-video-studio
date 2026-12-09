import React, { useEffect, useMemo, useState } from "react";
import {
  AbsoluteFill,
  continueRender,
  delayRender,
  Easing,
  Img,
  interpolate,
  interpolateColors,
  OffthreadVideo,
  Sequence,
  spring,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";
import { transform } from "sucrase";
import {
  Activity,
  ArrowRight,
  ArrowUpRight,
  Award,
  BarChart3,
  Bot,
  Camera,
  Check,
  CheckCircle2,
  Clapperboard,
  Code2,
  Cpu,
  Database,
  Download,
  Film,
  Flame,
  Globe,
  Heart,
  Image as ImageIcon,
  Layers,
  Lock,
  MessageSquare,
  Mic,
  Music,
  Play,
  Rocket,
  Search,
  Shield,
  Sparkles,
  Star,
  Terminal,
  TrendingUp,
  Users,
  Video,
  Wand2,
  Zap,
} from "lucide-react";
import {
  asString,
  CardRenderContext,
  EASE_IN,
  EASE_IN_OUT,
  EASE_OUT,
  resolveAssetUrl,
} from "../utils.js";

/** Curated Lucide icon kit injected into Runtime TSX Sandbox so AI never hand-codes verbose SVG paths */
const SANDBOX_ICONS = {
  Activity,
  ArrowRight,
  ArrowUpRight,
  Award,
  BarChart3,
  Bot,
  Camera,
  Check,
  CheckCircle2,
  Clapperboard,
  Code2,
  Cpu,
  Database,
  Download,
  Film,
  Flame,
  Globe,
  Heart,
  Image: ImageIcon,
  Layers,
  Lock,
  MessageSquare,
  Mic,
  Music,
  Play,
  Rocket,
  Search,
  Shield,
  Sparkles,
  Star,
  Terminal,
  TrendingUp,
  Users,
  Video,
  Wand2,
  Zap,
};

/** Deterministic pure PRNG (Mulberry32) replacing forbidden Math.random() for flicker-free 4K renders */
function deterministicRand(seed: number): number {
  let t = (Math.floor(seed * 10007) + 0x6d2b79f5) | 0;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

/** Computes a smooth 0..1 beat pulse intensity at globalFrame from project beat/chapter markers */
function computeBeatIntensity(
  globalFrame: number,
  fps: number,
  markers: CardRenderContext["project"]["markers"],
): number {
  const beatMarkers = markers.filter((m) => m.kind === "beat" || m.kind === "chapter");
  let best = 0;
  const decayFrames = Math.max(6, Math.round(fps * 0.35));
  for (const m of beatMarkers) {
    const dt = globalFrame - m.frame;
    if (dt >= 0 && dt <= decayFrames) {
      const val = Math.pow(1 - dt / decayFrames, 2.2);
      if (val > best) best = val;
    }
  }
  if (beatMarkers.length === 0) {
    // Gentle fallback 120 BPM pulse (2 beats/sec) when no explicit markers exist
    const period = Math.max(1, fps / 2);
    const phase = (globalFrame % period) / period;
    best = Math.pow(Math.max(0, 1 - phase * 2.4), 2.5) * 0.65;
  }
  return Number(best.toFixed(4));
}

/** Static linter catching non-deterministic browser APIs that cause 4K frame flicker */
function detectNonDeterministicPatterns(source: string, css: string): string[] {
  const warnings: string[] = [];
  if (/@keyframes\b/i.test(css) || /@keyframes\b/i.test(source)) {
    warnings.push("检测到 CSS @keyframes：4K 逐帧导出时可能不同步，请改用 frame/progress 驱动");
  }
  if (/\btransition\s*:/i.test(css) || /transition\s*:\s*["'`]/i.test(source)) {
    warnings.push("检测到 CSS transition：请改用 interpolate() 或 spring()");
  }
  if (/\b(setTimeout|setInterval|requestAnimationFrame)\s*\(/.test(source)) {
    warnings.push("禁止使用 setTimeout/setInterval/requestAnimationFrame，请 100% 由 frame 计算状态");
  }
  if (/\bMath\.random\s*\(/.test(source)) {
    warnings.push("禁止使用 Math.random()（会导致 4K 闪烁），请改用注入的 rand(seed)");
  }
  return warnings;
}

function interpolateTemplate(
  tpl: string,
  vars: Record<string, string | number>,
): string {
  return tpl.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_, key: string) =>
    key in vars ? String(vars[key]) : "",
  );
}

/** React ErrorBoundary isolating runtime JSX errors strictly to this single clip */
class SandboxErrorBoundary extends React.Component<
  { resetKey: string; children: React.ReactNode },
  { error: string | null }
> {
  constructor(props: { resetKey: string; children: React.ReactNode }) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(err: unknown) {
    return { error: err instanceof Error ? err.message : String(err) };
  }

  componentDidUpdate(prevProps: { resetKey: string }) {
    if (prevProps.resetKey !== this.props.resetKey && this.state.error) {
      this.setState({ error: null });
    }
  }

  render() {
    if (this.state.error) {
      return (
        <div
          style={{
            padding: "28px 36px",
            borderRadius: 18,
            backgroundColor: "rgba(127, 29, 29, 0.92)",
            border: "1.5px solid #f87171",
            color: "#fecaca",
            fontFamily: "monospace",
            fontSize: 22,
            maxWidth: 1280,
            lineHeight: 1.5,
          }}
        >
          <div style={{ fontWeight: 800, marginBottom: 8 }}>
            TSX 沙箱运行时错误（已安全隔离，不影响其他轨道）：
          </div>
          <div>{this.state.error}</div>
        </div>
      );
    }
    return this.props.children;
  }
}

/** Hook that preloads explicit image URLs / assets via Remotion delayRender() to prevent 4K white flashes */
function usePreloadSandboxAssets(urls: string[]) {
  const key = urls.join("|");
  const [ready, setReady] = useState(urls.length === 0);

  useEffect(() => {
    if (urls.length === 0) {
      setReady(true);
      return;
    }
    let cancelled = false;
    const handle = delayRender(`sandbox-preload:${key.slice(0, 48)}`);
    const timeout = setTimeout(() => {
      if (!cancelled) {
        setReady(true);
        continueRender(handle);
      }
    }, 6000);

    Promise.all(
      urls.map(
        (u) =>
          new Promise<void>((resolve) => {
            const img = new window.Image();
            img.onload = () => resolve();
            img.onerror = () => resolve();
            img.src = u;
          }),
      ),
    ).finally(() => {
      clearTimeout(timeout);
      if (!cancelled) {
        setReady(true);
        continueRender(handle);
      }
    });

    return () => {
      cancelled = true;
      clearTimeout(timeout);
      try {
        continueRender(handle);
      } catch {}
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  return ready;
}

/**
 * 25. custom-html-card — Zero-compile HTML/SVG sandbox card (upgraded with globalFrame, beatIntensity, spring, interpolate & rand)
 */
export const CustomHtmlCard: React.FC<CardRenderContext> = ({
  clip,
  project,
  theme,
  assetBaseUrl,
}) => {
  const frame = useCurrentFrame();
  const { fps, width, height } = useVideoConfig();
  const duration = Math.max(1, clip.durationInFrames);
  const progress = Math.min(1, Math.max(0, frame / duration));
  const sec = Number((frame / fps).toFixed(3));
  const globalFrame = clip.fromFrame + frame;
  const beatIntensity = computeBeatIntensity(globalFrame, fps, project.markers);

  const htmlTpl = asString(clip.props.html, "");
  const css = asString(clip.props.css, "");
  const renderScript = asString(clip.props.renderScript, "").trim();
  const customData =
    clip.props.customData && typeof clip.props.customData === "object"
      ? clip.props.customData
      : {};

  const scopeClass = useMemo(
    () => `avs-custom-${clip.id.replace(/[^a-zA-Z0-9_-]/g, "")}`,
    [clip.id],
  );

  const assetUrl = (assetId: string) =>
    resolveAssetUrl(project, assetId, assetBaseUrl)?.url ?? "";

  let renderedHtml = "";
  let scriptError: string | null = null;

  if (renderScript) {
    try {
      const fn = new Function(
        "frame",
        "fps",
        "durationInFrames",
        "progress",
        "width",
        "height",
        "data",
        "ctx",
        renderScript,
      );
      const out = fn(frame, fps, duration, progress, width, height, customData, {
        globalFrame,
        beatIntensity,
        theme,
        markers: project.markers,
        captions: project.captions,
        spring,
        interpolate,
        interpolateColors,
        Easing,
        EASE_OUT,
        EASE_IN,
        EASE_IN_OUT,
        rand: deterministicRand,
        assetUrl,
      });
      renderedHtml = typeof out === "string" ? out : String(out ?? "");
    } catch (err) {
      scriptError = err instanceof Error ? err.message : String(err);
    }
  } else {
    renderedHtml = interpolateTemplate(htmlTpl, {
      frame,
      globalFrame,
      fps,
      sec,
      durationInFrames: duration,
      progress: progress.toFixed(4),
      progressPct: Math.round(progress * 100),
      beatIntensity: beatIntensity.toFixed(3),
      width,
      height,
      accentColor: theme.accentColor,
      secondaryAccent: theme.secondaryAccent,
    });
  }

  return (
    <AbsoluteFill
      className={scopeClass}
      style={{
        justifyContent: "center",
        alignItems: "center",
      }}
    >
      {css && (
        <style>{`.${scopeClass} { display:flex; align-items:center; justify-content:center; } ${css}`}</style>
      )}
      {scriptError ? (
        <div
          style={{
            padding: "28px 36px",
            borderRadius: 18,
            backgroundColor: "rgba(127, 29, 29, 0.9)",
            border: "1px solid #f87171",
            color: "#fecaca",
            fontFamily: "monospace",
            fontSize: 22,
            maxWidth: 1200,
          }}
        >
          自定义沙箱渲染脚本错误：{scriptError}
        </div>
      ) : (
        <div dangerouslySetInnerHTML={{ __html: renderedHtml }} />
      )}
    </AbsoluteFill>
  );
};

interface CompiledTsxResult {
  Component: React.FC<Record<string, unknown>> | null;
  error: string | null;
}

function compileRuntimeTsx(source: string): CompiledTsxResult {
  const trimmed = source.trim();
  if (!trimmed) {
    return { Component: null, error: "TSX 代码为空" };
  }
  try {
    // Strip top-level ES import lines gracefully if AI accidentally wrote `import ... from 'remotion'`
    const cleaned = trimmed.replace(/^\s*import\s+[\s\S]*?from\s+['"][^'"]+['"];?\s*$/gm, "");
    const { code } = transform(cleaned, {
      transforms: ["typescript", "jsx", "imports"],
      production: true,
    });

    const exportsObj: Record<string, unknown> = {};
    const moduleObj = { exports: exportsObj };

    const evaluator = new Function(
      "React",
      "exports",
      "module",
      "AbsoluteFill",
      "Sequence",
      "Img",
      "OffthreadVideo",
      "spring",
      "interpolate",
      "interpolateColors",
      "Easing",
      "EASE_OUT",
      "EASE_IN",
      "EASE_IN_OUT",
      "Icons",
      "rand",
      code,
    );

    evaluator(
      React,
      exportsObj,
      moduleObj,
      AbsoluteFill,
      Sequence,
      Img,
      OffthreadVideo,
      spring,
      interpolate,
      interpolateColors,
      Easing,
      EASE_OUT,
      EASE_IN,
      EASE_IN_OUT,
      SANDBOX_ICONS,
      deterministicRand,
    );

    const exported =
      (moduleObj.exports as Record<string, unknown>)?.default ??
      exportsObj.default ??
      moduleObj.exports;

    if (typeof exported !== "function") {
      return {
        Component: null,
        error: "请使用 `export default function Scene(props) { return (...); }` 导出组件函数",
      };
    }
    return { Component: exported as React.FC<Record<string, unknown>>, error: null };
  } catch (err) {
    return {
      Component: null,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

/**
 * 30. custom-tsx-card — Runtime Remotion TSX Sandbox powered by synchronous 1ms Sucrase + ErrorBoundary + delayRender preload
 */
export const CustomTsxCard: React.FC<CardRenderContext> = ({
  clip,
  project,
  theme,
  assetBaseUrl,
}) => {
  const frame = useCurrentFrame();
  const { fps, width, height } = useVideoConfig();
  const duration = Math.max(1, clip.durationInFrames);
  const progress = Math.min(1, Math.max(0, frame / duration));
  const globalFrame = clip.fromFrame + frame;
  const beatIntensity = computeBeatIntensity(globalFrame, fps, project.markers);

  const sourceCode = asString(clip.props.code, "");
  const css = asString(clip.props.css, "");
  const customData =
    clip.props.customData && typeof clip.props.customData === "object"
      ? (clip.props.customData as Record<string, unknown>)
      : {};
  const preloadIds = Array.isArray(clip.props.preloadAssetIds)
    ? (clip.props.preloadAssetIds as string[])
    : [];

  const preloadUrls = useMemo(
    () =>
      preloadIds
        .map((id) => resolveAssetUrl(project, id, assetBaseUrl)?.url)
        .filter((u): u is string => Boolean(u)),
    [preloadIds, project, assetBaseUrl],
  );
  usePreloadSandboxAssets(preloadUrls);

  const scopeClass = useMemo(
    () => `avs-tsx-${clip.id.replace(/[^a-zA-Z0-9_-]/g, "")}`,
    [clip.id],
  );

  const compiled = useMemo(() => compileRuntimeTsx(sourceCode), [sourceCode]);
  const lintWarnings = useMemo(
    () => detectNonDeterministicPatterns(sourceCode, css),
    [sourceCode, css],
  );

  const assetUrl = (assetId: string) =>
    resolveAssetUrl(project, assetId, assetBaseUrl)?.url ?? "";

  const sandboxProps: Record<string, unknown> = {
    frame,
    globalFrame,
    fps,
    durationInFrames: duration,
    progress,
    sec: Number((frame / fps).toFixed(3)),
    width,
    height,
    beatIntensity,
    theme,
    markers: project.markers,
    captions: project.captions,
    data: customData,
    assetUrl,
    // Also expose Remotion & icon helpers directly via props so AI can destructure them effortlessly
    React,
    AbsoluteFill,
    Sequence,
    Img,
    OffthreadVideo,
    spring,
    interpolate,
    interpolateColors,
    Easing,
    EASE_OUT,
    EASE_IN,
    EASE_IN_OUT,
    Icons: SANDBOX_ICONS,
    rand: deterministicRand,
  };

  return (
    <AbsoluteFill
      className={scopeClass}
      style={{
        justifyContent: "center",
        alignItems: "center",
      }}
    >
      {css && (
        <style>{`.${scopeClass} { display:flex; align-items:center; justify-content:center; } ${css}`}</style>
      )}
      {compiled.error || !compiled.Component ? (
        <div
          style={{
            padding: "28px 36px",
            borderRadius: 18,
            backgroundColor: "rgba(127, 29, 29, 0.92)",
            border: "1.5px solid #f87171",
            color: "#fecaca",
            fontFamily: "monospace",
            fontSize: 22,
            maxWidth: 1280,
            lineHeight: 1.5,
          }}
        >
          <div style={{ fontWeight: 800, marginBottom: 8 }}>
            TSX 沙箱编译错误（已隔离，其他轨道正常）：
          </div>
          <div>{compiled.error || "组件未正确导出"}</div>
        </div>
      ) : (
        <SandboxErrorBoundary resetKey={sourceCode}>
          <compiled.Component {...sandboxProps} />
        </SandboxErrorBoundary>
      )}
      {lintWarnings.length > 0 && (
        <div
          style={{
            position: "absolute",
            top: 24,
            right: 28,
            padding: "8px 16px",
            borderRadius: 10,
            backgroundColor: "rgba(180, 83, 9, 0.88)",
            border: "1px solid #fbbf24",
            color: "#fef3c7",
            fontSize: 16,
            fontFamily: "monospace",
            maxWidth: 700,
          }}
        >
          ⚠ 4K 确定性提醒：{lintWarnings[0]}
        </div>
      )}
    </AbsoluteFill>
  );
};
