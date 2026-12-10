import type { StudioStore } from "../db.js";
import type {
  TemplateCategory,
  VideoTemplateRecord,
} from "../templates-seed.js";

const REGISTRY_RAW_BASE =
  "https://raw.githubusercontent.com/heygen-com/hyperframes/main/registry";

interface RawRegistryIndex {
  items?: Array<{
    name: string;
    type?: string;
    title?: string;
    description?: string;
    tags?: string[];
    dimensions?: { width?: number; height?: number };
    duration?: number;
  }>;
}

interface RawRegistryItemManifest {
  name: string;
  type?: string;
  title?: string;
  description?: string;
  tags?: string[];
  dimensions?: { width?: number; height?: number };
  duration?: number;
  files?: Array<{ path: string; target?: string; type?: string }>;
}

/**
 * Curated offline fallback catalog of flagship official HyperFrames registry blocks
 * (used immediately on first boot or if server has no outbound GitHub access).
 */
export const OFFICIAL_REGISTRY_FALLBACK_ITEMS: Array<{
  name: string;
  title: string;
  category: TemplateCategory;
  registryType: "block" | "component";
  width: number;
  height: number;
  durationSec: number;
  tags: string[];
  description: string;
}> = [
  { name: "app-showcase", title: "三台悬浮手机 App 产品展示", category: "promo", registryType: "block", width: 1920, height: 1080, durationSec: 8, tags: ["showcase", "mobile", "app"], description: "官方 Showcase：三台悬浮智能手机屏幕动态展示产品界面。" },
  { name: "apple-money-count", title: "金额数字飙升 + 钱币爆发", category: "data-viz", registryType: "block", width: 1920, height: 1080, durationSec: 6, tags: ["showcase", "counter", "finance"], description: "官方 Showcase：$0 到 $10,000 丝滑递增配视觉闪光爆发。" },
  { name: "logo-outro", title: "逐块拼接品牌 Logo 片尾", category: "promo", registryType: "block", width: 1920, height: 1080, durationSec: 5, tags: ["branding", "outro", "logo"], description: "官方品牌片尾：Logo 逐块组装、柔光绽放与网址胶囊定格。" },
  { name: "ui-3d-reveal", title: "3D 透视 UI 界面入场", category: "promo", registryType: "block", width: 1920, height: 1080, durationSec: 6, tags: ["3d", "ui", "product"], description: "官方 3D 透视产品界面翻转揭示动效。" },
  { name: "data-chart", title: "纽约时报风动态柱状+折线图", category: "data-viz", registryType: "block", width: 1920, height: 1080, durationSec: 8, tags: ["data", "chart", "nyt"], description: "官方数据可视化：错峰柱状图与折线趋势图，报纸杂志排版。" },
  { name: "world-map", title: "全球数据地图 + 旋转地球", category: "data-viz", registryType: "block", width: 1920, height: 1080, durationSec: 8, tags: ["map", "d3", "globe"], description: "官方 D3 全球数据分布地图配旋转地球插画。" },
  { name: "flowchart", title: "交互式决策流程图（横屏）", category: "data-viz", registryType: "block", width: 1920, height: 1080, durationSec: 8, tags: ["flowchart", "svg", "explainer"], description: "官方 SVG 连线决策流程图，带光标打字与节点高亮。" },
  { name: "flowchart-vertical", title: "交互式决策流程图（竖屏）", category: "short-viral", registryType: "block", width: 1080, height: 1920, durationSec: 8, tags: ["flowchart", "vertical", "shorts"], description: "官方 9:16 竖屏决策流程图，适配抖音/Reels/Shorts 科普。" },
  { name: "code-typing", title: "逐字符实时敲代码演示", category: "code", registryType: "block", width: 1920, height: 1080, durationSec: 6, tags: ["code", "typing", "dev"], description: "官方代码动效：跟随光标的逐 Token 敲代码演示。" },
  { name: "code-diff", title: "代码红绿 Diff 对比动效", category: "code", registryType: "block", width: 1920, height: 1080, durationSec: 6, tags: ["code", "diff", "dev"], description: "官方代码 Diff：删行红收起、增行绿展开的丝滑对比。" },
  { name: "code-morph", title: "代码重构丝滑变形 (Magic Move)", category: "code", registryType: "block", width: 1920, height: 1080, durationSec: 6, tags: ["code", "morph", "refactor"], description: "官方 Shiki Magic Move 风格代码形态丝滑过渡。" },
  { name: "code-highlight", title: "代码聚焦高亮扫光", category: "code", registryType: "block", width: 1920, height: 1080, durationSec: 6, tags: ["code", "highlight", "spotlight"], description: "官方代码讲解：目标行聚光灯高亮，其余代码柔和暗化。" },
  { name: "instagram-follow", title: "Instagram 关注弹窗卡", category: "social", registryType: "block", width: 1920, height: 1080, durationSec: 4, tags: ["social", "overlay", "follow"], description: "官方社交组件：高还原关注卡片与按钮点击动效。" },
  { name: "tiktok-follow", title: "TikTok / 抖音风关注卡", category: "social", registryType: "block", width: 1920, height: 1080, durationSec: 4, tags: ["social", "tiktok", "follow"], description: "官方短视频关注卡片动效。" },
  { name: "yt-lower-third", title: "YouTube 订阅人名条", category: "social", registryType: "block", width: 1920, height: 1080, durationSec: 5, tags: ["social", "youtube", "lower-third"], description: "官方带头像和订阅按钮的左下角人物名牌。" },
  { name: "x-post", title: "X / 推特热帖引用卡", category: "social", registryType: "block", width: 1920, height: 1080, durationSec: 5, tags: ["social", "x", "quote"], description: "官方社交媒体帖子引用卡片，带互动数据展示。" },
  { name: "macos-notification", title: "macOS 系统通知横幅", category: "social", registryType: "block", width: 1920, height: 1080, durationSec: 4, tags: ["macos", "ui", "notification"], description: "官方 macOS 毛玻璃通知弹窗动效。" },
  { name: "cinematic-zoom", title: "电影感径向缩放模糊转场", category: "transition", registryType: "block", width: 1920, height: 1080, durationSec: 4, tags: ["transition", "zoom", "shader"], description: "官方 Shader 转场：高燃电影感缩放模糊切换。" },
  { name: "whip-pan", title: "极速甩镜转场 (Whip Pan)", category: "transition", registryType: "block", width: 1920, height: 1080, durationSec: 4, tags: ["transition", "camera", "fast"], description: "官方甩镜高速切场动效。" },
  { name: "transitions-3d", title: "3D 透视翻转转场合集", category: "transition", registryType: "block", width: 1920, height: 1080, durationSec: 8, tags: ["transition", "3d", "gallery"], description: "官方 3D 翻页与旋转场景转场参考画廊。" },
  { name: "nyc-paris-flight", title: "跨国航线地图飞行轨迹", category: "data-viz", registryType: "block", width: 1920, height: 1080, durationSec: 7, tags: ["map", "flight", "travel"], description: "官方地图动画：飞机航线绘制、定位圈脉冲与落地弹卡。" },
  { name: "blue-sweater-intro-video", title: "温暖博主开场 + 关注卡", category: "talking-head", registryType: "block", width: 1920, height: 1080, durationSec: 7, tags: ["intro", "creator", "talking-head"], description: "官方创作者开场片头，丝滑过渡到个人主页名片。" },
  { name: "liquid-glass-widgets", title: "Liquid Glass 液态玻璃组件墙", category: "promo", registryType: "block", width: 1920, height: 1080, durationSec: 6, tags: ["glass", "apple", "widgets"], description: "官方极光背景上的磨砂数据卡片与液态玻璃胶囊。" },
  { name: "shimmer-sweep", title: "高光扫光质感组件", category: "promo", registryType: "component", width: 1920, height: 1080, durationSec: 4, tags: ["component", "shimmer", "overlay"], description: "官方渐变流光扫过特效组件。" },
];

