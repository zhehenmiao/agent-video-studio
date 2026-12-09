import React, { useEffect, useRef, useState } from "react";
import {
  Activity,
  Bot,
  Check,
  Copy,
  FileAudio,
  FileImage,
  FileVideo,
  FolderUp,
  History,
  Loader2,
  MessageSquare,
  Music,
  Plus,
  RotateCcw,
  Scissors,
  Send,
  Sliders,
  Sparkles,
  Trash2,
  Upload,
  User,
  Volume2,
  VolumeX,
} from "lucide-react";
import type {
  AudioTrackItem,
  HistoryEntry,
  MediaAsset,
  TimelineOperation,
  TimelineProject,
} from "@studio/schema";
import {
  studioApi,
  type ReferenceAnalysisResult,
  type ReviewCommentItem,
} from "../api";
import { MediaToolsPanel } from "./MediaToolsPanel";

interface AssetBoxPanelProps {
  project: TimelineProject;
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
  onToast: (text: string, tone?: "info" | "agent" | "error") => void;
  requestedTab?: "assets" | "tools" | "log";
  requestedTool?: "tts" | "capture" | "stock" | "ai";
  requestedAiKind?: "image" | "video";
  navNonce?: number;
}

const KIND_LABELS: Record<AudioTrackItem["kind"], { text: string; color: string }> = {
  voice: { text: "口播配音", color: "text-cyan-300 bg-cyan-500/15 border-cyan-500/30" },
  bgm: { text: "背景音乐", color: "text-amber-300 bg-amber-500/15 border-amber-500/30" },
  sfx: { text: "转场音效", color: "text-purple-300 bg-purple-500/15 border-purple-500/30" },
};

