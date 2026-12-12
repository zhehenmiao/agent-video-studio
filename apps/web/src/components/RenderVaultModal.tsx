import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Archive,
  Check,
  Copy,
  Download,
  ExternalLink,
  Eye,
  FileText,
  Film,
  FolderOpen,
  Image as ImageIcon,
  ImagePlus,
  Loader2,
  Pencil,
  Play,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  UploadCloud,
  X,
} from "lucide-react";
import {
  studioApi,
  type ProjectSummary,
  type RenderUploadProgress,
  type RenderVaultItem,
  type VideoCollectionSummary,
} from "../api";
import { VideoCoverManagerModal } from "./VideoCoverManagerModal";
import { VideoPublishCopyModal } from "./VideoPublishCopyModal";

interface RenderVaultModalProps {
  currentProjectId: string | null;
  projects: ProjectSummary[];
  collections: VideoCollectionSummary[];
  onSelectProject: (projectId: string) => void;
  onRenderDeleted?: (jobId: string) => void;
  onCoverChanged?: () => Promise<void>;
  onToast: (text: string, tone?: "info" | "agent" | "error") => void;
  onClose: () => void;
}

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return "0 B";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function formatTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function kindBadgeLabel(item: RenderVaultItem): string {
  if (item.kind === "mp4") {
    const codec = String(item.params?.codec || "h264").toUpperCase();
    const tenBit = item.params?.tenBit ? " 10-bit" : "";
    return `${codec}${tenBit}`;
  }
  if (item.kind === "still") return "单帧 PNG";
  if (item.kind === "contact-sheet") return "4×2 拼图";
  return "剪映草稿";
}

