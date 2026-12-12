import React, { useEffect, useRef, useState } from "react";
import {
  Activity,
  AlertTriangle,
  Bot,
  Box,
  Check,
  CheckCircle2,
  ClipboardPlus,
  Copy,
  FileAudio,
  FileImage,
  FileVideo,
  FolderUp,
  History,
  Layers,
  Loader2,
  MessageSquare,
  Music,
  Plus,
  RefreshCw,
  RotateCcw,
  Scissors,
  Send,
  Share,
  Sliders,
  Sparkles,
  Trash2,
  Upload,
  User,
  Volume2,
  VolumeX,
  XCircle,
} from "lucide-react";
import type {
  AudioTrackItem,
  HistoryEntry,
  MediaAsset,
  TimelineOperation,
  TimelineProject,
  VideoCollection,
} from "@studio/schema";
import {
  studioApi,
  type ReferenceAnalysisResult,
  type ReviewCommentItem,
} from "../api";
import {
  formatBytes,
  formatSpeed,
  UploadCancelledError,
  uploadFileResumable,
  type UploadItemStatus,
} from "../upload-manager";
import { MediaToolsPanel } from "./MediaToolsPanel";

interface UploadQueueRow {
  id: string;
  file: File;
  name: string;
  size: number;
  uploadedBytes: number;
  targetCollectionId: string | null;
  status: UploadItemStatus;
  percent: number;
  speedBps: number;
  detail: string;
  error?: string;
}

interface AssetBoxPanelProps {
  project: TimelineProject;
  collection?: VideoCollection | null;
  sharedAssets?: Record<string, MediaAsset>;
  onCollectionAssetsUpdated: (
    collection: VideoCollection | null,
    sharedAssets: Record<string, MediaAsset>,
  ) => void;
  onOpenCollections: () => void;
  history: HistoryEntry[];
  comments: ReviewCommentItem[];
  currentFrame: number;
  onJumpToFrame: (frame: number) => void;
  onApplyOp: (op: TimelineOperation, toolName?: string) => Promise<void>;
  onProjectUpdated: (project: TimelineProject) => void;
  onHistoryRestored: (project: TimelineProject, history: HistoryEntry[]) => void;
  onCommentsUpdated: (comments: ReviewCommentItem[]) => void;
  onOpenSettings: () => void;
  onSendToDirector: (prompt: string) => void;
  onDispatchHandoff: (input: {
    title: string;
    details: string;
    priority?: "low" | "normal" | "high";
    timeSec?: number;
    xPct?: number;
    yPct?: number;
    createdBy?: "copilot" | "human" | "client-review";
  }) => Promise<void>;
  onToast: (text: string, tone?: "info" | "agent" | "error") => void;
  requestedTab?: "assets" | "tools" | "log";
  requestedTool?: "tts" | "capture" | "stock" | "ai";
  requestedAiKind?: "image" | "video";
  navNonce?: number;
}

const KIND_LABELS: Record<AudioTrackItem["kind"], { text: string; color: string }> = {
  voice: { text: "口播配音", color: "text-[var(--ba-blue-text)] bg-[var(--ba-soft)] border-[var(--ba-border)]" },
  bgm: { text: "背景音乐", color: "text-[var(--ba-yellow-text)] bg-[var(--ba-yellow-bg)] border-[var(--ba-yellow-border)]" },
  sfx: { text: "转场音效", color: "text-[var(--ba-pink-text)] bg-[var(--ba-pink-bg)] border-[var(--ba-pink-border)]" },
};