function inferCategory(name: string, tags: string[] = []): TemplateCategory {
  const hay = `${name} ${tags.join(" ")}`.toLowerCase();
  if (/transition|wipe|dissolve|pan|glitch|burn|lens|iris|vortex|leak/.test(hay)) return "transition";
  if (/code|terminal|diff|typing|morph|snippet/.test(hay)) return "code";
  if (/map|chart|data|graph|flowchart|counter|money|finance/.test(hay)) return "data-viz";
  if (/instagram|tiktok|yt-|youtube|x-post|reddit|spotify|notification|social|follow|lower-third/.test(hay)) return "social";
  if (/vertical|shorts|reels/.test(hay)) return "short-viral";
  if (/cinema|film|drama|crime|vfx/.test(hay)) return "cinema";
  if (/caption|talking|intro|sweater/.test(hay)) return "talking-head";
  return "promo";
}

function calcAspectRatio(w: number, h: number): string {
  if (w === h) return "1:1";
  const r = w / Math.max(1, h);
  if (Math.abs(r - 16 / 9) < 0.08) return "16:9";
  if (Math.abs(r - 9 / 16) < 0.08) return "9:16";
  if (Math.abs(r - 3 / 4) < 0.06) return "3:4";
  if (Math.abs(r - 4 / 3) < 0.06) return "4:3";
  if (r > 2.1) return "21:9";
  return `${w}:${h}`;
}

