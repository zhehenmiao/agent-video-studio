import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Check,
  Download,
  Eye,
  ImagePlus,
  Loader2,
  Pencil,
  Star,
  Trash2,
  X,
} from "lucide-react";
import type { CoverAspectRatio, VideoCoverItem } from "@studio/schema";
import { studioApi } from "../api";

interface VideoCoverManagerModalProps {
  projectId: string;
  projectName: string;
  initialCovers?: VideoCoverItem[];
  onCoversUpdated: () => Promise<void>;
  onToast: (text: string, tone?: "info" | "agent" | "error") => void;
  onClose: () => void;
}

const ASPECT_OPTIONS: Array<{ value: CoverAspectRatio; label: string; short: string }> = [
  { value: "16:9", label: "16:9 横屏（B站 / YouTube）", short: "16:9" },
  { value: "4:3", label: "4:3 科普横屏", short: "4:3" },
  { value: "3:4", label: "3:4 竖版（小红书）", short: "3:4" },
  { value: "9:16", label: "9:16 竖屏（抖音 / 视频号）", short: "9:16" },
  { value: "1:1", label: "1:1 方形封面", short: "1:1" },
  { value: "custom", label: "自定义比例", short: "自定义" },
];

function readImageDimensions(file: File): Promise<{ width: number; height: number } | null> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const dims = { width: img.naturalWidth, height: img.naturalHeight };
      URL.revokeObjectURL(url);
      resolve(dims.width > 0 && dims.height > 0 ? dims : null);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      resolve(null);
    };
    img.src = url;
  });
}

