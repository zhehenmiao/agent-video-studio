import React, { useMemo, useState } from "react";
import {
  Check,
  Copy,
  Download,
  Eye,
  FileText,
  Folder,
  FolderOpen,
  FolderPlus,
  ImagePlus,
  Layers,
  Loader2,
  Pencil,
  Play,
  Plus,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import type { TimelineProject, VideoCollection, WorkflowId } from "@studio/schema";
import {
  studioApi,
  type ProjectSummary,
  type VideoCollectionSummary,
} from "../api";
import { VideoCoverManagerModal } from "./VideoCoverManagerModal";
import { VideoPublishCopyModal } from "./VideoPublishCopyModal";

interface CollectionManagerModalProps {
  collections: VideoCollectionSummary[];
  projects: ProjectSummary[];
  currentProjectId: string | null;
  onSelectProject: (projectId: string) => void;
  onProjectCreated: (project: TimelineProject, collection: VideoCollection | null) => void;
  onProjectDeleted?: (projectId: string) => Promise<void>;
  onCollectionsChanged: () => Promise<void>;
  onToast: (text: string, tone?: "info" | "agent" | "error") => void;
  onClose: () => void;
}

const PRESET_SPECS = [
  { label: "16:9 横屏 1080p", w: 1920, h: 1080 },
  { label: "4:3 科普 1440×1080", w: 1440, h: 1080 },
  { label: "9:16 竖屏 1080×1920", w: 1080, h: 1920 },
  { label: "3:4 小红书 1080×1440", w: 1080, h: 1440 },
  { label: "16:9 4K 3840×2160", w: 3840, h: 2160 },
];

const WORKFLOW_OPTS: Array<{ id: WorkflowId; label: string }> = [
  { id: "freeform", label: "自由创作" },
  { id: "talking-head", label: "口播 / 科普解说" },
  { id: "product-promo", label: "产品宣传片" },
  { id: "short-viral", label: "竖屏爆款 / 电商" },
  { id: "data-story", label: "数据故事 / 图表" },
  { id: "ai-drama", label: "AI 漫剧 / 剧情" },
  { id: "video-recap", label: "视频复刻 / 混剪" },
];

const COLOR_OPTS = ["#128AFA", "#FF8FAB", "#16A34A", "#F59E0B", "#8B5CF6", "#06B6D4"];

export const CollectionManagerModal: React.FC<CollectionManagerModalProps> = ({
  collections,
  projects,
  currentProjectId,
  onSelectProject,
  onProjectCreated,
  onProjectDeleted,
  onCollectionsChanged,
  onToast,
  onClose,
}) => {
  const activeProj = projects.find((p) => p.id === currentProjectId);
  const [selectedScope, setSelectedScope] = useState<string>(
    activeProj?.collectionId || "all",
  );
  const [showColForm, setShowColForm] = useState<"create" | "edit" | null>(null);
  const [colName, setColName] = useState("");
  const [colDesc, setColDesc] = useState("");
  const [colColor, setColColor] = useState("#128AFA");
  const [colWidth, setColWidth] = useState(1920);
  const [colHeight, setColHeight] = useState(1080);
  const [colFps, setColFps] = useState(30);
  const [colWorkflow, setColWorkflow] = useState<WorkflowId>("freeform");
  const [savingCol, setSavingCol] = useState(false);

  const [newEpName, setNewEpName] = useState("");
  const [creatingEp, setCreatingEp] = useState(false);
  const [movingProjId, setMovingProjId] = useState<string | null>(null);
  const [editingProjId, setEditingProjId] = useState<string | null>(null);
  const [editProjName, setEditProjName] = useState("");
  const [editProjEp, setEditProjEp] = useState("");
  const [savingProjId, setSavingProjId] = useState<string | null>(null);
  const [deletingProjId, setDeletingProjId] = useState<string | null>(null);
  const [coverManagerProject, setCoverManagerProject] = useState<ProjectSummary | null>(null);
  const [publishCopyProject, setPublishCopyProject] = useState<ProjectSummary | null>(null);
  const [previewCover, setPreviewCover] = useState<{ name: string; url: string } | null>(null);

  const selectedCollection = useMemo(
    () => collections.find((c) => c.id === selectedScope) ?? null,
    [collections, selectedScope],
  );

  const ungroupedCount = useMemo(
    () => projects.filter((p) => !p.collectionId).length,
    [projects],
  );

  const filteredProjects = useMemo(() => {
    if (selectedScope === "all") return projects;
    if (selectedScope === "ungrouped") return projects.filter((p) => !p.collectionId);
    return projects.filter((p) => p.collectionId === selectedScope);
  }, [projects, selectedScope]);

  const openCreateCollection = () => {
    setColName("");
    setColDesc("");
    setColColor("#128AFA");
    setColWidth(1440);
    setColHeight(1080);
    setColFps(60);
    setColWorkflow("talking-head");
    setShowColForm("create");
  };

  const openEditCollection = (c: VideoCollectionSummary) => {
    setSelectedScope(c.id);
    setColName(c.name);
    setColDesc(c.description);
    setColColor(c.color || "#128AFA");
    setColWidth(c.defaultWidth);
    setColHeight(c.defaultHeight);
    setColFps(c.defaultFps);
    setColWorkflow(c.defaultWorkflowId);
    setShowColForm("edit");
  };

  const handleSaveCollection = async () => {
    if (!colName.trim()) return;
    setSavingCol(true);
    try {
      if (showColForm === "create") {
        const res = await studioApi.createCollection({
          name: colName.trim(),
          description: colDesc.trim(),
          color: colColor,
          defaultWidth: colWidth,
          defaultHeight: colHeight,
          defaultFps: colFps,
          defaultWorkflowId: colWorkflow,
        });
        await onCollectionsChanged();
        setSelectedScope(res.collection.id);
        setShowColForm(null);
        onToast(`已创建合集「${res.collection.name}」`, "info");
      } else if (showColForm === "edit" && selectedCollection) {
        const res = await studioApi.updateCollection(selectedCollection.id, {
          name: colName.trim(),
          description: colDesc.trim(),
          color: colColor,
          defaultWidth: colWidth,
          defaultHeight: colHeight,
          defaultFps: colFps,
          defaultWorkflowId: colWorkflow,
        });
        await onCollectionsChanged();
        setShowColForm(null);
        onToast(`已更新合集「${res.collection.name}」预设`, "info");
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : "保存合集失败", "error");
    } finally {
      setSavingCol(false);
    }
  };

  const handleDeleteCollection = async (c: VideoCollectionSummary) => {
    if (
      !window.confirm(
        `确定解散合集「${c.name}」吗？\n\n安全保障：合集内的 ${c.projectCount} 个视频不会被删除，会安全移回「未分组」，且视频已用到的共享素材会自动保留进对应视频中。`,
      )
    ) {
      return;
    }
    try {
      await studioApi.deleteCollection(c.id);
      await onCollectionsChanged();
      setSelectedScope("all");
      onToast(`已解散合集「${c.name}」，所有视频已安全保留至「未分组」`, "info");
    } catch (err) {
      onToast(err instanceof Error ? err.message : "解散合集失败", "error");
    }
  };

  const handleCreateEpisode = async () => {
    const trimmed = newEpName.trim();
    const fallbackName = selectedCollection
      ? `${selectedCollection.name} · EP${String(selectedCollection.projectCount + 1).padStart(2, "0")}`
      : `新建视频 ${projects.length + 1}`;
    setCreatingEp(true);
    try {
      const res = await studioApi.createProject({
        name: trimmed || fallbackName,
        collectionId: selectedCollection ? selectedCollection.id : null,
      });
      setNewEpName("");
      await onCollectionsChanged();
      onProjectCreated(res.project, res.collection ?? null);
      onToast(
        selectedCollection
          ? `已在「${selectedCollection.name}」新建分集「${res.project.name}」（已自动继承画幅/帧率与共享素材）`
          : `已新建视频「${res.project.name}」`,
        "info",
      );
      onClose();
    } catch (err) {
      onToast(err instanceof Error ? err.message : "新建分集失败", "error");
    } finally {
      setCreatingEp(false);
    }
  };

  const handleMoveProject = async (projectId: string, nextColId: string) => {
    setMovingProjId(projectId);
    try {
      await studioApi.assignProjectCollection(projectId, nextColId || null);
      await onCollectionsChanged();
      onToast(nextColId ? "已移入目标合集" : "已移回「未分组」", "info");
    } catch (err) {
      onToast(err instanceof Error ? err.message : "移动合集失败", "error");
    } finally {
      setMovingProjId(null);
    }
  };

  const startEditProject = (p: ProjectSummary) => {
    setEditingProjId(p.id);
    setEditProjName(p.name);
    setEditProjEp(p.episodeNumber ? String(p.episodeNumber) : "");
  };

  const handleSaveProject = async (p: ProjectSummary) => {
    const trimmedName = editProjName.trim();
    if (!trimmedName) return;
    setSavingProjId(p.id);
    try {
      if (trimmedName !== p.name) {
        await studioApi.applyOperation(
          p.id,
          { type: "project.updateMeta", name: trimmedName },
          "ui_rename_project",
        );
      }
      if (p.collectionId) {
        const parsedEp = editProjEp.trim() ? Math.max(1, Math.round(Number(editProjEp))) : null;
        const nextEp = parsedEp && Number.isFinite(parsedEp) ? parsedEp : null;
        if (nextEp !== (p.episodeNumber ?? null)) {
          await studioApi.assignProjectCollection(p.id, p.collectionId, nextEp);
        }
      }
      setEditingProjId(null);
      await onCollectionsChanged();
      onToast(`已更新视频「${trimmedName}」`, "info");
    } catch (err) {
      onToast(err instanceof Error ? err.message : "保存视频修改失败", "error");
    } finally {
      setSavingProjId(null);
    }
  };

  const handleDeleteProject = async (p: ProjectSummary) => {
    if (!window.confirm(`确定要永久删除视频工程「${p.name}」吗？\n\n此操作不可撤销（合集共享素材库中的素材不受影响）。`)) {
      return;
    }
    setDeletingProjId(p.id);
    try {
      await studioApi.deleteProject(p.id);
      if (onProjectDeleted) {
        await onProjectDeleted(p.id);
      } else {
        await onCollectionsChanged();
      }
      onToast(`已删除视频「${p.name}」`, "info");
    } catch (err) {
      onToast(err instanceof Error ? err.message : "删除视频失败", "error");
    } finally {
      setDeletingProjId(null);
    }
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 bg-[var(--ba-backdrop)] backdrop-blur-xs flex items-center justify-center p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-5xl h-[82vh] rounded-2xl border border-[var(--ba-border)] bg-[var(--ba-panel)] ba-shadow-md flex flex-col overflow-hidden text-[var(--ba-text)]"
      >
        {/* Modal Header */}
        <div className="px-5 py-3.5 border-b border-[var(--ba-border)] flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-[var(--ba-soft)] border border-[var(--ba-border)] flex items-center justify-center text-[var(--ba-blue-text)]">
              <Layers className="w-4 h-4" />
            </div>
            <div>
              <h2 className="font-bold text-[0.9375rem]">视频合集与分集管理</h2>
              <p className="text-xs text-[var(--ba-muted)]">
                不同系列按合集收纳；同合集自动共享立绘 / BGM 公共素材库与默认画幅帧率
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-[var(--ba-muted)] hover:text-[var(--ba-text)] hover:bg-[var(--ba-soft)] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body: Left Collection Sidebar + Right Episode List */}
        <div className="flex-1 flex overflow-hidden">
          {/* Left: Collections List */}
          <aside className="w-64 shrink-0 border-r border-[var(--ba-border)] bg-[var(--ba-panel-2)] flex flex-col overflow-hidden">
            <div className="flex-1 overflow-y-auto p-3 space-y-1.5">
              <button
                onClick={() => {
                  setSelectedScope("all");
                  setShowColForm(null);
                }}
                className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-sm font-semibold transition cursor-pointer ${
                  selectedScope === "all"
                    ? "bg-[var(--ba-soft)] text-[var(--ba-blue-text)] border border-[var(--ba-primary)]"
                    : "text-[var(--ba-text)] hover:bg-[var(--ba-panel)] border border-transparent"
                }`}
              >
                <span className="flex items-center gap-2 truncate">
                  <FolderOpen className="w-4 h-4 text-[var(--ba-icon)] shrink-0" />
                  全部视频
                </span>
                <span className="text-xs font-mono text-[var(--ba-muted)]">{projects.length}</span>
              </button>

              <button
                onClick={() => {
                  setSelectedScope("ungrouped");
                  setShowColForm(null);
                }}
                className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-sm font-semibold transition cursor-pointer ${
                  selectedScope === "ungrouped"
                    ? "bg-[var(--ba-soft)] text-[var(--ba-blue-text)] border border-[var(--ba-primary)]"
                    : "text-[var(--ba-text)] hover:bg-[var(--ba-panel)] border border-transparent"
                }`}
              >
                <span className="flex items-center gap-2 truncate">
                  <Folder className="w-4 h-4 text-[var(--ba-muted)] shrink-0" />
                  未分组
                </span>
                <span className="text-xs font-mono text-[var(--ba-muted)]">{ungroupedCount}</span>
              </button>

              <div className="pt-2 pb-1 px-2 text-xs font-bold text-[var(--ba-muted)] flex items-center justify-between">
                <span>我的系列合集 ({collections.length})</span>
              </div>

              {collections.length === 0 ? (
                <div className="px-3 py-4 text-xs text-[var(--ba-muted)] bg-[var(--ba-panel)] rounded-xl border border-dashed border-[var(--ba-border)] text-center leading-relaxed">
                  还没有合集。点击下方新建一个（例如「玲纱×和纱科普」），即可全系列共享立绘和 BGM！
                </div>
              ) : (
                collections.map((c) => {
                  const active = selectedScope === c.id;
                  return (
                    <div
                      key={c.id}
                      onClick={() => {
                        setSelectedScope(c.id);
                        setShowColForm(null);
                      }}
                      className={`group w-full text-left px-3 py-2 rounded-xl transition cursor-pointer border space-y-0.5 ${
                        active
                          ? "bg-[var(--ba-soft)] text-[var(--ba-blue-text)] border-[var(--ba-primary)]"
                          : "bg-[var(--ba-panel)] text-[var(--ba-text)] border-[var(--ba-border)] hover:border-[var(--ba-primary)]"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1.5">
                        <span className="flex items-center gap-2 min-w-0 font-bold text-sm truncate">
                          <span
                            className="w-2.5 h-2.5 rounded-full shrink-0"
                            style={{ backgroundColor: c.color || "#128AFA" }}
                          />
                          <span className="truncate">{c.name}</span>
                        </span>
                        <div className="flex items-center gap-0.5 shrink-0">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              openEditCollection(c);
                            }}
                            title="编辑合集名称与预设"
                            className="p-1 rounded-md text-[var(--ba-muted)] hover:text-[var(--ba-blue-text)] hover:bg-[var(--ba-panel-2)] cursor-pointer"
                          >
                            <Pencil className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              void handleDeleteCollection(c);
                            }}
                            title="解散合集（不删除视频）"
                            className="p-1 rounded-md text-[var(--ba-muted)] hover:text-[var(--ba-pink-text)] hover:bg-[var(--ba-pink-bg)] cursor-pointer"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                          <span className="text-xs font-mono text-[var(--ba-muted)] pl-1">
                            {c.projectCount}
                          </span>
                        </div>
                      </div>
                      <div className="text-xs text-[var(--ba-muted)] font-mono flex items-center justify-between pl-4">
                        <span>
                          {c.defaultWidth}×{c.defaultHeight} · {c.defaultFps}fps
                        </span>
                        {c.sharedAssetCount > 0 && <span>{c.sharedAssetCount} 共享</span>}
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            <div className="p-3 border-t border-[var(--ba-border)] bg-[var(--ba-panel)]">
              <button
                onClick={openCreateCollection}
                className="w-full py-2 px-3 rounded-xl bg-[var(--ba-primary)] hover:bg-[var(--ba-primary-hover)] text-white text-sm font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer shadow-xs transition"
              >
                <FolderPlus className="w-4 h-4" />
                新建系列合集
              </button>
            </div>
          </aside>

          {/* Right: Collection Form or Episode Cards */}
          <div className="flex-1 flex flex-col overflow-hidden bg-[var(--ba-panel)]">
            {showColForm ? (
              <div className="flex-1 overflow-y-auto p-6 space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="font-bold text-base">
                    {showColForm === "create" ? "新建系列合集" : `编辑合集「${selectedCollection?.name}」`}
                  </h3>
                  <button
                    onClick={() => setShowColForm(null)}
                    className="text-xs text-[var(--ba-muted)] hover:text-[var(--ba-text)] cursor-pointer"
                  >
                    取消
                  </button>
                </div>

                <div className="space-y-3 max-w-xl">
                  <div>
                    <label className="block text-xs font-bold text-[var(--ba-muted)] mb-1">
                      合集名称 *
                    </label>
                    <input
                      type="text"
                      value={colName}
                      onChange={(e) => setColName(e.target.value)}
                      placeholder="例如：玲纱×和纱双人科普、产品宣传片系列"
                      className="w-full rounded-xl px-3 py-2 border border-[var(--ba-border)] bg-[var(--ba-elevated)] text-sm text-[var(--ba-text)]"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-[var(--ba-muted)] mb-1">
                      合集简介（可选）
                    </label>
                    <input
                      type="text"
                      value={colDesc}
                      onChange={(e) => setColDesc(e.target.value)}
                      placeholder="例如：4:3 60fps 漫才科普，共享立绘和常驻 BGM"
                      className="w-full rounded-xl px-3 py-2 border border-[var(--ba-border)] bg-[var(--ba-elevated)] text-sm text-[var(--ba-text)]"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-[var(--ba-muted)] mb-1">
                      默认画幅规格（新建本合集分集时自动继承）
                    </label>
                    <div className="flex flex-wrap gap-1.5 mb-2">
                      {PRESET_SPECS.map((sp) => (
                        <button
                          key={sp.label}
                          type="button"
                          onClick={() => {
                            setColWidth(sp.w);
                            setColHeight(sp.h);
                          }}
                          className={`px-2.5 py-1 rounded-lg border text-xs font-semibold cursor-pointer ${
                            colWidth === sp.w && colHeight === sp.h
                              ? "border-[var(--ba-primary)] bg-[var(--ba-soft)] text-[var(--ba-blue-text)]"
                              : "border-[var(--ba-border)] bg-[var(--ba-panel-2)] text-[var(--ba-muted)] hover:text-[var(--ba-text)]"
                          }`}
                        >
                          {sp.label}
                        </button>
                      ))}
                    </div>
                    <div className="grid grid-cols-3 gap-2">
                      <div>
                        <span className="text-xs text-[var(--ba-muted)]">宽 (px)</span>
                        <input
                          type="number"
                          value={colWidth}
                          onChange={(e) => setColWidth(Number(e.target.value) || 1920)}
                          className="w-full rounded-lg px-2.5 py-1.5 border border-[var(--ba-border)] bg-[var(--ba-elevated)] text-sm font-mono"
                        />
                      </div>
                      <div>
                        <span className="text-xs text-[var(--ba-muted)]">高 (px)</span>
                        <input
                          type="number"
                          value={colHeight}
                          onChange={(e) => setColHeight(Number(e.target.value) || 1080)}
                          className="w-full rounded-lg px-2.5 py-1.5 border border-[var(--ba-border)] bg-[var(--ba-elevated)] text-sm font-mono"
                        />
                      </div>
                      <div>
                        <span className="text-xs text-[var(--ba-muted)]">帧率 (fps)</span>
                        <select
                          value={colFps}
                          onChange={(e) => setColFps(Number(e.target.value))}
                          className="w-full rounded-lg px-2.5 py-1.5 border border-[var(--ba-border)] bg-[var(--ba-elevated)] text-sm font-mono"
                        >
                          <option value={24}>24 fps</option>
                          <option value={30}>30 fps</option>
                          <option value={60}>60 fps</option>
                        </select>
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-bold text-[var(--ba-muted)] mb-1">
                        默认工作流
                      </label>
                      <select
                        value={colWorkflow}
                        onChange={(e) => setColWorkflow(e.target.value as WorkflowId)}
                        className="w-full rounded-lg px-2.5 py-1.5 border border-[var(--ba-border)] bg-[var(--ba-elevated)] text-sm"
                      >
                        {WORKFLOW_OPTS.map((w) => (
                          <option key={w.id} value={w.id}>
                            {w.label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-[var(--ba-muted)] mb-1">
                        合集标识色
                      </label>
                      <div className="flex items-center gap-2 pt-1">
                        {COLOR_OPTS.map((c) => (
                          <button
                            key={c}
                            type="button"
                            onClick={() => setColColor(c)}
                            className={`w-6 h-6 rounded-full cursor-pointer border-2 transition ${
                              colColor === c ? "border-[var(--ba-text)] scale-110" : "border-transparent"
                            }`}
                            style={{ backgroundColor: c }}
                          />
                        ))}
                      </div>
                    </div>
                  </div>

                  <div className="pt-2 flex items-center gap-2">
                    <button
                      disabled={savingCol || !colName.trim()}
                      onClick={() => void handleSaveCollection()}
                      className="px-4 py-2 rounded-xl bg-[var(--ba-primary)] hover:bg-[var(--ba-primary-hover)] text-white text-sm font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                    >
                      {savingCol ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
                      {showColForm === "create" ? "创建合集" : "保存修改"}
                    </button>
                    <button
                      onClick={() => setShowColForm(null)}
                      className="px-3.5 py-2 rounded-xl border border-[var(--ba-border)] bg-[var(--ba-panel-2)] text-sm font-semibold cursor-pointer"
                    >
                      取消
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <>
                {/* Right Pane Header */}
                <div className="px-5 py-3.5 border-b border-[var(--ba-border)] bg-[var(--ba-panel-2)] flex flex-wrap items-center justify-between gap-2 shrink-0">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      {selectedCollection && (
                        <span
                          className="w-3 h-3 rounded-full shrink-0"
                          style={{ backgroundColor: selectedCollection.color || "#128AFA" }}
                        />
                      )}
                      <h3 className="font-bold text-[0.9375rem] truncate">
                        {selectedCollection
                          ? selectedCollection.name
                          : selectedScope === "ungrouped"
                            ? "未分组视频"
                            : "全部视频工程"}
                      </h3>
                      <span className="px-2 py-0.5 rounded-full bg-[var(--ba-soft)] border border-[var(--ba-border)] text-xs font-mono font-bold text-[var(--ba-blue-text)]">
                        {filteredProjects.length} 个视频
                      </span>
                    </div>
                    {selectedCollection && (
                      <div className="text-xs text-[var(--ba-muted)] mt-0.5 flex flex-wrap items-center gap-2">
                        {selectedCollection.description && <span>{selectedCollection.description} ·</span>}
                        <span className="font-mono">
                          默认 {selectedCollection.defaultWidth}×{selectedCollection.defaultHeight} @ {selectedCollection.defaultFps}fps
                        </span>
                        <span>· {selectedCollection.sharedAssetCount} 个共享素材（进入任意分集可在左侧素材箱管理）</span>
                      </div>
                    )}
                  </div>

                  {selectedCollection && (
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        onClick={() => openEditCollection(selectedCollection)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[var(--ba-border)] bg-[var(--ba-panel)] hover:bg-[var(--ba-soft)] text-xs font-semibold cursor-pointer"
                      >
                        <Pencil className="w-3.5 h-3.5 text-[var(--ba-icon)]" />
                        编辑预设
                      </button>
                      <button
                        onClick={() => void handleDeleteCollection(selectedCollection)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[var(--ba-pink-border)] bg-[var(--ba-pink-bg)] hover:bg-[var(--ba-pink-hover)] text-[var(--ba-pink-text)] text-xs font-semibold cursor-pointer"
                        title="仅解散合集，绝不删除视频"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        解散合集
                      </button>
                    </div>
                  )}
                </div>

                {/* Quick Create Episode Bar */}
                <div className="px-5 py-3 border-b border-[var(--ba-border)] bg-[var(--ba-panel)] flex items-center gap-2 shrink-0">
                  <input
                    type="text"
                    value={newEpName}
                    onChange={(e) => setNewEpName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") void handleCreateEpisode();
                    }}
                    placeholder={
                      selectedCollection
                        ? `输入新分集名称（留空自动命名为「${selectedCollection.name} · EP${String(selectedCollection.projectCount + 1).padStart(2, "0")}」）`
                        : "输入新视频工程名称..."
                    }
                    className="flex-1 rounded-xl px-3 py-1.5 border border-[var(--ba-border)] bg-[var(--ba-elevated)] text-sm text-[var(--ba-text)]"
                  />
                  <button
                    disabled={creatingEp}
                    onClick={() => void handleCreateEpisode()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-[var(--ba-primary)] hover:bg-[var(--ba-primary-hover)] text-white text-sm font-bold whitespace-nowrap cursor-pointer disabled:opacity-50"
                  >
                    {creatingEp ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
                    {selectedCollection ? "在此合集新建分集" : "新建视频"}
                  </button>
                </div>

                {/* Episode Cards Grid */}
                <div className="flex-1 overflow-y-auto p-5 bg-[var(--ba-panel-2)]">
                  {filteredProjects.length === 0 ? (
                    <div className="h-48 flex flex-col items-center justify-center gap-2 text-sm text-[var(--ba-muted)] text-center">
                      <Sparkles className="w-6 h-6 text-[var(--ba-border-strong)]" />
                      <div>
                        {selectedCollection
                          ? "这个合集里还没有视频，可在上方新建分集，或从「全部视频 / 未分组」把已有视频移进来。"
                          : "当前分类下暂无视频工程。"}
                      </div>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      {filteredProjects.map((p) => {
                        const isCurrent = p.id === currentProjectId;
                        const durSec = Math.round(p.durationInFrames / Math.max(1, p.fps));
                        return (
                          <div
                            key={p.id}
                            className={`rounded-2xl border overflow-hidden flex flex-col justify-between transition ba-shadow-sm ${
                              isCurrent
                                ? "border-[var(--ba-primary)] bg-[var(--ba-soft)]/70"
                                : "border-[var(--ba-border)] bg-[var(--ba-panel)] hover:border-[var(--ba-primary)]"
                            }`}
                          >
                            {/* Video Cover Preview Strip */}
                            <div className="relative aspect-video bg-gradient-to-br from-[#DCEEFF] via-[#EDF6FF] to-[#CFE7FF] dark:from-[#122038] dark:via-[#162744] dark:to-[#0F1B30] border-b border-[var(--ba-border)]/70 overflow-hidden group">
                              {p.coverUrl ? (
                                <>
                                  <img
                                    src={p.coverUrl}
                                    alt={`${p.name} 配套封面`}
                                    loading="lazy"
                                    onClick={() => setCoverManagerProject(p)}
                                    className="w-full h-full object-cover cursor-pointer group-hover:scale-[1.02] transition"
                                  />
                                  <div className="absolute top-2 right-2 flex items-center gap-1 opacity-95">
                                    <button
                                      type="button"
                                      onClick={() => setPreviewCover({ name: p.name, url: p.coverUrl! })}
                                      title="查看当前主封面大图"
                                      className="p-1.5 rounded-lg bg-black/65 hover:bg-black/85 text-white backdrop-blur-xs cursor-pointer"
                                    >
                                      <Eye className="w-3.5 h-3.5" />
                                    </button>
                                    <a
                                      href={p.coverUrl}
                                      download={`${p.name}-cover.png`}
                                      target="_blank"
                                      rel="noreferrer"
                                      title="下载主封面"
                                      className="p-1.5 rounded-lg bg-black/65 hover:bg-black/85 text-white backdrop-blur-xs"
                                    >
                                      <Download className="w-3.5 h-3.5" />
                                    </a>
                                    <button
                                      type="button"
                                      onClick={() => setCoverManagerProject(p)}
                                      title="管理多比例配套封面（新增 / 切换主封面 / 删除）"
                                      className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[var(--ba-primary)]/90 hover:bg-[var(--ba-primary)] text-white text-xs font-bold backdrop-blur-xs cursor-pointer"
                                    >
                                      <ImagePlus className="w-3.5 h-3.5" />
                                      管理 ({p.covers?.length || 1})
                                    </button>
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() => setCoverManagerProject(p)}
                                    className="absolute bottom-2 left-2 flex flex-wrap items-center gap-1 cursor-pointer"
                                    title="点击查看或管理全部比例封面"
                                  >
                                    <span className="px-2 py-0.5 rounded-md bg-black/70 text-white text-xs font-bold backdrop-blur-xs">
                                      {p.covers && p.covers.length > 1
                                        ? `${p.covers.length} 张封面`
                                        : "配套封面"}
                                    </span>
                                    {Array.from(new Set((p.covers ?? []).map((c) => c.aspect)))
                                      .slice(0, 4)
                                      .map((asp) => (
                                        <span
                                          key={asp}
                                          className="px-1.5 py-0.5 rounded-md bg-black/65 text-sky-200 text-xs font-mono font-bold backdrop-blur-xs"
                                        >
                                          {asp}
                                        </span>
                                      ))}
                                  </button>
                                </>
                              ) : (
                                <div className="w-full h-full flex flex-col items-center justify-center gap-2 text-[var(--ba-muted)]">
                                  <span className="text-xs font-mono opacity-75">
                                    {p.width}×{p.height} · {durSec}s
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => setCoverManagerProject(p)}
                                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[var(--ba-border)] bg-[var(--ba-panel)]/90 hover:bg-[var(--ba-soft)] text-[var(--ba-blue-text)] text-xs font-bold shadow-xs cursor-pointer"
                                  >
                                    <ImagePlus className="w-3.5 h-3.5" />
                                    上传多比例封面
                                  </button>
                                </div>
                              )}
                            </div>

                            <div className="p-3.5 flex-1 flex flex-col justify-between gap-2.5">
                            <div className="space-y-1">
                              {editingProjId === p.id ? (
                                <div className="space-y-2">
                                  <div className="flex items-center gap-1.5">
                                    {p.collectionId && (
                                      <input
                                        type="number"
                                        min={1}
                                        value={editProjEp}
                                        onChange={(e) => setEditProjEp(e.target.value)}
                                        placeholder="EP"
                                        title="集数编号（可选）"
                                        className="w-16 rounded-lg px-2 py-1 border border-[var(--ba-border)] bg-[var(--ba-elevated)] text-xs font-mono text-[var(--ba-text)]"
                                      />
                                    )}
                                    <input
                                      type="text"
                                      value={editProjName}
                                      onChange={(e) => setEditProjName(e.target.value)}
                                      onKeyDown={(e) => {
                                        if (e.key === "Enter") void handleSaveProject(p);
                                        if (e.key === "Escape") setEditingProjId(null);
                                      }}
                                      autoFocus
                                      placeholder="视频名称..."
                                      className="flex-1 min-w-0 rounded-lg px-2.5 py-1 border border-[var(--ba-primary)] bg-[var(--ba-elevated)] text-sm font-semibold text-[var(--ba-text)]"
                                    />
                                  </div>
                                  <div className="flex items-center justify-end gap-1.5">
                                    <button
                                      type="button"
                                      onClick={() => setEditingProjId(null)}
                                      className="px-2 py-1 rounded-lg border border-[var(--ba-border)] text-xs text-[var(--ba-muted)] hover:text-[var(--ba-text)] cursor-pointer"
                                    >
                                      取消
                                    </button>
                                    <button
                                      type="button"
                                      disabled={savingProjId === p.id || !editProjName.trim()}
                                      onClick={() => void handleSaveProject(p)}
                                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[var(--ba-primary)] text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                                    >
                                      {savingProjId === p.id ? (
                                        <Loader2 className="w-3 h-3 animate-spin" />
                                      ) : (
                                        <Check className="w-3 h-3" />
                                      )}
                                      保存
                                    </button>
                                  </div>
                                </div>
                              ) : (
                                <>
                                  <div className="flex items-start justify-between gap-2">
                                    <button
                                      onClick={() => {
                                        onSelectProject(p.id);
                                        onClose();
                                      }}
                                      className="text-left min-w-0 flex-1 cursor-pointer group"
                                    >
                                      <div className="flex items-center gap-1.5">
                                        {p.episodeNumber && (
                                          <span className="px-1.5 py-0.2 rounded bg-[var(--ba-primary)] text-white text-xs font-mono font-bold shrink-0">
                                            EP{String(p.episodeNumber).padStart(2, "0")}
                                          </span>
                                        )}
                                        <span className="font-bold text-sm text-[var(--ba-text)] group-hover:text-[var(--ba-blue-text)] truncate">
                                          {p.name}
                                        </span>
                                      </div>
                                    </button>
                                    <div className="flex items-center gap-1 shrink-0">
                                      {isCurrent && (
                                        <span className="px-2 py-0.5 rounded-full bg-[var(--ba-primary)] text-white text-xs font-bold">
                                          当前打开
                                        </span>
                                      )}
                                      <button
                                        type="button"
                                        onClick={() => startEditProject(p)}
                                        title="重命名视频 / 修改集数"
                                        className="p-1 rounded-lg text-[var(--ba-muted)] hover:text-[var(--ba-blue-text)] hover:bg-[var(--ba-soft)] cursor-pointer"
                                      >
                                        <Pencil className="w-3.5 h-3.5" />
                                      </button>
                                      <button
                                        type="button"
                                        disabled={deletingProjId === p.id}
                                        onClick={() => void handleDeleteProject(p)}
                                        title="永久删除该视频工程"
                                        className="p-1 rounded-lg text-[var(--ba-muted)] hover:text-[var(--ba-pink-text)] hover:bg-[var(--ba-pink-bg)] cursor-pointer disabled:opacity-50"
                                      >
                                        {deletingProjId === p.id ? (
                                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                        ) : (
                                          <Trash2 className="w-3.5 h-3.5" />
                                        )}
                                      </button>
                                    </div>
                                  </div>
                                  <div className="text-xs font-mono text-[var(--ba-muted)] flex flex-wrap items-center gap-2">
                                    <span>
                                      {p.width}×{p.height} · {p.fps}fps · {durSec}s
                                    </span>
                                    {p.collectionName && selectedScope === "all" && (
                                      <span className="px-1.5 py-0.2 rounded bg-[var(--ba-panel-2)] border border-[var(--ba-border)] text-[var(--ba-blue-text)] font-sans font-semibold">
                                        {p.collectionName}
                                      </span>
                                    )}
                                  </div>

                                  {/* Publish Title & Body Summary Box */}
                                  <div className="mt-2 rounded-xl border border-[var(--ba-border)]/80 bg-[var(--ba-panel-2)] px-2.5 py-2 space-y-1">
                                    {p.publishTitle || p.publishBody ? (
                                      <>
                                        <div className="flex items-start justify-between gap-1.5">
                                          <div className="text-xs font-bold text-[var(--ba-text)] line-clamp-1">
                                            {p.publishTitle || "（未填发布标题）"}
                                          </div>
                                          <div className="flex items-center gap-0.5 shrink-0">
                                            <button
                                              type="button"
                                              onClick={() => {
                                                const txt = [p.publishTitle, p.publishBody].filter(Boolean).join("\n\n");
                                                void navigator.clipboard.writeText(txt).then(
                                                  () => onToast("已复制发布标题与正文", "info"),
                                                  () => onToast("复制失败", "error"),
                                                );
                                              }}
                                              title="一键复制发布标题与正文"
                                              className="p-1 rounded hover:bg-[var(--ba-soft)] text-[var(--ba-blue-text)] cursor-pointer"
                                            >
                                              <Copy className="w-3 h-3" />
                                            </button>
                                            <button
                                              type="button"
                                              onClick={() => setPublishCopyProject(p)}
                                              title="编辑发布标题与正文"
                                              className="p-1 rounded hover:bg-[var(--ba-soft)] text-[var(--ba-muted)] hover:text-[var(--ba-blue-text)] cursor-pointer"
                                            >
                                              <FileText className="w-3 h-3" />
                                            </button>
                                          </div>
                                        </div>
                                        {p.publishBody && (
                                          <div className="text-xs text-[var(--ba-muted)] line-clamp-2 whitespace-pre-line leading-relaxed">
                                            {p.publishBody}
                                          </div>
                                        )}
                                      </>
                                    ) : (
                                      <button
                                        type="button"
                                        onClick={() => setPublishCopyProject(p)}
                                        className="w-full flex items-center justify-between text-xs text-[var(--ba-muted)] hover:text-[var(--ba-blue-text)] cursor-pointer"
                                      >
                                        <span className="inline-flex items-center gap-1">
                                          <FileText className="w-3 h-3" />
                                          填写配套视频标题与正文
                                        </span>
                                        <span className="font-semibold text-[var(--ba-blue-text)]">+ 编辑</span>
                                      </button>
                                    )}
                                  </div>
                                </>
                              )}
                            </div>

                            <div className="flex items-center justify-between gap-2 pt-1 border-t border-[var(--ba-border)]/70">
                              <div className="flex items-center gap-1.5 min-w-0">
                                <span className="text-xs text-[var(--ba-muted)] shrink-0">归属合集:</span>
                                <select
                                  disabled={movingProjId === p.id}
                                  value={p.collectionId || ""}
                                  onChange={(e) => void handleMoveProject(p.id, e.target.value)}
                                  className="max-w-36 rounded-lg px-2 py-1 border border-[var(--ba-border)] bg-[var(--ba-elevated)] text-xs text-[var(--ba-text)] truncate cursor-pointer"
                                >
                                  <option value="">未分组</option>
                                  {collections.map((c) => (
                                    <option key={c.id} value={c.id}>
                                      {c.name}
                                    </option>
                                  ))}
                                </select>
                              </div>

                              <button
                                onClick={() => {
                                  onSelectProject(p.id);
                                  onClose();
                                }}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[var(--ba-soft)] hover:bg-[var(--ba-soft-hover)] border border-[var(--ba-border)] text-[var(--ba-blue-text)] text-xs font-bold shrink-0 cursor-pointer"
                              >
                                <Play className="w-3 h-3" />
                                {isCurrent ? "继续编辑" : "打开"}
                              </button>
                            </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      </div>
      {coverManagerProject && (
        <VideoCoverManagerModal
          projectId={coverManagerProject.id}
          projectName={coverManagerProject.name}
          initialCovers={coverManagerProject.covers}
          onCoversUpdated={onCollectionsChanged}
          onToast={onToast}
          onClose={() => setCoverManagerProject(null)}
        />
      )}

      {publishCopyProject && (
        <VideoPublishCopyModal
          projectId={publishCopyProject.id}
          projectName={publishCopyProject.name}
          initialTitle={publishCopyProject.publishTitle}
          initialBody={publishCopyProject.publishBody}
          onSaved={onCollectionsChanged}
          onToast={onToast}
          onClose={() => setPublishCopyProject(null)}
        />
      )}

      {previewCover && (
        <div
          onClick={() => setPreviewCover(null)}
          className="fixed inset-0 z-[60] bg-black/80 backdrop-blur-xs flex items-center justify-center p-6"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-4xl rounded-2xl border border-white/15 bg-[#0D1526] text-white overflow-hidden shadow-2xl flex flex-col max-h-[88vh]"
          >
            <div className="px-4 py-3 border-b border-white/10 flex items-center justify-between gap-2">
              <div className="font-bold text-sm truncate">配套封面 · {previewCover.name}</div>
              <div className="flex items-center gap-2 shrink-0">
                <a
                  href={previewCover.url}
                  download={`${previewCover.name}-cover.png`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[var(--ba-primary)] hover:bg-[var(--ba-primary-hover)] text-white text-xs font-bold"
                >
                  <Download className="w-3.5 h-3.5" />
                  下载封面图
                </a>
                <button
                  onClick={() => setPreviewCover(null)}
                  className="p-1.5 rounded-lg hover:bg-white/15 text-white/80 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <div className="flex-1 bg-black flex items-center justify-center p-4 overflow-auto">
              <img
                src={previewCover.url}
                alt={previewCover.name}
                className="max-w-full max-h-[72vh] object-contain rounded-lg"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
