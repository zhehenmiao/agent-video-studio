import React, { useEffect, useRef, useState } from "react";
import {
  Activity,
  Bot,
  Copy,
  FileAudio,
  FileImage,
  FileVideo,
  FolderUp,
  History,
  Loader2,
  Music,
  Plus,
  Send,
  Sparkles,
  Trash2,
  Upload,
  User,
  Volume2,
  VolumeX,
} from "lucide-react";
import type { AudioTrackItem, HistoryEntry, MediaAsset, TimelineProject } from "@studio/schema";
import { studioApi } from "../api";
import { MediaToolsPanel } from "./MediaToolsPanel";

interface AssetBoxPanelProps {
  project: TimelineProject;
  history: HistoryEntry[];
  currentFrame: number;
  onProjectUpdated: (project: TimelineProject) => void;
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
  currentFrame,
  onProjectUpdated,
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
  const [dragOver, setDragOver] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (requestedTab) setTab(requestedTab);
  }, [requestedTab, navNonce]);

  const assets = Object.values(project.assets);
  const audioTracks = project.audioTracks ?? [];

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
          { id: "log" as const, label: "修改记录", icon: History },
        ].map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              onClick={() => setTab(item.id)}
              className={`py-2.5 flex items-center justify-center gap-1.5 border-b-2 transition cursor-pointer ${
                active
                  ? "border-indigo-400 text-indigo-300 bg-indigo-500/8"
                  : "border-transparent opacity-65 hover:opacity-100"
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {item.label}
            </button>
          );
        })}
      </div>

      {/* Tab 1: Asset Box & Independent FFmpeg Audio Tracks */}
      {tab === "assets" && (
        <div className="flex-1 overflow-y-auto p-3 space-y-4 text-xs">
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
                  支持截图、录屏、BGM、口播配音（大文件自动分片）
                </div>
              </>
            )}
          </div>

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
                暂未配置音轨。去「AI 工具」生成配音，或上传 BGM 后点「加到音轨」，导出时由 FFmpeg 自动防爆音 + -14 LUFS 混音。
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
                还没有素材，拖入截图/视频/BGM 或让右侧 AI 导演帮你抓取与生成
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

      {/* Tab 2: AI Media Production Tools (TTS / Webpage 2x Capture / Stock / AI Image & Video) */}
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

      {/* Tab 3: Activity History */}
      {tab === "log" && (
        <div className="flex-1 overflow-y-auto p-3 space-y-2 text-xs">
          {history.length === 0 ? (
            <div className="py-8 text-center opacity-50">暂无修改记录</div>
          ) : (
            history.map((h) => (
              <div
                key={h.id}
                className="p-2.5 rounded-xl border space-y-1"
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
                    {h.actor === "agent" ? (
                      <Bot className="w-3 h-3" />
                    ) : (
                      <User className="w-3 h-3" />
                    )}
                    {h.actor === "agent" ? "AI 导演" : h.actor === "system" ? "护栏系统" : "手动"}
                  </span>
                  <span className="font-mono opacity-45">v{h.version}</span>
                </div>
                <div className="text-[11px] leading-snug opacity-85">{h.summary}</div>
              </div>
            ))
          )}
        </div>
      )}
    </aside>
  );
};
