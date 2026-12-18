import fs from "node:fs";
import path from "node:path";
import { spawn, execFile } from "node:child_process";
import { promisify } from "node:util";
import {
  createHyperframesStarter,
  type HyperframesComposition,
  type HyperframesLintReport,
  type MediaAsset,
  type TimelineProject,
} from "@studio/schema";
import { mixProjectAudioWithFfmpeg, resolveFfmpegBin } from "./ffmpeg-audio.js";

const execFileAsync = promisify(execFile);

const ALLOWED_3D_TYPES = new Set([
  "box",
  "sphere",
  "cylinder",
  "torus",
  "cone",
  "plane",
  "ring",
  "icosahedron",
  "text",
  "globe",
  "particles",
  "gltf",
]);

const DEFAULT_MAX_3D_OBJECTS = 60;
const DEFAULT_MAX_3D_PARTICLES = 12000;
const DEFAULT_MAX_GLB_BYTES = 25 * 1024 * 1024; // 25 MB

export function compositionUsesThree(html: string, script: string): boolean {
  return (
    /\bhf-scene-3d\b|\bhf-3d-spec\b/.test(html) ||
    /\bwindow\.THREE\b|\bwindow\.THREE_POST\b|\b__hfThree\b|\bTHREE\.|\bTHREE_POST\./.test(script)
  );
}

function buildVarMap(comp: Partial<HyperframesComposition> | undefined): Record<string, string> {
  const map: Record<string, string> = {};
  for (const v of comp?.variables ?? []) {
    map[v.key] = v.value !== "" ? v.value : (v.defaultValue ?? "");
  }
  return map;
}

function escapeForJsonString(raw: string): string {
  return JSON.stringify(raw).slice(1, -1);
}

/**
 * Substitutes `{{varKey}}` inside HTML cleanly:
 * - Inside `<script ... class="hf-3d-spec">...</script>` JSON blocks, escapes quotes/newlines
 *   so arbitrary Chinese copy or special characters never break `JSON.parse`.
 * - Everywhere else, performs direct text substitution identical to legacy 2D templates.
 */