export const AssetBoxPanel: React.FC<AssetBoxPanelProps> = ({
  project,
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
  onToast,
  requestedTab,
  requestedTool,
  requestedAiKind,
  navNonce,
}) => {
  const [tab, setTab] = useState<"assets" | "tools" | "log">("assets");
  const [uploading, setUploading] = useState<number | null>(null);
  const [extractingAssetId, setExtractingAssetId] = useState<string | null>(null);
  const [trimmingSilenceId, setTrimmingSilenceId] = useState<string | null>(null);
  const [analyzingRefId, setAnalyzingRefId] = useState<string | null>(null);
  const [refResult, setRefResult] = useState<{ assetId: string; data: ReferenceAnalysisResult } | null>(
    null,
  );
  const [varDrafts, setVarDrafts] = useState<Record<string, string>>({});
  const [restoringVer, setRestoringVer] = useState<number | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (requestedTab) setTab(requestedTab);
  }, [requestedTab, navNonce]);

  // Sync local Hypit template variable draft inputs when project updates
  useEffect(() => {
    const vars = project.composition?.variables ?? [];
    const next: Record<string, string> = {};
    for (const v of vars) next[v.key] = v.value;
    setVarDrafts(next);
  }, [project.composition?.variables, project.version]);

  const assets = Object.values(project.assets);
  const audioTracks = project.audioTracks ?? [];
  const templateVars = project.composition?.variables ?? [];
  const unresolvedCount = comments.filter((c) => !c.resolved).length;
  const fps = Math.max(1, project.meta.fps || 30);

  const handleUploadFiles = async (files: FileList | File[]) => {
    const arr = Array.from(files);
    if (arr.length === 0) return;
    for (const file of arr) {
      setUploading(5);
      try {
        const res = await studioApi.uploadAsset(project.id, file, setUploading);
        onProjectUpdated(res.project);
        onToast(`已上传素材「${res.asset.name}」`, "info");
      } catch (err) {
        onToast(err instanceof Error ? err.message : "上传失败", "error");
      } finally {
        setUploading(null);
      }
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
      onToast(`Hypit 拆镜完成：检测到 ${res.shotCount} 个镜头，约 ${res.estimatedBpm || "-"} BPM`, "info");
    } catch (err) {
      onToast(err instanceof Error ? err.message : "参考视频拆镜失败", "error");
    } finally {
      setAnalyzingRefId(null);
    }
  };

  const handleRestoreVersion = async (ver: number) => {
    if (!window.confirm(`确定一键恢复到历史版本 v${ver} 吗？（当前画面也会保留在历史记录里）`)) return;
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

  const handleDeleteAudioTrack = async (trackId: string) => {
    try {
      const res = await studioApi.deleteAudioTrack(project.id, trackId);
      onProjectUpdated(res.project);
    } catch (err) {
      onToast(err instanceof Error ? err.message : "删除音轨失败", "error");
    }
  };

  return (
    <aside
      className="w-76 shrink-0 border-r flex flex-col overflow-hidden"
      style={{
        backgroundColor: "var(--studio-panel)",
        borderColor: "var(--studio-border)",
      }}
    >
      {/* Tabs */}
      <div
        className="grid grid-cols-3 border-b text-[11px] font-semibold shrink-0"
        style={{ borderColor: "var(--studio-border)" }}
      >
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
                  ? "border-indigo-400 text-indigo-300 bg-indigo-500/8"
                  : "border-transparent opacity-65 hover:opacity-100"
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {item.label}
              {item.badge ? (
                <span className="px-1.5 py-0.2 rounded-full bg-amber-500 text-slate-950 text-[9px] font-bold">
                  {item.badge}
                </span>
              ) : null}
            </button>
          );
        })}
      </div>

      {/* Tab 1: Asset Box, Hypit Template Variables & Independent FFmpeg Audio Tracks */}
      {tab === "assets" && (
        <div className="flex-1 overflow-y-auto p-3 space-y-4 text-xs">
          {/* Hypit Reusable Template Variables Card (appears automatically when template defines {{vars}}!) */}
          {templateVars.length > 0 && (
            <div
              className="p-3 rounded-xl border border-purple-500/40 bg-purple-500/8 space-y-2.5"
            >
              <div className="flex items-center justify-between">
                <div className="font-bold text-[11px] text-purple-200 flex items-center gap-1.5">
                  <Sliders className="w-3.5 h-3.5 text-purple-400" />
                  模板变量 · 一键换词出变体
                </div>
                <span className="text-[9px] font-mono opacity-65">{templateVars.length} 槽位</span>
              </div>
              <div className="space-y-2">
                {templateVars.map((v) => (
                  <div key={v.key} className="space-y-0.5">
                    <label className="text-[10px] opacity-75 flex items-center justify-between">
                      <span>{v.label}</span>
                      <span className="font-mono opacity-45">{`{{${v.key}}}`}</span>
                    </label>
                    {v.type === "color" ? (
                      <div className="flex items-center gap-1.5">
                        <input
                          type="color"
                          value={varDrafts[v.key] || "#38bdf8"}
                          onChange={(e) => setVarDrafts({ ...varDrafts, [v.key]: e.target.value })}
                          className="w-7 h-7 rounded cursor-pointer border-0 bg-transparent"
                        />
                        <input
                          type="text"
                          value={varDrafts[v.key] ?? ""}
                          onChange={(e) => setVarDrafts({ ...varDrafts, [v.key]: e.target.value })}
                          className="flex-1 rounded-md px-2 py-1 border font-mono text-[11px]"
                          style={{ backgroundColor: "var(--studio-bg)", borderColor: "var(--studio-border)" }}
                        />
                      </div>
                    ) : v.type === "asset" ? (
                      <select
                        value={varDrafts[v.key] ?? ""}
                        onChange={(e) => setVarDrafts({ ...varDrafts, [v.key]: e.target.value })}
                        className="w-full rounded-md px-2 py-1 border text-[11px]"
                        style={{ backgroundColor: "var(--studio-bg)", borderColor: "var(--studio-border)" }}
                      >
                        <option value="">选择素材...</option>
                        {assets.map((a) => (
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
                        className="w-full rounded-md px-2 py-1 border text-[11px]"
                        style={{ backgroundColor: "var(--studio-bg)", borderColor: "var(--studio-border)" }}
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
                className="w-full py-1.5 rounded-lg bg-purple-500 hover:bg-purple-400 text-white font-semibold text-[11px] cursor-pointer"
              >
                应用变量 · 秒刷预览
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
            className={`p-3.5 rounded-xl border-2 border-dashed text-center space-y-1.5 cursor-pointer transition ${
              dragOver
                ? "border-indigo-400 bg-indigo-500/15"
                : "border-white/15 hover:border-indigo-400/60 bg-white/[0.02]"
            }`}
          >
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept="image/*,video/*,audio/*"
              className="hidden"
              onChange={(e) => {
                if (e.target.files) void handleUploadFiles(e.target.files);
                e.target.value = "";
              }}
            />
            {uploading !== null ? (
              <div className="flex items-center justify-center gap-2 text-indigo-300 font-semibold">
                <Loader2 className="w-4 h-4 animate-spin" />
                上传中 {uploading}%...
              </div>
            ) : (
              <>
                <Upload className="w-4 h-4 mx-auto text-indigo-400" />
                <div className="font-semibold text-[11px]">拖入或点击上传素材</div>
                <div className="text-[10px] opacity-55">
                  截图、参考爆款 MP4、BGM、口播配音（大文件自动分片）
                </div>
              </>
            )}
          </div>

          {/* Reference Video Analysis Result Preview (Hypit) */}
          {refResult && (
            <div className="p-2.5 rounded-xl border border-amber-500/40 bg-amber-500/10 space-y-2">
              <div className="flex items-center justify-between text-[11px] font-bold text-amber-200">
                <span>参考视频拆镜完成 · {refResult.data.shotCount} 幕</span>
                <span className="font-mono text-[10px]">
                  {refResult.data.durationSec}s{refResult.data.estimatedBpm ? ` · ${refResult.data.estimatedBpm} BPM` : ""}
                </span>
              </div>
              <a href={refResult.data.contactSheetUrl} target="_blank" rel="noreferrer">
                <img
                  src={refResult.data.contactSheetUrl}
                  alt="参考分镜拼图"
                  className="w-full rounded-lg border border-white/15"
                />
              </a>
              <button
                onClick={() =>
                  onSendToDirector(
                    `请先调用 reference_analyze_video({ assetId: "${refResult.assetId}" }) 仔细观察参考视频的每一幕镜头节奏与版式，然后用 Hypit 复刻法（含 variables 可替换变量槽）为我复刻一条结构同款、文案和主色可一键替换的新 HyperFrames 视频，完成后用 qa_visual_inspect 亲眼审片！`,
                  )
                }
                className="w-full py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-[11px] cursor-pointer"
              >
                让 AI 按此拆镜复刻为变量模板
              </button>
            </div>
          )}

          {/* Independent FFmpeg Audio Tracks (Guardrail #2) */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <div className="font-bold text-[11px] flex items-center gap-1.5 text-emerald-300">
                <Music className="w-3.5 h-3.5" />
                FFmpeg 独立混音轨 ({audioTracks.length})
              </div>
              {(project.beats?.length ?? 0) > 0 && (
                <span className="text-[10px] text-amber-300 font-mono">
                  {project.beats?.length} 鼓点
                </span>
              )}
            </div>

            {audioTracks.length === 0 ? (
              <div
                className="p-2.5 rounded-lg border text-[10px] opacity-60 leading-relaxed"
                style={{
                  backgroundColor: "var(--studio-panel-2)",
                  borderColor: "var(--studio-border)",
                }}
              >
                暂未配置音轨。去「AI 工具」生成配音，或上传 BGM 后点「加为 BGM 轨」，导出时由 FFmpeg 自动防爆音 + -14 LUFS 混音。
              </div>
            ) : (
              <div className="space-y-2">
                {audioTracks.map((tr) => {
                  const badge = KIND_LABELS[tr.kind];
                  return (
                    <div
                      key={tr.id}
                      className="p-2.5 rounded-xl border space-y-2"
                      style={{
                        backgroundColor: "var(--studio-panel-2)",
                        borderColor: "var(--studio-border)",
                      }}
                    >
                      <div className="flex items-center justify-between gap-1.5">
                        <span
                          className={`px-1.5 py-0.5 rounded border text-[9px] font-semibold shrink-0 ${badge.color}`}
                        >
                          {badge.text}
                        </span>
                        <span className="truncate font-medium text-[11px] flex-1">{tr.name}</span>
                        <button
                          onClick={() => void handleUpdateAudioTrack(tr, { muted: !tr.muted })}
                          className="p-1 opacity-70 hover:opacity-100 cursor-pointer"
                          title={tr.muted ? "取消静音" : "静音"}
                        >
                          {tr.muted ? (
                            <VolumeX className="w-3 h-3 text-rose-400" />
                          ) : (
                            <Volume2 className="w-3 h-3" />
                          )}
                        </button>
                        <button
                          onClick={() => void handleDeleteAudioTrack(tr.id)}
                          className="p-1 opacity-55 hover:text-rose-400 cursor-pointer"
                          title="移除音轨"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                      <div className="flex items-center gap-2 text-[10px]">
                        <span className="opacity-60 shrink-0 font-mono">
                          起始 {tr.startSec.toFixed(1)}s
                        </span>
                        <input
                          type="range"
                          min={0}
                          max={1.5}
                          step={0.05}
                          value={tr.volume}
                          onChange={(e) =>
                            void handleUpdateAudioTrack(tr, { volume: Number(e.target.value) })
                          }
                          className="flex-1 accent-emerald-400 h-1 cursor-pointer"
                        />
                        <span className="font-mono opacity-75 w-8 text-right">
                          {Math.round(tr.volume * 100)}%
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Uploaded Assets List */}
          <div className="space-y-2">
            <div className="font-bold text-[11px] opacity-80">已上传素材 ({assets.length})</div>
            {assets.length === 0 ? (
              <div className="py-4 text-center opacity-50 text-[11px]">
                还没有素材，拖入截图 / 参考爆款 MP4 / BGM，或让右侧 AI 导演帮你抓取与生成
              </div>
            ) : (
              <div className="space-y-2">
                {assets.map((asset) => {
                  const Icon =
                    asset.kind === "audio"
                      ? FileAudio
                      : asset.kind === "video"
                        ? FileVideo
                        : FileImage;
                  return (
                    <div
                      key={asset.id}
                      className="p-2.5 rounded-xl border space-y-2"
                      style={{
                        backgroundColor: "var(--studio-panel-2)",
                        borderColor: "var(--studio-border)",
                      }}
                    >
                      <div className="flex items-center gap-2">
                        {asset.kind === "image" ? (
                          <img
                            src={asset.url}
                            alt={asset.name}
                            className="w-10 h-10 rounded-lg object-cover border border-white/10 shrink-0"
                          />
                        ) : (
                          <div className="w-10 h-10 rounded-lg bg-white/5 flex items-center justify-center shrink-0">
                            <Icon className="w-4 h-4 text-indigo-300" />
                          </div>
                        )}
                        <div className="min-w-0 flex-1">
                          <div className="font-medium text-[11px] truncate">{asset.name}</div>
                          <div className="text-[10px] opacity-55 font-mono truncate">
                            asset://{asset.id}
                          </div>
                        </div>
                      </div>

                      <div className="flex flex-wrap gap-1.5">
                        <button
                          onClick={() => {
                            onSendToDirector(
                              `请把素材「${asset.name}」（引用地址 asset://${asset.id}）融入到当前视频的合适镜头中，保留原有节奏和美感。`,
                            );
                          }}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-indigo-500/18 hover:bg-indigo-500/28 text-indigo-200 border border-indigo-500/35 text-[10px] font-semibold cursor-pointer"
                        >
                          <Send className="w-2.5 h-2.5" />
                          交给 AI 编进画面
                        </button>

                        <button
                          onClick={() => {
                            void navigator.clipboard.writeText(`asset://${asset.id}`);
                            onToast(`已复制 asset://${asset.id}`, "info");
                          }}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-md border hover:bg-white/8 text-[10px] opacity-75 hover:opacity-100 cursor-pointer"
                          style={{ borderColor: "var(--studio-border)" }}
                        >
                          <Copy className="w-2.5 h-2.5" />
                          复制引用
                        </button>

                        {(asset.kind === "audio" || asset.kind === "video") && (
                          <button
                            disabled={trimmingSilenceId === asset.id}
                            onClick={() => void handleTrimSilences(asset)}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-200 border border-cyan-500/35 text-[10px] font-semibold cursor-pointer disabled:opacity-50"
                            title="智能切除 >0.45s 死寂气口并保留 0.18s 自然呼吸边距（生成新素材，不覆盖原文件）"
                          >
                            {trimmingSilenceId === asset.id ? (
                              <Loader2 className="w-2.5 h-2.5 animate-spin" />
                            ) : (
                              <Scissors className="w-2.5 h-2.5" />
                            )}
                            去气口
                          </button>
                        )}

                        {asset.kind === "video" && (
                          <button
                            disabled={analyzingRefId === asset.id}
                            onClick={() => void handleAnalyzeReference(asset)}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-amber-500/18 hover:bg-amber-500/28 text-amber-200 border border-amber-500/35 text-[10px] font-semibold cursor-pointer disabled:opacity-50"
                            title="Hypit 爆款参考视频自动切镜拆解 + 鼓点提取"
                          >
                            {analyzingRefId === asset.id ? (
                              <Loader2 className="w-2.5 h-2.5 animate-spin" />
                            ) : (
                              <Scissors className="w-2.5 h-2.5" />
                            )}
                            拆镜复刻 (Hypit)
                          </button>
                        )}

                        {asset.kind === "audio" && (
                          <>
                            <button
                              onClick={() => void handleAddAudioToFfmpeg(asset, "bgm")}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/30 text-[10px] font-semibold cursor-pointer"
                            >
                              <Plus className="w-2.5 h-2.5" />
                              加为 BGM 轨
                            </button>
                            <button
                              disabled={extractingAssetId === asset.id}
                              onClick={() => void handleExtractBeats(asset)}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/30 text-[10px] font-semibold cursor-pointer disabled:opacity-50"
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
        <div className="flex-1 overflow-y-auto p-3 space-y-4 text-xs">
          {/* Client Review Comments */}
          <div className="space-y-2">
            <div className="font-bold text-[11px] flex items-center gap-1.5 text-amber-300">
              <MessageSquare className="w-3.5 h-3.5" />
              客户审片意见 ({comments.length})
            </div>
            {comments.length === 0 ? (
              <div className="p-2.5 rounded-lg border text-[10px] opacity-55" style={{ borderColor: "var(--studio-border)" }}>
                暂无审片意见。点击顶部「分享审片」发链接给客户，对方留下的带时间戳意见会实时出现在这里。
              </div>
            ) : (
              <div className="space-y-2">
                {comments.map((c) => (
                  <div
                    key={c.id}
                    className={`p-2.5 rounded-xl border space-y-1.5 ${c.resolved ? "opacity-50" : ""}`}
                    style={{
                      backgroundColor: "var(--studio-panel-2)",
                      borderColor: c.resolved ? "var(--studio-border)" : "rgba(245,158,11,0.35)",
                    }}
                  >
                    <div className="flex items-center justify-between text-[10px]">
                      <span className="font-semibold">{c.authorName}</span>
                      <button
                        onClick={() => onJumpToFrame(Math.round(c.timeSec * fps))}
                        className="font-mono text-cyan-300 hover:underline cursor-pointer"
                      >
                        {c.timeSec.toFixed(2)}s
                        {c.xPercent !== null && c.yPercent !== null ? ` (${c.xPercent}%,${c.yPercent}%)` : ""}
                      </button>
                    </div>
                    <div className="text-[11px] leading-snug">{c.content}</div>
                    <div className="flex items-center gap-1.5 pt-0.5">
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
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-indigo-500/20 hover:bg-indigo-500/30 text-indigo-200 text-[10px] font-semibold cursor-pointer"
                      >
                        <Send className="w-2.5 h-2.5" />
                        转给 AI 修改
                      </button>
                      <button
                        onClick={async () => {
                          const res = await studioApi.setCommentResolved(project.id, c.id, !c.resolved);
                          onCommentsUpdated(res.comments);
                        }}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[10px] opacity-75 hover:opacity-100 cursor-pointer"
                        style={{ borderColor: "var(--studio-border)" }}
                      >
                        <Check className="w-2.5 h-2.5 text-emerald-400" />
                        {c.resolved ? "重开" : "已解决"}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Historical Versions with One-Click Restore */}
          <div className="space-y-2">
            <div className="font-bold text-[11px] opacity-80">历史版本快照 ({history.length})</div>
            {history.length === 0 ? (
              <div className="py-4 text-center opacity-50">暂无修改记录</div>
            ) : (
              history.map((h) => (
                <div
                  key={h.id}
                  className="p-2.5 rounded-xl border space-y-1.5"
                  style={{
                    backgroundColor: "var(--studio-panel-2)",
                    borderColor: "var(--studio-border)",
                  }}
                >
                  <div className="flex items-center justify-between gap-1 text-[10px]">
                    <span
                      className={`inline-flex items-center gap-1 font-semibold ${
                        h.actor === "agent" ? "text-cyan-300" : "text-indigo-300"
                      }`}
                    >
                      {h.actor === "agent" ? <Bot className="w-3 h-3" /> : <User className="w-3 h-3" />}
                      {h.actor === "agent" ? "AI 导演" : h.actor === "system" ? "护栏系统" : "手动"}
                    </span>
                    <div className="flex items-center gap-1.5">
                      <span className="font-mono opacity-55">v{h.version}</span>
                      {h.version !== project.version && (
                        <button
                          disabled={restoringVer === h.version}
                          onClick={() => void handleRestoreVersion(h.version)}
                          className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-white/8 hover:bg-indigo-500/25 hover:text-indigo-200 text-[10px] cursor-pointer"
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
                  <div className="text-[11px] leading-snug opacity-85">{h.summary}</div>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </aside>
  );
};