/**
 * Parses a standalone official HyperFrames HTML file into { html, css, script }
 * suitable for our Studio HyperFrames engine (`window.__timelines` + `.stage` root).
 */
export function parseHyperframesHtmlToParts(rawHtml: string): {
  html: string;
  css: string;
  script: string;
  width?: number;
  height?: number;
  durationSec?: number;
} {
  const styleParts: string[] = [];
  const scriptParts: string[] = [];

  // Extract dimensions/duration hints if present on data-width/data-height/data-duration
  const wMatch = rawHtml.match(/data-width=["'](\d+)["']/i);
  const hMatch = rawHtml.match(/data-height=["'](\d+)["']/i);
  const dMatch = rawHtml.match(/data-duration=["']([0-9.]+)["']/i);

  const withoutStyles = rawHtml.replace(/<style[^>]*>([\s\S]*?)<\/style>/gi, (_m, inner: string) => {
    styleParts.push(inner.trim());
    return "";
  });

  // Keep external <script src="..."> only if non-GSAP (GSAP is already loaded locally at /vendor/gsap.min.js)
  const externalScripts: string[] = [];
  const withoutScripts = withoutStyles.replace(
    /<script([^>]*)>([\s\S]*?)<\/script>/gi,
    (_m, attrs: string, inner: string) => {
      const srcM = attrs.match(/src=["']([^"']+)["']/i);
      if (srcM) {
        if (!/gsap/i.test(srcM[1])) {
          externalScripts.push(`<script src="${srcM[1]}"></script>`);
        }
      } else if (inner.trim()) {
        scriptParts.push(inner.trim());
      }
      return "";
    },
  );

  // Extract <body> contents (or whole fragment if snippet)
  const bodyMatch = withoutScripts.match(/<body[^>]*>([\s\S]*?)<\/body>/i);
  const bodyInner = (bodyMatch ? bodyMatch[1] : withoutScripts)
    .replace(/<!doctype[^>]*>/gi, "")
    .replace(/<\/?(?:html|head|meta|title|link)[^>]*>/gi, "")
    .trim();

  const html = [...externalScripts, bodyInner].filter(Boolean).join("\n");
  const css = styleParts.join("\n\n");
  const script = scriptParts.join("\n\n");

  return {
    html,
    css,
    script,
    width: wMatch ? Number(wMatch[1]) : undefined,
    height: hMatch ? Number(hMatch[1]) : undefined,
    durationSec: dMatch ? Number(dMatch[1]) : undefined,
  };
}

/**
 * Syncs the live official 450+ HyperFrames registry catalog index from GitHub into SQLite.
 * Stores metadata only (few KB); individual HTML source is fetched & cached on demand!
 */
export async function syncOfficialHyperframesRegistry(store: StudioStore): Promise<{
  syncedCount: number;
  source: "github-live" | "offline-fallback";
  message: string;
}> {
  try {
    const res = await fetch(`${REGISTRY_RAW_BASE}/registry.json`, {
      signal: AbortSignal.timeout(15_000),
      headers: { "User-Agent": "agent-video-studio/2.3" },
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    const json = (await res.json()) as RawRegistryIndex | Array<{ name: string; type?: string; title?: string; description?: string; tags?: string[]; dimensions?: { width?: number; height?: number }; duration?: number }>;
    const list = Array.isArray(json) ? json : (json.items ?? []);
    if (list.length === 0) throw new Error("Empty registry.json");

    let count = 0;
    for (const item of list) {
      if (!item?.name) continue;
      const rawType = String(item.type || "hyperframes:block");
      const registryType: "block" | "component" | "example" = rawType.includes("component")
        ? "component"
        : rawType.includes("example")
          ? "example"
          : "block";
      const typeDir =
        registryType === "component"
          ? "components"
          : registryType === "example"
            ? "examples"
            : "blocks";
      const slug = `hf-${item.name}`;
      const width = item.dimensions?.width || (item.name.includes("vertical") ? 1080 : 1920);
      const height = item.dimensions?.height || (item.name.includes("vertical") ? 1920 : 1080);
      const durationSec = item.duration || 8;
      const tags = Array.isArray(item.tags) ? item.tags : [];
      store.upsertRegistryIndexItem({
        slug,
        title: item.title || item.name,
        category: inferCategory(item.name, tags),
        aspectRatio: calcAspectRatio(width, height),
        width,
        height,
        durationSec,
        tags,
        description: item.description || `官方 HyperFrames ${registryType}: ${item.name}`,
        registryType,
        sourceUrl: `${REGISTRY_RAW_BASE}/${typeDir}/${item.name}/registry-item.json`,
      });
      count++;
    }
    return {
      syncedCount: count,
      source: "github-live",
      message: `已从 GitHub (heygen-com/hyperframes) 实时同步 ${count} 个官方模板目录到 SQLite`,
    };
  } catch (err) {
    // Graceful fallback: seed curated top 24 official items so gallery always works offline
    let count = 0;
    for (const item of OFFICIAL_REGISTRY_FALLBACK_ITEMS) {
      const typeDir = item.registryType === "component" ? "components" : "blocks";
      store.upsertRegistryIndexItem({
        slug: `hf-${item.name}`,
        title: item.title,
        category: item.category,
        aspectRatio: calcAspectRatio(item.width, item.height),
        width: item.width,
        height: item.height,
        durationSec: item.durationSec,
        tags: item.tags,
        description: item.description,
        registryType: item.registryType,
        sourceUrl: `${REGISTRY_RAW_BASE}/${typeDir}/${item.name}/registry-item.json`,
      });
      count++;
    }
    return {
      syncedCount: count,
      source: "offline-fallback",
      message: `GitHub 连接受限（${err instanceof Error ? err.message : String(err)}），已加载内置 ${count} 个精选官方 HyperFrames 模板索引`,
    };
  }
}

/**
 * Ensures a template's full HTML/CSS/GSAP source is cached in local SQLite.
 * For `builtin-cn` and `custom` templates, returns immediately from SQLite.
 * For `hyperframes-registry` templates, fetches once from GitHub raw and caches permanently in SQLite!
 */
export async function ensureTemplateCached(
  store: StudioStore,
  slug: string,
): Promise<VideoTemplateRecord> {
  const existing = store.getVideoTemplate(slug);
  if (!existing) {
    throw new Error(`未找到模板 "${slug}"`);
  }
  if (existing.source !== "hyperframes-registry" || (existing.cachedAt && existing.html.trim())) {
    return existing;
  }

  const rawName = slug.replace(/^hf-/, "");
  const typeDir =
    existing.registryType === "component"
      ? "components"
      : existing.registryType === "example"
        ? "examples"
        : "blocks";
  const manifestUrl =
    existing.sourceUrl || `${REGISTRY_RAW_BASE}/${typeDir}/${rawName}/registry-item.json`;

  const mRes = await fetch(manifestUrl, {
    signal: AbortSignal.timeout(15_000),
    headers: { "User-Agent": "agent-video-studio/2.3" },
  });
  if (!mRes.ok) {
    throw new Error(`从 GitHub 拉取官方模板清单失败 (HTTP ${mRes.status}): ${manifestUrl}`);
  }
  const manifest = (await mRes.json()) as RawRegistryItemManifest;
  const htmlFile =
    manifest.files?.find((f) => f.path.endsWith(".html")) ?? manifest.files?.[0];
  if (!htmlFile?.path) {
    throw new Error(`官方模板 "${rawName}" 清单中未包含 HTML 源码文件`);
  }

  const fileUrl = htmlFile.path.startsWith("http")
    ? htmlFile.path
    : `${REGISTRY_RAW_BASE}/${typeDir}/${rawName}/${htmlFile.path.replace(/^\.?\//, "")}`;

  const hRes = await fetch(fileUrl, {
    signal: AbortSignal.timeout(15_000),
    headers: { "User-Agent": "agent-video-studio/2.3" },
  });
  if (!hRes.ok) {
    throw new Error(`从 GitHub 拉取模板源码失败 (HTTP ${hRes.status}): ${fileUrl}`);
  }
  const rawHtml = await hRes.text();
  const parsed = parseHyperframesHtmlToParts(rawHtml);

  const width = manifest.dimensions?.width || parsed.width || existing.width || 1920;
  const height = manifest.dimensions?.height || parsed.height || existing.height || 1080;
  const durationSec = manifest.duration || parsed.durationSec || existing.durationSec || 8;

  return store.cacheRegistryTemplateSource(slug, {
    title: manifest.title || existing.title,
    description: manifest.description || existing.description,
    tags: manifest.tags ?? existing.tags,
    width,
    height,
    aspectRatio: calcAspectRatio(width, height),
    durationSec,
    html: parsed.html,
    css: parsed.css,
    script: parsed.script,
  });
}