function substituteVariablesInHtml(html: string, varMap: Record<string, string>): string {
  const replacePlain = (str: string) =>
    str.replace(/\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}/g, (m, key: string) =>
      Object.prototype.hasOwnProperty.call(varMap, key) ? varMap[key] : m,
    );
  const replaceJsonSafe = (str: string) =>
    str.replace(/\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}/g, (m, key: string) =>
      Object.prototype.hasOwnProperty.call(varMap, key) ? escapeForJsonString(varMap[key]) : m,
    );

  const specBlockRe =
    /(<script\b[^>]*class=["'][^"']*\bhf-3d-spec\b[^"']*["'][^>]*>)([\s\S]*?)(<\/script>)/gi;

  let lastIndex = 0;
  let out = "";
  let match: RegExpExecArray | null;
  while ((match = specBlockRe.exec(html)) !== null) {
    out += replacePlain(html.slice(lastIndex, match.index));
    out += `${match[1]}${replaceJsonSafe(match[2])}${match[3]}`;
    lastIndex = match.index + match[0].length;
  }
  out += replacePlain(html.slice(lastIndex));
  return out;
}

/**
 * Guardrail #1: Automated HyperFrames Contract Linter (2D + First-Class 3D Three.js).
 * Catches non-deterministic JS/CSS patterns, syntax errors, missing timeline registration,
 * invalid 3D JSON specs, external CDN / unimported GLB URLs, and complexity limits BEFORE rendering.
 */
export function lintHyperframesComposition(
  comp: Partial<HyperframesComposition> | undefined,
  project?: TimelineProject,
): HyperframesLintReport {
  const html = (comp?.html ?? "").trim();
  const css = (comp?.css ?? "").trim();
  const script = (comp?.script ?? "").trim();
  const errors: string[] = [];
  const warnings: string[] = [];

  if (!html) {
    errors.push("HTML 画面代码为空。Fix: 请至少编写一个包含视觉内容的根容器与 .clip 镜头元素。");
  }

  // 1. JS Syntax check (without executing)
  if (script) {
    try {
      new Function("gsap", "window", "document", script);
    } catch (err) {
      errors.push(
        `GSAP/JS 脚本存在语法错误: ${err instanceof Error ? err.message : String(err)}。Fix: 检查括号、引号或变量声明并修正语法。`,
      );
    }
  }

  // 2. Non-deterministic browser APIs (causes frame drift / flicker on 4K export)
  const combinedCode = `${html}\n${script}`;
  if (/\bsetTimeout\s*\(|\bsetInterval\s*\(|\brequestAnimationFrame\s*\(/.test(combinedCode)) {
    errors.push(
      "禁止使用 setTimeout / setInterval / requestAnimationFrame（导出 MP4 时会掉帧错位）。Fix: 改用 paused GSAP timeline（tl.to / tl.from）、声明式 .hf-scene-3d 动画或 window.__hfSeek(t) 纯时间函数。",
    );
  }
  if (/\bDate\.now\s*\(|\bnew\s+Date\s*\(|\bperformance\.now\s*\(/.test(script)) {
    errors.push(
      "禁止在画面脚本里使用 Date.now() / new Date() / performance.now()（破坏确定性渲染）。Fix: 所有变化必须由 GSAP 时间轴或传入的时间 t 驱动。",
    );
  }
  if (/\bMath\.random\s*\(/.test(script)) {
    errors.push(
      "禁止使用 Math.random()（会导致 4K 逐帧闪烁）。Fix: 改用全局注入的确定性伪随机函数 window.__hfRand(seed)。",
    );
  }
  if (/repeat\s*:\s*-1/.test(script)) {
    errors.push(
      "禁止在 GSAP 中写 repeat: -1（违反 HyperFrames 契约 #4）。Fix: 写明有限重复次数或绑定具体 duration。",
    );
  }

  // 2b. Zero-CDN Three.js enforcement
  if (
    /https?:\/\/[^"'\s]*(?:unpkg\.com|cdn\.jsdelivr\.net|cdnjs\.cloudflare\.com|esm\.sh|skypack\.dev)[^"'\s]*three/i.test(
      combinedCode,
    )
  ) {
    errors.push(
      "禁止从外部 CDN 加载 three.js（服务器无外网兜底会导致黑屏）。Fix: 直接使用内置声明式 .hf-scene-3d 或全局本地打包的 window.THREE / window.THREE_POST。",
    );
  }

  // 2c. Catch dynamic asset:// string concatenation outside window.__hfAssetUrl()
  const inlineScriptCode = Array.from(
    html.matchAll(/<script\b(?![^>]*\btype\s*=\s*["']application\/json["'])[^>]*>([\s\S]*?)<\/script>/gi),
  )
    .map((m) => m[1] || "")
    .join("\n");
  const jsForAssetCheck = `${script}\n${inlineScriptCode}`.replace(
    /\b(?:window\.)?__hfAssetUrl\s*\([^)]*\)/g,
    "",
  );
  if (
    /(["'])asset:\/\/[a-zA-Z0-9_-]*\1\s*(?:\+|\.concat\s*\()|`asset:\/\/[^`]*\$\{/.test(
      jsForAssetCheck,
    )
  ) {
    errors.push(
      '检测到未走 window.__hfAssetUrl() 的动态拼接 "asset://..." 写法（静态正则无法替换动态拼接，会导致预览与导出中素材隐身）。Fix: 改用静态字面量 "asset://<完整assetId>"，或改用运行时解析函数 window.__hfAssetUrl(id) / window.__hfAssets[id]。',
    );
  }

  // 3. Wild CSS animations / transitions
  const combinedCss = `${css}\n${html}`;
  if (/@keyframes\b/i.test(combinedCss)) {
    errors.push(
      "检测到野生 CSS @keyframes 动画（无头逐帧截图时无法精准寻帧）。Fix: 删除 @keyframes，改用 GSAP timeline 驱动动画。",
    );
  }
  if (/\btransition\s*:|\banimation\s*:/i.test(css)) {
    errors.push(
      "检测到 CSS transition / animation（导出逐帧截图时无法受时间轴控制）。Fix: 删除 CSS transition 和 animation，改用暂停态 GSAP timeline。",
    );
  }
  if (/\.clip["'][^)]*\b(?:display|visibility|autoAlpha)\b/.test(script)) {
    warnings.push(
      "HyperFrames 契约 #5 建议：不要直接对 .clip 根节点做 display/visibility/autoAlpha 补间，改为动画化 .clip 内部子元素。",
    );
  }

  // 4. HyperFrames Contract #5 & #7
  if (/\.play\s*\(\s*\)|\.pause\s*\(\s*\)/.test(script) && !/paused\s*:\s*true/.test(script)) {
    warnings.push(
      "脚本中检测到 .play()/.pause() 调用。建议让所有 GSAP timeline 保持 { paused: true } 并注册到 window.__timelines['main']，媒体播放交由宿主同步。",
    );
  }
  if (
    script &&
    !/window\.__timelines\s*\[/.test(script) &&
    !/window\.__hfSeek\s*=/.test(script)
  ) {
    errors.push(
      '脚本未注册暂停时间轴。Fix: 请在脚本末尾添加 `window.__timelines["main"] = tl;`（确保 tl 为 `gsap.timeline({ paused: true })`）或注册 `window.__hfSeek = (t) => { ... }`。',
    );
  }

  // 5. Three.js 3D Scene Spec Validation (Guardrail #1 3D)
  const varMap = buildVarMap(comp);
  const resolvedHtmlForLint = substituteVariablesInHtml(html, varMap);
  const specBlockRe =
    /<script\b[^>]*class=["'][^"']*\bhf-3d-spec\b[^"']*["'][^>]*>([\s\S]*?)<\/script>/gi;
  let blockIdx = 0;
  let m: RegExpExecArray | null;
  while ((m = specBlockRe.exec(resolvedHtmlForLint)) !== null) {
    blockIdx++;
    const rawJson = (m[1] || "").trim();
    if (!rawJson) {
      errors.push(`第 ${blockIdx} 个 3D 场景块 (.hf-3d-spec) JSON 内容为空。Fix: 请填入包含 objects 的 3D 场景 JSON spec。`);
      continue;
    }
    let parsed: {
      background?: unknown;
      camera?: unknown;
      lights?: unknown;
      objects?: Array<Record<string, unknown>>;
    };
    try {
      parsed = JSON.parse(rawJson);
    } catch (err) {
      errors.push(
        `第 ${blockIdx} 个 3D 场景块 (.hf-3d-spec) JSON 格式非法: ${err instanceof Error ? err.message : String(err)}。Fix: 检查逗号、双引号或变量占位符格式。`,
      );
      continue;
    }

    if (!parsed || typeof parsed !== "object" || !Array.isArray(parsed.objects) || parsed.objects.length === 0) {
      errors.push(
        `第 ${blockIdx} 个 3D 场景块缺少有效的 objects 数组。Fix: 至少在 objects 中声明一个 3D 几何体、text、globe、particles 或 gltf 模型。`,
      );
      continue;
    }

    if (parsed.objects.length > DEFAULT_MAX_3D_OBJECTS) {
      warnings.push(
        `第 ${blockIdx} 个 3D 场景包含 ${parsed.objects.length} 个物体，超过默认建议上限（${DEFAULT_MAX_3D_OBJECTS}），可能影响软件 WebGL 渲染速度。`,
      );
    }

    let totalParticles = 0;
    for (let oi = 0; oi < parsed.objects.length; oi++) {
      const obj = parsed.objects[oi];
      const objType = String(obj?.type || "");
      if (!ALLOWED_3D_TYPES.has(objType)) {
        errors.push(
          `第 ${blockIdx} 个 3D 场景第 ${oi + 1} 个物体类型 "${objType}" 不受支持。Fix: 仅支持 ${Array.from(ALLOWED_3D_TYPES).join(" / ")}。`,
        );
        continue;
      }

      if (objType === "particles") {
        const cnt = Number(obj.count ?? 1000);
        if (Number.isFinite(cnt)) totalParticles += cnt;
      }
      if (objType === "globe") {
        const dots = Number(obj.dotCount ?? 1200);
        if (Number.isFinite(dots) && dots > 6000) {
          warnings.push(
            `第 ${blockIdx} 个 3D 场景数据地球点阵数 ${dots} 偏高（建议 ≤6000），可能拖慢无 GPU 渲染。`,
          );
        }
      }

      if (objType === "gltf") {
        const src = String(obj.src ?? "").trim();
        if (/^https?:\/\//i.test(src)) {
          errors.push(
            `第 ${blockIdx} 个 3D 场景 GLB 模型禁止写死外部 URL（${src.slice(0, 60)}）。Fix: 请先调用 asset_import_url 或上传 .glb/.gltf 文件到素材箱，再用 asset://<assetId> 引用。`,
          );
        } else if (src.startsWith("asset://")) {
          const assetId = src.slice("asset://".length).trim();
          if (project) {
            const asset = project.assets[assetId];
            if (!asset) {
              errors.push(
                `第 ${blockIdx} 个 3D 场景引用的模型素材 ${src} 不存在于当前工程。Fix: 先用 asset_list 确认正确素材 ID 或上传/导入该 .glb 文件。`,
              );
            } else if (asset.sizeBytes > DEFAULT_MAX_GLB_BYTES) {
              warnings.push(
                `3D 模型素材「${asset.name}」体积 ${(asset.sizeBytes / (1024 * 1024)).toFixed(1)} MB 超过默认上限（25 MB），建议压缩贴图或减面以加速 4K 导出。`,
              );
            }
          }
        } else if (src !== "" && !src.includes("{{")) {
          errors.push(
            `第 ${blockIdx} 个 3D 场景 gltf.src 格式无效（"${src}"）。Fix: 必须使用 asset://<assetId>（若为可选变量槽可留空字符串）。`,
          );
        }
      }
    }

    if (totalParticles > DEFAULT_MAX_3D_PARTICLES) {
      warnings.push(
        `第 ${blockIdx} 个 3D 场景总粒子数 ${totalParticles} 超过默认上限（${DEFAULT_MAX_3D_PARTICLES}），建议降低 count 以保证流畅渲染。`,
      );
    }
  }

  // 6. Helpful structural warnings
  if (html && !/class=["'][^"']*\bclip\b/.test(html)) {
    warnings.push(
      '未检测到带 class="clip" 与 data-start/data-duration 的分幕元素（单幕全时长动画可忽略）。',
    );
  }
  if (/<audio\b/i.test(html)) {
    warnings.push(
      "检测到 HTML 内嵌 <audio> 标签：本站所有 BGM/配音/音效由独立 FFmpeg 混音轨统一管理，建议通过 audio_upsert 添加音轨以获得 -14 LUFS 专业混音。",
    );
  }

  return {
    ok: errors.length === 0,
    errors,
    warnings,
    checkedAt: new Date().toISOString(),
  };
}

/**
 * Generates a self-contained, frame-seekable HyperFrames HTML document for both
 * live browser preview (`?preview=1` auto-scales to fit viewport) and native 1080p/2K/4K headless rendering.
 */
export function buildHyperframesDocument(
  project: TimelineProject,
  options?: {
    assetBaseUrl?: string;
    gsapScriptUrl?: string;
    threeScriptUrl?: string;
    renderMode?: boolean;
    extraAssets?: Record<string, MediaAsset>;
  },
): string {
  const wfId = project.workflow?.workflowId ?? "product-promo";
  const comp =
    project.composition && project.composition.html.trim()
      ? project.composition
      : createHyperframesStarter(wfId);

  const width = project.meta.width || 1920;
  const height = project.meta.height || 1080;
  const fps = project.meta.fps || 30;
  const durationSec = Number((project.meta.durationInFrames / fps).toFixed(3));
  const base = (options?.assetBaseUrl ?? "").replace(/\/$/, "");
  const gsapUrl = options?.gsapScriptUrl || `${base}/vendor/gsap.min.js`;
  const threeUrl = options?.threeScriptUrl || `${base}/vendor/hf-three-runtime.js`;

  // Map project + collection assets to ready-to-use URLs (respecting Worker local proxy assetBase)
  const mergedAssets: Record<string, MediaAsset> = {
    ...(options?.extraAssets ?? {}),
    ...(project.assets ?? {}),
  };
  const assetMap: Record<string, string> = {};
  for (const [id, asset] of Object.entries(mergedAssets)) {
    if (!asset?.url) continue;
    assetMap[id] = /^https?:\/\//i.test(asset.url)
      ? asset.url
      : `${base}${asset.url.startsWith("/") ? "" : "/"}${asset.url}`;
  }

  // Hypit-style template variable substitution (`{{varKey}}`) BEFORE asset:// resolution
  const varMap = buildVarMap(comp);
  const applyPlainVars = (str: string) =>
    str.replace(/\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}/g, (m, key: string) =>
      Object.prototype.hasOwnProperty.call(varMap, key) ? varMap[key] : m,
    );
  const resolveAssetRefs = (str: string) =>
    str.replace(/asset:\/\/([a-zA-Z0-9_-]+)/g, (_m, id: string) => assetMap[id] || "");

  const finalHtml = resolveAssetRefs(substituteVariablesInHtml(comp.html, varMap));
  const finalCss = resolveAssetRefs(applyPlainVars(comp.css));
  const finalScript = resolveAssetRefs(applyPlainVars(comp.script));
  const needsThree = compositionUsesThree(finalHtml, finalScript);

  const themePreset = comp.themePreset || "default";
  const captionStyle = comp.captionStyle || "glass-pill";

  const THEME_SKINS: Record<
    string,
    { bg: string; surface: string; text: string; muted: string; accent: string; accent2: string; filter: string }
  > = {
    default: {
      bg: "#050914",
      surface: "rgba(15,23,42,0.78)",
      text: "#f8fafc",
      muted: "#94a3b8",
      accent: "#38bdf8",
      accent2: "#818cf8",
      filter: "none",
    },
    "blue-archive": {
      bg: "#EAF6FF",
      surface: "rgba(255,255,255,0.92)",
      text: "#2B3B5E",
      muted: "#5F7599",
      accent: "#128AFA",
      accent2: "#4FB3FF",
      filter: "none",
    },
    "midnight-indigo": {
      bg: "#06081a",
      surface: "rgba(30,27,75,0.72)",
      text: "#eef2ff",
      muted: "#a5b4fc",
      accent: "#6366f1",
      accent2: "#22d3ee",
      filter: "saturate(1.08)",
    },
    "apple-light": {
      bg: "#f8fafc",
      surface: "rgba(255,255,255,0.86)",
      text: "#0f172a",
      muted: "#475569",
      accent: "#2563eb",
      accent2: "#0ea5e9",
      filter: "none",
    },
    "warm-paper": {
      bg: "#f5efe6",
      surface: "rgba(255,250,240,0.88)",
      text: "#1c1917",
      muted: "#57534e",
      accent: "#d97706",
      accent2: "#ea580c",
      filter: "sepia(0.14) contrast(1.02)",
    },
    "cyber-neon": {
      bg: "#070312",
      surface: "rgba(24,8,44,0.82)",
      text: "#f5f3ff",
      muted: "#c4b5fd",
      accent: "#e879f9",
      accent2: "#22d3ee",
      filter: "saturate(1.22) contrast(1.06)",
    },
    "cinema-gold": {
      bg: "#0c0a09",
      surface: "rgba(28,25,23,0.82)",
      text: "#fafaf9",
      muted: "#a8a29e",
      accent: "#f59e0b",
      accent2: "#fb7185",
      filter: "contrast(1.08) sepia(0.08)",
    },
    "finance-navy": {
      bg: "#071324",
      surface: "rgba(12,30,54,0.82)",
      text: "#f0f9ff",
      muted: "#7dd3fc",
      accent: "#10b981",
      accent2: "#38bdf8",
      filter: "saturate(1.04)",
    },
  };
  const skin = THEME_SKINS[themePreset] ?? THEME_SKINS.default;
  const hasExplicitCaptionBar = /id=["']hf-caption-bar["']/.test(finalHtml);

  const renderMode = Boolean(options?.renderMode);

  const safeJson = (obj: unknown) =>
    JSON.stringify(obj).replace(/</g, "\\u003c").replace(/>/g, "\\u003e");
  const safeTitle = String(project.name || "HyperFrames")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${safeTitle} — HyperFrames</title>
  <script src="${gsapUrl}"></script>
  ${needsThree ? `<script src="${threeUrl}"></script>` : ""}
  <style>
    html, body {
      margin: 0;
      padding: 0;
      width: 100%;
      height: 100%;
      overflow: hidden;
      background: #000;
    }
    #hf-viewport {
      width: 100vw;
      height: 100vh;
      display: flex;
      align-items: center;
      justify-content: center;
      overflow: hidden;
      background: #000;
    }
    #hf-root {
      position: relative;
      width: ${width}px;
      height: ${height}px;
      overflow: hidden;
      flex-shrink: 0;
      transform-origin: center center;
      --hf-bg: ${skin.bg};
      --hf-surface: ${skin.surface};
      --hf-text: ${skin.text};
      --hf-muted: ${skin.muted};
      --hf-accent: ${skin.accent};
      --hf-accent-2: ${skin.accent2};
      background: var(--hf-bg);
      color: var(--hf-text);
      filter: ${skin.filter};
    }
    ${
      themePreset === "blue-archive"
        ? `#hf-root .stage { background: linear-gradient(135deg, #F5FBFF 0%, #EAF6FF 55%, #DFF1FF 100%) !important; color: ${skin.text} !important; }
           #hf-root .card, #hf-root .panel, #hf-root .metric-card { background: ${skin.surface} !important; color: ${skin.text} !important; border-color: #9FD8FF !important; box-shadow: 0 12px 32px rgba(18,138,250,0.08) !important; }`
        : themePreset === "apple-light" || themePreset === "warm-paper"
        ? `#hf-root .stage { background: ${skin.bg} !important; color: ${skin.text} !important; }
           #hf-root .card, #hf-root .panel, #hf-root .metric-card { background: ${skin.surface} !important; color: ${skin.text} !important; border-color: rgba(15,23,42,0.12) !important; }`
        : themePreset !== "default"
          ? `#hf-root .stage { background: radial-gradient(circle at 25% 20%, ${skin.accent}26, ${skin.bg} 72%) !important; }`
          : ""
    }
    .clip {
      will-change: opacity, transform;
    }
    .hf-scene-3d {
      position: absolute;
      inset: 0;
      overflow: hidden;
    }
    ${finalCss}
    #hf-auto-caption-wrap {
      position: absolute;
      left: 8%;
      right: 8%;
      bottom: 6%;
      z-index: 9999;
      text-align: center;
      pointer-events: none;
      font-family: "Noto Sans SC", "PingFang SC", "Microsoft YaHei", system-ui, sans-serif;
    }
  </style>
</head>
<body>
  <div id="hf-viewport">
    <div
      id="hf-root"
      data-composition-id="${comp.compositionId || "main"}"
      data-theme="${themePreset}"
      data-caption-style="${captionStyle}"
      data-width="${width}"
      data-height="${height}"
      data-fps="${fps}"
      data-duration="${durationSec}"
    >
      ${finalHtml}
      ${hasExplicitCaptionBar ? "" : `<div id="hf-auto-caption-wrap"><div id="hf-caption-bar"></div></div>`}
    </div>
  </div>

  <script>
    (function () {
      window.__timelines = {};
      window.__vars = ${safeJson(varMap)};
      window.__projectMeta = ${safeJson({ width, height, fps, durationSec, themePreset, captionStyle, theme: project.meta.theme })};
      window.__beats = ${safeJson(project.beats ?? [])};
      window.__captions = ${safeJson(project.captions ?? [])};
      window.__hfAssets = ${safeJson(assetMap)};
      window.__assets = window.__hfAssets;
      window.__hfAssetUrl = function (idOrRef) {
        if (idOrRef == null) return "";
        var raw = String(idOrRef).trim();
        if (!raw) return "";
        if (/^https?:\\/\\//i.test(raw) || raw.indexOf("/") === 0 || raw.indexOf("data:") === 0 || raw.indexOf("blob:") === 0) {
          return raw;
        }
        var key = raw.indexOf("asset://") === 0 ? raw.slice(8).trim() : raw;
        return window.__hfAssets[key] || "";
      };
      window.__hfRand = function (seed) {
        var t = (Math.floor(seed * 10007) + 0x6d2b79f5) | 0;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      };
      window.__hfBeatAt = function (timeSec) {
        var best = 0;
        for (var i = 0; i < window.__beats.length; i++) {
          var dt = timeSec - window.__beats[i];
          if (dt >= 0 && dt <= 0.35) {
            var v = Math.pow(1 - dt / 0.35, 2.2);
            if (v > best) best = v;
          }
        }
        return best;
      };

      var renderMode = ${renderMode ? "true" : "false"};
      var rootEl = document.getElementById("hf-root");
      function fitRoot() {
        if (renderMode || !rootEl) return;
        var scale = Math.min(window.innerWidth / ${width}, window.innerHeight / ${height});
        rootEl.style.transform = "scale(" + scale + ")";
      }
      fitRoot();
      window.addEventListener("resize", fitRoot);

      // Initialize bundled Three.js declarative 3D scenes before timeline script
      if (window.__hfThree && typeof window.__hfThree.init === "function") {
        try {
          window.__hfThree.init();
        } catch (err) {
          window.__hfScriptError = err && err.message ? err.message : String(err);
          console.error("[HyperFrames 3D Init Error]", err);
        }
      }

      // Run user / AI HyperFrames timeline script cleanly
      window.__hfScriptError = window.__hfScriptError || null;
      try {
        ${finalScript}
      } catch (err) {
        window.__hfScriptError = err && err.message ? err.message : String(err);
        console.error("[HyperFrames Script Error]", err);
      }

      var customSeek = typeof window.__hfSeek === "function" ? window.__hfSeek : null;

      function updateClipsVisibility(timeSec) {
        var clips = rootEl.querySelectorAll(".clip[data-start][data-duration]");
        for (var i = 0; i < clips.length; i++) {
          var el = clips[i];
          var st = parseFloat(el.getAttribute("data-start") || "0");
          var dur = parseFloat(el.getAttribute("data-duration") || "99999");
          var visible = timeSec >= st - 0.0005 && timeSec < st + dur - 0.0005;
          el.style.visibility = visible ? "visible" : "hidden";
          el.style.pointerEvents = visible ? "auto" : "none";
        }
      }

      function updateSyncedCaptions(timeSec) {
        var bar = document.getElementById("hf-caption-bar");
        if (!bar || !Array.isArray(window.__captions) || window.__captions.length === 0) return;
        var ms = timeSec * 1000;
        var activeIdx = -1;
        for (var i = 0; i < window.__captions.length; i++) {
          if (ms >= window.__captions[i].startMs && ms <= window.__captions[i].endMs + 120) {
            activeIdx = i;
            break;
          }
        }
        if (activeIdx === -1) {
          bar.innerHTML = "";
          return;
        }
        var winStart = Math.max(0, activeIdx - 3);
        var winEnd = Math.min(window.__captions.length - 1, activeIdx + 3);
        var styleMode = ${safeJson(captionStyle)};
        var accent = ${safeJson(skin.accent)};
        var html = "";
        var escText = function (s) {
          return String(s == null ? "" : s)
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;");
        };
        for (var k = winStart; k <= winEnd; k++) {
          var w = window.__captions[k];
          var txt = escText(w.text);
          var isNow = k === activeIdx;
          if (styleMode === "karaoke-bold") {
            html += '<span style="display:inline-block;margin:0 4px;padding:' + (isNow ? '4px 14px' : '4px 4px') + ';border-radius:10px;background:' + (isNow ? '#facc15' : 'transparent') + ';color:' + (isNow ? '#0f172a' : '#ffffff') + ';font-size:46px;font-weight:900;text-shadow:' + (isNow ? 'none' : '0 4px 16px rgba(0,0,0,0.9)') + ';">' + txt + '</span>';
          } else if (styleMode === "cinema-bar") {
            html += '<span style="display:inline-block;margin:0 3px;color:' + (isNow ? '#fde68a' : '#e7e5e4') + ';font-size:34px;font-weight:500;letter-spacing:0.06em;">' + txt + '</span>';
          } else if (styleMode === "minimal-clean") {
            html += '<span style="display:inline-block;margin:0 3px;color:' + (isNow ? accent : '#ffffff') + ';font-size:40px;font-weight:700;text-shadow:0 3px 14px rgba(0,0,0,0.85);">' + txt + '</span>';
          } else if (styleMode === "neon-pop") {
            html += '<span style="display:inline-block;margin:0 5px;padding:' + (isNow ? '3px 12px' : '3px 2px') + ';border-radius:10px;color:' + (isNow ? '#ffffff' : '#e9d5ff') + ';background:' + (isNow ? 'linear-gradient(135deg,#ec4899,#6366f1)' : 'transparent') + ';font-size:44px;font-weight:900;box-shadow:' + (isNow ? '0 0 24px rgba(236,72,153,0.65)' : 'none') + ';">' + txt + '</span>';
          } else {
            html += '<span style="display:inline-block;margin:0 4px;padding:' + (isNow ? '2px 10px' : '2px 2px') + ';border-radius:8px;background:' + (isNow ? 'rgba(56,189,248,0.28)' : 'transparent') + ';color:' + (isNow ? accent : '#ffffff') + ';font-size:38px;font-weight:700;">' + txt + '</span>';
          }
        }
        if (styleMode === "cinema-bar") {
          bar.innerHTML = '<div style="display:inline-block;padding:10px 34px;background:rgba(0,0,0,0.78);border-top:1px solid rgba(255,255,255,0.16);border-bottom:1px solid rgba(255,255,255,0.16);">' + html + '</div>';
        } else if (styleMode === "minimal-clean" || styleMode === "karaoke-bold") {
          bar.innerHTML = '<div style="display:inline-block;padding:6px 18px;">' + html + '</div>';
        } else {
          bar.innerHTML = '<span style="display:inline-block;padding:10px 24px;border-radius:16px;background:rgba(5,9,18,0.74);backdrop-filter:blur(8px);border:1px solid rgba(255,255,255,0.16);">' + html + '</span>';
        }
      }

      function seekVideos(timeSec) {
        var vids = rootEl.querySelectorAll("video");
        for (var i = 0; i < vids.length; i++) {
          var v = vids[i];
          v.muted = true;
          v.preload = "auto";
          var clipParent = v.closest(".clip[data-start]") || v;
          var st = parseFloat(clipParent.getAttribute("data-start") || "0");
          var target = Math.max(0, timeSec - st);
          if (Number.isFinite(v.duration) && v.duration > 0) {
            var clamped = Math.min(Math.max(0, v.duration - 0.02), target);
            if (Math.abs(v.currentTime - clamped) > 0.02) {
              try { v.currentTime = clamped; } catch (e) {}
            }
          }
        }
      }

      // Ensures embedded <video> elements AND Three.js 3D scenes + GLB models finish loading & first-frame render before capture
      window.__hfWaitMediaReady = function () {
        var pending = [];
        if (window.__hfThree && typeof window.__hfThree.waitReady === "function") {
          pending.push(
            Promise.race([
              window.__hfThree.waitReady(),
              new Promise(function (resolve) { setTimeout(resolve, 15000); }),
            ]),
          );
        }
        var vids = rootEl.querySelectorAll("video");
        for (var i = 0; i < vids.length; i++) {
          (function (v) {
            var hasSrc = Boolean(v.currentSrc || v.getAttribute("src") || v.querySelector("source[src]"));
            if (!hasSrc || v.error) return;
            var clipParent = v.closest(".clip[data-start]");
            if (clipParent && clipParent.style.visibility === "hidden") return;
            var cs = window.getComputedStyle ? window.getComputedStyle(v) : null;
            if (cs && (cs.display === "none" || cs.visibility === "hidden" || parseFloat(cs.opacity || "1") <= 0.001)) return;
            if (!v.seeking && v.readyState >= 2) return;
            pending.push(new Promise(function (resolve) {
              var done = false;
              var finish = function () {
                if (done) return;
                done = true;
                v.removeEventListener("seeked", finish);
                v.removeEventListener("loadeddata", finish);
                v.removeEventListener("error", finish);
                resolve();
              };
              v.addEventListener("seeked", finish, { once: true });
              v.addEventListener("loadeddata", finish, { once: true });
              v.addEventListener("error", finish, { once: true });
              setTimeout(finish, 1500);
            }));
          })(vids[i]);
        }
        return pending.length > 0 ? Promise.all(pending) : Promise.resolve();
      };

      window.__hfSeek = function (timeSec) {
        var t = Math.max(0, Math.min(${durationSec}, Number(timeSec) || 0));
        updateClipsVisibility(t);
        var keys = Object.keys(window.__timelines || {});
        for (var i = 0; i < keys.length; i++) {
          var tl = window.__timelines[keys[i]];
          if (tl && typeof tl.time === "function") {
            tl.pause();
            tl.time(t, false);
          }
        }
        if (window.__hfThree && typeof window.__hfThree.seekAll === "function") {
          try { window.__hfThree.seekAll(t); } catch (e) { console.error(e); }
        }
        if (customSeek) {
          try { customSeek(t); } catch (e) { console.error(e); }
        }
        seekVideos(t);
        updateSyncedCaptions(t);
        return { time: t, error: window.__hfScriptError };
      };

      // Initialize at frame 0 immediately so frame 0 is crisp and never black
      window.__hfSeek(0);

      // Listen for parent Director Review Player seek messages
      window.addEventListener("message", function (evt) {
        if (!evt.data || typeof evt.data !== "object") return;
        if (evt.data.type === "hf:seek") {
          window.__hfSeek(evt.data.timeSec);
        }
      });
      if (window.parent && window.parent !== window) {
        window.parent.postMessage({ type: "hf:ready", durationSec: ${durationSec}, fps: ${fps}, error: window.__hfScriptError }, "*");
      }
    })();
  </script>
</body>
</html>`;
}

let cachedChromiumPath: string | null = null;

export async function resolveChromiumBin(): Promise<string | undefined> {
  if (cachedChromiumPath && fs.existsSync(cachedChromiumPath)) return cachedChromiumPath;
  const candidates = [
    process.env.CHROME_EXECUTABLE_PATH,
    process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
    "/usr/bin/google-chrome",
  ].filter(Boolean) as string[];
  for (const c of candidates) {
    if (fs.existsSync(c)) {
      cachedChromiumPath = c;
      return c;
    }
  }
  return undefined;
}

/**
 * Launches Chromium with WebGL enabled: prefers hardware GPU on desktop PCs,
 * and falls back cleanly to SwiftShader software WebGL on headless/no-GPU servers.
 */
export async function launchWebGlChromium(preferSoftwareGl = false) {
  const { chromium } = await import("playwright-core");
  const executablePath = await resolveChromiumBin();
  const baseArgs = [
    "--no-sandbox",
    "--disable-setuid-sandbox",
    "--disable-dev-shm-usage",
    "--font-render-hinting=none",
    "--enable-webgl",
    "--ignore-gpu-blocklist",
  ];
  const swArgs = [
    ...baseArgs,
    "--use-gl=angle",
    "--use-angle=swiftshader",
    "--enable-unsafe-swiftshader",
  ];

  const forceSoftware =
    preferSoftwareGl ||
    process.env.STUDIO_FORCE_SOFTWARE_GL === "1" ||
    process.platform === "linux";

  if (forceSoftware) {
    const browser = await chromium.launch({
      headless: true,
      ...(executablePath ? { executablePath } : {}),
      args: swArgs,
    });
    return { browser, launchedWithSoftwareGl: true };
  }

  // Try hardware GPU first on Windows/macOS desktop
  try {
    const browser = await chromium.launch({
      headless: true,
      ...(executablePath ? { executablePath } : {}),
      args: baseArgs,
    });
    return { browser, launchedWithSoftwareGl: false };
  } catch {
    const browser = await chromium.launch({
      headless: true,
      ...(executablePath ? { executablePath } : {}),
      args: swArgs,
    });
    return { browser, launchedWithSoftwareGl: true };
  }
}

export interface AuditPixelStats {
  timeSec: number;
  meanLuma: number;
  variance: number;
  avgRgb: [number, number, number];
  nonBlack: boolean;
}

export interface HyperframesRuntimeAuditResult {
  ok: boolean;
  runtimeErrors: string[];
  checkedTimes: number[];
  screenshotUrl?: string;
  pixelStats?: AuditPixelStats;
  threeStatus?: {
    count: number;
    ready: boolean;
    errors: string[];
    webglRenderer: string;
    softwareGl: boolean;
  };
}

/**
 * Runtime Guardrail #1b: Opens the compiled HyperFrames page in WebGL-enabled headless Chromium,
 * seeks to key checkpoints (including any 3D scene midpoint), waits for 3D/GLB + video ready,
 * captures a real screenshot, and runs pixel luminance/variance analysis to detect black frames.
 */
export async function runHyperframesRuntimeAudit(
  previewUrl: string,
  project: TimelineProject,
  options?: {
    screenshotDestPath?: string;
    screenshotPublicUrl?: string;
  },
): Promise<HyperframesRuntimeAuditResult> {
  const { browser, launchedWithSoftwareGl } = await launchWebGlChromium(false);

  const runtimeErrors: string[] = [];
  const totalSec = project.meta.durationInFrames / Math.max(1, project.meta.fps);
  const baseTimes = [
    0,
    Number((totalSec * 0.35).toFixed(2)),
    Number((totalSec * 0.75).toFixed(2)),
  ];

  // If composition has a 3D scene clip, make sure we sample inside it too
  const html = project.composition?.html ?? "";
  let primarySampleSec = baseTimes[1] ?? 0;
  const scene3dMatch = html.match(
    /class=["'][^"']*\bhf-scene-3d\b[^"']*["'][^>]*data-start=["']([^"']+)["'][^>]*data-duration=["']([^"']+)["']/i,
  );
  if (scene3dMatch) {
    const st = Math.max(0, Number(scene3dMatch[1]) || 0);
    const dur = Math.max(0.2, Number(scene3dMatch[2]) || totalSec);
    primarySampleSec = Number(Math.min(totalSec, st + dur * 0.4).toFixed(2));
    if (!baseTimes.includes(primarySampleSec)) {
      baseTimes.push(primarySampleSec);
    }
  }
  const checkedTimes = Array.from(new Set(baseTimes)).sort((a, b) => a - b);

  let pixelStats: AuditPixelStats | undefined;
  let threeStatus: HyperframesRuntimeAuditResult["threeStatus"] | undefined;
  let screenshotUrl: string | undefined;

  try {
    const rawW = Math.max(320, Math.round(project.meta.width || 1920));
    const rawH = Math.max(320, Math.round(project.meta.height || 1080));
    const maxDim = Math.max(rawW, rawH);
    const scaleFactor = maxDim > 1280 ? Math.max(0.25, Number((1280 / maxDim).toFixed(4))) : 1;
    const page = await browser.newPage({
      viewport: { width: rawW, height: rawH },
      deviceScaleFactor: scaleFactor,
    });
    page.on("pageerror", (e) => runtimeErrors.push(e.message));
    await page.goto(previewUrl, { waitUntil: "networkidle", timeout: 25_000 }).catch(() => undefined);
    await page.evaluate(() => document.fonts?.ready).catch(() => undefined);

    for (const t of checkedTimes) {
      const res = (await page.evaluate(async (sec: number) => {
        const w = window as unknown as {
          __hfSeek?: (s: number) => { error?: string | null };
          __hfWaitMediaReady?: () => Promise<void>;
          __hfScriptError?: string | null;
          __hfThreeStatus?: {
            count: number;
            ready: boolean;
            errors: string[];
            webglRenderer: string;
            softwareGl: boolean;
          };
        };
        if (!w.__hfSeek) return { error: "页面未挂载 window.__hfSeek 寻帧引擎" };
        const out = w.__hfSeek(sec);
        if (w.__hfWaitMediaReady) {
          await w.__hfWaitMediaReady();
        }
        await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
        return {
          error: out?.error || w.__hfScriptError || null,
          threeStatus: w.__hfThreeStatus ?? null,
        };
      }, t)) as {
        error?: string | null;
        threeStatus?: HyperframesRuntimeAuditResult["threeStatus"] | null;
      };
      if (res?.error) runtimeErrors.push(`@${t}s: ${res.error}`);
      if (res?.threeStatus) {
        threeStatus = {
          ...res.threeStatus,
          softwareGl: res.threeStatus.softwareGl || launchedWithSoftwareGl,
        };
        for (const e of res.threeStatus.errors ?? []) {
          runtimeErrors.push(`3D 场景报错: ${e}`);
        }
      }
    }

    // Capture real rendered frame at primarySampleSec and compute pixel variance / non-black stats
    await page.evaluate(async (sec: number) => {
      const w = window as unknown as {
        __hfSeek?: (s: number) => void;
        __hfWaitMediaReady?: () => Promise<void>;
      };
      w.__hfSeek?.(sec);
      if (w.__hfWaitMediaReady) await w.__hfWaitMediaReady();
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    }, primarySampleSec);

    const pngBuf = await page.screenshot({ type: "png" });
    if (options?.screenshotDestPath) {
      fs.mkdirSync(path.dirname(options.screenshotDestPath), { recursive: true });
      fs.writeFileSync(options.screenshotDestPath, pngBuf);
      screenshotUrl = options.screenshotPublicUrl;
    }

    // Compute exact composited pixel mean luminance, variance & avg RGB via offscreen canvas
    const b64 = pngBuf.toString("base64");
    const stats = (await page.evaluate(async (dataUrl: string) => {
      const img = new Image();
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = () => reject(new Error("audit image decode failed"));
        img.src = dataUrl;
      });
      const cw = 160;
      const ch = Math.max(40, Math.round((img.height / Math.max(1, img.width)) * cw));
      const canvas = document.createElement("canvas");
      canvas.width = cw;
      canvas.height = ch;
      const ctx = canvas.getContext("2d")!;
      ctx.drawImage(img, 0, 0, cw, ch);
      const data = ctx.getImageData(0, 0, cw, ch).data;
      const n = cw * ch;
      let sumLuma = 0;
      let sumR = 0;
      let sumG = 0;
      let sumB = 0;
      const lumas = new Float32Array(n);
      for (let i = 0; i < n; i++) {
        const r = data[i * 4];
        const g = data[i * 4 + 1];
        const b = data[i * 4 + 2];
        sumR += r;
        sumG += g;
        sumB += b;
        const l = 0.2126 * r + 0.7152 * g + 0.0722 * b;
        lumas[i] = l;
        sumLuma += l;
      }
      const meanLuma = sumLuma / n;
      let varAcc = 0;
      for (let i = 0; i < n; i++) {
        const d = lumas[i] - meanLuma;
        varAcc += d * d;
      }
      const variance = varAcc / n;
      return {
        meanLuma: Number(meanLuma.toFixed(2)),
        variance: Number(variance.toFixed(2)),
        avgRgb: [
          Number((sumR / n).toFixed(1)),
          Number((sumG / n).toFixed(1)),
          Number((sumB / n).toFixed(1)),
        ] as [number, number, number],
      };
    }, `data:image/png;base64,${b64}`)) as {
      meanLuma: number;
      variance: number;
      avgRgb: [number, number, number];
    };

    const nonBlack = !(stats.variance < 1.5 && stats.meanLuma < 6);
    pixelStats = {
      timeSec: primarySampleSec,
      ...stats,
      nonBlack,
    };

    if (!nonBlack) {
      runtimeErrors.push(
        `第 ${primarySampleSec}s 帧检测到黑屏/纯黑空白（均值亮度 ${stats.meanLuma}，像素方差 ${stats.variance}）。请检查 3D 场景光照、相机朝向或模型尺寸。`,
      );
    }
  } finally {
    await browser.close();
  }

  return {
    ok: runtimeErrors.length === 0,
    runtimeErrors: Array.from(new Set(runtimeErrors)),
    checkedTimes,
    screenshotUrl,
    pixelStats,
    threeStatus,
  };
}

/**
 * Deterministic HyperFrames (2D + Three.js 3D) + Independent FFmpeg 1080p / 2K / 4K Render Engine.
 * Works identically on Linux Docker server (SwiftShader WebGL fallback) and Windows local GPU render-worker!
 */
export async function renderHyperframesJob(params: {
  project: TimelineProject;
  previewUrl: string;
  kind: "mp4" | "still" | "contact-sheet";
  outputPath: string;
  tempDir: string;
  frame?: number;
  count?: number;
  frames?: number[];
  timestampsSec?: number[];
  codec?: "h264" | "h265" | "vp9-alpha";
  crf?: number;
  tenBit?: boolean;
  rateControl?: "crf" | "vbr";
  bitrateMbps?: number;
  maxrateMbps?: number;
  resolveAssetLocalPath: (assetId: string) => string | null;
  onProgress?: (pct: number) => void;
  onWebglDetected?: (info: { webglMode: "hardware-gpu" | "software-gl"; webglRenderer: string }) => void;
}): Promise<{ outputPath: string; webglMode: "hardware-gpu" | "software-gl"; webglRenderer: string }> {
  const { project, previewUrl, kind, outputPath, tempDir } = params;
  const width = project.meta.width || 1920;
  const height = project.meta.height || 1080;
  const fps = project.meta.fps || 30;
  const totalFrames = Math.max(1, project.meta.durationInFrames);

  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.mkdirSync(tempDir, { recursive: true });

  const { browser, launchedWithSoftwareGl } = await launchWebGlChromium(false);
  let webglMode: "hardware-gpu" | "software-gl" = launchedWithSoftwareGl
    ? "software-gl"
    : "hardware-gpu";
  let webglRenderer = "";

  try {
    const context = await browser.newContext({
      viewport: { width, height },
      deviceScaleFactor: 1,
    });
    const page = await context.newPage();
    await page.goto(previewUrl, { waitUntil: "networkidle", timeout: 30_000 }).catch(() => undefined);
    await page.evaluate(() => document.fonts?.ready).catch(() => undefined);

    const seekToFrame = async (f: number) => {
      const sec = f / fps;
      await page.evaluate(async (t: number) => {
        const w = window as unknown as {
          __hfSeek?: (s: number) => void;
          __hfWaitMediaReady?: () => Promise<void>;
        };
        w.__hfSeek?.(t);
        if (w.__hfWaitMediaReady) {
          await w.__hfWaitMediaReady();
        }
      }, sec);
      await page.evaluate(
        () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())),
      );
    };

    // Wait for initial 3D / media ready & read WebGL renderer status
    await seekToFrame(0);
    const glStatus = (await page.evaluate(() => {
      const w = window as unknown as {
        __hfThreeStatus?: { webglRenderer?: string; softwareGl?: boolean };
      };
      return w.__hfThreeStatus ?? null;
    })) as { webglRenderer?: string; softwareGl?: boolean } | null;

    if (glStatus) {
      webglRenderer = glStatus.webglRenderer || "";
      if (glStatus.softwareGl || launchedWithSoftwareGl) {
        webglMode = "software-gl";
      } else {
        webglMode = "hardware-gpu";
      }
      params.onWebglDetected?.({ webglMode, webglRenderer });
    }

    if (kind === "still") {
      const f = Math.max(0, Math.min(totalFrames - 1, Math.round(params.frame ?? 0)));
      await seekToFrame(f);
      await page.screenshot({ path: outputPath, type: "png" });
      params.onProgress?.(100);
      return { outputPath, webglMode, webglRenderer };
    }

    if (kind === "contact-sheet") {
      const count = Math.max(1, Math.min(16, Math.round(params.count ?? 8)));
      const maxF = Math.max(0, totalFrames - 1);
      const rawFrames = Array.isArray(params.frames)
        ? params.frames.map((x) => Number(x)).filter((n) => Number.isFinite(n))
        : [];
      const rawTimestamps = Array.isArray(params.timestampsSec)
        ? params.timestampsSec.map((x) => Number(x)).filter((n) => Number.isFinite(n))
        : [];
      const framesList =
        rawFrames.length > 0
          ? rawFrames.slice(0, 16).map((x) => Math.max(0, Math.min(maxF, Math.round(x))))
          : rawTimestamps.length > 0
            ? rawTimestamps.slice(0, 16).map((sec) => Math.max(0, Math.min(maxF, Math.round(sec * fps))))
            : Array.from({ length: count }, (_, idx) =>
                count === 1 ? 0 : Math.round((idx / (count - 1)) * maxF),
              );

      const tileFiles: string[] = [];
      for (let i = 0; i < framesList.length; i++) {
        await seekToFrame(framesList[i]);
        const tilePath = path.join(tempDir, `tile_${String(i).padStart(2, "0")}.png`);
        await page.screenshot({ path: tilePath, type: "png" });
        tileFiles.push(tilePath);
        params.onProgress?.(Math.round(15 + ((i + 1) / framesList.length) * 70));
      }

      const ffmpeg = await resolveFfmpegBin();
      const cols = Math.min(4, Math.max(1, tileFiles.length));
      const rows = Math.ceil(tileFiles.length / cols);
      const inputs = tileFiles.flatMap((fp) => ["-i", fp]);
      const filter =
        tileFiles.length === 1
          ? `[0:v]scale=480:-1[out]`
          : `${tileFiles.map((_, idx) => `[${idx}:v]scale=480:-1[v${idx}]`).join(";")};${tileFiles
              .map((_, idx) => `[v${idx}]`)
              .join("")}concat=n=${tileFiles.length}:v=1:a=0,tile=${cols}x${rows}[out]`;

      await execFileAsync(
        ffmpeg,
        ["-y", ...inputs, "-filter_complex", filter, "-map", "[out]", "-frames:v", "1", outputPath],
        { timeout: 45_000 },
      );
      params.onProgress?.(100);
      return { outputPath, webglMode, webglRenderer };
    }

    const ffmpeg = await resolveFfmpegBin();
    const videoCodec = params.codec ?? "h264";
    const isAlpha = videoCodec === "vp9-alpha";
    const isTenBit = videoCodec === "h265" && Boolean(params.tenBit);
    const crf = params.crf ?? (videoCodec === "h265" ? 20 : isAlpha ? 24 : 18);
    const rateControl = params.rateControl;
    const rawBitrateMbps =
      typeof params.bitrateMbps === "number" && Number.isFinite(params.bitrateMbps) && params.bitrateMbps > 0
        ? params.bitrateMbps
        : rateControl === "vbr"
          ? 25
          : undefined;
    const rawMaxrateMbps =
      typeof params.maxrateMbps === "number" && Number.isFinite(params.maxrateMbps) && params.maxrateMbps > 0
        ? params.maxrateMbps
        : undefined;
    const useVbr = rateControl === "vbr" || (rateControl !== "crf" && rawBitrateMbps !== undefined);
    const rateControlArgs: string[] = (() => {
      const gop = Math.max(24, Math.min(300, Math.round(fps * 2)));
      if (useVbr && rawBitrateMbps !== undefined) {
        const targetKbps = Math.round(Math.max(2, Math.min(120, rawBitrateMbps)) * 1000);
        const maxKbps =
          rawMaxrateMbps !== undefined
            ? Math.max(targetKbps, Math.round(Math.max(2, Math.min(180, rawMaxrateMbps)) * 1000))
            : Math.round(targetKbps * 1.25);
        return ["-b:v", `${targetKbps}k`, "-maxrate", `${maxKbps}k`, "-bufsize", `${maxKbps * 2}k`, "-g", String(gop)];
      }
      if (rawMaxrateMbps !== undefined) {
        const maxKbps = Math.round(Math.max(2, Math.min(180, rawMaxrateMbps)) * 1000);
        return ["-crf", String(crf), "-maxrate", `${maxKbps}k`, "-bufsize", `${maxKbps * 2}k`, "-g", String(gop)];
      }
      return ["-crf", String(crf)];
    })();

    const mixedWav = path.join(tempDir, "mixed_audio.wav");
    const audioRes = await mixProjectAudioWithFfmpeg({
      project,
      outputWavPath: mixedWav,
      resolveAssetLocalPath: params.resolveAssetLocalPath,
    });
    params.onProgress?.(10);

    const ffArgs: string[] = [
      "-y",
      "-f",
      "image2pipe",
      "-vcodec",
      isAlpha ? "png" : "mjpeg",
      "-framerate",
      String(fps),
      "-i",
      "pipe:0",
    ];
    if (audioRes.hasAudio && audioRes.outputWavPath) {
      ffArgs.push("-i", audioRes.outputWavPath);
    }

    if (isAlpha) {
      ffArgs.push(
        "-vf",
        "scale=trunc(iw/2)*2:trunc(ih/2)*2",
        "-c:v",
        "libvpx-vp9",
        "-pix_fmt",
        "yuva420p",
        "-crf",
        String(crf),
        "-b:v",
        "0",
      );
    } else if (videoCodec === "h265") {
      const pixFmt = isTenBit ? "yuv420p10le" : "yuv420p";
      ffArgs.push(
        "-vf",
        `scale=trunc(iw/2)*2:trunc(ih/2)*2,scale=out_color_matrix=bt709:out_range=tv,format=${pixFmt}`,
        "-c:v",
        "libx265",
        "-pix_fmt",
        pixFmt,
        ...(isTenBit ? ["-profile:v", "main10"] : []),
        "-color_range",
        "tv",
        "-colorspace",
        "bt709",
        "-color_primaries",
        "bt709",
        "-color_trc",
        "bt709",
        ...rateControlArgs,
        "-tag:v",
        "hvc1",
        "-preset",
        "medium",
        "-movflags",
        "+faststart",
      );
    } else {
      ffArgs.push(
        "-vf",
        "scale=trunc(iw/2)*2:trunc(ih/2)*2,scale=out_color_matrix=bt709:out_range=tv,format=yuv420p",
        "-c:v",
        "libx264",
        "-pix_fmt",
        "yuv420p",
        "-color_range",
        "tv",
        "-colorspace",
        "bt709",
        "-color_primaries",
        "bt709",
        "-color_trc",
        "bt709",
        ...rateControlArgs,
        "-preset",
        "medium",
        "-movflags",
        "+faststart",
      );
    }

    if (audioRes.hasAudio) {
      ffArgs.push("-c:a", isAlpha ? "libopus" : "aac", "-b:a", "192k", "-shortest");
    } else {
      ffArgs.push("-an");
    }
    ffArgs.push(outputPath);

    const ffProc = spawn(ffmpeg, ffArgs, { stdio: ["pipe", "ignore", "pipe"] });
    let ffErr = "";
    ffProc.stderr.on("data", (d) => (ffErr += d.toString()));

    const ffExit = new Promise<void>((resolve, reject) => {
      ffProc.on("close", (code) =>
        code === 0
          ? resolve()
          : reject(new Error(`FFmpeg 编码失败 (code ${code}): ${ffErr.slice(-400)}`)),
      );
      ffProc.on("error", reject);
    });

    let lastPct = 10;
    try {
      for (let f = 0; f < totalFrames; f++) {
        await seekToFrame(f);
        const buf = await page.screenshot({
          type: isAlpha ? "png" : "jpeg",
          ...(isAlpha ? { omitBackground: true } : { quality: 94 }),
        });
        if (!ffProc.stdin.write(buf)) {
          await new Promise<void>((resolve) => ffProc.stdin.once("drain", resolve));
        }
        const pct = Math.min(96, Math.round(12 + ((f + 1) / totalFrames) * 84));
        if (pct >= lastPct + 3) {
          lastPct = pct;
          params.onProgress?.(pct);
        }
      }

      ffProc.stdin.end();
      await ffExit;
    } catch (err) {
      try {
        ffProc.kill("SIGKILL");
      } catch {}
      throw err;
    }
    params.onProgress?.(100);
    return { outputPath, webglMode, webglRenderer };
  } finally {
    await browser.close();
  }
}
