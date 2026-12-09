import type { SettingsManager } from "../settings.js";

export interface StockMediaItem {
  id: string;
  provider: "pexels" | "pixabay";
  kind: "image" | "video";
  title: string;
  author: string;
  width: number;
  height: number;
  durationSec?: number;
  previewUrl: string;
  downloadUrl: string;
  pageUrl: string;
}

export interface SfxItem {
  id: string;
  provider: "freesound";
  name: string;
  author: string;
  durationSec: number;
  license: string;
  tags: string[];
  previewUrl: string;
  pageUrl: string;
}

export async function searchStockMedia(
  settings: SettingsManager,
  params: {
    query: string;
    kind?: "image" | "video";
    provider?: "auto" | "pexels" | "pixabay";
    orientation?: "landscape" | "portrait" | "square";
    limit?: number;
  },
): Promise<{ items: StockMediaItem[]; usedProviders: string[]; warnings: string[] }> {
  const q = params.query.trim();
  if (!q) throw new Error("搜索关键词不能为空。");

  const kind = params.kind ?? "video";
  const limit = Math.max(1, Math.min(20, params.limit ?? 8));
  const eff = settings.getEffective().stock;
  const wantPexels =
    params.provider === "pexels" ||
    (params.provider !== "pixabay" && Boolean(eff.pexels.apiKey));
  const wantPixabay =
    params.provider === "pixabay" ||
    (params.provider !== "pexels" && Boolean(eff.pixabay.apiKey));

  if (!wantPexels && !wantPixabay) {
    throw new Error("请先在「设置中心」配置 Pexels 或 Pixabay API Key。");
  }

  const items: StockMediaItem[] = [];
  const usedProviders: string[] = [];
  const warnings: string[] = [];

  if (wantPexels) {
    if (!eff.pexels.apiKey) {
      warnings.push("尚未配置 Pexels API Key");
    } else {
      try {
        const endpoint =
          kind === "video"
            ? `https://api.pexels.com/videos/search?query=${encodeURIComponent(q)}&per_page=${limit}${params.orientation ? `&orientation=${params.orientation}` : ""}`
            : `https://api.pexels.com/v1/search?query=${encodeURIComponent(q)}&per_page=${limit}${params.orientation ? `&orientation=${params.orientation}` : ""}`;
        const res = await fetch(endpoint, {
          headers: { Authorization: eff.pexels.apiKey },
        });
        if (!res.ok) {
          warnings.push(`Pexels 请求失败 (HTTP ${res.status})`);
        } else {
          usedProviders.push("pexels");
          if (kind === "video") {
            const data = (await res.json()) as {
              videos?: Array<{
                id: number;
                url: string;
                image: string;
                width: number;
                height: number;
                duration: number;
                user?: { name?: string };
                video_files?: Array<{
                  link: string;
                  width: number;
                  height: number;
                  quality?: string;
                  file_type?: string;
                }>;
              }>;
            };
            for (const v of data.videos ?? []) {
              const files = (v.video_files ?? [])
                .filter((f) => f.link && (!f.file_type || f.file_type.includes("mp4")))
                .sort((a, b) => (b.width || 0) - (a.width || 0));
              const best =
                files.find((f) => (f.width || 0) <= 3840 && (f.width || 0) >= 1280) ?? files[0];
              if (!best) continue;
              items.push({
                id: `pexels_v_${v.id}`,
                provider: "pexels",
                kind: "video",
                title: `Pexels #${v.id} (${q})`,
                author: v.user?.name || "Pexels",
                width: best.width || v.width,
                height: best.height || v.height,
                durationSec: v.duration,
                previewUrl: v.image,
                downloadUrl: best.link,
                pageUrl: v.url,
              });
            }
          } else {
            const data = (await res.json()) as {
              photos?: Array<{
                id: number;
                url: string;
                alt?: string;
                photographer?: string;
                width: number;
                height: number;
                src?: { large2x?: string; original?: string; medium?: string };
              }>;
            };
            for (const p of data.photos ?? []) {
              const dl = p.src?.large2x || p.src?.original;
              if (!dl) continue;
              items.push({
                id: `pexels_p_${p.id}`,
                provider: "pexels",
                kind: "image",
                title: p.alt || `Pexels #${p.id}`,
                author: p.photographer || "Pexels",
                width: p.width,
                height: p.height,
                previewUrl: p.src?.medium || dl,
                downloadUrl: dl,
                pageUrl: p.url,
              });
            }
          }
        }
      } catch (err) {
        warnings.push(`Pexels 异常: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
  }

  if (wantPixabay) {
    if (!eff.pixabay.apiKey) {
      warnings.push("尚未配置 Pixabay API Key");
    } else {
      try {
        const endpoint =
          kind === "video"
            ? `https://pixabay.com/api/videos/?key=${encodeURIComponent(eff.pixabay.apiKey)}&q=${encodeURIComponent(q)}&per_page=${Math.max(3, limit)}`
            : `https://pixabay.com/api/?key=${encodeURIComponent(eff.pixabay.apiKey)}&q=${encodeURIComponent(q)}&image_type=photo&per_page=${Math.max(3, limit)}`;
        const res = await fetch(endpoint);
        if (!res.ok) {
          warnings.push(`Pixabay 请求失败 (HTTP ${res.status})`);
        } else {
          usedProviders.push("pixabay");
          if (kind === "video") {
            const data = (await res.json()) as {
              hits?: Array<{
                id: number;
                pageURL: string;
                tags?: string;
                user?: string;
                duration?: number;
                videos?: {
                  large?: { url: string; width: number; height: number; thumbnail?: string };
                  medium?: { url: string; width: number; height: number; thumbnail?: string };
                };
              }>;
            };
            for (const h of data.hits ?? []) {
              const best = h.videos?.large?.url ? h.videos.large : h.videos?.medium;
              if (!best?.url) continue;
              items.push({
                id: `pixabay_v_${h.id}`,
                provider: "pixabay",
                kind: "video",
                title: h.tags || `Pixabay #${h.id}`,
                author: h.user || "Pixabay",
                width: best.width || 1920,
                height: best.height || 1080,
                durationSec: h.duration,
                previewUrl: best.thumbnail || "",
                downloadUrl: best.url,
                pageUrl: h.pageURL,
              });
            }
          } else {
            const data = (await res.json()) as {
              hits?: Array<{
                id: number;
                pageURL: string;
                tags?: string;
                user?: string;
                imageWidth?: number;
                imageHeight?: number;
                previewURL?: string;
                largeImageURL?: string;
              }>;
            };
            for (const h of data.hits ?? []) {
              if (!h.largeImageURL) continue;
              items.push({
                id: `pixabay_p_${h.id}`,
                provider: "pixabay",
                kind: "image",
                title: h.tags || `Pixabay #${h.id}`,
                author: h.user || "Pixabay",
                width: h.imageWidth || 1920,
                height: h.imageHeight || 1080,
                previewUrl: h.previewURL || h.largeImageURL,
                downloadUrl: h.largeImageURL,
                pageUrl: h.pageURL,
              });
            }
          }
        }
      } catch (err) {
        warnings.push(`Pixabay 异常: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
  }

  return { items: items.slice(0, limit * 2), usedProviders, warnings };
}

export async function searchSfxFreesound(
  settings: SettingsManager,
  params: { query: string; limit?: number; maxDurationSec?: number },
): Promise<{ items: SfxItem[] }> {
  const q = params.query.trim();
  if (!q) throw new Error("音效搜索关键词不能为空。");
  const apiKey = settings.getEffective().stock.freesound.apiKey;
  if (!apiKey) {
    throw new Error("请先在「设置中心」配置 Freesound API Key。");
  }

  const limit = Math.max(1, Math.min(20, params.limit ?? 8));
  const filter = params.maxDurationSec
    ? `&filter=${encodeURIComponent(`duration:[0 TO ${params.maxDurationSec}]`)}`
    : "";
  const url = `https://freesound.org/apiv2/search/text/?query=${encodeURIComponent(q)}&page_size=${limit}${filter}&fields=id,name,username,duration,license,tags,previews,url&token=${encodeURIComponent(apiKey)}`;

  const res = await fetch(url);
  if (!res.ok) {
    const errText = (await res.text()).slice(0, 200);
    throw new Error(`Freesound 搜索失败 (HTTP ${res.status}): ${errText || res.statusText}`);
  }

  const data = (await res.json()) as {
    results?: Array<{
      id: number;
      name: string;
      username?: string;
      duration?: number;
      license?: string;
      tags?: string[];
      url?: string;
      previews?: {
        "preview-hq-mp3"?: string;
        "preview-lq-mp3"?: string;
      };
    }>;
  };

  const items: SfxItem[] = [];
  for (const r of data.results ?? []) {
    const previewUrl = r.previews?.["preview-hq-mp3"] || r.previews?.["preview-lq-mp3"];
    if (!previewUrl) continue;
    items.push({
      id: `freesound_${r.id}`,
      provider: "freesound",
      name: r.name,
      author: r.username || "Freesound",
      durationSec: Number((r.duration ?? 1).toFixed(2)),
      license: r.license || "CC",
      tags: (r.tags ?? []).slice(0, 6),
      previewUrl,
      pageUrl: r.url || `https://freesound.org/s/${r.id}/`,
    });
  }

  return { items };
}
