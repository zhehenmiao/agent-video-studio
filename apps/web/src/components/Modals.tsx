import React, { useRef, useState } from "react";
import {
  Archive,
  Check,
  Copy,
  Download,
  ExternalLink,
  Film,
  Grid2x2,
  Image as ImageIcon,
  KeyRound,
  Loader2,
  RefreshCw,
  Terminal,
  Trash2,
  UploadCloud,
  X,
} from "lucide-react";
import type { RenderJob, WorkflowId } from "@studio/schema";
import {
  getSavedToken,
  setSavedToken,
  studioApi,
  type RenderUploadProgress,
  type ServerInfo,
} from "../api";

export const ConnectAgentModal: React.FC<{
  info: ServerInfo | null;
  onClose: () => void;
  onTokenSaved: () => void;
}> = ({ info, onClose, onTokenSaved }) => {
  const [copied, setCopied] = useState<string | null>(null);
  const [token, setToken] = useState(getSavedToken());

  const mcpUrl = info?.mcpUrl || `${window.location.origin}/mcp`;
  const skillUrl = info?.skillUrl || `${window.location.origin}/skill.md`;

  const mcpConfigJson = JSON.stringify(
    {
      mcpServers: {
        "agent-video-studio": {
          type: "http",
          url: mcpUrl,
          ...(info?.authEnabled
            ? { headers: { Authorization: "Bearer <YOUR_API_TOKEN>" } }
            : {}),
        },
      },
    },
    null,
    2,
  );

  const copyText = (key: string, text: string) => {
    void navigator.clipboard.writeText(text);
    setCopied(key);
    setTimeout(() => setCopied(null), 1500);
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 bg-[var(--ba-backdrop)] backdrop-blur-xs flex items-center justify-center p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl rounded-2xl border border-[var(--ba-border)] bg-[var(--ba-panel)] ba-shadow-md overflow-hidden text-[var(--ba-text)]"
      >
        <div className="px-5 py-3.5 border-b border-[var(--ba-border)] flex items-center justify-between">
          <div className="flex items-center gap-2 font-bold text-[0.9375rem]">
            <Terminal className="w-4 h-4 text-[var(--ba-icon)]" />
            连接外部 AI Agent（MCP + SKILL.md）
          </div>
          <button
            onClick={onClose}
            className="p-1 text-[var(--ba-muted)] hover:text-[var(--ba-text)] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-5 text-sm">
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-bold text-[var(--ba-text)]">
                1. Streamable HTTP MCP 配置（适用于 Claude Code / Cursor / Antigravity）
              </span>
              <button
                onClick={() => copyText("mcp", mcpConfigJson)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[var(--ba-soft)] border border-[var(--ba-border)] text-[var(--ba-blue-text)] hover:bg-[var(--ba-soft-hover)] font-semibold cursor-pointer"
              >
                {copied === "mcp" ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                {copied === "mcp" ? "已复制" : "复制 JSON"}
              </button>
            </div>
            <pre className="p-3.5 rounded-xl border border-[var(--ba-border)] bg-[var(--ba-panel-2)] font-mono text-[0.8125rem] text-[var(--ba-text)] overflow-x-auto leading-relaxed">
              {mcpConfigJson}
            </pre>
            <div className="p-2.5 rounded-xl border border-[var(--ba-border)] bg-[var(--ba-soft)]/70 text-xs text-[var(--ba-muted)] leading-relaxed">
              <strong className="text-[var(--ba-text)]">需要本机素材零上下文直传（<code className="font-mono">asset_upload_local_file</code>）？</strong>
              用仓库自带的本地桥接 <code className="font-mono text-[var(--ba-blue-text)]">node packages/mcp-stdio/dist/index.js</code> 接入 MCP（或加 <code className="font-mono">--local-only</code> 单独挂载），本地进程直接读盘走 <code className="font-mono">multipart/form-data</code> / 10MB 分片上传，大文件完全不经过大模型上下文。
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-bold text-[var(--ba-text)]">
                2. 动态 Agent 技能文档（自动同步当前域名与全部融合工作流规范）
              </span>
              <div className="flex items-center gap-2">
                <a
                  href={skillUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[var(--ba-border)] bg-[var(--ba-panel)] hover:bg-[var(--ba-panel-2)] text-[var(--ba-text)] font-medium"
                >
                  打开 <ExternalLink className="w-3 h-3 text-[var(--ba-icon)]" />
                </a>
                <button
                  onClick={() => copyText("skill", skillUrl)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[var(--ba-soft)] border border-[var(--ba-border)] text-[var(--ba-blue-text)] hover:bg-[var(--ba-soft-hover)] font-semibold cursor-pointer"
                >
                  {copied === "skill" ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                  {copied === "skill" ? "已复制" : "复制链接"}
                </button>
              </div>
            </div>
            <div className="px-3 py-2 rounded-xl border border-[var(--ba-border)] bg-[var(--ba-panel-2)] font-mono text-[0.8125rem] text-[var(--ba-text)] truncate">
              {skillUrl}
            </div>
          </div>

          <div className="pt-4 border-t border-[var(--ba-border)] space-y-2">
            <div className="flex items-center gap-1.5 font-bold text-[var(--ba-text)]">
              <KeyRound className="w-3.5 h-3.5 text-[var(--ba-yellow-text)]" />
              浏览器访问令牌{" "}
              {info?.authEnabled ? "（当前服务器已开启鉴权，必填）" : "（当前免密模式，可选）"}
            </div>
            <div className="flex gap-2">
              <input
                type="password"
                value={token}
                onChange={(e) => setToken(e.target.value)}
                placeholder="输入你在服务器 .env 中自定义的 API_TOKEN"
                className="flex-1 rounded-xl px-3 py-2 border border-[var(--ba-border)] bg-[var(--ba-panel-2)] text-sm font-mono text-[var(--ba-text)]"
              />
              <button
                onClick={() => {
                  setSavedToken(token);
                  onTokenSaved();
                  onClose();
                }}
                className="px-4 py-2 rounded-xl bg-[var(--ba-primary)] hover:bg-[var(--ba-primary-hover)] text-white font-bold cursor-pointer shadow-xs"
              >
                保存令牌
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export const ExportAndQaModal: React.FC<{
  jobs: RenderJob[];
  currentFrame: number;
  serverInfo: ServerInfo | null;
  resolutionLabel: string;
  currentWidth: number;
  currentHeight: number;
  currentFps: number;
  onChangeResolution: (width: number, height: number, fps?: number) => Promise<void>;
  onStartRender: (
    kind: "mp4" | "still" | "contact-sheet",
    opts?: {
      codec?: "h264" | "h265" | "vp9-alpha";
      rateControl?: "crf" | "vbr";
      crf?: number;
      tenBit?: boolean;
      bitrateMbps?: number;
      maxrateMbps?: number;
    },
  ) => void;
  onExportJianying: (mode: "zip" | "local-worker") => Promise<void>;
  onDeleteJob?: (jobId: string) => Promise<void>;
  onOpenVault?: () => void;
  onClose: () => void;
}> = ({
  jobs,
  currentFrame,
  serverInfo,
  resolutionLabel,
  currentWidth,
  currentHeight,
  currentFps,
  onChangeResolution,
  onStartRender,
  onExportJianying,
  onDeleteJob,
  onOpenVault,
  onClose,
}) => {
  const [codec, setCodec] = useState<"h264" | "h265" | "vp9-alpha">("h264");
  const [rateMode, setRateMode] = useState<"crf" | "vbr">("crf");
  const [crf, setCrf] = useState<number>(18);
  const [bitrateMbps, setBitrateMbps] = useState<number>(25);
  const [maxrateMbps, setMaxrateMbps] = useState<number>(30);
  const [tenBit, setTenBit] = useState<boolean>(false);
  const [activePlatformId, setActivePlatformId] = useState<string | null>(null);
  const [jyBusy, setJyBusy] = useState<null | "zip" | "local-worker">(null);
  const [resBusy, setResBusy] = useState(false);
  const [retryingJobId, setRetryingJobId] = useState<string | null>(null);
  const [cancellingJobId, setCancellingJobId] = useState<string | null>(null);
  const [manualUploadState, setManualUploadState] = useState<RenderUploadProgress | null>(null);
  const [manualUploadErr, setManualUploadErr] = useState<string | null>(null);
  const manualFileRef = useRef<HTMLInputElement>(null);
  const manualTargetJobRef = useRef<RenderJob | null>(null);
  const manualAbortRef = useRef<AbortController | null>(null);

  const formatSpeed = (bps: number) => {
    if (!bps || bps <= 0) return "计算中...";
    if (bps >= 1024 * 1024) return `${(bps / (1024 * 1024)).toFixed(2)} MB/s`;
    return `${(bps / 1024).toFixed(0)} KB/s`;
  };
  const formatMb = (bytes: number) => `${(bytes / (1024 * 1024)).toFixed(2)} MB`;

  const triggerManualReupload = (job: RenderJob) => {
    manualTargetJobRef.current = job;
    setManualUploadErr(null);
    if (manualFileRef.current) {
      manualFileRef.current.value = "";
      manualFileRef.current.click();
    }
  };

  const handleManualFileChosen = async (file: File | undefined) => {
    const target = manualTargetJobRef.current;
    manualTargetJobRef.current = null;
    if (!file || !target) return;
    setManualUploadErr(null);
    const ac = new AbortController();
    manualAbortRef.current = ac;
    try {
      await studioApi.uploadRenderFileChunked({
        file,
        projectId: target.projectId,
        jobId: target.id,
        signal: ac.signal,
        onProgress: (p) => setManualUploadState(p),
      });
      setManualUploadState(null);
    } catch (err) {
      setManualUploadErr(err instanceof Error ? err.message : "手动补传失败");
      setManualUploadState(null);
    } finally {
      manualAbortRef.current = null;
    }
  };

  const handleCancelActiveUpload = async (jobId: string, isLocalManual: boolean) => {
    if (isLocalManual && manualAbortRef.current) {
      manualAbortRef.current.abort();
      return;
    }
    setCancellingJobId(jobId);
    try {
      await studioApi.cancelRenderUpload(jobId);
    } finally {
      setCancellingJobId(null);
    }
  };

  const handleWorkerResumeUpload = async (jobId: string) => {
    setRetryingJobId(jobId);
    try {
      await studioApi.retryRenderUpload(jobId);
    } finally {
      setRetryingJobId(null);
    }
  };

  const isPortrait = currentHeight > currentWidth;
  const platformPresets = [
    {
      id: "douyin-2k",
      name: "抖音 2K 60fps（防二压）",
      desc: isPortrait
        ? "1440×2560 · 60fps · H.264 · 25M VBR (≤30M)"
        : "2560×1440 · 60fps · H.264 · 25M VBR (≤30M)",
      w: isPortrait ? 1440 : 2560,
      h: isPortrait ? 2560 : 1440,
      fps: 60,
      codec: "h264" as const,
      rateMode: "vbr" as const,
      bitrateMbps: 25,
      maxrateMbps: 30,
    },
    {
      id: "bilibili-4k",
      name: "B站 4K 60fps（高码率）",
      desc: "3840×2160 · 60fps · H.265 · 25M VBR (≤35M)",
      w: 3840,
      h: 2160,
      fps: 60,
      codec: "h265" as const,
      rateMode: "vbr" as const,
      bitrateMbps: 25,
      maxrateMbps: 35,
    },
    {
      id: "xhs-2k",
      name: "小红书 2K 竖屏（防糊）",
      desc: "1440×1920 (3:4) · 60fps · H.264 · 15M VBR (≤20M)",
      w: 1440,
      h: 1920,
      fps: 60,
      codec: "h264" as const,
      rateMode: "vbr" as const,
      bitrateMbps: 15,
      maxrateMbps: 20,
    },
    {
      id: "master-crf16",
      name: "通用母带（CRF 16）",
      desc: "保持当前画幅 · H.264 · CRF 16 恒定画质",
      w: currentWidth,
      h: currentHeight,
      fps: currentFps,
      codec: "h264" as const,
      rateMode: "crf" as const,
      crf: 16,
    },
  ];

  const applyPlatformPreset = async (preset: (typeof platformPresets)[number]) => {
    setActivePlatformId(preset.id);
    setCodec(preset.codec);
    setTenBit(false);
    setRateMode(preset.rateMode);
    if (preset.rateMode === "vbr") {
      setBitrateMbps(preset.bitrateMbps ?? 25);
      setMaxrateMbps(preset.maxrateMbps ?? 30);
    } else {
      setCrf(preset.crf ?? 16);
    }
    if (preset.w !== currentWidth || preset.h !== currentHeight || preset.fps !== currentFps) {
      setResBusy(true);
      try {
        await onChangeResolution(preset.w, preset.h, preset.fps);
      } finally {
        setResBusy(false);
      }
    }
  };

  const exportResPresets = [
    { label: "1080p", sub: "1920×1080", w: 1920, h: 1080 },
    { label: "2K 超清", sub: "2560×1440", w: 2560, h: 1440 },
    { label: "4K 母带", sub: "3840×2160", w: 3840, h: 2160 },
    { label: "竖屏 9:16", sub: "1080×1920", w: 1080, h: 1920 },
    { label: "小红书 3:4", sub: "1080×1440", w: 1080, h: 1440 },
    { label: "方屏 1:1", sub: "1080×1080", w: 1080, h: 1080 },
  ];

  const isRemoteOnly = serverInfo?.renderMode === "remote-only";
  const workerOnline = Boolean(serverInfo?.worker?.online);

  const triggerJianying = async (mode: "zip" | "local-worker") => {
    setJyBusy(mode);
    try {
      await onExportJianying(mode);
    } finally {
      setJyBusy(null);
    }
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 bg-[var(--ba-backdrop)] backdrop-blur-xs flex items-center justify-center p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl rounded-2xl border border-[var(--ba-border)] bg-[var(--ba-panel)] ba-shadow-md overflow-hidden flex flex-col max-h-[86vh] text-[var(--ba-text)]"
      >
        <div className="px-5 py-3.5 border-b border-[var(--ba-border)] flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 font-bold text-[0.9375rem]">
            <Film className="w-4 h-4 text-[var(--ba-blue-text)]" />
            渲染队列与视觉自检（{resolutionLabel}）
          </div>
          <div className="flex items-center gap-2">
            {onOpenVault && (
              <button
                onClick={onOpenVault}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-[var(--ba-border)] bg-[var(--ba-soft)] hover:bg-[var(--ba-soft-hover)] text-[var(--ba-blue-text)] text-xs font-bold cursor-pointer"
              >
                <Archive className="w-3.5 h-3.5" />
                成片与图片仓库
              </button>
            )}
            <button
              onClick={onClose}
              className="p-1 text-[var(--ba-muted)] hover:text-[var(--ba-text)] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="p-5 space-y-5 overflow-y-auto text-sm bg-[var(--ba-panel-2)]">
          {isRemoteOnly && (
            <div
              className={`px-3.5 py-2.5 rounded-xl border flex items-center justify-between gap-3 ${
                workerOnline
                  ? "bg-[var(--ba-soft)] border-[var(--ba-border)] text-[var(--ba-blue-text)]"
                  : "bg-[var(--ba-yellow-bg)] border-[var(--ba-yellow-border)] text-[var(--ba-yellow-text)]"
              }`}
            >
              <div>
                <div className="font-bold">
                  {workerOnline
                    ? `本机 4K 渲染 Worker 已在线（${serverInfo?.worker?.workerName}）`
                    : "等待本机 4K 渲染 Worker 上线（当前服务器为仅本机渲染模式）"}
                </div>
                <div className="text-[0.8125rem] text-[var(--ba-muted)] mt-0.5">
                  {workerOnline
                    ? "4K / 1080p 渲染将直接由你的本机满速执行，成片同步落盘在 ./local-renders/。"
                    : "在本机终端运行 npm run worker 即可自动领取队列中的 4K 渲染任务。"}
                </div>
              </div>
            </div>
          )}

          {/* One-Click Platform Anti-Recompression Presets */}
          <div className="p-3.5 rounded-2xl border border-[var(--ba-border)] bg-[var(--ba-panel)] space-y-2.5 ba-shadow-sm">
            <div className="flex items-center justify-between gap-2">
              <div className="font-bold text-[0.8125rem]">
                一键平台防二压预设（自动匹配分辨率 · 帧率 · BT.709 · 目标码率）
              </div>
              {resBusy && <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--ba-blue-text)]" />}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {platformPresets.map((preset) => {
                const active = activePlatformId === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    disabled={resBusy}
                    onClick={() => void applyPlatformPreset(preset)}
                    className={`p-2.5 rounded-xl border text-left transition cursor-pointer ${
                      active
                        ? "border-[var(--ba-primary)] bg-[var(--ba-soft)] text-[var(--ba-blue-text)]"
                        : "border-[var(--ba-border)] bg-[var(--ba-panel-2)] hover:border-[var(--ba-primary)] text-[var(--ba-text)]"
                    }`}
                  >
                    <div className="text-[0.8125rem] font-bold">{preset.name}</div>
                    <div className="text-xs font-mono text-[var(--ba-muted)] mt-0.5">{preset.desc}</div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Resolution Selector */}
          <div className="p-3.5 rounded-2xl border border-[var(--ba-border)] bg-[var(--ba-panel)] space-y-2.5 ba-shadow-sm">
            <div className="flex items-center justify-between">
              <div className="font-bold text-[0.8125rem]">
                一键选择导出清晰度（HyperFrames 原生矢量无损缩放）
              </div>
              {resBusy && <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--ba-blue-text)]" />}
            </div>
            <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
              {exportResPresets.map((p) => {
                const active = currentWidth === p.w && currentHeight === p.h;
                return (
                  <button
                    key={p.label}
                    disabled={resBusy}
                    onClick={async () => {
                      if (active) return;
                      setResBusy(true);
                      try {
                        await onChangeResolution(p.w, p.h);
                      } finally {
                        setResBusy(false);
                      }
                    }}
                    className={`py-2 px-1.5 rounded-xl border text-center transition cursor-pointer ${
                      active
                        ? "border-[var(--ba-primary)] bg-[var(--ba-soft)] text-[var(--ba-blue-text)] font-bold"
                        : "border-[var(--ba-border)] bg-[var(--ba-panel-2)] hover:border-[var(--ba-primary)] text-[var(--ba-text)]"
                    }`}
                  >
                    <div className="text-[0.8125rem]">{p.label}</div>
                    <div className="text-xs font-mono text-[var(--ba-muted)]">{p.sub}</div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Codec & Bitrate / CRF selector */}
          <div className="p-3.5 rounded-2xl border border-[var(--ba-border)] bg-[var(--ba-panel)] space-y-3 ba-shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="space-y-0.5">
                <div className="font-bold text-[0.8125rem]">视频编码格式与码率控制</div>
                <div className="text-xs text-[var(--ba-muted)]">
                  抖音 2K 60fps 推荐 20~30 Mbps VBR；B站 4K 推荐 H.265 20~30 Mbps；透明叠层选 VP9
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={codec}
                  onChange={(e) => {
                    const next = e.target.value as "h264" | "h265" | "vp9-alpha";
                    setActivePlatformId(null);
                    setCodec(next);
                    if (next !== "h265") setTenBit(false);
                    if (next === "vp9-alpha") setRateMode("crf");
                    setCrf(next === "h265" ? 20 : next === "vp9-alpha" ? 24 : 18);
                  }}
                  className="rounded-lg px-2.5 py-1.5 border border-[var(--ba-border)] bg-[var(--ba-panel-2)] text-[0.8125rem] font-semibold text-[var(--ba-text)]"
                >
                  <option value="h264">H.264 通用 MP4（兼容性最强）</option>
                  <option value="h265">H.265 / HEVC 4K MP4（体积减半）</option>
                  <option value="vp9-alpha">VP9 透明通道 WebM（Alpha 叠层）</option>
                </select>
                {codec === "h265" && (
                  <label className="inline-flex items-center gap-1.5 text-xs text-[var(--ba-text)] cursor-pointer select-none px-2 py-1.5 rounded-lg border border-[var(--ba-border)] bg-[var(--ba-panel-2)]">
                    <input
                      type="checkbox"
                      checked={tenBit}
                      onChange={(e) => setTenBit(e.target.checked)}
                      className="accent-[var(--ba-primary)]"
                    />
                    10-bit (Main 10)
                  </label>
                )}
              </div>
            </div>

            {codec !== "vp9-alpha" && (
              <div className="flex flex-wrap items-center justify-between gap-2.5 pt-2.5 border-t border-[var(--ba-border)]/70">
                <div className="inline-flex rounded-xl border border-[var(--ba-border)] bg-[var(--ba-panel-2)] p-0.5 text-xs font-bold">
                  <button
                    type="button"
                    onClick={() => {
                      setActivePlatformId(null);
                      setRateMode("crf");
                    }}
                    className={`px-2.5 py-1 rounded-lg transition cursor-pointer ${
                      rateMode === "crf"
                        ? "bg-[var(--ba-primary)] text-white"
                        : "text-[var(--ba-muted)] hover:text-[var(--ba-text)]"
                    }`}
                  >
                    CRF 恒定画质
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setActivePlatformId(null);
                      setRateMode("vbr");
                    }}
                    className={`px-2.5 py-1 rounded-lg transition cursor-pointer ${
                      rateMode === "vbr"
                        ? "bg-[var(--ba-primary)] text-white"
                        : "text-[var(--ba-muted)] hover:text-[var(--ba-text)]"
                    }`}
                  >
                    目标码率 VBR（防平台二压）
                  </button>
                </div>

                {rateMode === "crf" ? (
                  <select
                    value={crf}
                    onChange={(e) => {
                      setActivePlatformId(null);
                      setCrf(Number(e.target.value));
                    }}
                    className="rounded-lg px-2 py-1.5 border border-[var(--ba-border)] bg-[var(--ba-panel-2)] text-[0.8125rem] font-mono text-[var(--ba-text)]"
                  >
                    <option value={12}>CRF 12 视觉无损</option>
                    <option value={15}>CRF 15 极高</option>
                    <option value={16}>CRF 16 高质</option>
                    <option value={18}>CRF 18 母带</option>
                    <option value={20}>CRF 20 均衡</option>
                    <option value={24}>CRF 24 轻量</option>
                  </select>
                ) : (
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <div className="inline-flex items-center gap-1">
                      {[12, 15, 20, 22, 25, 30, 40].map((v) => (
                        <button
                          key={v}
                          type="button"
                          onClick={() => {
                            setActivePlatformId(null);
                            setBitrateMbps(v);
                            setMaxrateMbps(Math.round(v * 1.25));
                          }}
                          className={`px-2 py-1 rounded-lg border font-mono font-bold cursor-pointer ${
                            bitrateMbps === v
                              ? "border-[var(--ba-primary)] bg-[var(--ba-soft)] text-[var(--ba-blue-text)]"
                              : "border-[var(--ba-border)] bg-[var(--ba-panel-2)] text-[var(--ba-muted)] hover:text-[var(--ba-text)]"
                          }`}
                        >
                          {v}M
                        </button>
                      ))}
                    </div>
                    <label className="inline-flex items-center gap-1 text-[var(--ba-muted)]">
                      目标
                      <input
                        type="number"
                        min={2}
                        max={120}
                        step={1}
                        value={bitrateMbps}
                        onChange={(e) => {
                          const v = Math.max(2, Math.min(120, Number(e.target.value) || 20));
                          setActivePlatformId(null);
                          setBitrateMbps(v);
                          if (maxrateMbps < v) setMaxrateMbps(Math.round(v * 1.25));
                        }}
                        className="w-16 rounded-lg px-2 py-1 border border-[var(--ba-border)] bg-[var(--ba-elevated)] font-mono text-[var(--ba-text)]"
                      />
                      Mbps
                    </label>
                    <label className="inline-flex items-center gap-1 text-[var(--ba-muted)]">
                      上限
                      <input
                        type="number"
                        min={2}
                        max={180}
                        step={1}
                        value={maxrateMbps}
                        onChange={(e) => {
                          const v = Math.max(bitrateMbps, Math.min(180, Number(e.target.value) || bitrateMbps));
                          setActivePlatformId(null);
                          setMaxrateMbps(v);
                        }}
                        className="w-16 rounded-lg px-2 py-1 border border-[var(--ba-border)] bg-[var(--ba-elevated)] font-mono text-[var(--ba-text)]"
                      />
                      Mbps
                    </label>
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="grid grid-cols-3 gap-3">
            <button
              onClick={() =>
                onStartRender("mp4", {
                  codec,
                  ...(codec === "h265" && tenBit ? { tenBit: true } : {}),
                  ...(codec !== "vp9-alpha" && rateMode === "vbr"
                    ? { rateControl: "vbr", bitrateMbps, maxrateMbps }
                    : { rateControl: "crf", crf }),
                })
              }
              className="p-3.5 rounded-2xl border border-[var(--ba-primary)] bg-[var(--ba-primary)] hover:bg-[var(--ba-primary-hover)] text-white text-left space-y-1.5 transition cursor-pointer shadow-sm"
            >
              <Film className="w-5 h-5 text-white" />
              <div className="font-bold">
                导出 {codec === "vp9-alpha" ? "透明 WebM" : "成片 MP4"}（{resolutionLabel}）
              </div>
              <div className="text-[0.8125rem] text-white/85">
                {codec.toUpperCase()}
                {codec === "h265" && tenBit ? " · 10-bit" : ""} ·{" "}
                {codec !== "vp9-alpha" && rateMode === "vbr"
                  ? `${bitrateMbps}M VBR (≤${maxrateMbps}M)`
                  : `CRF ${crf}`}{" "}
                异步渲染
              </div>
            </button>

            <button
              onClick={() => onStartRender("contact-sheet")}
              className="p-3.5 rounded-2xl border border-[var(--ba-border)] bg-[var(--ba-panel)] hover:bg-[var(--ba-soft)] text-left space-y-1.5 transition cursor-pointer ba-shadow-sm"
            >
              <Grid2x2 className="w-5 h-5 text-[var(--ba-icon)]" />
              <div className="font-bold text-[var(--ba-text)]">4×2 抽帧拼图自检</div>
              <div className="text-[0.8125rem] text-[var(--ba-muted)]">等距采样 8 帧供人工或 Agent 审片</div>
            </button>

            <button
              onClick={() => onStartRender("still")}
              className="p-3.5 rounded-2xl border border-[var(--ba-border)] bg-[var(--ba-panel)] hover:bg-[var(--ba-soft)] text-left space-y-1.5 transition cursor-pointer ba-shadow-sm"
            >
              <ImageIcon className="w-5 h-5 text-[var(--ba-icon)]" />
              <div className="font-bold text-[var(--ba-text)]">导出当前帧 PNG</div>
              <div className="text-[0.8125rem] text-[var(--ba-muted)]">截取第 #{currentFrame} 帧高清静帧</div>
            </button>
          </div>

          {/* Dual-Mode JianYing Pro Draft Export */}
          <div className="p-3.5 rounded-2xl border border-[var(--ba-border)] bg-[var(--ba-panel)] space-y-2.5 ba-shadow-sm">
            <div>
              <div className="font-bold text-sm text-[var(--ba-text)]">
                剪映专业版草稿导出（双模式 · 零 Python 依赖）
              </div>
              <div className="text-[0.8125rem] text-[var(--ba-muted)] mt-0.5">
                打包完整时间轴、视频/图片/音频素材、标题节点与同步字幕，可在剪映内继续精剪
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                disabled={jyBusy !== null}
                onClick={() => void triggerJianying("zip")}
                className="px-3 py-2 rounded-xl border border-[var(--ba-border)] bg-[var(--ba-panel-2)] hover:bg-[var(--ba-soft)] text-[var(--ba-blue-text)] font-bold text-sm flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {jyBusy === "zip" ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Download className="w-3.5 h-3.5" />
                )}
                打包下载剪映草稿（.zip）
              </button>
              <button
                disabled={jyBusy !== null || !workerOnline}
                title={
                  workerOnline
                    ? "直接写入本机 Windows 剪映草稿目录"
                    : "需先在本机启动 npm run worker"
                }
                onClick={() => void triggerJianying("local-worker")}
                className="px-3 py-2 rounded-xl border border-[var(--ba-border)] bg-[var(--ba-panel)] hover:bg-[var(--ba-soft)] text-[var(--ba-text)] font-bold text-sm flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
              >
                {jyBusy === "local-worker" ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Film className="w-3.5 h-3.5 text-[var(--ba-icon)]" />
                )}
                {workerOnline ? "直写本机剪映草稿目录" : "直写本机剪映（需 Worker 在线）"}
              </button>
            </div>
          </div>

          <div className="space-y-2.5">
            <div className="text-[0.8125rem] font-bold text-[var(--ba-muted)]">
              最近渲染任务（{jobs.length}）
            </div>

            {jobs.length === 0 ? (
              <div className="py-8 text-center text-[var(--ba-muted)] bg-[var(--ba-panel)] rounded-2xl border border-[var(--ba-border)]">
                暂无渲染记录，点击上方按钮开始导出 MP4 或生成视觉自检图。
              </div>
            ) : (
              jobs.map((job) => {
                const p = (job.params ?? {}) as Record<string, unknown>;
                const phase = String(p.phase || "");
                const isUploadFailed = phase === "upload_failed";
                const isUploading = job.status === "running" && phase === "uploading";
                const isRendering = job.status === "running" && !isUploading;
                const renderPct =
                  job.status === "completed" || isUploading || isUploadFailed
                    ? 100
                    : typeof p.renderProgress === "number"
                      ? p.renderProgress
                      : job.progress;
                const liveManual = manualUploadState?.jobId === job.id ? manualUploadState : null;
                const uploadPct = liveManual
                  ? liveManual.percent
                  : job.status === "completed"
                    ? 100
                    : typeof p.uploadProgress === "number"
                      ? p.uploadProgress
                      : 0;
                const uploadedBytes = liveManual ? liveManual.uploadedBytes : Number(p.uploadedBytes || 0);
                const totalBytes = liveManual ? liveManual.totalBytes : Number(p.totalBytes || 0);
                const speedBps = liveManual ? liveManual.speedBps : Number(p.uploadSpeedBps || 0);
                const etaSec = liveManual ? liveManual.etaSec : Number(p.uploadEtaSec || 0);
                const uploadedChunks = liveManual ? liveManual.uploadedChunks : Number(p.uploadedChunks || 0);
                const totalChunks = liveManual ? liveManual.totalChunks : Number(p.totalChunks || 0);
                const renderedFrames = Number(p.renderedFrames || 0);
                const totalFramesParam = Number(p.totalFrames || 0);
                const localPath = typeof p.localPath === "string" ? p.localPath : "";
                const showDualBars =
                  job.status === "running" || job.status === "queued" || isUploadFailed || Boolean(liveManual);

                return (
                  <div
                    key={job.id}
                    className="p-3.5 rounded-2xl border border-[var(--ba-border)] bg-[var(--ba-panel)] ba-shadow-sm space-y-2.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="px-2 py-0.5 rounded-md bg-[var(--ba-soft)] text-[var(--ba-blue-text)] font-bold text-xs">
                          {job.kind === "mp4"
                            ? `视频 (${String(p.codec || "h264").toUpperCase()})`
                            : job.kind === "still"
                              ? "单帧 PNG"
                              : job.kind === "jianying-draft"
                                ? "剪映直写草稿"
                                : "4×2 拼图"}
                        </span>
                        <span className="font-mono text-[0.8125rem] text-[var(--ba-muted)]">{job.id}</span>
                        {p.uploadSource === "agent" && (
                          <span className="px-1.5 py-0.5 rounded-full bg-[var(--ba-soft)] border border-[var(--ba-border)] text-[var(--ba-blue-text)] text-xs font-bold">
                            Agent 上传
                          </span>
                        )}
                        {p.uploadSource === "manual" && (
                          <span className="px-1.5 py-0.5 rounded-full bg-[var(--ba-soft)] border border-[var(--ba-border)] text-[var(--ba-blue-text)] text-xs font-bold">
                            手动上传
                          </span>
                        )}
                        {p.webglMode === "software-gl" && (
                          <span
                            title={String(
                              p.softwareGlWarning || "无 GPU，SwiftShader 软件 WebGL 渲染（速度较慢）",
                            )}
                            className="px-1.5 py-0.5 rounded-full bg-[var(--ba-yellow-bg)] border border-[var(--ba-yellow-border)] text-[var(--ba-yellow-text)] font-mono text-xs font-bold"
                          >
                            software-gl
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-2">
                        {(job.status === "running" || Boolean(liveManual)) && (
                          <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--ba-blue-text)]" />
                        )}
                        <span
                          className={`text-[0.8125rem] font-bold ${
                            job.status === "completed"
                              ? "text-[var(--ba-blue-text)]"
                              : isUploadFailed
                                ? "text-[var(--ba-yellow-text)]"
                                : job.status === "failed"
                                  ? "text-[var(--ba-pink-text)]"
                                  : "text-[var(--ba-icon)]"
                          }`}
                        >
                          {job.status === "completed"
                            ? "渲染与上传已完成"
                            : isUploadFailed
                              ? "本机已成片 · 上传中断"
                              : job.status === "failed"
                                ? "渲染失败"
                                : isUploading || liveManual
                                  ? `云端切片上传 ${uploadPct}%`
                                  : isRendering
                                    ? `渲染中 ${renderPct}%`
                                    : "排队中"}
                        </span>
                        {job.status === "completed" && job.outputUrl && (
                          <a
                            href={job.outputUrl}
                            target="_blank"
                            rel="noreferrer"
                            download
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[var(--ba-primary)] hover:bg-[var(--ba-primary-hover)] text-white font-bold"
                          >
                            <Download className="w-3 h-3" /> 打开 / 下载
                          </a>
                        )}
                        {onDeleteJob && (
                          <button
                            onClick={() => void onDeleteJob(job.id)}
                            title="删除该渲染记录及产物文件"
                            className="p-1.5 rounded-lg border border-[var(--ba-pink-border)] bg-[var(--ba-pink-bg)] hover:bg-[var(--ba-pink-hover)] text-[var(--ba-pink-text)] cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Dual Progress Bars: 1) Render Progress  2) Cloud Chunked Upload Progress */}
                    {showDualBars && (
                      <div className="space-y-2 pt-1">
                        {/* Bar 1: Render Progress */}
                        <div className="space-y-1">
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-semibold text-[var(--ba-text)]">
                              ① 渲染进度
                              {renderedFrames > 0 && totalFramesParam > 0 && renderPct < 100
                                ? `（第 ${renderedFrames}/${totalFramesParam} 帧）`
                                : renderPct >= 100
                                  ? "（已完成 · 本机已落盘）"
                                  : ""}
                            </span>
                            <span className="font-mono font-bold text-[var(--ba-blue-text)]">{renderPct}%</span>
                          </div>
                          <div className="h-1.5 rounded-full bg-[var(--ba-soft)] overflow-hidden">
                            <div
                              className="h-full bg-[var(--ba-primary)] transition-all"
                              style={{ width: `${Math.max(renderPct > 0 ? 4 : 0, renderPct)}%` }}
                            />
                          </div>
                        </div>

                        {/* Bar 2: Cloud Chunked Upload Progress */}
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                            <span className="font-semibold text-[var(--ba-text)]">
                              ② 云端切片上传
                              {totalBytes > 0
                                ? `（${formatMb(uploadedBytes)} / ${formatMb(totalBytes)} · 分片 ${uploadedChunks}/${totalChunks || 1}）`
                                : ""}
                            </span>
                            <span className="font-mono font-bold text-cyan-600 dark:text-cyan-400 flex items-center gap-2">
                              <span>
                                {isUploading || liveManual
                                  ? `${uploadPct}% · ${formatSpeed(speedBps)}${etaSec > 0 ? ` · 剩余 ${etaSec}s` : ""}`
                                  : isUploadFailed
                                    ? `${uploadPct}%（已暂停，可断点续传）`
                                    : renderPct < 100
                                      ? "等待渲染完成"
                                      : `${uploadPct}%`}
                              </span>
                              {(isUploading || Boolean(liveManual)) && (
                                <button
                                  type="button"
                                  disabled={cancellingJobId === job.id}
                                  onClick={() => void handleCancelActiveUpload(job.id, Boolean(liveManual))}
                                  title="手动取消本次云端上传（保留本机文件与已传分片）"
                                  className="px-2 py-0.5 rounded-md border border-[var(--ba-pink-border)] bg-[var(--ba-pink-bg)] hover:bg-[var(--ba-pink-hover)] text-[var(--ba-pink-text)] font-sans font-bold cursor-pointer disabled:opacity-50"
                                >
                                  {cancellingJobId === job.id ? "取消中..." : "取消上传"}
                                </button>
                              )}
                            </span>
                          </div>
                          <div className="h-1.5 rounded-full bg-[var(--ba-soft)] overflow-hidden">
                            <div
                              className={`h-full transition-all ${
                                isUploadFailed
                                  ? "bg-amber-500"
                                  : "bg-gradient-to-r from-cyan-500 to-[var(--ba-primary)]"
                              }`}
                              style={{ width: `${Math.max(uploadPct > 0 ? 3 : 0, uploadPct)}%` }}
                            />
                          </div>
                        </div>
                      </div>
                    )}

                    {/* Interrupted upload recovery actions */}
                    {isUploadFailed && (
                      <div className="p-2.5 rounded-xl bg-[var(--ba-yellow-bg)] border border-[var(--ba-yellow-border)] space-y-2">
                        <div className="text-xs text-[var(--ba-yellow-text)] font-semibold">
                          视频已在你的电脑渲染完成并保存，仅云端上传中断（已传分片已保留，可直接续传）：
                        </div>
                        {localPath && (
                          <div className="text-xs font-mono text-[var(--ba-text)] break-all">
                            本机路径：{localPath}
                          </div>
                        )}
                        <div className="flex flex-wrap items-center gap-2">
                          {localPath && (
                            <button
                              type="button"
                              disabled={retryingJobId === job.id || !workerOnline}
                              onClick={() => void handleWorkerResumeUpload(job.id)}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--ba-primary)] hover:bg-[var(--ba-primary-hover)] text-white text-xs font-bold cursor-pointer disabled:opacity-45"
                            >
                              {retryingJobId === job.id ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <RefreshCw className="w-3.5 h-3.5" />
                              )}
                              {workerOnline ? "让本机 Worker 断点续传" : "Worker 离线（启动后可一键续传）"}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => triggerManualReupload(job)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--ba-border)] bg-[var(--ba-panel)] hover:bg-[var(--ba-soft)] text-[var(--ba-blue-text)] text-xs font-bold cursor-pointer"
                          >
                            <UploadCloud className="w-3.5 h-3.5" />
                            手动选本地文件切片补传
                          </button>
                        </div>
                      </div>
                    )}

                    {manualUploadErr && isUploadFailed && (
                      <div className="text-xs text-[var(--ba-pink-text)] font-mono">{manualUploadErr}</div>
                    )}

                    {job.status === "completed" && !job.outputUrl && job.outputPath && (
                      <div className="text-[0.8125rem] font-mono text-[var(--ba-blue-text)] break-all">
                        本机落盘路径：{job.outputPath}
                      </div>
                    )}

                    {job.error && !isUploadFailed && (
                      <div className="text-[var(--ba-pink-text)] font-mono text-[0.8125rem]">{job.error}</div>
                    )}

                    {job.status === "completed" &&
                      job.outputUrl &&
                      job.outputUrl.endsWith(".png") && (
                        <img
                          src={job.outputUrl}
                          alt={job.id}
                          className="w-full rounded-xl border border-[var(--ba-border)] mt-1"
                        />
                      )}
                  </div>
                );
              })
            )}
          </div>
        </div>
        <input
          ref={manualFileRef}
          type="file"
          accept="video/mp4,video/webm,video/quicktime,image/png,image/jpeg,image/webp"
          className="hidden"
          onChange={(e) => void handleManualFileChosen(e.target.files?.[0])}
        />
      </div>
    </div>
  );
};

export const NewProjectModal: React.FC<{
  onCreate: (opts: {
    name: string;
    template?: "blank" | "demo";
    workflowId?: WorkflowId;
    width: number;
    height: number;
  }) => void;
  onClose: () => void;
}> = ({ onCreate, onClose }) => {
  const [name, setName] = useState("新建视频工程");
  const [workflowId, setWorkflowId] = useState<WorkflowId>("product-promo");
  const [aspect, setAspect] = useState<
    "1080p-16:9" | "4k-16:9" | "1080p-9:16" | "3:4" | "1:1" | "custom"
  >("1080p-16:9");
  const [customW, setCustomW] = useState(1080);
  const [customH, setCustomH] = useState(1440);

  const clampEven = (v: number, fb: number) => {
    const c = Math.max(320, Math.min(4096, Math.round(Number.isFinite(v) ? v : fb)));
    return c % 2 === 0 ? c : c - 1;
  };

  const dims =
    aspect === "4k-16:9"
      ? { width: 3840, height: 2160 }
      : aspect === "1080p-9:16"
        ? { width: 1080, height: 1920 }
        : aspect === "3:4"
          ? { width: 1080, height: 1440 }
          : aspect === "1:1"
            ? { width: 1080, height: 1080 }
            : aspect === "custom"
              ? { width: clampEven(customW, 1920), height: clampEven(customH, 1080) }
              : { width: 1920, height: 1080 };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 bg-[var(--ba-backdrop)] backdrop-blur-xs flex items-center justify-center p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-2xl border border-[var(--ba-border)] bg-[var(--ba-panel)] ba-shadow-md overflow-hidden text-[var(--ba-text)]"
      >
        <div className="px-5 py-3.5 border-b border-[var(--ba-border)] flex items-center justify-between">
          <span className="font-bold text-[0.9375rem]">新建视频工程</span>
          <button
            onClick={onClose}
            className="p-1 text-[var(--ba-muted)] hover:text-[var(--ba-text)] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-5 space-y-4 text-sm">
          <label className="block space-y-1">
            <span className="text-[var(--ba-muted)] font-semibold">工程名称</span>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full rounded-xl px-3 py-2 border border-[var(--ba-border)] bg-[var(--ba-panel-2)] text-sm text-[var(--ba-text)]"
            />
          </label>

          <div className="space-y-1.5">
            <span className="text-[var(--ba-muted)] font-semibold block">
              选择创作工作流（自动加载专属模板与融合 Skill）
            </span>
            <div className="grid grid-cols-2 gap-2">
              {(
                [
                  ["product-promo", "软件 / 产品宣传片"],
                  ["talking-head", "口播 / 知识科普"],
                  ["data-story", "数据故事 / 硬核科普"],
                  ["ai-drama", "AI 剧情短片 / 漫剧"],
                  ["short-viral", "竖屏爆款 / 电商带货"],
                  ["video-recap", "影视解说 / 混剪二创"],
                  ["freeform", "自由画布（空白）"],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  onClick={() => {
                    setWorkflowId(id);
                    if (id === "short-viral") setAspect("1080p-9:16");
                  }}
                  className={`py-2 px-2.5 rounded-xl border font-semibold text-left text-[0.8125rem] cursor-pointer transition ${
                    workflowId === id
                      ? "border-[var(--ba-primary)] bg-[var(--ba-soft)] text-[var(--ba-blue-text)]"
                      : "border-[var(--ba-border)] bg-[var(--ba-panel)] text-[var(--ba-text)] hover:bg-[var(--ba-panel-2)]"
                  } ${id === "freeform" ? "col-span-2 text-center" : ""}`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <span className="text-[var(--ba-muted)] font-semibold block">分辨率与画幅</span>
            <div className="grid grid-cols-2 gap-2">
              {(
                [
                  ["1080p-16:9", "16:9 横屏 (1920×1080)"],
                  ["4k-16:9", "16:9 4K (3840×2160)"],
                  ["1080p-9:16", "9:16 竖屏 (1080×1920)"],
                  ["3:4", "3:4 小红书 (1080×1440)"],
                  ["1:1", "1:1 方屏 (1080×1080)"],
                  ["custom", "自定义宽 × 高"],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  onClick={() => setAspect(id)}
                  className={`py-2 rounded-xl border font-mono text-[0.8125rem] cursor-pointer transition ${
                    aspect === id
                      ? "border-[var(--ba-primary)] bg-[var(--ba-soft)] text-[var(--ba-blue-text)] font-bold"
                      : "border-[var(--ba-border)] bg-[var(--ba-panel)] text-[var(--ba-muted)] hover:bg-[var(--ba-panel-2)] hover:text-[var(--ba-text)]"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            {aspect === "custom" && (
              <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 pt-1">
                <input
                  type="number"
                  min={320}
                  max={4096}
                  step={2}
                  value={customW}
                  onChange={(e) => setCustomW(Number(e.target.value))}
                  placeholder="宽 (px)"
                  className="rounded-lg px-3 py-1.5 border border-[var(--ba-border)] bg-[var(--ba-panel-2)] text-sm font-mono text-[var(--ba-text)]"
                />
                <span className="text-[var(--ba-muted)]">×</span>
                <input
                  type="number"
                  min={320}
                  max={4096}
                  step={2}
                  value={customH}
                  onChange={(e) => setCustomH(Number(e.target.value))}
                  placeholder="高 (px)"
                  className="rounded-lg px-3 py-1.5 border border-[var(--ba-border)] bg-[var(--ba-panel-2)] text-sm font-mono text-[var(--ba-text)]"
                />
              </div>
            )}
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              onClick={onClose}
              className="px-4 py-2 rounded-xl border border-[var(--ba-border)] bg-[var(--ba-panel)] hover:bg-[var(--ba-panel-2)] text-[var(--ba-text)] font-semibold cursor-pointer"
            >
              取消
            </button>
            <button
              onClick={() => {
                onCreate({
                  name: name.trim() || "未命名视频",
                  workflowId,
                  template: workflowId === "freeform" ? "blank" : undefined,
                  ...dims,
                });
                onClose();
              }}
              className="px-4 py-2 rounded-xl bg-[var(--ba-primary)] hover:bg-[var(--ba-primary-hover)] text-white font-bold cursor-pointer shadow-xs"
            >
              创建工程
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