export const RenderVaultModal: React.FC<RenderVaultModalProps> = ({
  currentProjectId,
  projects,
  collections,
  onSelectProject,
  onRenderDeleted,
  onCoverChanged,
  onToast,
  onClose,
}) => {
  const [scope, setScope] = useState<"all" | "current">("all");
  const [collectionFilter, setCollectionFilter] = useState<string>("");
  const [kindFilter, setKindFilter] = useState<"all" | "video" | "image">("all");
  const [includeIncomplete, setIncludeIncomplete] = useState(false);
  const [search, setSearch] = useState("");

  const [items, setItems] = useState<RenderVaultItem[]>([]);
  const [totalBytes, setTotalBytes] = useState(0);
  const [counts, setCounts] = useState({ all: 0, video: 0, image: 0 });
  const [loading, setLoading] = useState(true);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [editNote, setEditNote] = useState("");
  const [savingId, setSavingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [coverBusyId, setCoverBusyId] = useState<string | null>(null);
  const [previewItem, setPreviewItem] = useState<RenderVaultItem | null>(null);
  const [previewTab, setPreviewTab] = useState<"media" | "cover">("media");
  const [activeCoverIdx, setActiveCoverIdx] = useState(0);
  const [coverManagerItem, setCoverManagerItem] = useState<RenderVaultItem | null>(null);
  const [publishCopyItem, setPublishCopyItem] = useState<RenderVaultItem | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [uploadProgress, setUploadProgress] = useState<RenderUploadProgress | null>(null);
  const [uploadTargetProjectId, setUploadTargetProjectId] = useState<string>(
    currentProjectId || projects[0]?.id || "",
  );
  const uploadInputRef = useRef<HTMLInputElement>(null);
  const uploadAbortRef = useRef<AbortController | null>(null);

  const formatSpeed = (bps: number) => {
    if (!bps || bps <= 0) return "计算中...";
    if (bps >= 1024 * 1024) return `${(bps / (1024 * 1024)).toFixed(2)} MB/s`;
    return `${(bps / 1024).toFixed(0)} KB/s`;
  };

  const handleManualVaultUpload = async (file: File | undefined) => {
    if (!file) return;
    const pid = uploadTargetProjectId || currentProjectId || projects[0]?.id;
    if (!pid) {
      onToast("请先创建一个视频工程再上传成片", "error");
      return;
    }
    const ac = new AbortController();
    uploadAbortRef.current = ac;
    try {
      await studioApi.uploadRenderFileChunked({
        file,
        projectId: pid,
        signal: ac.signal,
        onProgress: (p) => setUploadProgress(p),
      });
      setUploadProgress(null);
      await fetchVault();
      onToast(`已完成切片上传「${file.name}」并入库`, "info");
    } catch (err) {
      setUploadProgress(null);
      onToast(err instanceof Error ? err.message : "上传失败", "error");
    } finally {
      uploadAbortRef.current = null;
      if (uploadInputRef.current) uploadInputRef.current.value = "";
    }
  };

  const fetchVault = useCallback(async () => {
    setLoading(true);
    try {
      const res = await studioApi.listRenderVault({
        projectId: scope === "current" && currentProjectId ? currentProjectId : undefined,
        collectionId: scope === "all" && collectionFilter ? collectionFilter : undefined,
        kind: kindFilter,
        includeIncomplete,
        limit: 200,
      });
      setItems(res.items);
      setTotalBytes(res.totalBytes);
      setCounts(res.counts);
    } catch (err) {
      onToast(err instanceof Error ? err.message : "加载成片仓库失败", "error");
    } finally {
      setLoading(false);
    }
  }, [scope, currentProjectId, collectionFilter, kindFilter, includeIncomplete, onToast]);

  useEffect(() => {
    void fetchVault();
  }, [fetchVault]);

  const visibleItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (it) =>
        it.title.toLowerCase().includes(q) ||
        it.note.toLowerCase().includes(q) ||
        it.publishTitle.toLowerCase().includes(q) ||
        it.publishBody.toLowerCase().includes(q) ||
        it.projectName.toLowerCase().includes(q) ||
        (it.collectionName || "").toLowerCase().includes(q) ||
        it.filename.toLowerCase().includes(q) ||
        it.id.toLowerCase().includes(q),
    );
  }, [items, search]);

  const startEdit = (item: RenderVaultItem) => {
    setEditingId(item.id);
    setEditTitle(item.title);
    setEditNote(item.note);
  };

  const handleSaveEdit = async (item: RenderVaultItem) => {
    setSavingId(item.id);
    try {
      await studioApi.updateRenderItem(item.id, {
        title: editTitle.trim(),
        note: editNote.trim(),
      });
      setEditingId(null);
      await fetchVault();
      onToast("已保存成片标题与备注", "info");
    } catch (err) {
      onToast(err instanceof Error ? err.message : "保存修改失败", "error");
    } finally {
      setSavingId(null);
    }
  };

  const handleDelete = async (item: RenderVaultItem) => {
    const sizeHint = item.fileSizeBytes > 0 ? `（将释放 ${formatBytes(item.fileSizeBytes)} 服务器空间）` : "";
    if (!window.confirm(`确定永久删除「${item.title}」吗？${sizeHint}\n\n此操作会同步删除服务器上的视频/图片文件，不会影响原视频工程。`)) {
      return;
    }
    setDeletingId(item.id);
    try {
      const res = await studioApi.deleteRenderItem(item.id);
      if (previewItem?.id === item.id) setPreviewItem(null);
      onRenderDeleted?.(item.id);
      await fetchVault();
      onToast(
        res.freedBytes > 0
          ? `已删除成片并释放 ${formatBytes(res.freedBytes)} 磁盘空间`
          : "已删除该渲染记录",
        "info",
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : "删除失败", "error");
    } finally {
      setDeletingId(null);
    }
  };

  const handleCopyUrl = async (item: RenderVaultItem) => {
    if (!item.outputUrl) return;
    const abs = item.outputUrl.startsWith("http")
      ? item.outputUrl
      : `${window.location.origin}${item.outputUrl}`;
    try {
      await navigator.clipboard.writeText(abs);
      setCopiedId(item.id);
      setTimeout(() => setCopiedId((cur) => (cur === item.id ? null : cur)), 1500);
      onToast("已复制成片直链", "info");
    } catch {
      onToast("复制失败，请右键下载链接复制", "error");
    }
  };

  const handleUseImageAsCover = async (item: RenderVaultItem) => {
    if (!item.outputUrl) return;
    setCoverBusyId(item.id);
    try {
      await studioApi.setProjectCover(item.projectId, {
        coverUrl: item.outputUrl,
        label: item.title.slice(0, 50),
        isPrimary: true,
      });
      await fetchVault();
      if (onCoverChanged) await onCoverChanged();
      onToast(`已将该图片加入「${item.projectName}」封面库并设为主封面`, "info");
    } catch (err) {
      onToast(err instanceof Error ? err.message : "设置封面失败", "error");
    } finally {
      setCoverBusyId(null);
    }
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 bg-[var(--ba-backdrop)] backdrop-blur-xs flex items-center justify-center p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-6xl h-[86vh] rounded-2xl border border-[var(--ba-border)] bg-[var(--ba-panel)] ba-shadow-md flex flex-col overflow-hidden text-[var(--ba-text)]"
      >
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-[var(--ba-border)] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8.5 h-8.5 rounded-xl bg-[var(--ba-soft)] border border-[var(--ba-border)] flex items-center justify-center text-[var(--ba-blue-text)] shrink-0">
              <Archive className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 className="font-bold text-[0.9375rem] flex items-center gap-2">
                <span>成片与渲染图仓库</span>
                <span className="px-2 py-0.5 rounded-full bg-[var(--ba-soft)] border border-[var(--ba-border)] text-xs font-mono text-[var(--ba-blue-text)]">
                  {items.length} 项 · {formatBytes(totalBytes)}
                </span>
              </h2>
              <p className="text-xs text-[var(--ba-muted)] truncate">
                统一查看所有工程导出的 MP4 / WebM 成片、单帧 PNG 与 4×2 拼图，支持在线播放、改名备注、下载与删档释放空间
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {projects.length > 0 && (
              <div className="inline-flex items-center gap-1">
                {projects.length > 1 && (
                  <select
                    value={uploadTargetProjectId}
                    onChange={(e) => setUploadTargetProjectId(e.target.value)}
                    title="选择手动上传归属的视频工程"
                    className="max-w-36 rounded-lg px-2 py-1.5 border border-[var(--ba-border)] bg-[var(--ba-elevated)] text-xs text-[var(--ba-text)] truncate cursor-pointer"
                  >
                    {projects.map((p) => (
                      <option key={p.id} value={p.id}>
                        归属: {p.name}
                      </option>
                    ))}
                  </select>
                )}
                <button
                  type="button"
                  disabled={Boolean(uploadProgress)}
                  onClick={() => uploadInputRef.current?.click()}
                  title="手动选择本地视频或图片切片上传至成片库（支持断点续传）"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--ba-primary)] hover:bg-[var(--ba-primary-hover)] text-white text-xs font-bold cursor-pointer disabled:opacity-50 whitespace-nowrap"
                >
                  {uploadProgress ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <UploadCloud className="w-3.5 h-3.5" />
                  )}
                  手动切片上传
                </button>
                <input
                  ref={uploadInputRef}
                  type="file"
                  accept="video/mp4,video/webm,video/quicktime,image/png,image/jpeg,image/webp"
                  className="hidden"
                  onChange={(e) => void handleManualVaultUpload(e.target.files?.[0])}
                />
              </div>
            )}
            <button
              onClick={() => void fetchVault()}
              title="刷新仓库"
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[var(--ba-border)] bg-[var(--ba-elevated)] hover:bg-[var(--ba-soft)] text-xs font-semibold cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 text-[var(--ba-icon)] ${loading ? "animate-spin" : ""}`} />
              刷新
            </button>
            <button
              onClick={onClose}
              className="p-1.5 rounded-lg text-[var(--ba-muted)] hover:text-[var(--ba-text)] hover:bg-[var(--ba-soft)] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Live Manual Chunked Upload Progress Banner */}
        {uploadProgress && (
          <div className="px-5 py-3 border-b border-[var(--ba-border)] bg-[var(--ba-soft)] space-y-1.5 shrink-0">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2 font-bold text-[var(--ba-blue-text)] min-w-0">
                <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                <span className="truncate">正在切片上传：{uploadProgress.filename}</span>
                <span className="font-mono text-[var(--ba-muted)] shrink-0">
                  （{formatBytes(uploadProgress.uploadedBytes)} / {formatBytes(uploadProgress.totalBytes)} · 分片{" "}
                  {uploadProgress.uploadedChunks}/{uploadProgress.totalChunks}）
                </span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <span className="font-mono font-bold text-[var(--ba-blue-text)]">
                  {uploadProgress.retryingAttempt
                    ? `网络波动，第 ${uploadProgress.retryingAttempt} 次重试...`
                    : `${uploadProgress.percent}% · ${formatSpeed(uploadProgress.speedBps)}${
                        uploadProgress.etaSec > 0 ? ` · 剩余 ${uploadProgress.etaSec}s` : ""
                      }`}
                </span>
                <button
                  type="button"
                  onClick={() => uploadAbortRef.current?.abort()}
                  className="px-2 py-0.5 rounded-md border border-[var(--ba-pink-border)] bg-[var(--ba-pink-bg)] text-[var(--ba-pink-text)] font-bold cursor-pointer"
                >
                  取消
                </button>
              </div>
            </div>
            <div className="h-2 rounded-full bg-[var(--ba-panel)] overflow-hidden">
              <div
                className="h-full bg-gradient-to-r from-cyan-500 to-[var(--ba-primary)] transition-all"
                style={{ width: `${Math.max(3, uploadProgress.percent)}%` }}
              />
            </div>
          </div>
        )}

        {/* Filter Bar */}
        <div className="px-5 py-3 border-b border-[var(--ba-border)] bg-[var(--ba-panel-2)] flex flex-wrap items-center justify-between gap-2.5 shrink-0">
          <div className="flex flex-wrap items-center gap-2">
            {/* Scope switcher */}
            <div className="inline-flex rounded-xl border border-[var(--ba-border)] bg-[var(--ba-panel)] p-0.5 text-xs font-bold">
              <button
                onClick={() => setScope("all")}
                className={`px-2.5 py-1 rounded-lg transition cursor-pointer ${
                  scope === "all"
                    ? "bg-[var(--ba-primary)] text-white"
                    : "text-[var(--ba-muted)] hover:text-[var(--ba-text)]"
                }`}
              >
                全部工程
              </button>
              {currentProjectId && (
                <button
                  onClick={() => setScope("current")}
                  className={`px-2.5 py-1 rounded-lg transition cursor-pointer ${
                    scope === "current"
                      ? "bg-[var(--ba-primary)] text-white"
                      : "text-[var(--ba-muted)] hover:text-[var(--ba-text)]"
                  }`}
                >
                  当前工程
                </button>
              )}
            </div>

            {/* Collection filter */}
            {scope === "all" && collections.length > 0 && (
              <select
                value={collectionFilter}
                onChange={(e) => setCollectionFilter(e.target.value)}
                className="rounded-xl px-2.5 py-1.5 border border-[var(--ba-border)] bg-[var(--ba-panel)] text-xs font-semibold text-[var(--ba-text)] cursor-pointer"
              >
                <option value="">全部合集</option>
                <option value="__ungrouped__">未分组视频</option>
                {collections.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            )}

            {/* Media Type Tabs */}
            <div className="inline-flex rounded-xl border border-[var(--ba-border)] bg-[var(--ba-panel)] p-0.5 text-xs font-bold">
              <button
                onClick={() => setKindFilter("all")}
                className={`px-2.5 py-1 rounded-lg transition cursor-pointer ${
                  kindFilter === "all"
                    ? "bg-[var(--ba-soft)] text-[var(--ba-blue-text)]"
                    : "text-[var(--ba-muted)] hover:text-[var(--ba-text)]"
                }`}
              >
                全部 ({counts.all})
              </button>
              <button
                onClick={() => setKindFilter("video")}
                className={`px-2.5 py-1 rounded-lg transition cursor-pointer inline-flex items-center gap-1 ${
                  kindFilter === "video"
                    ? "bg-[var(--ba-soft)] text-[var(--ba-blue-text)]"
                    : "text-[var(--ba-muted)] hover:text-[var(--ba-text)]"
                }`}
              >
                <Film className="w-3 h-3" />
                视频 ({counts.video})
              </button>
              <button
                onClick={() => setKindFilter("image")}
                className={`px-2.5 py-1 rounded-lg transition cursor-pointer inline-flex items-center gap-1 ${
                  kindFilter === "image"
                    ? "bg-[var(--ba-soft)] text-[var(--ba-blue-text)]"
                    : "text-[var(--ba-muted)] hover:text-[var(--ba-text)]"
                }`}
              >
                <ImageIcon className="w-3 h-3" />
                图片 ({counts.image})
              </button>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <label className="inline-flex items-center gap-1.5 text-xs text-[var(--ba-muted)] cursor-pointer select-none">
              <input
                type="checkbox"
                checked={includeIncomplete}
                onChange={(e) => setIncludeIncomplete(e.target.checked)}
                className="accent-[var(--ba-primary)]"
              />
              含失败/进行中记录
            </label>
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[var(--ba-muted)] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="搜标题 / 工程 / 备注..."
                className="w-48 rounded-xl pl-8 pr-2.5 py-1.5 border border-[var(--ba-border)] bg-[var(--ba-panel)] text-xs text-[var(--ba-text)]"
              />
            </div>
          </div>
        </div>

        {/* Media Grid */}
        <div className="flex-1 overflow-y-auto p-5 bg-[var(--ba-panel-2)]">
          {loading ? (
            <div className="h-56 flex items-center justify-center gap-2 text-sm text-[var(--ba-muted)]">
              <Loader2 className="w-5 h-5 animate-spin text-[var(--ba-blue-text)]" />
              正在加载渲染成片与图片仓库...
            </div>
          ) : visibleItems.length === 0 ? (
            <div className="h-60 flex flex-col items-center justify-center gap-2 text-sm text-[var(--ba-muted)] text-center">
              <Archive className="w-8 h-8 text-[var(--ba-border-strong)]" />
              <div>当前筛选条件下暂无已渲染的视频或图片。</div>
              <div className="text-xs">点击右上角「导出 MP4」渲染视频或抽帧 PNG 后，会自动收纳到这里。</div>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {visibleItems.map((item) => {
                const isVideo = item.kind === "mp4";
                const isImage = item.kind === "still" || item.kind === "contact-sheet";
                const isEditing = editingId === item.id;

                return (
                  <div
                    key={item.id}
                    className="rounded-2xl border border-[var(--ba-border)] bg-[var(--ba-panel)] overflow-hidden flex flex-col ba-shadow-sm hover:border-[var(--ba-primary)] transition"
                  >
                    {/* Thumbnail / Preview Area */}
                    <div
                      onClick={() => {
                        if (item.outputUrl && item.status === "completed") {
                          setPreviewTab("media");
                          setPreviewItem(item);
                        }
                      }}
                      className={`relative aspect-video bg-[#0B1324] flex items-center justify-center overflow-hidden ${
                        item.outputUrl && item.status === "completed" ? "cursor-pointer group" : ""
                      }`}
                    >
                      {item.status === "completed" && item.outputUrl && isVideo ? (
                        <>
                          {item.coverUrl ? (
                            <img
                              src={item.coverUrl}
                              alt={`${item.title} 配套封面`}
                              loading="lazy"
                              className="w-full h-full object-cover group-hover:scale-[1.02] transition"
                            />
                          ) : (
                            <video
                              src={item.outputUrl}
                              preload="metadata"
                              muted
                              playsInline
                              className="w-full h-full object-contain"
                            />
                          )}
                          <div className="absolute inset-0 bg-black/25 opacity-0 group-hover:opacity-100 transition flex items-center justify-center">
                            <span className="w-11 h-11 rounded-full bg-[var(--ba-primary)]/95 text-white flex items-center justify-center shadow-lg">
                              <Play className="w-5 h-5 fill-current ml-0.5" />
                            </span>
                          </div>
                        </>
                      ) : item.status === "completed" && item.outputUrl && isImage ? (
                        <img
                          src={item.outputUrl}
                          alt={item.title}
                          loading="lazy"
                          className="w-full h-full object-contain group-hover:scale-[1.02] transition"
                        />
                      ) : (
                        <div className="px-4 text-center space-y-1">
                          <div className="text-xs font-bold text-white/80">
                            {item.status === "failed"
                              ? "渲染失败"
                              : item.status === "running"
                                ? `渲染中 ${item.progress}%`
                                : item.status === "queued"
                                  ? "排队中"
                                  : "本机路径产物"}
                          </div>
                          {item.error && (
                            <div className="text-xs text-rose-300 line-clamp-2 font-mono">{item.error}</div>
                          )}
                        </div>
                      )}

                      {/* Top Badges */}
                      <div className="absolute top-2 left-2 flex items-center gap-1.5">
                        <span className="px-2 py-0.5 rounded-md bg-black/70 text-white text-xs font-bold backdrop-blur-xs">
                          {kindBadgeLabel(item)}
                        </span>
                        {item.fileSizeBytes > 0 && (
                          <span className="px-2 py-0.5 rounded-md bg-black/60 text-white/90 text-xs font-mono backdrop-blur-xs">
                            {formatBytes(item.fileSizeBytes)}
                          </span>
                        )}
                      </div>

                      {isVideo && (item.coverUrl || (item.covers && item.covers.length > 0)) && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setActiveCoverIdx(0);
                            setPreviewTab("cover");
                            setPreviewItem(item);
                          }}
                          title="查看配套封面（支持多比例切换）"
                          className="absolute top-2 right-2 inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[var(--ba-primary)]/90 hover:bg-[var(--ba-primary)] text-white text-xs font-bold backdrop-blur-xs shadow-xs cursor-pointer"
                        >
                          <Eye className="w-3 h-3" />
                          {item.covers && item.covers.length > 1
                            ? `封面 (${item.covers.length})`
                            : "配套封面"}
                        </button>
                      )}
                      {isVideo && item.covers && item.covers.length > 0 && (
                        <div className="absolute bottom-2 left-2 flex flex-wrap items-center gap-1">
                          {Array.from(new Set(item.covers.map((c) => c.aspect)))
                            .slice(0, 4)
                            .map((asp) => (
                              <span
                                key={asp}
                                className="px-1.5 py-0.5 rounded bg-black/65 text-sky-200 text-xs font-mono font-bold backdrop-blur-xs"
                              >
                                {asp}
                              </span>
                            ))}
                        </div>
                      )}
                    </div>

                    {/* Card Info & Actions */}
                    <div className="p-3.5 flex-1 flex flex-col justify-between gap-2.5">
                      {isEditing ? (
                        <div className="space-y-2">
                          <input
                            type="text"
                            value={editTitle}
                            onChange={(e) => setEditTitle(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") void handleSaveEdit(item);
                              if (e.key === "Escape") setEditingId(null);
                            }}
                            placeholder="自定义成片标题..."
                            autoFocus
                            className="w-full rounded-lg px-2.5 py-1.5 border border-[var(--ba-primary)] bg-[var(--ba-elevated)] text-sm font-semibold text-[var(--ba-text)]"
                          />
                          <input
                            type="text"
                            value={editNote}
                            onChange={(e) => setEditNote(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") void handleSaveEdit(item);
                              if (e.key === "Escape") setEditingId(null);
                            }}
                            placeholder="备注（例如：B站4K终稿 / 待改字幕）"
                            className="w-full rounded-lg px-2.5 py-1 border border-[var(--ba-border)] bg-[var(--ba-elevated)] text-xs text-[var(--ba-text)]"
                          />
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              onClick={() => setEditingId(null)}
                              className="px-2.5 py-1 rounded-lg border border-[var(--ba-border)] text-xs text-[var(--ba-muted)] hover:text-[var(--ba-text)] cursor-pointer"
                            >
                              取消
                            </button>
                            <button
                              disabled={savingId === item.id}
                              onClick={() => void handleSaveEdit(item)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[var(--ba-primary)] text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                            >
                              {savingId === item.id ? (
                                <Loader2 className="w-3 h-3 animate-spin" />
                              ) : (
                                <Check className="w-3 h-3" />
                              )}
                              保存
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="space-y-1">
                          <div className="flex items-start justify-between gap-2">
                            <div className="font-bold text-sm text-[var(--ba-text)] line-clamp-2 leading-snug" title={item.title}>
                              {item.title}
                            </div>
                            <button
                              onClick={() => startEdit(item)}
                              title="修改标题 / 备注"
                              className="p-1 rounded-lg text-[var(--ba-muted)] hover:text-[var(--ba-blue-text)] hover:bg-[var(--ba-soft)] shrink-0 cursor-pointer"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                          </div>

                          {item.note && (
                            <div className="text-xs text-[var(--ba-blue-text)] bg-[var(--ba-soft)] px-2 py-0.5 rounded-md line-clamp-2">
                              {item.note}
                            </div>
                          )}

                          {isVideo && (item.publishTitle || item.publishBody) && (
                            <div className="rounded-xl border border-[var(--ba-border)]/80 bg-[var(--ba-panel-2)] px-2.5 py-1.5 space-y-0.5">
                              <div className="flex items-start justify-between gap-1.5">
                                <div className="text-xs font-bold text-[var(--ba-text)] line-clamp-1">
                                  {item.publishTitle || "（未填发布标题）"}
                                </div>
                                <button
                                  type="button"
                                  onClick={() => {
                                    const txt = [item.publishTitle, item.publishBody].filter(Boolean).join("\n\n");
                                    void navigator.clipboard.writeText(txt).then(
                                      () => onToast("已复制发布标题与正文", "info"),
                                      () => onToast("复制失败", "error"),
                                    );
                                  }}
                                  title="一键复制标题与正文"
                                  className="p-0.5 rounded hover:bg-[var(--ba-soft)] text-[var(--ba-blue-text)] shrink-0 cursor-pointer"
                                >
                                  <Copy className="w-3 h-3" />
                                </button>
                              </div>
                              {item.publishBody && (
                                <div className="text-xs text-[var(--ba-muted)] line-clamp-2 whitespace-pre-line leading-snug">
                                  {item.publishBody}
                                </div>
                              )}
                            </div>
                          )}

                          <div className="flex flex-wrap items-center gap-1.5 text-xs text-[var(--ba-muted)] pt-0.5">
                            {item.collectionName && (
                              <span className="inline-flex items-center gap-1 px-1.5 py-0.2 rounded bg-[var(--ba-panel-2)] border border-[var(--ba-border)] font-semibold text-[var(--ba-text)]">
                                <span
                                  className="w-2 h-2 rounded-full shrink-0"
                                  style={{ backgroundColor: item.collectionColor || "#128AFA" }}
                                />
                                {item.collectionName}
                              </span>
                            )}
                            <button
                              onClick={() => {
                                onSelectProject(item.projectId);
                                onClose();
                              }}
                              title="跳转到所属视频工程"
                              className="inline-flex items-center gap-1 hover:text-[var(--ba-blue-text)] truncate max-w-44 cursor-pointer"
                            >
                              <FolderOpen className="w-3 h-3 shrink-0" />
                              <span className="truncate">{item.projectName}</span>
                            </button>
                          </div>

                          <div className="text-xs font-mono text-[var(--ba-muted)]">
                            {formatTime(item.createdAt)}
                          </div>
                        </div>
                      )}

                      {/* Footer Action Bar */}
                      <div className="flex flex-wrap items-center justify-between gap-1.5 pt-2 border-t border-[var(--ba-border)]/70">
                        <div className="flex flex-wrap items-center gap-1">
                          {item.status === "completed" && item.outputUrl && (
                            <>
                              <button
                                onClick={() => {
                                  setPreviewTab("media");
                                  setPreviewItem(item);
                                }}
                                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[var(--ba-soft)] hover:bg-[var(--ba-soft-hover)] text-[var(--ba-blue-text)] text-xs font-bold cursor-pointer"
                              >
                                <Play className="w-3 h-3" />
                                预览
                              </button>
                              <a
                                href={item.outputUrl}
                                download={item.filename}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-[var(--ba-border)] bg-[var(--ba-panel-2)] hover:bg-[var(--ba-soft)] text-[var(--ba-text)] text-xs font-semibold"
                              >
                                <Download className="w-3 h-3" />
                                下载
                              </a>
                              {isVideo && (
                                <button
                                  type="button"
                                  onClick={() => setCoverManagerItem(item)}
                                  title="管理多比例配套封面（16:9 / 3:4 / 9:16 / 4:3 等）"
                                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-[var(--ba-border)] bg-[var(--ba-panel-2)] hover:bg-[var(--ba-soft)] text-[var(--ba-text)] text-xs font-semibold cursor-pointer"
                                >
                                  <ImagePlus className="w-3 h-3 text-[var(--ba-icon)]" />
                                  {item.covers && item.covers.length > 0
                                    ? `封面(${item.covers.length})`
                                    : "传封面"}
                                </button>
                              )}
                              {isVideo && (
                                <button
                                  type="button"
                                  onClick={() => setPublishCopyItem(item)}
                                  title="查看 / 编辑 / 复制该视频的发布标题与正文"
                                  className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-xs font-semibold cursor-pointer ${
                                    item.publishTitle || item.publishBody
                                      ? "border-[var(--ba-primary)]/40 bg-[var(--ba-soft)] text-[var(--ba-blue-text)]"
                                      : "border-[var(--ba-border)] bg-[var(--ba-panel-2)] hover:bg-[var(--ba-soft)] text-[var(--ba-text)]"
                                  }`}
                                >
                                  <FileText className="w-3 h-3" />
                                  文案
                                </button>
                              )}
                              {isImage && (
                                <button
                                  type="button"
                                  disabled={coverBusyId === item.id}
                                  onClick={() => void handleUseImageAsCover(item)}
                                  title="将这张渲染图一键设为所属视频的配套封面"
                                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-[var(--ba-border)] bg-[var(--ba-panel-2)] hover:bg-[var(--ba-soft)] text-[var(--ba-blue-text)] text-xs font-semibold cursor-pointer disabled:opacity-50"
                                >
                                  {coverBusyId === item.id ? (
                                    <Loader2 className="w-3 h-3 animate-spin" />
                                  ) : (
                                    <Sparkles className="w-3 h-3" />
                                  )}
                                  设为封面
                                </button>
                              )}
                              <button
                                onClick={() => void handleCopyUrl(item)}
                                title="复制访问直链"
                                className="p-1.5 rounded-lg border border-[var(--ba-border)] bg-[var(--ba-panel-2)] hover:bg-[var(--ba-soft)] text-[var(--ba-muted)] hover:text-[var(--ba-text)] cursor-pointer"
                              >
                                {copiedId === item.id ? (
                                  <Check className="w-3.5 h-3.5 text-[var(--ba-blue-text)]" />
                                ) : (
                                  <Copy className="w-3.5 h-3.5" />
                                )}
                              </button>
                            </>
                          )}
                        </div>

                        <button
                          disabled={deletingId === item.id}
                          onClick={() => void handleDelete(item)}
                          title="删除成片并释放磁盘空间"
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-[var(--ba-pink-border)] bg-[var(--ba-pink-bg)] hover:bg-[var(--ba-pink-hover)] text-[var(--ba-pink-text)] text-xs font-semibold cursor-pointer disabled:opacity-50"
                        >
                          {deletingId === item.id ? (
                            <Loader2 className="w-3 h-3 animate-spin" />
                          ) : (
                            <Trash2 className="w-3 h-3" />
                          )}
                          删除
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {coverManagerItem && (
        <VideoCoverManagerModal
          projectId={coverManagerItem.projectId}
          projectName={coverManagerItem.projectName}
          initialCovers={coverManagerItem.covers}
          onCoversUpdated={async () => {
            await fetchVault();
            if (onCoverChanged) await onCoverChanged();
          }}
          onToast={onToast}
          onClose={() => setCoverManagerItem(null)}
        />
      )}

      {publishCopyItem && (
        <VideoPublishCopyModal
          projectId={publishCopyItem.projectId}
          projectName={publishCopyItem.projectName}
          initialTitle={publishCopyItem.publishTitle}
          initialBody={publishCopyItem.publishBody}
          onSaved={async () => {
            await fetchVault();
            if (onCoverChanged) await onCoverChanged();
          }}
          onToast={onToast}
          onClose={() => setPublishCopyItem(null)}
        />
      )}

      {/* Fullscreen Lightbox Preview */}
      {previewItem && previewItem.outputUrl && (() => {
        const previewCovers =
          previewItem.covers && previewItem.covers.length > 0
            ? previewItem.covers
            : previewItem.coverUrl
              ? [
                  {
                    id: "primary",
                    url: previewItem.coverUrl,
                    label: "主封面",
                    aspect: "16:9" as const,
                    isPrimary: true,
                    createdAt: previewItem.createdAt,
                  },
                ]
              : [];
        const activeCover = previewCovers[activeCoverIdx] ?? previewCovers[0] ?? null;
        return (
          <div
            onClick={() => setPreviewItem(null)}
            className="fixed inset-0 z-[60] bg-black/80 backdrop-blur-xs flex items-center justify-center p-6"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-5xl rounded-2xl border border-white/15 bg-[#0D1526] text-white overflow-hidden shadow-2xl flex flex-col max-h-[90vh]"
            >
              <div className="px-4 py-3 border-b border-white/10 flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="font-bold text-sm truncate">{previewItem.title}</div>
                  <div className="text-xs text-white/60 font-mono truncate">
                    {previewTab === "cover" && activeCover
                      ? `${activeCover.label} · ${activeCover.aspect}${activeCover.width && activeCover.height ? ` (${activeCover.width}×${activeCover.height})` : ""}`
                      : `${previewItem.filename} · ${formatBytes(previewItem.fileSizeBytes)} · ${formatTime(previewItem.createdAt)}`}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {previewItem.kind === "mp4" && previewCovers.length > 0 && (
                    <div className="inline-flex rounded-lg bg-white/10 p-0.5 text-xs font-bold">
                      <button
                        onClick={() => setPreviewTab("media")}
                        className={`px-2.5 py-1 rounded-md cursor-pointer ${
                          previewTab === "media" ? "bg-[var(--ba-primary)] text-white" : "text-white/75 hover:text-white"
                        }`}
                      >
                        播放视频
                      </button>
                      <button
                        onClick={() => setPreviewTab("cover")}
                        className={`px-2.5 py-1 rounded-md cursor-pointer ${
                          previewTab === "cover" ? "bg-[var(--ba-primary)] text-white" : "text-white/75 hover:text-white"
                        }`}
                      >
                        配套封面 ({previewCovers.length})
                      </button>
                    </div>
                  )}
                  <a
                    href={previewTab === "cover" && activeCover ? activeCover.url : previewItem.outputUrl}
                    download={
                      previewTab === "cover" && activeCover
                        ? `${previewItem.title}-${activeCover.aspect}-${activeCover.label}.png`
                        : previewItem.filename
                    }
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[var(--ba-primary)] hover:bg-[var(--ba-primary-hover)] text-white text-xs font-bold"
                  >
                    <Download className="w-3.5 h-3.5" />
                    {previewTab === "cover" ? "下载当前封面" : "下载文件"}
                  </a>
                  <a
                    href={previewTab === "cover" && activeCover ? activeCover.url : previewItem.outputUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white text-xs font-semibold"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    新窗口打开
                  </a>
                  <button
                    onClick={() => setPreviewItem(null)}
                    className="p-1.5 rounded-lg hover:bg-white/15 text-white/80 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {previewTab === "cover" && previewCovers.length > 1 && (
                <div className="px-4 py-2 border-b border-white/10 bg-white/5 flex items-center gap-2 overflow-x-auto">
                  {previewCovers.map((c, idx) => (
                    <button
                      key={c.id}
                      onClick={() => setActiveCoverIdx(idx)}
                      className={`px-2.5 py-1 rounded-lg text-xs font-bold whitespace-nowrap cursor-pointer transition ${
                        idx === activeCoverIdx
                          ? "bg-[var(--ba-primary)] text-white"
                          : "bg-white/10 text-white/75 hover:text-white"
                      }`}
                    >
                      {c.aspect} · {c.label}
                    </button>
                  ))}
                </div>
              )}

              <div className="flex-1 bg-black flex items-center justify-center p-4 overflow-auto">
                {previewTab === "cover" && activeCover ? (
                  <img
                    src={activeCover.url}
                    alt={`${previewItem.title} ${activeCover.label}`}
                    className="max-w-full max-h-[72vh] object-contain rounded-lg"
                  />
                ) : previewItem.kind === "mp4" ? (
                  <video
                    src={previewItem.outputUrl}
                    poster={previewItem.coverUrl || undefined}
                    controls
                    autoPlay
                    className="max-w-full max-h-[72vh] rounded-lg"
                  />
                ) : (
                  <img
                    src={previewItem.outputUrl}
                    alt={previewItem.title}
                    className="max-w-full max-h-[72vh] object-contain rounded-lg"
                  />
                )}
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
};
