import React, { useEffect, useState } from "react";
import {
  BookmarkPlus,
  Check,
  CloudDownload,
  Database,
  LayoutGrid,
  Loader2,
  RefreshCw,
  Search,
  Send,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import type { TimelineProject } from "@studio/schema";
import {
  studioApi,
  type HandoffTaskItem,
  type VideoTemplateItem,
} from "../api";

interface TemplateLibraryModalProps {
  project: TimelineProject;
  onProjectUpdated: (project: TimelineProject) => void;
  onHandoffUpdated: (tasks: HandoffTaskItem[]) => void;
  onToast: (text: string, tone?: "info" | "agent" | "error") => void;
  onClose: () => void;
}

const SOURCE_TABS: Array<{
  id: "builtin-cn" | "hyperframes-registry" | "custom";
  label: string;
  desc: string;
}> = [
  { id: "builtin-cn", label: "中文精选模板", desc: "内置本地库 · 带 {{变量槽}}" },
  {
    id: "hyperframes-registry",
    label: "官方 450+ 开源库",
    desc: "heygen-com/hyperframes (97k★) · 按需入库缓存",
  },
  { id: "custom", label: "我的模板库", desc: "我保存的私有可复用模板" },
];

const CATEGORY_OPTIONS: Array<{ id: string; label: string }> = [
  { id: "all", label: "全部分类" },
  { id: "3d", label: "3D 场景" },
  { id: "promo", label: "产品宣传" },
  { id: "short-viral", label: "竖屏爆款/电商" },
  { id: "talking-head", label: "口播科普" },
  { id: "data-viz", label: "数据图表/地图" },
  { id: "cinema", label: "电影/漫剧" },
  { id: "code", label: "代码演示" },
  { id: "social", label: "社交弹窗/金句" },
  { id: "transition", label: "高级转场" },
];

export const TemplateLibraryModal: React.FC<TemplateLibraryModalProps> = ({
  project,
  onProjectUpdated,
  onHandoffUpdated,
  onToast,
  onClose,
}) => {
  const [sourceTab, setSourceTab] = useState<"builtin-cn" | "hyperframes-registry" | "custom">(
    "builtin-cn",
  );
  const [category, setCategory] = useState("all");
  const [query, setQuery] = useState("");
  const [templates, setTemplates] = useState<VideoTemplateItem[]>([]);
  const [visibleCount, setVisibleCount] = useState(48);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [busySlug, setBusySlug] = useState<string | null>(null);
  const [resizeCanvas, setResizeCanvas] = useState(true);

  const [showSaveForm, setShowSaveForm] = useState(false);
  const [saveTitle, setSaveTitle] = useState(`${project.name} · 我的模板`);
  const [saveDesc, setSaveDesc] = useState("");
  const [saving, setSaving] = useState(false);

  const loadTemplates = async (src = sourceTab, cat = category, q = query) => {
    setLoading(true);
    try {
      const res = await studioApi.listTemplates({
        source: src,
        category: cat,
        query: q.trim() || undefined,
      });
      setTemplates(res.templates);
      setVisibleCount(48);
    } catch (err) {
      onToast(err instanceof Error ? err.message : "加载模板库失败", "error");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const t = window.setTimeout(() => {
      void loadTemplates(sourceTab, category, query);
    }, 120);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sourceTab, category, query]);

  const handleSyncOfficial = async () => {
    setSyncing(true);
    try {
      const res = await studioApi.syncOfficialTemplates();
      onToast(res.message, "info");
      if (sourceTab === "hyperframes-registry") {
        await loadTemplates("hyperframes-registry", category, query);
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : "同步官方目录失败", "error");
    } finally {
      setSyncing(false);
    }
  };

  const handleApplyToCanvas = async (tpl: VideoTemplateItem) => {
    setBusySlug(`apply:${tpl.slug}`);
    try {
      const res = await studioApi.applyTemplate(project.id, tpl.slug, resizeCanvas);
      onProjectUpdated(res.project);
      onToast(
        `已套用模板「${tpl.title}」${tpl.variables?.length ? "（可在左侧直接填变量改词！）" : ""}`,
        "info",
      );
      onClose();
    } catch (err) {
      onToast(err instanceof Error ? err.message : "套用模板失败", "error");
    } finally {
      setBusySlug(null);
    }
  };

  const handleDispatchToExternalAgent = async (tpl: VideoTemplateItem) => {
    setBusySlug(`handoff:${tpl.slug}`);
    try {
      const res = await studioApi.createHandoffTask(project.id, {
        title: `参考模板改造：${tpl.title}`,
        instruction: [
          `请先通过 MCP 调用 \`template_get({ slug: "${tpl.slug}" })\` 读取该模板完整 HyperFrames 源码（已自动缓存入本地 SQLite）。`,
          `模板规格：${tpl.width}×${tpl.height}（${tpl.aspectRatio}）· 约 ${tpl.durationSec}s · ${tpl.description}`,
          `请保留这套模板的视觉美学与 GSAP 动效节奏，将其改写适配为当前工程「${project.name}」的中文定制视频内容，并把核心文案/价格/配色抽成 variables 变量槽方便后续复用。`,
        ].join("\n"),
        priority: "high",
        createdBy: "human",
        templateSlug: tpl.slug,
      });
      onHandoffUpdated(res.tasks);
      onToast(
        `已将「${tpl.title}」源码缓存入库并写入右侧「交接任务板」，外部 Agent 可直接认领改造！`,
        "agent",
      );
      void loadTemplates(sourceTab, category, query);
    } catch (err) {
      onToast(err instanceof Error ? err.message : "派单失败", "error");
    } finally {
      setBusySlug(null);
    }
  };

  const handleSaveCurrent = async () => {
    if (!saveTitle.trim()) return;
    setSaving(true);
    try {
      await studioApi.saveProjectAsTemplate(project.id, {
        title: saveTitle.trim(),
        category: "custom",
        description: saveDesc.trim(),
      });
      onToast(`已将当前画面存为私有模板「${saveTitle.trim()}」`, "info");
      setShowSaveForm(false);
      setSourceTab("custom");
      await loadTemplates("custom", "all", "");
    } catch (err) {
      onToast(err instanceof Error ? err.message : "保存模板失败", "error");
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteCustom = async (tpl: VideoTemplateItem) => {
    if (!window.confirm(`确定删除私有模板「${tpl.title}」吗？`)) return;
    try {
      await studioApi.deleteCustomTemplate(tpl.slug);
      onToast(`已删除模板「${tpl.title}」`, "info");
      await loadTemplates(sourceTab, category, query);
    } catch (err) {
      onToast(err instanceof Error ? err.message : "删除失败", "error");
    }
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 bg-[var(--ba-backdrop)] backdrop-blur-xs flex items-center justify-center p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-5xl max-h-[90vh] rounded-2xl border border-[var(--ba-border)] bg-[var(--ba-panel)] ba-shadow-md overflow-hidden flex flex-col text-[var(--ba-text)]"
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-[var(--ba-border)] flex flex-wrap items-center justify-between gap-3 shrink-0 bg-[var(--ba-panel)]">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-[var(--ba-primary)] to-[var(--ba-accent)] flex items-center justify-center text-white shadow-xs">
              <LayoutGrid className="w-4 h-4" />
            </div>
            <div>
              <h2 className="font-bold text-[0.9375rem]">
                HyperFrames 视频模板库 · 中文精选 + 官方 450+ 开源库 + 我的收藏
              </h2>
              <p className="text-[0.8125rem] text-[var(--ba-muted)]">
                支持一键套用填变量，或直接缓存源码并派单到右侧「交接任务板」交给外部 Agent 深度定制
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => setShowSaveForm((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[var(--ba-soft)] hover:bg-[var(--ba-soft-hover)] border border-[var(--ba-border)] text-[var(--ba-blue-text)] text-sm font-bold cursor-pointer"
            >
              <BookmarkPlus className="w-3.5 h-3.5" />
              存当前画面为我的模板
            </button>
            <button
              onClick={onClose}
              className="p-1.5 rounded-lg text-[var(--ba-muted)] hover:text-[var(--ba-text)] hover:bg-[var(--ba-soft)] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Save current project inline drawer */}
        {showSaveForm && (
          <div className="px-5 py-3 border-b border-[var(--ba-border)] flex flex-wrap items-center gap-2 bg-[var(--ba-soft)]/85 text-sm shrink-0">
            <input
              type="text"
              value={saveTitle}
              onChange={(e) => setSaveTitle(e.target.value)}
              placeholder="给模板起个名字，如：我的品牌片头模板"
              className="flex-1 min-w-[200px] rounded-xl px-3 py-1.5 border border-[var(--ba-border)] bg-[var(--ba-panel)] text-sm text-[var(--ba-text)]"
            />
            <input
              type="text"
              value={saveDesc}
              onChange={(e) => setSaveDesc(e.target.value)}
              placeholder="可选：一句话说明适用场景或变量用法"
              className="flex-1 min-w-[220px] rounded-xl px-3 py-1.5 border border-[var(--ba-border)] bg-[var(--ba-panel)] text-sm text-[var(--ba-text)]"
            />
            <button
              disabled={saving || !saveTitle.trim()}
              onClick={() => void handleSaveCurrent()}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-[var(--ba-primary)] hover:bg-[var(--ba-primary-hover)] text-white font-bold cursor-pointer disabled:opacity-50"
            >
              {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
              保存到 SQLite 模板库
            </button>
          </div>
        )}

        {/* Source Tabs + Search + Sync */}
        <div className="px-5 py-3 border-b border-[var(--ba-border)] bg-[var(--ba-panel)] space-y-2.5 shrink-0">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-1.5">
              {SOURCE_TABS.map((t) => {
                const active = sourceTab === t.id;
                return (
                  <button
                    key={t.id}
                    onClick={() => {
                      setSourceTab(t.id);
                      setCategory("all");
                    }}
                    className={`px-3 py-1.5 rounded-xl border text-sm font-bold transition cursor-pointer ${
                      active
                        ? "border-[var(--ba-primary)] bg-[var(--ba-soft)] text-[var(--ba-blue-text)]"
                        : "border-[var(--ba-border)] bg-[var(--ba-panel)] text-[var(--ba-muted)] hover:text-[var(--ba-text)] hover:bg-[var(--ba-panel-2)]"
                    }`}
                    title={t.desc}
                  >
                    {t.label}
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-2">
              <label className="inline-flex items-center gap-1.5 text-[0.8125rem] text-[var(--ba-muted)] cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={resizeCanvas}
                  onChange={(e) => setResizeCanvas(e.target.checked)}
                  className="accent-[#128AFA]"
                />
                套用时自动匹配模板画幅
              </label>

              {sourceTab === "hyperframes-registry" && (
                <button
                  disabled={syncing}
                  onClick={() => void handleSyncOfficial()}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border border-[var(--ba-border)] bg-[var(--ba-panel-2)] hover:bg-[var(--ba-soft)] text-[var(--ba-blue-text)] text-[0.8125rem] font-bold cursor-pointer disabled:opacity-50"
                  title="从 github.com/heygen-com/hyperframes 拉取全部 450+ 官方最新目录索引到 SQLite"
                >
                  {syncing ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <RefreshCw className="w-3.5 h-3.5 text-[var(--ba-icon)]" />
                  )}
                  同步 GitHub 全部 450+ 目录
                </button>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="w-3.5 h-3.5 text-[var(--ba-icon)] absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="搜关键词：抖音 / 小红书 / chart / code / 3d / map / transition..."
                className="w-full rounded-xl pl-8 pr-3 py-1.5 border border-[var(--ba-border)] bg-[var(--ba-panel-2)] text-sm text-[var(--ba-text)]"
              />
            </div>
            <div className="flex flex-wrap gap-1">
              {CATEGORY_OPTIONS.map((c) => (
                <button
                  key={c.id}
                  onClick={() => setCategory(c.id)}
                  className={`px-2.5 py-1 rounded-lg text-[0.8125rem] transition cursor-pointer ${
                    category === c.id
                      ? "bg-[var(--ba-primary)] text-white font-bold"
                      : "bg-[var(--ba-panel-2)] text-[var(--ba-muted)] hover:text-[var(--ba-text)] hover:bg-[var(--ba-soft)]"
                  }`}
                >
                  {c.label}
                </button>
              ))}
              {!loading && (
                <span className="ml-auto inline-flex items-center px-2.5 py-1 rounded-lg bg-[var(--ba-soft)] border border-[var(--ba-border)] text-xs font-mono font-bold text-[var(--ba-blue-text)] tabular-nums">
                  共 {templates.length} 个模板
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Grid Body */}
        <div className="flex-1 overflow-y-auto p-5 bg-[var(--ba-panel-2)]">
          {loading ? (
            <div className="h-56 flex items-center justify-center gap-2 text-sm text-[var(--ba-muted)]">
              <Loader2 className="w-4 h-4 animate-spin text-[var(--ba-blue-text)]" />
              正在加载模板库...
            </div>
          ) : templates.length === 0 ? (
            <div className="h-56 flex flex-col items-center justify-center gap-2 text-sm text-[var(--ba-muted)] text-center">
              <Sparkles className="w-7 h-7 text-[var(--ba-border-strong)]" />
              <div>
                {sourceTab === "custom"
                  ? "你还没有保存私有模板，点右上角「存当前画面为我的模板」即可收藏复用。"
                  : "当前筛选条件下暂无匹配模板，试试切换分类或清空搜索词。"}
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
                {templates.slice(0, visibleCount).map((tpl) => {
                const isCached = Boolean(tpl.cachedAt);
                const applying = busySlug === `apply:${tpl.slug}`;
                const handingOff = busySlug === `handoff:${tpl.slug}`;
                return (
                  <div
                    key={tpl.slug}
                    className="rounded-2xl border border-[var(--ba-border)] bg-[var(--ba-panel)] p-4 flex flex-col justify-between gap-3 transition hover:border-[var(--ba-primary)] ba-shadow-sm"
                  >
                    <div className="space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div
                            className="font-bold text-sm text-[var(--ba-text)] leading-snug truncate"
                            title={tpl.title}
                          >
                            {tpl.title}
                          </div>
                          <div className="text-xs font-mono text-[var(--ba-muted)] truncate">
                            {tpl.slug}
                          </div>
                        </div>
                        <span className="shrink-0 px-2 py-0.5 rounded-full bg-[var(--ba-soft)] border border-[var(--ba-border)] font-mono text-xs text-[var(--ba-blue-text)] font-bold">
                          {tpl.aspectRatio}
                        </span>
                      </div>

                      <p className="text-[0.8125rem] text-[var(--ba-muted)] leading-relaxed line-clamp-2">
                        {tpl.description || "HyperFrames 确定性视频模板"}
                      </p>

                      <div className="flex flex-wrap items-center gap-1.5 text-xs">
                        <span className="px-2 py-0.5 rounded-md bg-[var(--ba-panel-2)] border border-[var(--ba-border)] font-mono text-[var(--ba-muted)]">
                          {tpl.width}×{tpl.height} · {tpl.durationSec}s
                        </span>
                        {tpl.source === "hyperframes-registry" && (
                          <span
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border font-semibold ${
                              isCached
                                ? "bg-[var(--ba-soft)] text-[var(--ba-blue-text)] border-[var(--ba-border)]"
                                : "bg-[var(--ba-yellow-bg)] text-[var(--ba-yellow-text)] border-[var(--ba-yellow-border)]"
                            }`}
                          >
                            {isCached ? (
                              <>
                                <Database className="w-2.5 h-2.5" />
                                已入库缓存
                              </>
                            ) : (
                              <>
                                <CloudDownload className="w-2.5 h-2.5" />
                                按需拉取
                              </>
                            )}
                          </span>
                        )}
                        {tpl.variables && tpl.variables.length > 0 && (
                          <span className="px-2 py-0.5 rounded-md bg-[var(--ba-pink-bg)] text-[var(--ba-pink-text)] border border-[var(--ba-pink-border)] font-semibold">
                            {tpl.variables.length} 个可改变量
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 pt-1">
                      <button
                        disabled={Boolean(busySlug)}
                        onClick={() => void handleApplyToCanvas(tpl)}
                        className="flex-1 inline-flex items-center justify-center gap-1 py-1.5 px-2.5 rounded-xl bg-[var(--ba-primary)] hover:bg-[var(--ba-primary-hover)] text-white font-bold text-[0.8125rem] cursor-pointer disabled:opacity-50 shadow-2xs"
                      >
                        {applying ? (
                          <Loader2 className="w-3 h-3 animate-spin" />
                        ) : (
                          <Sparkles className="w-3 h-3" />
                        )}
                        套用到画布
                      </button>

                      <button
                        disabled={Boolean(busySlug)}
                        onClick={() => void handleDispatchToExternalAgent(tpl)}
                        className="flex-1 inline-flex items-center justify-center gap-1 py-1.5 px-2.5 rounded-xl border border-[var(--ba-border)] bg-[var(--ba-panel-2)] hover:bg-[var(--ba-soft)] text-[var(--ba-blue-text)] font-bold text-[0.8125rem] cursor-pointer disabled:opacity-50"
                        title="拉取完整源码缓存到 SQLite，并创建一条高优任务到右侧「交接任务板」交给外部 MCP Agent 改造"
                      >
                        {handingOff ? (
                          <Loader2 className="w-3 h-3 animate-spin" />
                        ) : (
                          <Send className="w-3 h-3 text-[var(--ba-icon)]" />
                        )}
                        派给外部 Agent
                      </button>

                      {tpl.source === "custom" && (
                        <button
                          onClick={() => void handleDeleteCustom(tpl)}
                          title="删除私有模板"
                          className="p-1.5 rounded-xl border border-[var(--ba-pink-border)] text-[var(--ba-pink-text)] hover:bg-[var(--ba-pink-bg)] cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
              </div>
              {templates.length > visibleCount && (
                <div className="flex items-center justify-center gap-3 pt-2 pb-4">
                  <button
                    onClick={() => setVisibleCount((n) => n + 48)}
                    className="px-4 py-2 rounded-xl bg-[var(--ba-primary)] hover:bg-[var(--ba-primary-hover)] text-white text-sm font-bold cursor-pointer shadow-xs transition"
                  >
                    加载更多（已显示 {visibleCount} / {templates.length}）
                  </button>
                  <button
                    onClick={() => setVisibleCount(templates.length)}
                    className="px-4 py-2 rounded-xl border border-[var(--ba-border)] bg-[var(--ba-panel)] hover:bg-[var(--ba-soft)] text-[var(--ba-blue-text)] text-sm font-semibold cursor-pointer transition"
                  >
                    全部展开 ({templates.length})
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