export const AssetBoxPanel: React.FC<AssetBoxPanelProps> = ({
  project,
  collection,
  sharedAssets,
  onCollectionAssetsUpdated,
  onOpenCollections,
  history,
  comments,
  currentFrame,
  onJumpToFrame,
  onApplyOp,
  onProjectUpdated,
  onHistoryRestored,
  onCommentsUpdated,
  onOpenSettings,
  onSendToDirector,
  onDispatchHandoff,
  onToast,
  requestedTab,
  requestedTool,
  requestedAiKind,
  navNonce,
}) => {
  const [tab, setTab] = useState<"assets" | "tools" | "log">("assets");
  const [uploadTarget, setUploadTarget] = useState<"episode" | "collection">("episode");
  const [uploadQueue, setUploadQueue] = useState<UploadQueueRow[]>([]);
  const [extractingAssetId, setExtractingAssetId] = useState<string | null>(null);
  const [trimmingSilenceId, setTrimmingSilenceId] = useState<string | null>(null);
  const [analyzingRefId, setAnalyzingRefId] = useState<string | null>(null);
  const [deletingAssetId, setDeletingAssetId] = useState<string | null>(null);
  const [promotingAssetId, setPromotingAssetId] = useState<string | null>(null);
  const [refResult, setRefResult] = useState<{ assetId: string; data: ReferenceAnalysisResult } | null>(
    null,
  );
  const [varDrafts, setVarDrafts] = useState<Record<string, string>>({});
  const [volumeDrafts, setVolumeDrafts] = useState<Record<string, number>>({});
  const volumeDraftsRef = useRef<Record<string, number>>({});
  const [restoringVer, setRestoringVer] = useState<number | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const pendingRowsRef = useRef<UploadQueueRow[]>([]);
  const uploadControllersRef = useRef<Map<string, AbortController>>(new Map());
  const cancelledIdsRef = useRef<Set<string>>(new Set());
  const queueRunningRef = useRef(false);

  useEffect(() => {
    if (requestedTab) setTab(requestedTab);
  }, [requestedTab, navNonce]);

  useEffect(() => {
    const vars = project.composition?.variables ?? [];
    const next: Record<string, string> = {};
    for (const v of vars) next[v.key] = v.value;
    setVarDrafts(next);
  }, [project.composition?.variables, project.version]);

  const assets = Object.values(project.assets);
  const sharedAssetList = Object.values(sharedAssets ?? {});
  const allAssetsForDropdown = [...sharedAssetList, ...assets];
  const audioTracks = project.audioTracks ?? [];
  const templateVars = project.composition?.variables ?? [];
  const unresolvedCount = comments.filter((c) => !c.resolved).length;
  const fps = Math.max(1, project.meta.fps || 30);

  const updateQueueRow = (rowId: string, patch: Partial<UploadQueueRow>) => {
    setUploadQueue((prev) =>
      prev.map((row) => (row.id === rowId ? { ...row, ...patch } : row)),
    );
  };

  const runSingleQueueUpload = async (row: UploadQueueRow) => {
    if (cancelledIdsRef.current.has(row.id)) return;
    const ac = new AbortController();
    uploadControllersRef.current.set(row.id, ac);
    try {
      const res = await uploadFileResumable({
        projectId: project.id,
        collectionId: row.targetCollectionId,
        file: row.file,
        signal: ac.signal,
        onUpdate: (ev) => {
          updateQueueRow(row.id, {
            status: ev.status,
            percent: ev.percent,
            uploadedBytes: ev.uploadedBytes,
            speedBps: ev.speedBps,
            detail: ev.detail,
            error: ev.error,
          });
        },
      });
      if (row.targetCollectionId && res.collection) {
        onCollectionAssetsUpdated(res.collection, res.sharedAssets ?? res.collection.sharedAssets);
        onToast(`已上传合集共享素材「${res.asset.name}」（全合集分集立即可用）`, "info");
      } else if (res.project) {
        onProjectUpdated(res.project);
        onToast(`已上传素材「${res.asset.name}」`, "info");
      }
    } catch (err) {
      if (err instanceof UploadCancelledError || ac.signal.aborted) {
        updateQueueRow(row.id, {
          status: "cancelled",
          speedBps: 0,
          detail: "已手动取消上传（已传分片已保留，可继续）",
          error: undefined,
        });
        onToast(`已取消上传「${row.name}」`, "info");
        return;
      }
      const msg = err instanceof Error ? err.message : "上传失败";
      updateQueueRow(row.id, {
        status: "failed",
        detail: `失败：${msg}`,
        error: msg,
      });
      onToast(`「${row.name}」上传失败：${msg}`, "error");
    } finally {
      uploadControllersRef.current.delete(row.id);
    }
  };

  // Strictly serial queue pump (1 chunk / 1 file in flight at a time to avoid uplink contention)
  const drainUploadQueue = async () => {
    if (queueRunningRef.current) return;
    queueRunningRef.current = true;
    try {
      while (pendingRowsRef.current.length > 0) {
        const nextRow = pendingRowsRef.current.shift()!;
        await runSingleQueueUpload(nextRow);
      }
    } finally {
      queueRunningRef.current = false;
    }
  };

  const handleUploadFiles = async (files: FileList | File[]) => {
    const arr = Array.from(files);
    if (arr.length === 0) return;

    const targetColId = uploadTarget === "collection" && collection ? collection.id : null;
    const newRows: UploadQueueRow[] = arr.map((file, idx) => ({
      id: `uq_${Date.now().toString(36)}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
      file,
      name: file.name,
      size: file.size,
      uploadedBytes: 0,
      targetCollectionId: targetColId,
      status: "queued",
      percent: 0,
      speedBps: 0,
      detail: targetColId ? "排队上传至合集共享库..." : "排队等待上传...",
    }));

    setUploadQueue((prev) => [...newRows, ...prev].slice(0, 30));
    pendingRowsRef.current.push(...newRows);
    void drainUploadQueue();
  };

  const handleRetryQueueItem = async (row: UploadQueueRow) => {
    cancelledIdsRef.current.delete(row.id);
    updateQueueRow(row.id, {
      status: "queued",
      error: undefined,
      detail: "已加入续传队列...",
    });
    pendingRowsRef.current.push(row);
    void drainUploadQueue();
  };

  const handleCancelQueueItem = (row: UploadQueueRow) => {
    cancelledIdsRef.current.add(row.id);
    pendingRowsRef.current = pendingRowsRef.current.filter((r) => r.id !== row.id);
    const ac = uploadControllersRef.current.get(row.id);
    if (ac) {
      ac.abort();
    } else {
      updateQueueRow(row.id, {
        status: "cancelled",
        speedBps: 0,
        detail: "已手动取消上传",
      });
      onToast(`已取消上传「${row.name}」`, "info");
    }
  };

  const handleCancelAllUploads = () => {
    const activeRows = uploadQueue.filter(
      (r) =>
        r.status === "queued" ||
        r.status === "checking" ||
        r.status === "uploading" ||
        r.status === "retrying" ||
        r.status === "verifying",
    );
    for (const r of activeRows) {
      cancelledIdsRef.current.add(r.id);
    }
    pendingRowsRef.current = [];
    for (const ac of uploadControllersRef.current.values()) {
      ac.abort();
    }
    setUploadQueue((prev) =>
      prev.map((r) =>
        r.status === "queued" ||
        r.status === "checking" ||
        r.status === "uploading" ||
        r.status === "retrying" ||
        r.status === "verifying"
          ? { ...r, status: "cancelled", speedBps: 0, detail: "已手动取消上传" }
          : r,
      ),
    );
    if (activeRows.length > 0) {
      onToast(`已取消 ${activeRows.length} 个素材上传任务`, "info");
    }
  };

  const handleAddAudioToFfmpeg = async (asset: MediaAsset, kind: AudioTrackItem["kind"]) => {
    try {
      const track: AudioTrackItem = {
        id: `aud_${kind}_${Date.now().toString(36)}`,
        name: asset.name,
        kind,
        assetId: asset.id,
        startSec: 0,
        trimStartSec: 0,
        volume: kind === "bgm" ? 0.18 : kind === "sfx" ? 0.45 : 1,
        fadeInSec: kind === "bgm" ? 0.4 : 0.03,
        fadeOutSec: kind === "bgm" ? 0.8 : 0.04,
        muted: false,
      };
      const res = await studioApi.upsertAudioTrack(project.id, track);
      onProjectUpdated(res.project);
      onToast(`已加入 FFmpeg 独立${KIND_LABELS[kind].text}轨`, "info");
    } catch (err) {
      onToast(err instanceof Error ? err.message : "添加音轨失败", "error");
    }
  };

  const handleExtractBeats = async (asset: MediaAsset) => {
    setExtractingAssetId(asset.id);
    try {
      const res = await studioApi.extractBeats(project.id, { assetId: asset.id });
      onProjectUpdated(res.project);
      onToast(
        `已提取 ${res.beats.length} 个鼓点（约 ${res.estimatedBpm} BPM），已自动喂给 AI 导演！`,
        "info",
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : "提取鼓点失败", "error");
    } finally {
      setExtractingAssetId(null);
    }
  };

  const handleTrimSilences = async (asset: MediaAsset) => {
    setTrimmingSilenceId(asset.id);
    try {
      const res = await studioApi.trimSilences(project.id, { assetId: asset.id });
      if (!res.trimmed) {
        onToast(res.reason || "未检测到可裁剪的明显静音气口", "info");
      } else {
        onProjectUpdated(res.project);
        onToast(
          `去气口完成：切除 ${res.silenceCount} 处静音（省去 ${res.removedSec.toFixed(1)}s），已生成新素材！`,
          "info",
        );
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : "智能去气口失败", "error");
    } finally {
      setTrimmingSilenceId(null);
    }
  };

  const handleAnalyzeReference = async (asset: MediaAsset) => {
    setAnalyzingRefId(asset.id);
    try {
      const res = await studioApi.analyzeReferenceVideo(project.id, asset.id);
      onProjectUpdated(res.project);
      setRefResult({ assetId: asset.id, data: res });
      onToast(
        `Hypit 拆镜完成：检测到 ${res.shotCount} 个镜头，约 ${res.estimatedBpm || "-"} BPM`,
        "info",
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : "参考视频拆镜失败", "error");
    } finally {
      setAnalyzingRefId(null);
    }
  };

  const handleRestoreVersion = async (ver: number) => {
    if (!window.confirm(`确定一键恢复到历史版本 v${ver} 吗？（当前画面也会保留在历史记录里）`))
      return;
    setRestoringVer(ver);
    try {
      const res = await studioApi.restoreHistoryVersion(project.id, ver);
      onHistoryRestored(res.project, res.history);
      onToast(`已一键恢复到历史版本 v${ver}`, "info");
    } catch (err) {
      onToast(err instanceof Error ? err.message : "恢复失败", "error");
    } finally {
      setRestoringVer(null);
    }
  };

  const handleUpdateAudioTrack = async (track: AudioTrackItem, patch: Partial<AudioTrackItem>) => {
    try {
      const res = await studioApi.upsertAudioTrack(project.id, { ...track, ...patch });
      onProjectUpdated(res.project);
    } catch (err) {
      onToast(err instanceof Error ? err.message : "更新音轨失败", "error");
    }
  };

  const handleVolumeDraftChange = (trackId: string, nextVolume: number) => {
    volumeDraftsRef.current = { ...volumeDraftsRef.current, [trackId]: nextVolume };
    setVolumeDrafts((prev) => ({ ...prev, [trackId]: nextVolume }));
  };

  const commitVolumeDraft = async (track: AudioTrackItem) => {
    const draft = volumeDraftsRef.current[track.id];
    if (draft === undefined) return;
    const nextRef = { ...volumeDraftsRef.current };
    delete nextRef[track.id];
    volumeDraftsRef.current = nextRef;
    try {
      if (Math.abs(draft - track.volume) > 0.001) {
        await handleUpdateAudioTrack(track, { volume: draft });
      }
    } finally {
      setVolumeDrafts((prev) => {
        if (!(track.id in prev)) return prev;
        const copy = { ...prev };
        delete copy[track.id];
        return copy;
      });
    }
  };

  const handleDeleteAudioTrack = async (trackId: string) => {
    try {
      const res = await studioApi.deleteAudioTrack(project.id, trackId);
      onProjectUpdated(res.project);
    } catch (err) {
      onToast(err instanceof Error ? err.message : "删除音轨失败", "error");
    }
  };

  const handleDeleteAsset = async (asset: MediaAsset, isShared = false) => {
    const sizeText = asset.sizeBytes ? `（${formatBytes(asset.sizeBytes)}）` : "";
    const confirmMsg = isShared
      ? `确定从合集「${collection?.name ?? ""}」删除共享素材「${asset.name}」${sizeText}吗？\n若本合集其他分集仍引用它，将无法在那些分集里显示；未被任何工程引用的物理文件会同步清理。`
      : `确定删除云端素材「${asset.name}」${sizeText}吗？\n将从当前工程移除并清理关联音轨，且若未被其他工程引用会同步删除服务器硬盘文件。`;
    if (!window.confirm(confirmMsg)) return;
    setDeletingAssetId(asset.id);
    try {
      if (isShared && collection) {
        const res = await studioApi.deleteCollectionAsset(collection.id, asset.id);
        onCollectionAssetsUpdated(res.collection, res.sharedAssets);
        onToast(
          res.fileRemoved && res.freedBytes > 0
            ? `已删除合集共享素材「${asset.name}」，释放 ${formatBytes(res.freedBytes)}`
            : `已从合集移除共享素材「${asset.name}」`,
          "info",
        );
      } else {
        const res = await studioApi.deleteAsset(project.id, asset.id);
        if (refResult?.assetId === asset.id) setRefResult(null);
        onProjectUpdated(res.project);
        onToast(
          res.fileRemoved && res.freedBytes > 0
            ? `已删除素材「${asset.name}」，释放服务器空间 ${formatBytes(res.freedBytes)}`
            : `已从工程移除素材「${asset.name}」`,
          "info",
        );
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : "删除素材失败", "error");
    } finally {
      setDeletingAssetId(null);
    }
  };

  const handlePromoteAsset = async (asset: MediaAsset) => {
    if (!collection) {
      onOpenCollections();
      return;
    }
    setPromotingAssetId(asset.id);
    try {
      const res = await studioApi.promoteAssetToCollection(project.id, asset.id);
      onProjectUpdated(res.project);
      onCollectionAssetsUpdated(res.collection, res.sharedAssets);
      onToast(`已将「${asset.name}」升为合集「${res.collection.name}」共享素材！`, "info");
    } catch (err) {
      onToast(err instanceof Error ? err.message : "升级共享失败", "error");
    } finally {
      setPromotingAssetId(null);
    }
  };

  return (
    <aside className="w-80 shrink-0 border-r border-[var(--ba-border)] bg-[var(--ba-panel)] flex flex-col overflow-hidden text-[var(--ba-text)]">
      {/* Tabs */}
      <div className="grid grid-cols-3 border-b border-[var(--ba-border)] bg-[var(--ba-panel)] text-[0.8125rem] font-bold shrink-0">
        {[
          { id: "assets" as const, label: "素材箱", icon: FolderUp },
          { id: "tools" as const, label: "AI 工具", icon: Sparkles },
          { id: "log" as const, label: "版本/意见", icon: History, badge: unresolvedCount },
        ].map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              onClick={() => setTab(item.id)}
              className={`py-2.5 flex items-center justify-center gap-1 border-b-2 transition cursor-pointer relative ${
                active
                  ? "border-[var(--ba-primary)] text-[var(--ba-blue-text)] bg-[var(--ba-soft)]/85"
                  : "border-transparent text-[var(--ba-muted)] hover:text-[var(--ba-text)] hover:bg-[var(--ba-panel-2)]"
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {item.label}
              {item.badge ? (
                <span className="px-1.5 py-0.2 rounded-full bg-[var(--ba-yellow-solid)] text-[#142138] text-xs font-extrabold">
                  {item.badge}
                </span>
              ) : null}
            </button>
          );
        })}
      </div>

      {/* Tab 1: Asset Box, Hypit Template Variables & Independent FFmpeg Audio Tracks */}
      {tab === "assets" && (
        <div className="flex-1 overflow-y-auto p-3 space-y-4 text-sm bg-[var(--ba-panel-2)]">
          {templateVars.length > 0 && (
            <div className="p-3 rounded-2xl border border-[var(--ba-border)] bg-[var(--ba-panel)] ba-shadow-sm space-y-2.5">
              <div className="flex items-center justify-between">
                <div className="font-bold text-[0.8125rem] text-[var(--ba-text)] flex items-center gap-1.5">
                  <Sliders className="w-3.5 h-3.5 text-[var(--ba-icon)]" />
                  模板变量 · 一键换词出变体
                </div>
                <span className="text-xs font-mono text-[var(--ba-muted)]">
                  {templateVars.length} 槽位
                </span>
              </div>
              <div className="space-y-2">
                {templateVars.map((v) => (
                  <div key={v.key} className="space-y-0.5">
                    <label className="text-xs text-[var(--ba-muted)] flex items-center justify-between font-medium">
                      <span>{v.label}</span>
                      <span className="font-mono text-[var(--ba-icon)]">{`{{${v.key}}}`}</span>
                    </label>
                    {v.type === "color" ? (
                      <div className="flex items-center gap-1.5">
                        <input
                          type="color"
                          value={varDrafts[v.key] || "#128AFA"}
                          onChange={(e) => setVarDrafts({ ...varDrafts, [v.key]: e.target.value })}
                          className="w-7 h-7 rounded cursor-pointer border border-[var(--ba-border)] bg-[var(--ba-panel)]"
                        />
                        <input
                          type="text"
                          value={varDrafts[v.key] ?? ""}
                          onChange={(e) => setVarDrafts({ ...varDrafts, [v.key]: e.target.value })}
                          className="flex-1 rounded-lg px-2 py-1 border border-[var(--ba-border)] bg-[var(--ba-panel-2)] font-mono text-[0.8125rem] text-[var(--ba-text)]"
                        />
                      </div>
                    ) : v.type === "asset" ? (
                      <select
                        value={varDrafts[v.key] ?? ""}
                        onChange={(e) => setVarDrafts({ ...varDrafts, [v.key]: e.target.value })}
                        className="w-full rounded-lg px-2 py-1 border border-[var(--ba-border)] bg-[var(--ba-panel-2)] text-[0.8125rem] text-[var(--ba-text)]"
                      >
                        <option value="">选择素材...</option>
                        {allAssetsForDropdown.map((a) => (
                          <option key={a.id} value={`asset://${a.id}`}>
                            {a.name}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <input
                        type="text"
                        value={varDrafts[v.key] ?? ""}
                        onChange={(e) => setVarDrafts({ ...varDrafts, [v.key]: e.target.value })}
                        className="w-full rounded-lg px-2 py-1 border border-[var(--ba-border)] bg-[var(--ba-panel-2)] text-[0.8125rem] text-[var(--ba-text)]"
                      />
                    )}
                  </div>
                ))}
              </div>
              <button
                onClick={() => {
                  void onApplyOp(
                    { type: "composition.patchVars", values: varDrafts },
                    "ui_patch_vars",
                  );
                  onToast("已应用模板变量，大屏预览即时更新", "info");
                }}
                className="w-full py-1.5 rounded-lg bg-[var(--ba-primary)] hover:bg-[var(--ba-primary-hover)] text-white font-bold text-[0.8125rem] cursor-pointer shadow-xs transition"
              >
                应用变量 · 秒刷预览
              </button>
            </div>
          )}

          {/* Upload Target Switcher (Episode vs Collection Shared) */}
          {collection && (
            <div className="flex items-center gap-1 p-1 rounded-xl border border-[var(--ba-border)] bg-[var(--ba-panel)] text-xs font-bold">
              <button
                type="button"
                onClick={() => setUploadTarget("episode")}
                className={`flex-1 py-1 px-2 rounded-lg transition cursor-pointer ${
                  uploadTarget === "episode"
                    ? "bg-[var(--ba-soft)] text-[var(--ba-blue-text)]"
                    : "text-[var(--ba-muted)] hover:text-[var(--ba-text)]"
                }`}
              >
                传到本集
              </button>
              <button
                type="button"
                onClick={() => setUploadTarget("collection")}
                className={`flex-1 py-1 px-2 rounded-lg transition cursor-pointer truncate ${
                  uploadTarget === "collection"
                    ? "bg-[var(--ba-primary)] text-white"
                    : "text-[var(--ba-muted)] hover:text-[var(--ba-text)]"
                }`}
                title={`上传到合集「${collection.name}」共享库，全合集分集立即可用`}
              >
                传到合集共享
              </button>
            </div>
          )}

          {/* Drag & Drop Upload Area */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragOver(true);
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragOver(false);
              void handleUploadFiles(e.dataTransfer.files);
            }}
            onClick={() => fileInputRef.current?.click()}
            className={`p-3.5 rounded-2xl border-2 border-dashed text-center space-y-1.5 cursor-pointer transition ${
              dragOver
                ? "border-[var(--ba-primary)] bg-[var(--ba-soft)]"
                : "border-[var(--ba-border)] bg-[var(--ba-panel)] hover:bg-[var(--ba-soft)]/80"
            }`}
          >
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept="image/*,video/*,audio/*,.glb,.gltf,model/gltf-binary,model/gltf+json"
              className="hidden"
              onChange={(e) => {
                if (e.target.files) void handleUploadFiles(e.target.files);
                e.target.value = "";
              }}
            />
            {uploadQueue.some((r) => r.status === "uploading" || r.status === "retrying" || r.status === "checking" || r.status === "verifying") ? (
              <div className="flex items-center justify-center gap-2 text-[var(--ba-blue-text)] font-bold">
                <Loader2 className="w-4 h-4 animate-spin" />
                上传队列进行中（可继续拖入更多文件）
              </div>
            ) : (
              <>
                <Upload className="w-4 h-4 mx-auto text-[var(--ba-icon)]" />
                <div className="font-bold text-[0.8125rem] text-[var(--ba-text)]">
                  {uploadTarget === "collection" && collection
                    ? `拖入上传到合集「${collection.name}」共享库`
                    : "拖入或点击上传素材"}
                </div>
                <div className="text-xs text-[var(--ba-muted)]">
                  支持 512KB 分片断点续传 · 截图、MP4、BGM、配音、3D (.glb/.gltf)
                </div>
              </>
            )}
          </div>

          {/* Per-File Resumable Upload Queue State Machine */}
          {uploadQueue.length > 0 && (
            <div className="p-2.5 rounded-2xl border border-[var(--ba-border)] bg-[var(--ba-panel)] ba-shadow-sm space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-bold text-[var(--ba-text)]">
                  上传任务队列 ({uploadQueue.filter((r) => r.status === "done").length}/{uploadQueue.length})
                </span>
                <div className="flex items-center gap-2">
                  {uploadQueue.some(
                    (r) =>
                      r.status === "queued" ||
                      r.status === "checking" ||
                      r.status === "uploading" ||
                      r.status === "retrying" ||
                      r.status === "verifying",
                  ) && (
                    <button
                      onClick={handleCancelAllUploads}
                      className="text-[var(--ba-pink-text)] hover:underline font-semibold cursor-pointer"
                    >
                      全部取消
                    </button>
                  )}
                  {uploadQueue.some((r) => r.status === "done" || r.status === "failed" || r.status === "cancelled") && (
                    <button
                      onClick={() =>
                        setUploadQueue((prev) =>
                          prev.filter((r) => r.status !== "done" && r.status !== "cancelled"),
                        )
                      }
                      className="text-[var(--ba-muted)] hover:text-[var(--ba-blue-text)] cursor-pointer"
                    >
                      清除已完成/已取消
                    </button>
                  )}
                </div>
              </div>
              <div className="space-y-2 max-h-60 overflow-y-auto pr-0.5">
                {uploadQueue.map((row) => {
                  const isActiveRow =
                    row.status === "queued" ||
                    row.status === "checking" ||
                    row.status === "uploading" ||
                    row.status === "retrying" ||
                    row.status === "verifying";
                  return (
                  <div
                    key={row.id}
                    className={`p-2 rounded-xl border text-xs space-y-1.5 ${
                      row.status === "failed"
                        ? "border-[var(--ba-pink-border)] bg-[var(--ba-pink-bg)]"
                        : row.status === "retrying"
                          ? "border-[var(--ba-yellow-border)] bg-[var(--ba-yellow-bg)]"
                          : "border-[var(--ba-border)] bg-[var(--ba-panel-2)]"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1.5">
                      <div className="flex items-center gap-1.5 min-w-0">
                        {row.status === "done" ? (
                          <CheckCircle2 className="w-3.5 h-3.5 text-[var(--ba-blue-text)] shrink-0" />
                        ) : row.status === "failed" || row.status === "cancelled" ? (
                          <XCircle className="w-3.5 h-3.5 text-[var(--ba-pink-text)] shrink-0" />
                        ) : row.status === "retrying" ? (
                          <AlertTriangle className="w-3.5 h-3.5 text-[var(--ba-yellow-text)] shrink-0" />
                        ) : (
                          <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--ba-icon)] shrink-0" />
                        )}
                        <span className="font-semibold text-[var(--ba-text)] truncate" title={row.name}>
                          {row.name}
                        </span>
                      </div>
                      <span className="font-mono text-[var(--ba-muted)] shrink-0 tabular-nums">
                        {row.status === "done"
                          ? formatBytes(row.size)
                          : `${formatBytes(row.uploadedBytes)} / ${formatBytes(row.size)}`}
                      </span>
                    </div>

                    {/* Progress bar */}
                    <div className="h-1.5 w-full rounded-full bg-[var(--ba-bg)] overflow-hidden">
                      <div
                        className={`h-full transition-all duration-200 ${
                          row.status === "failed" || row.status === "cancelled"
                            ? "bg-[var(--ba-pink-solid)]"
                            : row.status === "retrying"
                              ? "bg-[var(--ba-yellow-solid)]"
                              : "bg-[var(--ba-primary)]"
                        }`}
                        style={{ width: `${Math.max(row.status === "queued" ? 2 : 4, row.percent)}%` }}
                      />
                    </div>

                    {/* Status line + manual cancel / retry button */}
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`truncate font-mono ${
                          row.status === "failed" || row.status === "cancelled"
                            ? "text-[var(--ba-pink-text)] font-semibold"
                            : row.status === "retrying"
                              ? "text-[var(--ba-yellow-text)] font-semibold"
                              : "text-[var(--ba-muted)]"
                        }`}
                        title={row.detail}
                      >
                        {row.detail}
                      </span>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {row.status === "uploading" && row.speedBps > 0 && (
                          <span className="px-1.5 py-0.2 rounded bg-[var(--ba-soft)] text-[var(--ba-blue-text)] font-mono font-semibold tabular-nums">
                            {formatSpeed(row.speedBps)}
                          </span>
                        )}
                        {isActiveRow && (
                          <button
                            type="button"
                            onClick={() => handleCancelQueueItem(row)}
                            title="手动取消该素材上传"
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg border border-[var(--ba-pink-border)] bg-[var(--ba-pink-bg)] hover:bg-[var(--ba-pink-hover)] text-[var(--ba-pink-text)] font-bold cursor-pointer"
                          >
                            取消
                          </button>
                        )}
                        {(row.status === "failed" || row.status === "cancelled") && (
                          <button
                            onClick={() => void handleRetryQueueItem(row)}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-[var(--ba-primary)] hover:bg-[var(--ba-primary-hover)] text-white font-bold cursor-pointer"
                          >
                            <RefreshCw className="w-3 h-3" />
                            {row.status === "cancelled" ? "继续" : "重试"}
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Reference Video Analysis Result Preview */}
          {refResult && (
            <div className="p-3 rounded-2xl border border-[var(--ba-yellow-border)] bg-[var(--ba-yellow-bg)] space-y-2">
              <div className="flex items-center justify-between text-[0.8125rem] font-bold text-[var(--ba-yellow-text)]">
                <span>参考视频拆镜完成 · {refResult.data.shotCount} 幕</span>
                <span className="font-mono text-xs">
                  {refResult.data.durationSec}s
                  {refResult.data.estimatedBpm ? ` · ${refResult.data.estimatedBpm} BPM` : ""}
                </span>
              </div>
              <a href={refResult.data.contactSheetUrl} target="_blank" rel="noreferrer">
                <img
                  src={refResult.data.contactSheetUrl}
                  alt="参考分镜拼图"
                  className="w-full rounded-lg border border-[var(--ba-border)]"
                />
              </a>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  onClick={() =>
                    void onDispatchHandoff({
                      title: `按参考视频拆镜复刻（${refResult.data.shotCount} 幕）`,
                      details: `请调用 reference_analyze_video({ assetId: "${refResult.assetId}" }) 观察参考视频的 ${refResult.data.shotCount} 幕镜头节奏与版式，用 Hypit 复刻法（含 variables 可替换变量槽）复刻一条结构同款的新 HyperFrames 视频。`,
                      priority: "high",
                    })
                  }
                  className="py-1.5 rounded-lg bg-[var(--ba-primary)] hover:bg-[var(--ba-primary-hover)] text-white font-bold text-xs cursor-pointer"
                >
                  派给外部 Agent 复刻
                </button>
                <button
                  onClick={() =>
                    onSendToDirector(
                      `请先调用 reference_analyze_video({ assetId: "${refResult.assetId}" }) 仔细观察参考视频的每一幕镜头节奏与版式，然后用 Hypit 复刻法（含 variables 可替换变量槽）为我复刻一条结构同款、文案和主色可一键替换的新 HyperFrames 视频，完成后用 qa_visual_inspect 亲眼审片！`,
                    )
                  }
                  className="py-1.5 rounded-lg bg-[var(--ba-panel)] border border-[var(--ba-pink-border)] hover:bg-[var(--ba-pink-bg)] text-[var(--ba-pink-text)] font-bold text-xs cursor-pointer"
                >
                  现场副导快速复刻
                </button>
              </div>
            </div>
          )}

          {/* Independent FFmpeg Audio Tracks */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <div className="font-bold text-[0.8125rem] flex items-center gap-1.5 text-[var(--ba-text)]">
                <Music className="w-3.5 h-3.5 text-[var(--ba-icon)]" />
                FFmpeg 独立混音轨 ({audioTracks.length})
              </div>
              {(project.beats?.length ?? 0) > 0 && (
                <span className="px-1.5 py-0.5 rounded-full bg-[var(--ba-yellow-bg)] border border-[var(--ba-yellow-border)] text-xs text-[var(--ba-yellow-text)] font-mono font-bold">
                  {project.beats?.length} 鼓点
                </span>
              )}
            </div>

            {audioTracks.length === 0 ? (
              <div className="p-2.5 rounded-xl border border-[var(--ba-border)] bg-[var(--ba-panel)] text-xs text-[var(--ba-muted)] leading-relaxed">
                暂未配置音轨。去「AI 工具」生成配音，或上传 BGM 后点「加为 BGM 轨」，导出时由 FFmpeg 自动防爆音 + -14 LUFS 混音。
              </div>
            ) : (
              <div className="space-y-2">
                {audioTracks.map((tr) => {
                  const badge = KIND_LABELS[tr.kind];
                  return (
                    <div
                      key={tr.id}
                      className="p-2.5 rounded-xl border border-[var(--ba-border)] bg-[var(--ba-panel)] ba-shadow-sm space-y-2"
                    >
                      <div className="flex items-center justify-between gap-1.5">
                        <span
                          className={`px-1.5 py-0.5 rounded-md border text-xs font-bold shrink-0 ${badge.color}`}
                        >
                          {badge.text}
                        </span>
                        <span className="truncate font-semibold text-[0.8125rem] flex-1 text-[var(--ba-text)]">
                          {tr.name}
                        </span>
                        <button
                          onClick={() => void handleUpdateAudioTrack(tr, { muted: !tr.muted })}
                          className="p-1 text-[var(--ba-muted)] hover:text-[var(--ba-blue-text)] cursor-pointer"
                          title={tr.muted ? "取消静音" : "静音"}
                        >
                          {tr.muted ? (
                            <VolumeX className="w-3 h-3 text-[var(--ba-pink-text)]" />
                          ) : (
                            <Volume2 className="w-3 h-3" />
                          )}
                        </button>
                        <button
                          onClick={() => void handleDeleteAudioTrack(tr.id)}
                          className="p-1 text-[var(--ba-muted)] hover:text-[var(--ba-pink-text)] cursor-pointer"
                          title="移除音轨"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                      <div className="flex items-center gap-2 text-xs">
                        <span className="text-[var(--ba-muted)] shrink-0 font-mono">
                          起始 {tr.startSec.toFixed(1)}s
                        </span>
                        <input
                          type="range"
                          min={0}
                          max={1.5}
                          step={0.05}
                          value={volumeDrafts[tr.id] ?? tr.volume}
                          onChange={(e) =>
                            handleVolumeDraftChange(tr.id, Number(e.target.value))
                          }
                          onPointerUp={() => void commitVolumeDraft(tr)}
                          onTouchEnd={() => void commitVolumeDraft(tr)}
                          onKeyUp={() => void commitVolumeDraft(tr)}
                          onBlur={() => void commitVolumeDraft(tr)}
                          title={
                            (volumeDrafts[tr.id] ?? tr.volume) > 1
                              ? "当前 >100% 增益会在 FFmpeg 导出成片时生效（浏览器实时试听上限为 100%）"
                              : "拖动调节音轨音量，松手保存（超过 100% 为导出增益）"
                          }
                          className="flex-1 accent-[#128AFA] h-1.5 cursor-pointer"
                        />
                        <span className="font-mono text-[var(--ba-text)] font-semibold w-11 text-right tabular-nums">
                          {Math.round((volumeDrafts[tr.id] ?? tr.volume) * 100)}%
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Section 1: Collection Shared Assets (Live-linked across all episodes in this collection) */}
          {collection && (
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="font-bold text-[0.8125rem] text-[var(--ba-blue-text)] flex items-center gap-1.5 min-w-0">
                  <Layers className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">合集共享素材 · {collection.name} ({sharedAssetList.length})</span>
                </div>
                <button
                  onClick={onOpenCollections}
                  className="text-xs text-[var(--ba-muted)] hover:text-[var(--ba-blue-text)] shrink-0 cursor-pointer"
                >
                  管理合集
                </button>
              </div>
              {sharedAssetList.length === 0 ? (
                <div className="p-2.5 text-center text-[var(--ba-muted)] text-xs bg-[var(--ba-panel)] rounded-xl border border-dashed border-[var(--ba-border)]">
                  暂未上传合集共享素材。切上方「传到合集共享」上传立绘/BGM，或点下方单集素材的「升为合集共享」。
                </div>
              ) : (
                <div className="space-y-2">
                  {sharedAssetList.map((asset) => {
                    const Icon =
                      asset.kind === "model"
                        ? Box
                        : asset.kind === "audio"
                          ? FileAudio
                          : asset.kind === "video"
                            ? FileVideo
                            : FileImage;
                    return (
                      <div
                        key={`shared_${asset.id}`}
                        className="p-2.5 rounded-xl border border-[var(--ba-primary)]/45 bg-[var(--ba-panel)] ba-shadow-sm space-y-2"
                      >
                        <div className="flex items-center gap-2">
                          {asset.kind === "image" ? (
                            <img
                              src={asset.url}
                              alt={asset.name}
                              className="w-10 h-10 rounded-lg object-cover border border-[var(--ba-border)] shrink-0"
                            />
                          ) : (
                            <div className="w-10 h-10 rounded-lg bg-[var(--ba-soft)] border border-[var(--ba-border)] flex items-center justify-center shrink-0">
                              <Icon className="w-4 h-4 text-[var(--ba-icon)]" />
                            </div>
                          )}
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5">
                              <span className="px-1.5 py-0.2 rounded bg-[var(--ba-soft)] text-[var(--ba-blue-text)] text-xs font-bold shrink-0">
                                共享
                              </span>
                              <span className="font-semibold text-[0.8125rem] text-[var(--ba-text)] truncate" title={asset.name}>
                                {asset.name}
                              </span>
                            </div>
                            <div className="text-xs text-[var(--ba-muted)] font-mono truncate">
                              asset://{asset.id}
                              {asset.sizeBytes ? ` · ${formatBytes(asset.sizeBytes)}` : ""}
                            </div>
                          </div>
                          <button
                            disabled={deletingAssetId === asset.id}
                            onClick={() => void handleDeleteAsset(asset, true)}
                            title="从合集共享库删除"
                            className="p-1.5 rounded-lg text-[var(--ba-muted)] hover:text-[var(--ba-pink-text)] hover:bg-[var(--ba-pink-bg)] transition cursor-pointer shrink-0 disabled:opacity-50"
                          >
                            {deletingAssetId === asset.id ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Trash2 className="w-3.5 h-3.5" />
                            )}
                          </button>
                        </div>

                        <div className="flex flex-wrap gap-1.5">
                          <button
                            onClick={() =>
                              void onDispatchHandoff({
                                title: `使用合集共享素材「${asset.name}」`,
                                details: `请使用合集共享素材「${asset.name}」（引用地址 asset://${asset.id}）融入当前视频镜头中。`,
                                priority: "normal",
                              })
                            }
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[var(--ba-soft)] hover:bg-[var(--ba-soft-hover)] text-[var(--ba-blue-text)] border border-[var(--ba-border)] text-xs font-bold cursor-pointer"
                          >
                            <ClipboardPlus className="w-2.5 h-2.5" />
                            派给外部 Agent
                          </button>
                          <button
                            onClick={() => {
                              void navigator.clipboard.writeText(`asset://${asset.id}`);
                              onToast(`已复制共享引用 asset://${asset.id}`, "info");
                            }}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-[var(--ba-border)] bg-[var(--ba-panel)] hover:bg-[var(--ba-panel-2)] text-[var(--ba-muted)] hover:text-[var(--ba-text)] text-xs cursor-pointer"
                          >
                            <Copy className="w-2.5 h-2.5" />
                            复制引用
                          </button>
                          {asset.kind === "audio" && (
                            <>
                              <button
                                onClick={() => void handleAddAudioToFfmpeg(asset, "bgm")}
                                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[var(--ba-yellow-bg)] hover:bg-[var(--ba-yellow-hover)] text-[var(--ba-yellow-text)] border border-[var(--ba-yellow-border)] text-xs font-semibold cursor-pointer"
                              >
                                <Plus className="w-2.5 h-2.5" />
                                加为 BGM
                              </button>
                              <button
                                onClick={() => void handleAddAudioToFfmpeg(asset, "sfx")}
                                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[var(--ba-pink-bg)] hover:bg-[var(--ba-pink-hover)] text-[var(--ba-pink-text)] border border-[var(--ba-pink-border)] text-xs font-semibold cursor-pointer"
                              >
                                <Plus className="w-2.5 h-2.5" />
                                加为音效
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* Section 2: Episode-Local Uploaded Assets List */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="font-bold text-[0.8125rem] text-[var(--ba-text)]">
                {collection ? `本集素材 (${assets.length})` : `已上传素材 (${assets.length})`}
              </div>
              {!collection && (
                <button
                  onClick={onOpenCollections}
                  className="text-xs text-[var(--ba-blue-text)] hover:underline cursor-pointer"
                  title="把当前视频加入合集，即可与同系列分集共享立绘和 BGM"
                >
                  加入合集共享素材 →
                </button>
              )}
            </div>
            {assets.length === 0 ? (
              <div className="py-5 text-center text-[var(--ba-muted)] text-[0.8125rem] bg-[var(--ba-panel)] rounded-xl border border-[var(--ba-border)]">
                还没有素材，拖入截图 / 参考爆款 MP4 / BGM，或让 AI 工具帮你抓取与生成
              </div>
            ) : (
              <div className="space-y-2">
                {assets.map((asset) => {
                  const Icon =
                    asset.kind === "model"
                      ? Box
                      : asset.kind === "audio"
                        ? FileAudio
                        : asset.kind === "video"
                          ? FileVideo
                          : FileImage;
                  return (
                    <div
                      key={asset.id}
                      className="p-2.5 rounded-xl border border-[var(--ba-border)] bg-[var(--ba-panel)] ba-shadow-sm space-y-2"
                    >
                      <div className="flex items-center gap-2">
                        {asset.kind === "image" ? (
                          <img
                            src={asset.url}
                            alt={asset.name}
                            className="w-10 h-10 rounded-lg object-cover border border-[var(--ba-border)] shrink-0"
                          />
                        ) : (
                          <div className="w-10 h-10 rounded-lg bg-[var(--ba-soft)] border border-[var(--ba-border)] flex items-center justify-center shrink-0">
                            <Icon className="w-4 h-4 text-[var(--ba-icon)]" />
                          </div>
                        )}
                        <div className="min-w-0 flex-1">
                          <div className="font-semibold text-[0.8125rem] text-[var(--ba-text)] truncate" title={asset.name}>
                            {asset.name}
                          </div>
                          <div className="text-xs text-[var(--ba-muted)] font-mono truncate">
                            asset://{asset.id}
                            {asset.sizeBytes ? ` · ${formatBytes(asset.sizeBytes)}` : ""}
                          </div>
                        </div>
                        <button
                          disabled={deletingAssetId === asset.id}
                          onClick={() => void handleDeleteAsset(asset)}
                          title="删除云端素材并释放服务器硬盘空间"
                          className="p-1.5 rounded-lg text-[var(--ba-muted)] hover:text-[var(--ba-pink-text)] hover:bg-[var(--ba-pink-bg)] transition cursor-pointer shrink-0 disabled:opacity-50"
                        >
                          {deletingAssetId === asset.id ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Trash2 className="w-3.5 h-3.5" />
                          )}
                        </button>
                      </div>

                      <div className="flex flex-wrap gap-1.5">
                        <button
                          onClick={() =>
                            void onDispatchHandoff({
                              title: `编排素材「${asset.name}」进画面`,
                              details: `请把素材「${asset.name}」（引用地址 asset://${asset.id}）融入当前视频的合适镜头中，保持原有节奏与美感。`,
                              priority: "normal",
                            })
                          }
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[var(--ba-soft)] hover:bg-[var(--ba-soft-hover)] text-[var(--ba-blue-text)] border border-[var(--ba-border)] text-xs font-bold cursor-pointer"
                        >
                          <ClipboardPlus className="w-2.5 h-2.5" />
                          派给外部 Agent
                        </button>

                        <button
                          onClick={() => {
                            onSendToDirector(
                              `请把素材「${asset.name}」（引用地址 asset://${asset.id}）融入到当前视频的合适镜头中，保留原有节奏和美感。`,
                            );
                          }}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[var(--ba-pink-bg)] hover:bg-[var(--ba-pink-hover)] text-[var(--ba-pink-text)] border border-[var(--ba-pink-border)] text-xs font-semibold cursor-pointer"
                        >
                          <Send className="w-2.5 h-2.5" />
                          副导编入
                        </button>

                        <button
                          onClick={() => {
                            void navigator.clipboard.writeText(`asset://${asset.id}`);
                            onToast(`已复制 asset://${asset.id}`, "info");
                          }}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-[var(--ba-border)] bg-[var(--ba-panel)] hover:bg-[var(--ba-panel-2)] text-[var(--ba-muted)] hover:text-[var(--ba-text)] text-xs cursor-pointer"
                        >
                          <Copy className="w-2.5 h-2.5" />
                          复制引用
                        </button>

                        {collection && (
                          <button
                            disabled={promotingAssetId === asset.id}
                            onClick={() => void handlePromoteAsset(asset)}
                            title={`将此素材升为合集「${collection.name}」的公共共享素材（引用 ID 不变，全合集分集立即可用）`}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-[var(--ba-primary)]/50 bg-[var(--ba-soft)] hover:bg-[var(--ba-soft-hover)] text-[var(--ba-blue-text)] text-xs font-bold cursor-pointer disabled:opacity-50"
                          >
                            {promotingAssetId === asset.id ? (
                              <Loader2 className="w-2.5 h-2.5 animate-spin" />
                            ) : (
                              <Share className="w-2.5 h-2.5" />
                            )}
                            升为合集共享
                          </button>
                        )}

                        {(asset.kind === "audio" || asset.kind === "video") && (
                          <button
                            disabled={trimmingSilenceId === asset.id}
                            onClick={() => void handleTrimSilences(asset)}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[var(--ba-panel-2)] hover:bg-[var(--ba-soft)] text-[var(--ba-blue-text)] border border-[var(--ba-border)] text-xs font-semibold cursor-pointer disabled:opacity-50"
                            title="智能切除 >0.45s 死寂气口并保留 0.18s 自然呼吸边距（生成新素材，不覆盖原文件）"
                          >
                            {trimmingSilenceId === asset.id ? (
                              <Loader2 className="w-2.5 h-2.5 animate-spin" />
                            ) : (
                              <Scissors className="w-2.5 h-2.5 text-[var(--ba-icon)]" />
                            )}
                            去气口
                          </button>
                        )}

                        {asset.kind === "video" && (
                          <button
                            disabled={analyzingRefId === asset.id}
                            onClick={() => void handleAnalyzeReference(asset)}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[var(--ba-yellow-bg)] hover:bg-[var(--ba-yellow-hover)] text-[var(--ba-yellow-text)] border border-[var(--ba-yellow-border)] text-xs font-bold cursor-pointer disabled:opacity-50"
                            title="Hypit 爆款参考视频自动切镜拆解 + 鼓点提取"
                          >
                            {analyzingRefId === asset.id ? (
                              <Loader2 className="w-2.5 h-2.5 animate-spin" />
                            ) : (
                              <Scissors className="w-2.5 h-2.5" />
                            )}
                            拆镜复刻
                          </button>
                        )}

                        {asset.kind === "audio" && (
                          <>
                            <button
                              onClick={() => void handleAddAudioToFfmpeg(asset, "bgm")}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[var(--ba-panel-2)] hover:bg-[var(--ba-soft)] text-[var(--ba-text)] border border-[var(--ba-border)] text-xs font-semibold cursor-pointer"
                            >
                              <Plus className="w-2.5 h-2.5 text-[var(--ba-icon)]" />
                              加为 BGM 轨
                            </button>
                            <button
                              disabled={extractingAssetId === asset.id}
                              onClick={() => void handleExtractBeats(asset)}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[var(--ba-yellow-bg)] hover:bg-[var(--ba-yellow-hover)] text-[var(--ba-yellow-text)] border border-[var(--ba-yellow-border)] text-xs font-semibold cursor-pointer disabled:opacity-50"
                            >
                              {extractingAssetId === asset.id ? (
                                <Loader2 className="w-2.5 h-2.5 animate-spin" />
                              ) : (
                                <Activity className="w-2.5 h-2.5" />
                              )}
                              提取鼓点
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Tab 2: AI Media Production Tools */}
      {tab === "tools" && (
        <MediaToolsPanel
          project={project}
          currentFrame={currentFrame}
          onProjectUpdated={onProjectUpdated}
          onOpenSettings={onOpenSettings}
          requestedTool={requestedTool}
          requestedAiKind={requestedAiKind}
          navNonce={navNonce}
        />
      )}

      {/* Tab 3: Client Review Comments + Historical Version One-Click Restore */}
      {tab === "log" && (
        <div className="flex-1 overflow-y-auto p-3 space-y-4 text-sm bg-[var(--ba-panel-2)]">
          <div className="space-y-2">
            <div className="font-bold text-[0.8125rem] flex items-center gap-1.5 text-[var(--ba-text)]">
              <MessageSquare className="w-3.5 h-3.5 text-[var(--ba-icon)]" />
              客户审片意见 ({comments.length})
            </div>
            {comments.length === 0 ? (
              <div className="p-2.5 rounded-xl border border-[var(--ba-border)] bg-[var(--ba-panel)] text-xs text-[var(--ba-muted)]">
                暂无审片意见。点击顶部「分享审片」发链接给客户，对方留下的带时间戳意见会实时出现在这里。
              </div>
            ) : (
              <div className="space-y-2">
                {comments.map((c) => (
                  <div
                    key={c.id}
                    className={`p-2.5 rounded-xl border bg-[var(--ba-panel)] ba-shadow-sm space-y-1.5 ${
                      c.resolved ? "opacity-55 border-[var(--ba-border)]" : "border-[var(--ba-yellow-border)]"
                    }`}
                  >
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-bold text-[var(--ba-text)]">{c.authorName}</span>
                      <button
                        onClick={() => onJumpToFrame(Math.round(c.timeSec * fps))}
                        className="font-mono text-[var(--ba-blue-text)] font-semibold hover:underline cursor-pointer"
                      >
                        {c.timeSec.toFixed(2)}s
                        {c.xPercent !== null && c.yPercent !== null
                          ? ` (${c.xPercent}%,${c.yPercent}%)`
                          : ""}
                      </button>
                    </div>
                    <div className="text-[0.8125rem] text-[var(--ba-text)] leading-snug">{c.content}</div>
                    <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                      <button
                        onClick={() =>
                          void onDispatchHandoff({
                            title: `审片意见（${c.timeSec.toFixed(1)}s · ${c.authorName}）`,
                            details: `客户「${c.authorName}」在第 ${c.timeSec.toFixed(2)} 秒${
                              c.xPercent !== null && c.yPercent !== null
                                ? `（画面坐标 X=${c.xPercent}%, Y=${c.yPercent}%）`
                                : ""
                            }留下的意见：${c.content}`,
                            priority: "high",
                            timeSec: c.timeSec,
                            xPct: c.xPercent ?? undefined,
                            yPct: c.yPercent ?? undefined,
                            createdBy: "client-review",
                          })
                        }
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[var(--ba-primary)] hover:bg-[var(--ba-primary-hover)] text-white text-xs font-bold cursor-pointer"
                      >
                        <ClipboardPlus className="w-2.5 h-2.5" />
                        派给外部 Agent
                      </button>
                      <button
                        onClick={() =>
                          onSendToDirector(
                            `请按客户「${c.authorName}」在第 ${c.timeSec.toFixed(2)} 秒${
                              c.xPercent !== null && c.yPercent !== null
                                ? `（画面坐标 X=${c.xPercent}%, Y=${c.yPercent}%）`
                                : ""
                            }留下的意见修改画面：${c.content}`,
                          )
                        }
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[var(--ba-pink-bg)] border border-[var(--ba-pink-border)] hover:bg-[var(--ba-pink-hover)] text-[var(--ba-pink-text)] text-xs font-semibold cursor-pointer"
                      >
                        <Send className="w-2.5 h-2.5" />
                        副导改
                      </button>
                      <button
                        onClick={async () => {
                          const res = await studioApi.setCommentResolved(
                            project.id,
                            c.id,
                            !c.resolved,
                          );
                          onCommentsUpdated(res.comments);
                        }}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-[var(--ba-border)] bg-[var(--ba-panel)] hover:bg-[var(--ba-soft)] text-[var(--ba-muted)] hover:text-[var(--ba-blue-text)] text-xs cursor-pointer"
                      >
                        <Check className="w-2.5 h-2.5 text-[var(--ba-blue-text)]" />
                        {c.resolved ? "重开" : "已解决"}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Historical Versions */}
          <div className="space-y-2">
            <div className="font-bold text-[0.8125rem] text-[var(--ba-text)]">
              历史版本快照 ({history.length})
            </div>
            {history.length === 0 ? (
              <div className="py-4 text-center text-[var(--ba-muted)] bg-[var(--ba-panel)] rounded-xl border border-[var(--ba-border)]">
                暂无修改记录
              </div>
            ) : (
              history.map((h) => (
                <div
                  key={h.id}
                  className="p-2.5 rounded-xl border border-[var(--ba-border)] bg-[var(--ba-panel)] space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-1 text-xs">
                    <span
                      className={`inline-flex items-center gap-1 font-bold ${
                        h.actor === "agent" ? "text-[var(--ba-blue-text)]" : "text-[var(--ba-pink-text)]"
                      }`}
                    >
                      {h.actor === "agent" ? (
                        <Bot className="w-3 h-3" />
                      ) : (
                        <User className="w-3 h-3" />
                      )}
                      {h.actor === "agent" ? "AI 导演" : h.actor === "system" ? "护栏系统" : "手动"}
                    </span>
                    <div className="flex items-center gap-1.5">
                      <span className="font-mono text-[var(--ba-muted)]">v{h.version}</span>
                      {h.version !== project.version && (
                        <button
                          disabled={restoringVer === h.version}
                          onClick={() => void handleRestoreVersion(h.version)}
                          className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md bg-[var(--ba-soft)] hover:bg-[var(--ba-soft-hover)] text-[var(--ba-blue-text)] font-semibold text-xs cursor-pointer"
                          title={`一键回退到 v${h.version}`}
                        >
                          {restoringVer === h.version ? (
                            <Loader2 className="w-2.5 h-2.5 animate-spin" />
                          ) : (
                            <RotateCcw className="w-2.5 h-2.5" />
                          )}
                          恢复
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="text-[0.8125rem] leading-snug text-[var(--ba-text)]">{h.summary}</div>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </aside>
  );
};
