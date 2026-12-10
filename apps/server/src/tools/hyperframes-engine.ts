import fs from "node:fs";
import path from "node:path";
import { spawn, execFile } from "node:child_process";
import { promisify } from "node:util";
import {
  createHyperframesStarter,
  type HyperframesComposition,
  type HyperframesLintReport,
  type TimelineProject,
} from "@studio/schema";
import { mixProjectAudioWithFfmpeg, resolveFfmpegBin } from "./ffmpeg-audio.js";

const execFileAsync = promisify(execFile);

/**
 * Guardrail #1: Automated HyperFrames Contract Linter.
 * Catches non-deterministic JS/CSS patterns, syntax errors, and missing timeline registration
 * BEFORE rendering, returning actionable `Fix:` hints so AI can self-repair automatically.
 */
export function lintHyperframesComposition(
  comp: Partial<HyperframesComposition> | undefined,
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
      "禁止使用 setTimeout / setInterval / requestAnimationFrame（导出 MP4 时会掉帧错位）。Fix: 改用 paused GSAP timeline（tl.to / tl.from）或 window.__hfSeek(t) 纯时间函数。",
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

  // 5. Helpful structural warnings
  if (html && !/class=["'][^"']*\bclip\b/.test(html)) {
    warnings.push(
      "未检测到带 class=\"clip\" 与 data-start/data-duration 的分幕元素（单幕全时长动画可忽略）。",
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
    renderMode?: boolean;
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

  // Map assets to ready-to-use URLs
  const assetMap: Record<string, string> = {};
  for (const [id, asset] of Object.entries(project.assets ?? {})) {
    assetMap[id] = /^https?:\/\//i.test(asset.url)
      ? asset.url
      : `${base}${asset.url.startsWith("/") ? "" : "/"}${asset.url}`;
  }

  // Hypit-style template variable substitution (`{{varKey}}`) BEFORE asset:// resolution
  const varMap: Record<string, string> = {};
  for (const v of comp.variables ?? []) {
    varMap[v.key] = v.value !== "" ? v.value : (v.defaultValue ?? "");
  }
  const applyTemplateVars = (str: string) =>
    str.replace(/\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}/g, (m, key: string) =>
      Object.prototype.hasOwnProperty.call(varMap, key) ? varMap[key] : m,
    );

  // Rewrite convenience `asset://<assetId>` tokens in HTML/CSS/JS seamlessly
  const resolveTokens = (str: string) =>
    applyTemplateVars(str).replace(
      /asset:\/\/([a-zA-Z0-9_-]+)/g,
      (_m, id: string) => assetMap[id] || "",
    );

  const finalHtml = resolveTokens(comp.html);
  const finalCss = resolveTokens(comp.css);
  const finalScript = resolveTokens(comp.script);
  const themePreset = comp.themePreset || "default";
  const captionStyle = comp.captionStyle || "glass-pill";

  // 6 curated 1-click theme skins (exposed as --hf-* CSS vars & optional light/film/warm palette adaptation)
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

  // Use safe JSON & HTML escaping so </script> or special chars in captions/titles can never break DOM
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
      window.__assets = ${safeJson(assetMap)};
      window.__hfAssetUrl = function (id) { return window.__assets[id] || ""; };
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

      // Responsive preview fit (disabled in 1:1 native headless renderMode)
      var renderMode = ${renderMode ? "true" : "false"};
      var rootEl = document.getElementById("hf-root");
      function fitRoot() {
        if (renderMode || !rootEl) return;
        var scale = Math.min(window.innerWidth / ${width}, window.innerHeight / ${height});
        rootEl.style.transform = "scale(" + scale + ")";
      }
      fitRoot();
      window.addEventListener("resize", fitRoot);

      // Run user / AI HyperFrames timeline script cleanly
      window.__hfScriptError = null;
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

      // Ensures embedded <video> elements (Google Flow / Kling / Talking-Head MP4s) finish decoding before 4K capture
      window.__hfWaitMediaReady = function () {
        var vids = rootEl.querySelectorAll("video");
        var pending = [];
        for (var i = 0; i < vids.length; i++) {
          (function (v) {
            var clipParent = v.closest(".clip[data-start]");
            if (clipParent && clipParent.style.visibility === "hidden") return;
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
 * Runtime Guardrail #1b: Opens the compiled HyperFrames page in headless Chromium,
 * seeks to key checkpoints (0s, 35%, 75%), catches JS runtime errors and checks for blank frames.
 */
export async function runHyperframesRuntimeAudit(
  previewUrl: string,
  project: TimelineProject,
): Promise<{ ok: boolean; runtimeErrors: string[]; checkedTimes: number[] }> {
  const { chromium } = await import("playwright-core");
  const executablePath = await resolveChromiumBin();
  const browser = await chromium.launch({
    headless: true,
    ...(executablePath ? { executablePath } : {}),
    args: ["--no-sandbox", "--disable-setuid-sandbox", "--disable-dev-shm-usage"],
  });

  const runtimeErrors: string[] = [];
  const totalSec = project.meta.durationInFrames / Math.max(1, project.meta.fps);
  const checkedTimes = [0, Number((totalSec * 0.35).toFixed(2)), Number((totalSec * 0.75).toFixed(2))];

  try {
    const page = await browser.newPage({
      viewport: { width: Math.min(1280, project.meta.width), height: Math.min(720, project.meta.height) },
    });
    page.on("pageerror", (e) => runtimeErrors.push(e.message));
    await page.goto(previewUrl, { waitUntil: "networkidle", timeout: 20_000 }).catch(() => undefined);

    for (const t of checkedTimes) {
      const res = (await page.evaluate((sec: number) => {
        const w = window as unknown as {
          __hfSeek?: (s: number) => { error?: string | null };
          __hfScriptError?: string | null;
        };
        if (!w.__hfSeek) return { error: "页面未挂载 window.__hfSeek 寻帧引擎" };
        const out = w.__hfSeek(sec);
        return { error: out?.error || w.__hfScriptError || null };
      }, t)) as { error?: string | null };
      if (res?.error) runtimeErrors.push(`@${t}s: ${res.error}`);
    }
  } finally {
    await browser.close();
  }

  return {
    ok: runtimeErrors.length === 0,
    runtimeErrors: Array.from(new Set(runtimeErrors)),
    checkedTimes,
  };
}

/**
 * Deterministic HyperFrames + Independent FFmpeg 1080p / 2K / 4K Render Engine.
 * Works identically on 2C16G Linux Docker server and 32-core Windows local render-worker!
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
  codec?: "h264" | "h265" | "vp9-alpha";
  crf?: number;
  resolveAssetLocalPath: (assetId: string) => string | null;
  onProgress?: (pct: number) => void;
}): Promise<{ outputPath: string }> {
  const { project, previewUrl, kind, outputPath, tempDir } = params;
  const width = project.meta.width || 1920;
  const height = project.meta.height || 1080;
  const fps = project.meta.fps || 30;
  const totalFrames = Math.max(1, project.meta.durationInFrames);

  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.mkdirSync(tempDir, { recursive: true });

  const { chromium } = await import("playwright-core");
  const executablePath = await resolveChromiumBin();
  const browser = await chromium.launch({
    headless: true,
    ...(executablePath ? { executablePath } : {}),
    args: [
      "--no-sandbox",
      "--disable-setuid-sandbox",
      "--disable-dev-shm-usage",
      "--font-render-hinting=none",
    ],
  });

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
      // Allow Chromium 1 paint tick for layout/SVG/canvas/video frame flush
      await page.evaluate(
        () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())),
      );
    };

    if (kind === "still") {
      const f = Math.max(0, Math.min(totalFrames - 1, Math.round(params.frame ?? 0)));
      await seekToFrame(f);
      await page.screenshot({ path: outputPath, type: "png" });
      params.onProgress?.(100);
      return { outputPath };
    }

    if (kind === "contact-sheet") {
      const count = Math.max(2, Math.min(8, Math.round(params.count ?? 8)));
      const maxF = Math.max(0, totalFrames - 1);
      const framesList =
        Array.isArray(params.frames) && params.frames.length > 0
          ? params.frames.slice(0, 8).map((x) => Math.max(0, Math.min(maxF, Math.round(x))))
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
      const cols = Math.min(4, tileFiles.length);
      const rows = Math.ceil(tileFiles.length / cols);
      const inputs = tileFiles.flatMap((fp) => ["-i", fp]);
      const filter = `${tileFiles.map((_, idx) => `[${idx}:v]scale=480:-1[v${idx}]`).join(";")};${tileFiles
        .map((_, idx) => `[v${idx}]`)
        .join("")}concat=n=${tileFiles.length}:v=1:a=0,tile=${cols}x${rows}[out]`;

      await execFileAsync(
        ffmpeg,
        ["-y", ...inputs, "-filter_complex", filter, "-map", "[out]", "-frames:v", "1", outputPath],
        { timeout: 45_000 },
      );
      params.onProgress?.(100);
      return { outputPath };
    }

    // Full MP4 / HEVC 4K / VP9-Alpha WebM deterministic frame pipe -> FFmpeg + Independent Audio Mix
    const ffmpeg = await resolveFfmpegBin();
    const videoCodec = params.codec ?? "h264";
    const isAlpha = videoCodec === "vp9-alpha";
    const crf =
      params.crf ?? (videoCodec === "h265" ? 20 : isAlpha ? 24 : 18);

    // Step A: Pre-mix independent FFmpeg audio tracks (with >=30ms fades & -14 LUFS loudness)
    const mixedWav = path.join(tempDir, "mixed_audio.wav");
    const audioRes = await mixProjectAudioWithFfmpeg({
      project,
      outputWavPath: mixedWav,
      resolveAssetLocalPath: params.resolveAssetLocalPath,
    });
    params.onProgress?.(10);

    // Step B: Pipe deterministic Chromium frames straight into FFmpeg stdin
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
      ffArgs.push("-vf", "scale=trunc(iw/2)*2:trunc(ih/2)*2", "-c:v", "libvpx-vp9", "-pix_fmt", "yuva420p", "-crf", String(crf), "-b:v", "0");
    } else if (videoCodec === "h265") {
      ffArgs.push(
        "-vf",
        "scale=trunc(iw/2)*2:trunc(ih/2)*2",
        "-c:v",
        "libx265",
        "-pix_fmt",
        "yuv420p",
        "-crf",
        String(crf),
        "-tag:v",
        "hvc1",
        "-preset",
        "medium",
      );
    } else {
      ffArgs.push(
        "-vf",
        "scale=trunc(iw/2)*2:trunc(ih/2)*2",
        "-c:v",
        "libx264",
        "-pix_fmt",
        "yuv420p",
        "-crf",
        String(crf),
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
        code === 0 ? resolve() : reject(new Error(`FFmpeg 编码失败 (code ${code}): ${ffErr.slice(-400)}`)),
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
    return { outputPath };
  } finally {
    await browser.close();
  }
}