export const VideoCoverManagerModal: React.FC<VideoCoverManagerModalProps> = ({
  projectId,
  projectName,
  initialCovers,
  onCoversUpdated,
  onToast,
  onClose,
}) => {
  const [covers, setCovers] = useState<VideoCoverItem[]>(initialCovers ?? []);
  const [loading, setLoading] = useState(!initialCovers);
  const [filterAspect, setFilterAspect] = useState<"all" | CoverAspectRatio>("all");

  const [uploadAspect, setUploadAspect] = useState<"auto" | CoverAspectRatio>("auto");
  const [uploadLabel, setUploadLabel] = useState("");
  const [makePrimary, setMakePrimary] = useState(false);
  const [uploading, setUploading] = useState(false);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editLabel, setEditLabel] = useState("");
  const [editAspect, setEditAspect] = useState<CoverAspectRatio>("16:9");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [previewCover, setPreviewCover] = useState<VideoCoverItem | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const fetchCovers = useCallback(async () => {
    setLoading(true);
    try {
      const res = await studioApi.listProjectCovers(projectId);
      setCovers(res.covers ?? []);
    } catch (err) {
      onToast(err instanceof Error ? err.message : "加载封面库失败", "error");
    } finally {
      setLoading(false);
    }
  }, [projectId, onToast]);

  useEffect(() => {
    void fetchCovers();
  }, [fetchCovers]);

  const aspectCounts = useMemo(() => {
    const map: Record<string, number> = { all: covers.length };
    for (const c of covers) {
      map[c.aspect] = (map[c.aspect] || 0) + 1;
    }
    return map;
  }, [covers]);

  const visibleCovers = useMemo(() => {
    if (filterAspect === "all") return covers;
    return covers.filter((c) => c.aspect === filterAspect);
  }, [covers, filterAspect]);

  const handleFilesSelected = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setUploading(true);
    try {
      let latestCovers = covers;
      for (let i = 0; i < files.length; i++) {
        const f = files[i];
        const dims = await readImageDimensions(f);
        const res = await studioApi.addProjectCoverFile(projectId, f, {
          label:
            uploadLabel.trim()
              ? files.length > 1
                ? `${uploadLabel.trim()} ${i + 1}`
                : uploadLabel.trim()
              : undefined,
          aspect: uploadAspect === "auto" ? undefined : uploadAspect,
          width: dims?.width,
          height: dims?.height,
          isPrimary: makePrimary && i === 0 ? true : latestCovers.length === 0 && i === 0,
        });
        latestCovers = res.covers;
      }
      setCovers(latestCovers);
      setUploadLabel("");
      await onCoversUpdated();
      onToast(
        files.length > 1
          ? `已批量上传 ${files.length} 张配套封面`
          : "已添加配套封面（已自动识别图片比例）",
        "info",
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : "上传封面失败", "error");
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const handleSetPrimary = async (c: VideoCoverItem) => {
    setBusyId(c.id);
    try {
      const res = await studioApi.updateProjectCover(projectId, c.id, { isPrimary: true });
      setCovers(res.covers);
      await onCoversUpdated();
      onToast(`已将「${c.label} (${c.aspect})」设为默认主封面`, "info");
    } catch (err) {
      onToast(err instanceof Error ? err.message : "设置主封面失败", "error");
    } finally {
      setBusyId(null);
    }
  };

  const handleSaveEdit = async (c: VideoCoverItem) => {
    setBusyId(c.id);
    try {
      const res = await studioApi.updateProjectCover(projectId, c.id, {
        label: editLabel.trim() || c.label,
        aspect: editAspect,
      });
      setCovers(res.covers);
      setEditingId(null);
      await onCoversUpdated();
      onToast("已更新封面标签与比例", "info");
    } catch (err) {
      onToast(err instanceof Error ? err.message : "更新封面失败", "error");
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (c: VideoCoverItem) => {
    if (!window.confirm(`确定删除封面「${c.label} (${c.aspect})」吗？`)) return;
    setBusyId(c.id);
    try {
      const res = await studioApi.deleteProjectCover(projectId, c.id);
      setCovers(res.covers);
      if (previewCover?.id === c.id) setPreviewCover(null);
      await onCoversUpdated();
      onToast("已删除该封面", "info");
    } catch (err) {
      onToast(err instanceof Error ? err.message : "删除封面失败", "error");
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-[55] bg-[var(--ba-backdrop)] backdrop-blur-xs flex items-center justify-center p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-5xl max-h-[86vh] rounded-2xl border border-[var(--ba-border)] bg-[var(--ba-panel)] ba-shadow-md flex flex-col overflow-hidden text-[var(--ba-text)]"
      >
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-[var(--ba-border)] flex items-center justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <h2 className="font-bold text-[0.9375rem] flex items-center gap-2 truncate">
              <span>配套封面管理 · {projectName}</span>
              <span className="px-2 py-0.5 rounded-full bg-[var(--ba-soft)] border border-[var(--ba-border)] text-xs font-mono text-[var(--ba-blue-text)] shrink-0">
                {covers.length} 张封面
              </span>
            </h2>
            <p className="text-xs text-[var(--ba-muted)] mt-0.5">
              同一视频可同时存放多张不同比例封面（如 16:9 B站横屏、3:4 小红书、9:16 抖音、4:3 科普、A/B 测试版）
            </p>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-[var(--ba-muted)] hover:text-[var(--ba-text)] hover:bg-[var(--ba-soft)] cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Upload New Cover Bar */}
        <div className="px-5 py-3 border-b border-[var(--ba-border)] bg-[var(--ba-panel-2)] flex flex-wrap items-center gap-2 shrink-0">
          <select
            value={uploadAspect}
            onChange={(e) => setUploadAspect(e.target.value as "auto" | CoverAspectRatio)}
            className="rounded-xl px-2.5 py-1.5 border border-[var(--ba-border)] bg-[var(--ba-panel)] text-xs font-semibold text-[var(--ba-text)] cursor-pointer"
          >
            <option value="auto">自动识别图片比例（推荐）</option>
            {ASPECT_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>

          <input
            type="text"
            value={uploadLabel}
            onChange={(e) => setUploadLabel(e.target.value)}
            placeholder="封面备注名（如：B站主图 / 小红书竖版，留空自动命名）"
            className="flex-1 min-w-48 rounded-xl px-3 py-1.5 border border-[var(--ba-border)] bg-[var(--ba-panel)] text-xs text-[var(--ba-text)]"
          />

          <label className="inline-flex items-center gap-1.5 text-xs text-[var(--ba-muted)] cursor-pointer select-none px-1">
            <input
              type="checkbox"
              checked={makePrimary}
              onChange={(e) => setMakePrimary(e.target.checked)}
              className="accent-[var(--ba-primary)]"
            />
            设为默认主封面
          </label>

          <button
            type="button"
            disabled={uploading}
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-[var(--ba-primary)] hover:bg-[var(--ba-primary-hover)] text-white text-xs font-bold cursor-pointer disabled:opacity-50 whitespace-nowrap"
          >
            {uploading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ImagePlus className="w-3.5 h-3.5" />}
            上传封面（支持多选）
          </button>

          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept="image/png,image/jpeg,image/webp,image/gif"
            className="hidden"
            onChange={(e) => void handleFilesSelected(e.target.files)}
          />
        </div>

        {/* Aspect Filter Tabs */}
        <div className="px-5 py-2.5 border-b border-[var(--ba-border)] bg-[var(--ba-panel)] flex flex-wrap items-center gap-1.5 shrink-0">
          <button
            onClick={() => setFilterAspect("all")}
            className={`px-2.5 py-1 rounded-lg text-xs font-bold transition cursor-pointer ${
              filterAspect === "all"
                ? "bg-[var(--ba-primary)] text-white"
                : "bg-[var(--ba-panel-2)] text-[var(--ba-muted)] hover:text-[var(--ba-text)]"
            }`}
          >
            全部 ({aspectCounts.all || 0})
          </button>
          {ASPECT_OPTIONS.map((opt) => {
            const cnt = aspectCounts[opt.value] || 0;
            return (
              <button
                key={opt.value}
                onClick={() => setFilterAspect(opt.value)}
                className={`px-2.5 py-1 rounded-lg text-xs font-bold transition cursor-pointer ${
                  filterAspect === opt.value
                    ? "bg-[var(--ba-soft)] text-[var(--ba-blue-text)] border border-[var(--ba-primary)]"
                    : "bg-[var(--ba-panel-2)] text-[var(--ba-muted)] hover:text-[var(--ba-text)] border border-transparent"
                } ${cnt === 0 ? "opacity-55" : ""}`}
              >
                {opt.short} ({cnt})
              </button>
            );
          })}
        </div>

        {/* Covers Grid */}
        <div className="flex-1 overflow-y-auto p-5 bg-[var(--ba-panel-2)]">
          {loading ? (
            <div className="h-48 flex items-center justify-center gap-2 text-sm text-[var(--ba-muted)]">
              <Loader2 className="w-5 h-5 animate-spin text-[var(--ba-blue-text)]" />
              正在加载配套封面...
            </div>
          ) : visibleCovers.length === 0 ? (
            <div className="h-52 flex flex-col items-center justify-center gap-2 text-sm text-[var(--ba-muted)] text-center">
              <ImagePlus className="w-8 h-8 text-[var(--ba-border-strong)]" />
              <div>
                {covers.length === 0
                  ? "这个视频还没有上传配套封面。可在上方一次上传 16:9 横屏、3:4 小红书、9:16 竖屏等多张封面。"
                  : `当前「${filterAspect}」比例下暂无封面。`}
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {visibleCovers.map((c) => {
                const isEditing = editingId === c.id;
                const isBusy = busyId === c.id;
                return (
                  <div
                    key={c.id}
                    className={`rounded-2xl border overflow-hidden flex flex-col ba-shadow-sm transition ${
                      c.isPrimary
                        ? "border-[var(--ba-primary)] bg-[var(--ba-panel)] ring-1 ring-[var(--ba-primary)]/30"
                        : "border-[var(--ba-border)] bg-[var(--ba-panel)] hover:border-[var(--ba-primary)]"
                    }`}
                  >
                    {/* True-aspect uncropped preview */}
                    <div
                      onClick={() => setPreviewCover(c)}
                      className="relative h-48 bg-[#0C1424] flex items-center justify-center p-2 cursor-pointer group overflow-hidden"
                    >
                      <img
                        src={c.url}
                        alt={c.label}
                        loading="lazy"
                        className="max-w-full max-h-full object-contain rounded-md group-hover:scale-[1.02] transition"
                      />
                      <div className="absolute top-2 left-2 flex items-center gap-1">
                        <span className="px-2 py-0.5 rounded-md bg-black/75 text-white text-xs font-mono font-bold backdrop-blur-xs">
                          {c.aspect}
                          {c.width && c.height ? ` · ${c.width}×${c.height}` : ""}
                        </span>
                      </div>
                      {c.isPrimary && (
                        <span className="absolute top-2 right-2 inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[var(--ba-primary)] text-white text-xs font-bold shadow-xs">
                          <Star className="w-3 h-3 fill-current" />
                          主封面
                        </span>
                      )}
                    </div>

                    <div className="p-3 flex-1 flex flex-col justify-between gap-2.5">
                      {isEditing ? (
                        <div className="space-y-2">
                          <input
                            type="text"
                            value={editLabel}
                            onChange={(e) => setEditLabel(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") void handleSaveEdit(c);
                              if (e.key === "Escape") setEditingId(null);
                            }}
                            autoFocus
                            className="w-full rounded-lg px-2.5 py-1 border border-[var(--ba-primary)] bg-[var(--ba-elevated)] text-xs font-semibold text-[var(--ba-text)]"
                          />
                          <select
                            value={editAspect}
                            onChange={(e) => setEditAspect(e.target.value as CoverAspectRatio)}
                            className="w-full rounded-lg px-2 py-1 border border-[var(--ba-border)] bg-[var(--ba-elevated)] text-xs text-[var(--ba-text)]"
                          >
                            {ASPECT_OPTIONS.map((opt) => (
                              <option key={opt.value} value={opt.value}>
                                {opt.label}
                              </option>
                            ))}
                          </select>
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => setEditingId(null)}
                              className="px-2 py-1 rounded-lg border border-[var(--ba-border)] text-xs text-[var(--ba-muted)] cursor-pointer"
                            >
                              取消
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleSaveEdit(c)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[var(--ba-primary)] text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                            >
                              {isBusy ? <Loader2 className="w-3 h-3 animate-spin" /> : <Check className="w-3 h-3" />}
                              保存
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="flex items-start justify-between gap-2">
                          <div className="font-bold text-sm text-[var(--ba-text)] truncate" title={c.label}>
                            {c.label}
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingId(c.id);
                              setEditLabel(c.label);
                              setEditAspect(c.aspect);
                            }}
                            title="修改封面名称或比例标签"
                            className="p-1 rounded-lg text-[var(--ba-muted)] hover:text-[var(--ba-blue-text)] hover:bg-[var(--ba-soft)] cursor-pointer shrink-0"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      )}

                      <div className="flex flex-wrap items-center justify-between gap-1.5 pt-2 border-t border-[var(--ba-border)]/70">
                        <div className="flex items-center gap-1">
                          {!c.isPrimary && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleSetPrimary(c)}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[var(--ba-soft)] hover:bg-[var(--ba-soft-hover)] text-[var(--ba-blue-text)] text-xs font-bold cursor-pointer disabled:opacity-50"
                            >
                              <Star className="w-3 h-3" />
                              设为主封面
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setPreviewCover(c)}
                            title="查看大图"
                            className="p-1.5 rounded-lg border border-[var(--ba-border)] bg-[var(--ba-panel-2)] hover:bg-[var(--ba-soft)] text-[var(--ba-text)] cursor-pointer"
                          >
                            <Eye className="w-3.5 h-3.5" />
                          </button>
                          <a
                            href={c.url}
                            download={`${projectName}-${c.aspect}-${c.label}.png`}
                            target="_blank"
                            rel="noreferrer"
                            title="下载封面原图"
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-[var(--ba-border)] bg-[var(--ba-panel-2)] hover:bg-[var(--ba-soft)] text-[var(--ba-text)] text-xs font-semibold"
                          >
                            <Download className="w-3 h-3" />
                            下载
                          </a>
                        </div>

                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleDelete(c)}
                          title="删除该封面"
                          className="p-1.5 rounded-lg border border-[var(--ba-pink-border)] bg-[var(--ba-pink-bg)] hover:bg-[var(--ba-pink-hover)] text-[var(--ba-pink-text)] cursor-pointer disabled:opacity-50"
                        >
                          {isBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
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

      {/* Fullscreen Lightbox */}
      {previewCover && (
        <div
          onClick={() => setPreviewCover(null)}
          className="fixed inset-0 z-[65] bg-black/85 backdrop-blur-xs flex items-center justify-center p-6"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-5xl rounded-2xl border border-white/15 bg-[#0D1526] text-white overflow-hidden shadow-2xl flex flex-col max-h-[90vh]"
          >
            <div className="px-4 py-3 border-b border-white/10 flex items-center justify-between gap-2">
              <div className="font-bold text-sm truncate">
                {previewCover.label} · {previewCover.aspect}
                {previewCover.width && previewCover.height
                  ? ` (${previewCover.width}×${previewCover.height})`
                  : ""}
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <a
                  href={previewCover.url}
                  download={`${projectName}-${previewCover.aspect}-${previewCover.label}.png`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[var(--ba-primary)] hover:bg-[var(--ba-primary-hover)] text-white text-xs font-bold"
                >
                  <Download className="w-3.5 h-3.5" />
                  下载原图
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
                alt={previewCover.label}
                className="max-w-full max-h-[75vh] object-contain rounded-lg"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
