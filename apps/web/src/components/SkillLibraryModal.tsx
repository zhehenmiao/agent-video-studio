import React, { useEffect, useState } from "react";
import {
  BookOpen,
  Check,
  Copy,
  Eye,
  Loader2,
  Plus,
  RotateCcw,
  Save,
  Search,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { WORKFLOW_CATALOG, type WorkflowId } from "@studio/schema";
import {
  studioApi,
  type MergedSkillPreview,
  type ServerInfo,
  type SkillModuleItem,
} from "../api";

interface SkillLibraryModalProps {
  initialWorkflowId?: WorkflowId;
  serverInfo: ServerInfo | null;
  onClose: () => void;
}

const CATEGORY_LABELS: Record<string, string> = {
  all: "全部模块",
  "shared-core": "通用底座",
  "product-promo": "软件宣传片",
  "talking-head": "口播科普",
  "data-story": "数据科普",
  "ai-drama": "AI 短片",
  "short-viral": "竖屏爆款/带货",
  "video-recap": "影视解说/混剪",
  "model-syntax": "模型语法",
  custom: "自定义",
};

const WORKFLOW_BIND_OPTIONS: Array<{ id: string; label: string }> = [
  { id: "all", label: "全部工作流" },
  { id: "product-promo", label: "软件宣传片" },
  { id: "talking-head", label: "口播科普" },
  { id: "data-story", label: "数据科普" },
  { id: "ai-drama", label: "AI 剧情短片" },
  { id: "short-viral", label: "竖屏爆款/带货" },
  { id: "video-recap", label: "影视解说/混剪" },
];

export const SkillLibraryModal: React.FC<SkillLibraryModalProps> = ({
  initialWorkflowId = "product-promo",
  serverInfo,
  onClose,
}) => {
  const [view, setView] = useState<"modules" | "preview">("modules");
  const [loading, setLoading] = useState(true);
  const [skills, setSkills] = useState<SkillModuleItem[]>([]);
  const [catFilter, setCatFilter] = useState("all");
  const [query, setQuery] = useState("");
  const [selectedSlug, setSelectedSlug] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  // Editor draft
  const [draft, setDraft] = useState<Omit<SkillModuleItem, "isBuiltin" | "updatedAt">>({
    slug: "",
    title: "",
    category: "custom",
    tier: "core",
    workflows: ["all"],
    sourceAttribution: "自定义导入",
    summary: "",
    contentMd: "",
    priority: 55,
    enabled: true,
  });

  const [saving, setSaving] = useState(false);
  const [toastMsg, setToastMsg] = useState<{ tone: "ok" | "err"; text: string } | null>(null);

  // Merged preview state
  const [previewWf, setPreviewWf] = useState<WorkflowId>(
    initialWorkflowId === "freeform" ? "product-promo" : initialWorkflowId,
  );
  const [previewFull, setPreviewFull] = useState(false);
  const [previewData, setPreviewData] = useState<MergedSkillPreview | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const loadSkills = async (keepSelection = true) => {
    setLoading(true);
    try {
      const res = await studioApi.listSkills();
      setSkills(res.skills);
      if (!keepSelection || !selectedSlug) {
        if (res.skills[0]) {
          selectSkillForEdit(res.skills[0]);
        }
      }
    } catch (err) {
      setToastMsg({ tone: "err", text: err instanceof Error ? err.message : String(err) });
    } finally {
      setLoading(false);
    }
  };

  const selectSkillForEdit = (item: SkillModuleItem) => {
    setCreating(false);
    setSelectedSlug(item.slug);
    setDraft({
      slug: item.slug,
      title: item.title,
      category: item.category,
      tier: item.tier,
      workflows: [...item.workflows],
      sourceAttribution: item.sourceAttribution,
      summary: item.summary,
      contentMd: item.contentMd,
      priority: item.priority,
      enabled: item.enabled,
    });
    setToastMsg(null);
  };

  const startCreateNew = () => {
    setCreating(true);
    setSelectedSlug(null);
    setDraft({
      slug: "",
      title: "",
      category: "custom",
      tier: "core",
      workflows: [previewWf],
      sourceAttribution: "自定义导入 / GitHub Skill",
      summary: "",
      contentMd: "### 核心规则\n1. 在这里粘贴你精炼后的高星 Skill 细则或个人经验...\n",
      priority: 55,
      enabled: true,
    });
    setToastMsg(null);
  };

  useEffect(() => {
    void loadSkills(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (view !== "preview") return;
    setPreviewLoading(true);
    void studioApi
      .getMergedSkill(previewWf, previewFull)
      .then(setPreviewData)
      .catch((err) =>
        setToastMsg({ tone: "err", text: err instanceof Error ? err.message : String(err) }),
      )
      .finally(() => setPreviewLoading(false));
  }, [view, previewWf, previewFull, skills]);

  const handleToggleEnabled = async (item: SkillModuleItem, e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      const res = await studioApi.updateSkill(item.slug, { enabled: !item.enabled });
      setSkills((prev) => prev.map((s) => (s.slug === item.slug ? res.skill : s)));
      if (selectedSlug === item.slug) {
        setDraft((d) => ({ ...d, enabled: res.skill.enabled }));
      }
      setToastMsg({
        tone: "ok",
        text: `已${res.skill.enabled ? "启用" : "停用"}模块「${res.skill.title}」，融合手册已实时更新`,
      });
    } catch (err) {
      setToastMsg({ tone: "err", text: err instanceof Error ? err.message : String(err) });
    }
  };

  const handleSave = async () => {
    if (!draft.title.trim() || !draft.contentMd.trim()) {
      setToastMsg({ tone: "err", text: "标题和 Markdown 内容不能为空" });
      return;
    }
    setSaving(true);
    setToastMsg(null);
    try {
      if (creating) {
        const res = await studioApi.createSkill(draft);
        setSkills((prev) => [...prev, res.skill].sort((a, b) => a.priority - b.priority));
        selectSkillForEdit(res.skill);
        setToastMsg({ tone: "ok", text: `已导入新 Skill 模块「${res.skill.title}」到数据库！` });
      } else if (selectedSlug) {
        const res = await studioApi.updateSkill(selectedSlug, {
          title: draft.title,
          category: draft.category,
          tier: draft.tier,
          workflows: draft.workflows,
          sourceAttribution: draft.sourceAttribution,
          summary: draft.summary,
          contentMd: draft.contentMd,
          priority: draft.priority,
          enabled: draft.enabled,
        });
        setSkills((prev) =>
          prev
            .map((s) => (s.slug === selectedSlug ? res.skill : s))
            .sort((a, b) => a.priority - b.priority),
        );
        setToastMsg({ tone: "ok", text: `已保存到 SQLite 数据库，所有 Agent 立即读取最新版本！` });
      }
    } catch (err) {
      setToastMsg({ tone: "err", text: err instanceof Error ? err.message : String(err) });
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!selectedSlug) return;
    if (!window.confirm(`确定从数据库删除 Skill 模块「${draft.title}」吗？`)) return;
    try {
      await studioApi.deleteSkill(selectedSlug);
      const next = skills.filter((s) => s.slug !== selectedSlug);
      setSkills(next);
      if (next[0]) selectSkillForEdit(next[0]);
      else startCreateNew();
      setToastMsg({ tone: "ok", text: "已删除该 Skill 模块" });
    } catch (err) {
      setToastMsg({ tone: "err", text: err instanceof Error ? err.message : String(err) });
    }
  };

  const handleResetBuiltin = async () => {
    if (!window.confirm("确定重置所有内置高星 Skill 模块为最新精炼版吗？（你自建的模块会被保留）")) {
      return;
    }
    try {
      const res = await studioApi.resetBuiltinSkills();
      setSkills(res.skills);
      if (res.skills[0]) selectSkillForEdit(res.skills[0]);
      setToastMsg({ tone: "ok", text: `已同步重置 ${res.resetCount} 个内置高星 Skill 模块！` });
    } catch (err) {
      setToastMsg({ tone: "err", text: err instanceof Error ? err.message : String(err) });
    }
  };

  const toggleWorkflowBinding = (wfId: string) => {
    setDraft((d) => {
      if (wfId === "all") {
        return { ...d, workflows: ["all"] };
      }
      const withoutAll = d.workflows.filter((w) => w !== "all");
      const exists = withoutAll.includes(wfId);
      const next = exists ? withoutAll.filter((w) => w !== wfId) : [...withoutAll, wfId];
      return { ...d, workflows: next.length > 0 ? next : ["all"] };
    });
  };

  const copyText = async (key: string, text: string) => {
    await navigator.clipboard.writeText(text);
    setCopiedKey(key);
    window.setTimeout(() => setCopiedKey(null), 1800);
  };

  const filteredSkills = skills.filter((s) => {
    if (catFilter !== "all" && s.category !== catFilter) return false;
    if (!query.trim()) return true;
    const q = query.toLowerCase();
    return (
      s.title.toLowerCase().includes(q) ||
      s.slug.toLowerCase().includes(q) ||
      s.sourceAttribution.toLowerCase().includes(q) ||
      s.summary.toLowerCase().includes(q)
    );
  });

  const selectedItem = skills.find((s) => s.slug === selectedSlug);
  const baseUrl = (serverInfo?.publicBaseUrl || window.location.origin).replace(/\/$/, "");
  const inputStyle = {
    backgroundColor: "var(--studio-bg)",
    borderColor: "var(--studio-border)",
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
      <div
        className="w-full max-w-6xl h-[88vh] rounded-2xl border shadow-2xl overflow-hidden flex flex-col"
        style={{
          backgroundColor: "var(--studio-panel)",
          borderColor: "var(--studio-border)",
        }}
      >
        {/* Header */}
        <div
          className="px-5 py-3.5 border-b flex flex-wrap items-center justify-between gap-3 shrink-0"
          style={{ borderColor: "var(--studio-border)" }}
        >
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-emerald-500/20 border border-emerald-500/40 flex items-center justify-center text-emerald-300">
              <BookOpen className="w-4 h-4" />
            </div>
            <div>
              <h2 className="font-bold text-sm">
                Skill 数据库知识库（{skills.filter((s) => s.enabled).length}/{skills.length} 已启用）
              </h2>
              <p className="text-[11px] opacity-60">
                所有高星 Skill 已去重精炼并存入服务器 SQLite，AI 通过 MCP（skill_list / skill_search / skill_get）与 /skills/*.md 实时读取
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <div
              className="flex rounded-lg border p-0.5 text-xs"
              style={{ borderColor: "var(--studio-border)", backgroundColor: "var(--studio-bg)" }}
            >
              <button
                onClick={() => setView("modules")}
                className={`px-3 py-1 rounded-md font-medium cursor-pointer transition ${
                  view === "modules" ? "bg-indigo-500 text-white" : "opacity-65 hover:opacity-100"
                }`}
              >
                原子模块管理
              </button>
              <button
                onClick={() => setView("preview")}
                className={`px-3 py-1 rounded-md font-medium inline-flex items-center gap-1 cursor-pointer transition ${
                  view === "preview" ? "bg-emerald-500 text-slate-950 font-bold" : "opacity-65 hover:opacity-100"
                }`}
              >
                <Eye className="w-3.5 h-3.5" />
                融合工作流手册预览
              </button>
            </div>
            <button
              onClick={onClose}
              className="p-1.5 rounded-lg opacity-65 hover:opacity-100 hover:bg-white/10 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Toast banner */}
        {toastMsg && (
          <div
            className={`px-5 py-2 text-xs border-b shrink-0 ${
              toastMsg.tone === "ok"
                ? "bg-emerald-500/12 border-emerald-500/30 text-emerald-300"
                : "bg-rose-500/12 border-rose-500/30 text-rose-300"
            }`}
          >
            {toastMsg.text}
          </div>
        )}

        {/* View 1: Modules CRUD */}
        {view === "modules" ? (
          <div className="flex-1 flex overflow-hidden">
            {/* Left List */}
            <div
              className="w-80 shrink-0 border-r flex flex-col overflow-hidden"
              style={{ borderColor: "var(--studio-border)" }}
            >
              <div className="p-3 space-y-2 border-b" style={{ borderColor: "var(--studio-border)" }}>
                <div className="relative">
                  <Search className="w-3.5 h-3.5 opacity-45 absolute left-2.5 top-2" />
                  <input
                    type="text"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="搜索 Skill 名称 / 来源 / 关键词..."
                    className="w-full pl-8 pr-2.5 py-1.5 rounded-md border text-xs"
                    style={inputStyle}
                  />
                </div>
                <div className="flex flex-wrap gap-1">
                  {Object.entries(CATEGORY_LABELS).map(([k, label]) => (
                    <button
                      key={k}
                      onClick={() => setCatFilter(k)}
                      className={`px-2 py-0.5 rounded text-[10px] cursor-pointer ${
                        catFilter === k
                          ? "bg-indigo-500 text-white font-semibold"
                          : "bg-white/5 opacity-65 hover:opacity-100"
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex-1 overflow-y-auto p-2.5 space-y-1.5">
                {loading ? (
                  <div className="py-10 text-center text-xs opacity-60 flex items-center justify-center gap-2">
                    <Loader2 className="w-4 h-4 animate-spin" />
                    加载数据库模块...
                  </div>
                ) : (
                  filteredSkills.map((item) => {
                    const active = !creating && selectedSlug === item.slug;
                    return (
                      <div
                        key={item.slug}
                        onClick={() => selectSkillForEdit(item)}
                        className={`p-2.5 rounded-xl border cursor-pointer transition space-y-1 ${
                          active
                            ? "border-indigo-400/70 bg-indigo-500/12"
                            : "hover:border-white/25 bg-white/[0.02]"
                        } ${!item.enabled ? "opacity-50" : ""}`}
                        style={!active ? { borderColor: "var(--studio-border)" } : undefined}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="font-semibold text-xs leading-snug">{item.title}</div>
                          <button
                            type="button"
                            onClick={(e) => void handleToggleEnabled(item, e)}
                            title={item.enabled ? "点击停用此模块" : "点击启用此模块"}
                            className={`shrink-0 px-1.5 py-0.5 rounded text-[9px] font-bold cursor-pointer ${
                              item.enabled
                                ? "bg-emerald-500/20 text-emerald-300"
                                : "bg-white/10 text-slate-400"
                            }`}
                          >
                            {item.enabled ? "已启用" : "已停用"}
                          </button>
                        </div>
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span
                            className={`px-1.5 py-0.2 rounded text-[9px] font-semibold ${
                              item.tier === "core"
                                ? "bg-cyan-500/20 text-cyan-300"
                                : "bg-amber-500/20 text-amber-300"
                            }`}
                          >
                            {item.tier === "core" ? "核心融合" : "按需深度"}
                          </span>
                          <span className="text-[10px] font-mono opacity-45 truncate">
                            {item.slug}
                          </span>
                        </div>
                        <div className="text-[10px] opacity-55 truncate">
                          {item.sourceAttribution}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              <div
                className="p-2.5 border-t flex items-center gap-2 shrink-0"
                style={{ borderColor: "var(--studio-border)" }}
              >
                <button
                  onClick={startCreateNew}
                  className="flex-1 py-1.5 px-2.5 rounded-lg bg-indigo-500 hover:bg-indigo-400 text-white text-xs font-semibold inline-flex items-center justify-center gap-1 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" /> 导入新 Skill
                </button>
                <button
                  onClick={() => void handleResetBuiltin()}
                  title="恢复/同步内置高星精炼种子库（保留自建模块）"
                  className="py-1.5 px-2.5 rounded-lg border text-xs opacity-75 hover:opacity-100 inline-flex items-center gap-1 cursor-pointer"
                  style={{ borderColor: "var(--studio-border)" }}
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {/* Right Editor */}
            <div className="flex-1 flex flex-col overflow-hidden p-5 space-y-3 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-[10px] opacity-65 mb-1">模块标题</label>
                  <input
                    type="text"
                    value={draft.title}
                    onChange={(e) => setDraft({ ...draft, title: e.target.value })}
                    placeholder="如：我的爆款口播钩子法则"
                    className="w-full rounded-lg px-3 py-1.5 border text-xs font-semibold"
                    style={inputStyle}
                  />
                </div>
                <div>
                  <label className="block text-[10px] opacity-65 mb-1">
                    唯一标识 Slug（AI 通过 skill_get 读取）
                  </label>
                  <input
                    type="text"
                    disabled={!creating}
                    value={draft.slug}
                    onChange={(e) => setDraft({ ...draft, slug: e.target.value })}
                    placeholder="留空自动生成"
                    className="w-full rounded-lg px-3 py-1.5 border text-xs font-mono disabled:opacity-55"
                    style={inputStyle}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block text-[10px] opacity-65 mb-1">分类</label>
                  <select
                    value={draft.category}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        category: e.target.value as SkillModuleItem["category"],
                      })
                    }
                    className="w-full rounded-lg px-2.5 py-1.5 border text-xs"
                    style={inputStyle}
                  >
                    {Object.entries(CATEGORY_LABELS)
                      .filter(([k]) => k !== "all")
                      .map(([k, label]) => (
                        <option key={k} value={k}>
                          {label}
                        </option>
                      ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[10px] opacity-65 mb-1">加载层级</label>
                  <select
                    value={draft.tier}
                    onChange={(e) =>
                      setDraft({ ...draft, tier: e.target.value as "core" | "deep" })
                    }
                    className="w-full rounded-lg px-2.5 py-1.5 border text-xs"
                    style={inputStyle}
                  >
                    <option value="core">核心融合（自动拼进主手册）</option>
                    <option value="deep">按需深度（AI 调 skill_get 拉取）</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[10px] opacity-65 mb-1">拼装顺序权重</label>
                  <input
                    type="number"
                    value={draft.priority}
                    onChange={(e) => setDraft({ ...draft, priority: Number(e.target.value) || 50 })}
                    className="w-full rounded-lg px-2.5 py-1.5 border text-xs font-mono"
                    style={inputStyle}
                  />
                </div>
                <div>
                  <label className="block text-[10px] opacity-65 mb-1">来源归属</label>
                  <input
                    type="text"
                    value={draft.sourceAttribution}
                    onChange={(e) => setDraft({ ...draft, sourceAttribution: e.target.value })}
                    placeholder="如 GitHub 仓库或自研"
                    className="w-full rounded-lg px-2.5 py-1.5 border text-xs"
                    style={inputStyle}
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[10px] opacity-65">绑定工作流：</span>
                {WORKFLOW_BIND_OPTIONS.map((opt) => {
                  const active = draft.workflows.includes(opt.id);
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => toggleWorkflowBinding(opt.id)}
                      className={`px-2 py-0.5 rounded-full text-[10px] border cursor-pointer transition ${
                        active
                          ? "bg-cyan-500/20 border-cyan-400/60 text-cyan-200 font-semibold"
                          : "bg-white/5 border-white/10 opacity-60 hover:opacity-100"
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>

              <div>
                <label className="block text-[10px] opacity-65 mb-1">一句话摘要（显示在 AI 按需目录中）</label>
                <input
                  type="text"
                  value={draft.summary}
                  onChange={(e) => setDraft({ ...draft, summary: e.target.value })}
                  placeholder="说明此模块解决什么问题、何时应读取"
                  className="w-full rounded-lg px-3 py-1.5 border text-xs"
                  style={inputStyle}
                />
              </div>

              <div className="flex-1 flex flex-col min-h-0">
                <label className="block text-[10px] opacity-65 mb-1">
                  精炼 Markdown 细则（AI 实际读取并执行的指令正文）
                </label>
                <textarea
                  value={draft.contentMd}
                  onChange={(e) => setDraft({ ...draft, contentMd: e.target.value })}
                  className="flex-1 w-full rounded-xl p-3 border font-mono text-xs leading-relaxed resize-none"
                  style={inputStyle}
                />
              </div>

              <div className="flex items-center justify-between pt-1 shrink-0">
                <div>
                  {!creating && selectedItem && !selectedItem.isBuiltin && (
                    <button
                      onClick={() => void handleDelete()}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-rose-500/40 bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 text-xs cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" /> 删除自定义模块
                    </button>
                  )}
                </div>
                <button
                  disabled={saving}
                  onClick={() => void handleSave()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-indigo-500 hover:bg-indigo-400 text-white font-semibold text-xs cursor-pointer disabled:opacity-50"
                >
                  {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                  {creating ? "创建并写入数据库" : "保存修改到数据库"}
                </button>
              </div>
            </div>
          </div>
        ) : (
          /* View 2: Live Merged Workflow Skill Preview */
          <div className="flex-1 flex flex-col overflow-hidden p-5 space-y-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-3 shrink-0">
              <div className="flex flex-wrap items-center gap-1.5">
                {WORKFLOW_CATALOG.filter((w) => w.id !== "freeform").map((w) => (
                  <button
                    key={w.id}
                    onClick={() => setPreviewWf(w.id)}
                    className={`px-3 py-1.5 rounded-lg border text-xs font-medium cursor-pointer transition ${
                      previewWf === w.id
                        ? "border-emerald-400/70 bg-emerald-500/18 text-emerald-200 font-bold"
                        : "opacity-70 hover:opacity-100"
                    }`}
                    style={previewWf !== w.id ? { borderColor: "var(--studio-border)" } : undefined}
                  >
                    {w.shortName}
                  </button>
                ))}
                <label className="ml-2 inline-flex items-center gap-1.5 text-[11px] opacity-80 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={previewFull}
                    onChange={(e) => setPreviewFull(e.target.checked)}
                  />
                  展开并入所有深度模块（?full=1）
                </label>
              </div>

              <div className="flex items-center gap-2">
                <button
                  onClick={() =>
                    void copyText(
                      "url",
                      `${baseUrl}/skills/${previewWf}.md${previewFull ? "?full=1" : ""}`,
                    )
                  }
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-cyan-500/40 bg-cyan-500/12 hover:bg-cyan-500/22 text-cyan-300 text-[11px] font-mono cursor-pointer"
                >
                  {copiedKey === "url" ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  复制公网 Skill URL
                </button>
                {previewData && (
                  <button
                    onClick={() => void copyText("md", previewData.markdown)}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-indigo-500 hover:bg-indigo-400 text-white text-[11px] font-semibold cursor-pointer"
                  >
                    {copiedKey === "md" ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    复制完整融合 Markdown
                  </button>
                )}
              </div>
            </div>

            {previewData && (
              <div className="flex flex-wrap items-center gap-2 text-[11px] shrink-0">
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300">
                  <Sparkles className="w-3 h-3" />
                  已去重融合 {previewData.coreModules.length} 个核心模块
                </span>
                <span className="px-2 py-0.5 rounded bg-amber-500/15 text-amber-300">
                  挂载 {previewData.deepModules.length} 个按需深度模块（AI 调 skill_get 随时查）
                </span>
                <span className="px-2 py-0.5 rounded bg-white/10 font-mono opacity-75">
                  总计 {previewData.charCount.toLocaleString()} 字符
                </span>
              </div>
            )}

            <div className="flex-1 min-h-0 rounded-xl border overflow-hidden" style={inputStyle}>
              {previewLoading || !previewData ? (
                <div className="h-full flex items-center justify-center gap-2 opacity-60">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  正在从 SQLite 实时编译融合工作流手册...
                </div>
              ) : (
                <pre className="h-full overflow-y-auto p-4 font-mono text-xs leading-relaxed whitespace-pre-wrap break-words opacity-90">
                  {previewData.markdown}
                </pre>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
