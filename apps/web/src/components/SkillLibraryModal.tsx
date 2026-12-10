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
  const fieldCls =
    "w-full rounded-xl px-3 py-1.5 border border-[#9FD8FF] bg-[#F4FAFF] text-xs text-[#2B3B5E]";

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 bg-[#2B3B5E]/35 backdrop-blur-xs flex items-center justify-center p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-6xl h-[88vh] rounded-2xl border border-[#9FD8FF] bg-white ba-shadow-md overflow-hidden flex flex-col text-[#2B3B5E]"
      >
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-[#9FD8FF]/70 flex flex-wrap items-center justify-between gap-3 shrink-0 bg-white">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-[#EAF6FF] border border-[#9FD8FF] flex items-center justify-center text-[#128AFA]">
              <BookOpen className="w-4 h-4" />
            </div>
            <div>
              <h2 className="font-bold text-sm">
                Skill 数据库知识库（{skills.filter((s) => s.enabled).length}/{skills.length} 已启用）
              </h2>
              <p className="text-[11px] text-[#62789B]">
                所有高星 Skill 已去重精炼并存入服务器 SQLite，AI 通过 MCP（skill_list / skill_search / skill_get）与 /skills/*.md 实时读取
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <div className="flex rounded-xl border border-[#9FD8FF] bg-[#F4FAFF] p-0.5 text-xs">
              <button
                onClick={() => setView("modules")}
                className={`px-3 py-1 rounded-lg font-bold cursor-pointer transition ${
                  view === "modules"
                    ? "bg-[#128AFA] text-white shadow-2xs"
                    : "text-[#62789B] hover:text-[#2B3B5E]"
                }`}
              >
                原子模块管理
              </button>
              <button
                onClick={() => setView("preview")}
                className={`px-3 py-1 rounded-lg font-bold inline-flex items-center gap-1 cursor-pointer transition ${
                  view === "preview"
                    ? "bg-[#128AFA] text-white shadow-2xs"
                    : "text-[#62789B] hover:text-[#2B3B5E]"
                }`}
              >
                <Eye className="w-3.5 h-3.5" />
                融合工作流手册预览
              </button>
            </div>
            <button
              onClick={onClose}
              className="p-1.5 rounded-lg text-[#62789B] hover:text-[#2B3B5E] hover:bg-[#EAF6FF] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Toast banner */}
        {toastMsg && (
          <div
            className={`px-5 py-2 text-xs font-semibold border-b shrink-0 ${
              toastMsg.tone === "ok"
                ? "bg-[#EAF6FF] border-[#9FD8FF] text-[#128AFA]"
                : "bg-[#FFF1F5] border-[#FF8FAB] text-[#B8325A]"
            }`}
          >
            {toastMsg.text}
          </div>
        )}

        {/* View 1: Modules CRUD */}
        {view === "modules" ? (
          <div className="flex-1 flex overflow-hidden">
            {/* Left List */}
            <div className="w-80 shrink-0 border-r border-[#9FD8FF]/70 bg-[#F4FAFF] flex flex-col overflow-hidden">
              <div className="p-3 space-y-2 border-b border-[#9FD8FF]/70 bg-white">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-[#4FB3FF] absolute left-2.5 top-2" />
                  <input
                    type="text"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="搜索 Skill 名称 / 来源 / 关键词..."
                    className="w-full pl-8 pr-2.5 py-1.5 rounded-xl border border-[#9FD8FF] bg-[#F4FAFF] text-xs text-[#2B3B5E]"
                  />
                </div>
                <div className="flex flex-wrap gap-1">
                  {Object.entries(CATEGORY_LABELS).map(([k, label]) => (
                    <button
                      key={k}
                      onClick={() => setCatFilter(k)}
                      className={`px-2 py-0.5 rounded-md text-[10px] cursor-pointer transition ${
                        catFilter === k
                          ? "bg-[#128AFA] text-white font-bold"
                          : "bg-[#F4FAFF] text-[#62789B] hover:text-[#2B3B5E] hover:bg-[#EAF6FF]"
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex-1 overflow-y-auto p-2.5 space-y-1.5">
                {loading ? (
                  <div className="py-10 text-center text-xs text-[#62789B] flex items-center justify-center gap-2">
                    <Loader2 className="w-4 h-4 animate-spin text-[#128AFA]" />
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
                            ? "border-[#128AFA] bg-[#EAF6FF] ba-shadow-sm"
                            : "border-[#9FD8FF]/70 bg-white hover:border-[#4FB3FF]"
                        } ${!item.enabled ? "opacity-55" : ""}`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="font-bold text-xs text-[#2B3B5E] leading-snug">
                            {item.title}
                          </div>
                          <button
                            type="button"
                            onClick={(e) => void handleToggleEnabled(item, e)}
                            title={item.enabled ? "点击停用此模块" : "点击启用此模块"}
                            className={`shrink-0 px-1.5 py-0.5 rounded-full text-[9px] font-bold cursor-pointer ${
                              item.enabled
                                ? "bg-[#EAF6FF] text-[#128AFA] border border-[#9FD8FF]"
                                : "bg-[#F4FAFF] text-[#62789B] border border-[#9FD8FF]/50"
                            }`}
                          >
                            {item.enabled ? "已启用" : "已停用"}
                          </button>
                        </div>
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span
                            className={`px-1.5 py-0.2 rounded-md text-[9px] font-bold ${
                              item.tier === "core"
                                ? "bg-[#EAF6FF] text-[#128AFA]"
                                : "bg-[#FFF9E3] text-[#9C6C00]"
                            }`}
                          >
                            {item.tier === "core" ? "核心融合" : "按需深度"}
                          </span>
                          <span className="text-[10px] font-mono text-[#62789B] truncate">
                            {item.slug}
                          </span>
                        </div>
                        <div className="text-[10px] text-[#62789B] truncate">
                          {item.sourceAttribution}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              <div className="p-2.5 border-t border-[#9FD8FF]/70 bg-white flex items-center gap-2 shrink-0">
                <button
                  onClick={startCreateNew}
                  className="flex-1 py-1.5 px-2.5 rounded-xl bg-[#128AFA] hover:bg-[#0B78E5] text-white text-xs font-bold inline-flex items-center justify-center gap-1 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" /> 导入新 Skill
                </button>
                <button
                  onClick={() => void handleResetBuiltin()}
                  title="恢复/同步内置高星精炼种子库（保留自建模块）"
                  className="py-1.5 px-2.5 rounded-xl border border-[#9FD8FF] bg-white hover:bg-[#EAF6FF] text-[#128AFA] text-xs inline-flex items-center gap-1 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {/* Right Editor */}
            <div className="flex-1 flex flex-col overflow-hidden p-5 space-y-3 text-xs bg-white">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-[10px] text-[#62789B] font-semibold mb-1">
                    模块标题
                  </label>
                  <input
                    type="text"
                    value={draft.title}
                    onChange={(e) => setDraft({ ...draft, title: e.target.value })}
                    placeholder="如：我的爆款口播钩子法则"
                    className={`${fieldCls} font-bold`}
                  />
                </div>
                <div>
                  <label className="block text-[10px] text-[#62789B] font-semibold mb-1">
                    唯一标识 Slug（AI 通过 skill_get 读取）
                  </label>
                  <input
                    type="text"
                    disabled={!creating}
                    value={draft.slug}
                    onChange={(e) => setDraft({ ...draft, slug: e.target.value })}
                    placeholder="留空自动生成"
                    className={`${fieldCls} font-mono disabled:opacity-55`}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block text-[10px] text-[#62789B] font-semibold mb-1">分类</label>
                  <select
                    value={draft.category}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        category: e.target.value as SkillModuleItem["category"],
                      })
                    }
                    className={fieldCls}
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
                  <label className="block text-[10px] text-[#62789B] font-semibold mb-1">
                    加载层级
                  </label>
                  <select
                    value={draft.tier}
                    onChange={(e) =>
                      setDraft({ ...draft, tier: e.target.value as "core" | "deep" })
                    }
                    className={fieldCls}
                  >
                    <option value="core">核心融合（自动拼进主手册）</option>
                    <option value="deep">按需深度（AI 调 skill_get 拉取）</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[10px] text-[#62789B] font-semibold mb-1">
                    拼装顺序权重
                  </label>
                  <input
                    type="number"
                    value={draft.priority}
                    onChange={(e) => setDraft({ ...draft, priority: Number(e.target.value) || 50 })}
                    className={`${fieldCls} font-mono`}
                  />
                </div>
                <div>
                  <label className="block text-[10px] text-[#62789B] font-semibold mb-1">
                    来源归属
                  </label>
                  <input
                    type="text"
                    value={draft.sourceAttribution}
                    onChange={(e) => setDraft({ ...draft, sourceAttribution: e.target.value })}
                    placeholder="如 GitHub 仓库或自研"
                    className={fieldCls}
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[10px] text-[#62789B] font-semibold">绑定工作流：</span>
                {WORKFLOW_BIND_OPTIONS.map((opt) => {
                  const active = draft.workflows.includes(opt.id);
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => toggleWorkflowBinding(opt.id)}
                      className={`px-2.5 py-0.5 rounded-full text-[10px] border cursor-pointer transition ${
                        active
                          ? "bg-[#EAF6FF] border-[#128AFA] text-[#128AFA] font-bold"
                          : "bg-white border-[#9FD8FF]/70 text-[#62789B] hover:text-[#2B3B5E]"
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>

              <div>
                <label className="block text-[10px] text-[#62789B] font-semibold mb-1">
                  一句话摘要（显示在 AI 按需目录中）
                </label>
                <input
                  type="text"
                  value={draft.summary}
                  onChange={(e) => setDraft({ ...draft, summary: e.target.value })}
                  placeholder="说明此模块解决什么问题、何时应读取"
                  className={fieldCls}
                />
              </div>

              <div className="flex-1 flex flex-col min-h-0">
                <label className="block text-[10px] text-[#62789B] font-semibold mb-1">
                  精炼 Markdown 细则（AI 实际读取并执行的指令正文）
                </label>
                <textarea
                  value={draft.contentMd}
                  onChange={(e) => setDraft({ ...draft, contentMd: e.target.value })}
                  className="flex-1 w-full rounded-xl p-3 border border-[#9FD8FF] bg-[#F4FAFF] font-mono text-xs text-[#2B3B5E] leading-relaxed resize-none"
                />
              </div>

              <div className="flex items-center justify-between pt-1 shrink-0">
                <div>
                  {!creating && selectedItem && !selectedItem.isBuiltin && (
                    <button
                      onClick={() => void handleDelete()}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-[#FF8FAB] bg-[#FFF1F5] hover:bg-[#FFE3EC] text-[#D6557A] font-semibold text-xs cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" /> 删除自定义模块
                    </button>
                  )}
                </div>
                <button
                  disabled={saving}
                  onClick={() => void handleSave()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#128AFA] hover:bg-[#0B78E5] text-white font-bold text-xs cursor-pointer disabled:opacity-50 shadow-xs"
                >
                  {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                  {creating ? "创建并写入数据库" : "保存修改到数据库"}
                </button>
              </div>
            </div>
          </div>
        ) : (
          /* View 2: Live Merged Workflow Skill Preview */
          <div className="flex-1 flex flex-col overflow-hidden p-5 space-y-3 text-xs bg-[#F4FAFF]">
            <div className="flex flex-wrap items-center justify-between gap-3 shrink-0">
              <div className="flex flex-wrap items-center gap-1.5">
                {WORKFLOW_CATALOG.filter((w) => w.id !== "freeform").map((w) => (
                  <button
                    key={w.id}
                    onClick={() => setPreviewWf(w.id)}
                    className={`px-3 py-1.5 rounded-xl border text-xs font-bold cursor-pointer transition ${
                      previewWf === w.id
                        ? "border-[#128AFA] bg-[#EAF6FF] text-[#128AFA]"
                        : "border-[#9FD8FF]/75 bg-white text-[#62789B] hover:text-[#2B3B5E]"
                    }`}
                  >
                    {w.shortName}
                  </button>
                ))}
                <label className="ml-2 inline-flex items-center gap-1.5 text-[11px] text-[#62789B] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={previewFull}
                    onChange={(e) => setPreviewFull(e.target.checked)}
                    className="accent-[#128AFA]"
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
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-[#9FD8FF] bg-white hover:bg-[#EAF6FF] text-[#128AFA] text-[11px] font-mono font-semibold cursor-pointer"
                >
                  {copiedKey === "url" ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  复制公网 Skill URL
                </button>
                {previewData && (
                  <button
                    onClick={() => void copyText("md", previewData.markdown)}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-[#128AFA] hover:bg-[#0B78E5] text-white text-[11px] font-bold cursor-pointer"
                  >
                    {copiedKey === "md" ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    复制完整融合 Markdown
                  </button>
                )}
              </div>
            </div>

            {previewData && (
              <div className="flex flex-wrap items-center gap-2 text-[11px] shrink-0">
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#EAF6FF] border border-[#9FD8FF] text-[#128AFA] font-bold">
                  <Sparkles className="w-3 h-3" />
                  已去重融合 {previewData.coreModules.length} 个核心模块
                </span>
                <span className="px-2.5 py-0.5 rounded-full bg-[#FFF9E3] border border-[#FFC93F] text-[#9C6C00] font-semibold">
                  挂载 {previewData.deepModules.length} 个按需深度模块（AI 调 skill_get 随时查）
                </span>
                <span className="px-2.5 py-0.5 rounded-full bg-white border border-[#9FD8FF]/70 font-mono text-[#62789B]">
                  总计 {previewData.charCount.toLocaleString()} 字符
                </span>
              </div>
            )}

            <div className="flex-1 min-h-0 rounded-2xl border border-[#9FD8FF] bg-white overflow-hidden ba-shadow-sm">
              {previewLoading || !previewData ? (
                <div className="h-full flex items-center justify-center gap-2 text-[#62789B]">
                  <Loader2 className="w-4 h-4 animate-spin text-[#128AFA]" />
                  正在从 SQLite 实时编译融合工作流手册...
                </div>
              ) : (
                <pre className="h-full overflow-y-auto p-4 font-mono text-xs text-[#2B3B5E] leading-relaxed whitespace-pre-wrap break-words">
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
