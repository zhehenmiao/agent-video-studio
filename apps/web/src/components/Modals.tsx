import React, { useState } from "react";
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  Film,
  Grid2x2,
  Image as ImageIcon,
  KeyRound,
  Loader2,
  Terminal,
  X,
} from "lucide-react";
import type { RenderJob, WorkflowId } from "@studio/schema";
import { getSavedToken, setSavedToken, type ServerInfo } from "../api";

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
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
      <div
        className="w-full max-w-2xl rounded-2xl border shadow-2xl overflow-hidden"
        style={{
          backgroundColor: "var(--studio-panel)",
          borderColor: "var(--studio-border)",
        }}
      >
        <div
          className="px-5 py-3.5 border-b flex items-center justify-between"
          style={{ borderColor: "var(--studio-border)" }}
        >
          <div className="flex items-center gap-2 font-semibold text-sm">
            <Terminal className="w-4 h-4 text-cyan-400" />
            连接外部 AI Agent（MCP + SKILL.md）
          </div>
          <button onClick={onClose} className="p-1 opacity-60 hover:opacity-100 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-5 text-xs">
          {/* MCP JSON */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-slate-200">
                1. Streamable HTTP MCP 配置（适用于 Claude Code / Cursor / Antigravity）
              </span>
              <button
                onClick={() => copyText("mcp", mcpConfigJson)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-indigo-500/20 text-indigo-300 hover:bg-indigo-500/30 cursor-pointer"
              >
                {copied === "mcp" ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                {copied === "mcp" ? "已复制" : "复制 JSON"}
              </button>
            </div>
            <pre
              className="p-3.5 rounded-xl border font-mono text-[11px] overflow-x-auto leading-relaxed"
              style={{
                backgroundColor: "var(--studio-bg)",
                borderColor: "var(--studio-border)",
              }}
            >
              {mcpConfigJson}
            </pre>
          </div>

          {/* Skill URL */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-slate-200">
                2. 动态 Agent 技能文档（自动同步当前域名与全部动效卡目录）
              </span>
              <div className="flex items-center gap-2">
                <a
                  href={skillUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 px-2 py-1 rounded bg-white/8 hover:bg-white/15"
                >
                  打开 <ExternalLink className="w-3 h-3" />
                </a>
                <button
                  onClick={() => copyText("skill", skillUrl)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-cyan-500/20 text-cyan-300 hover:bg-cyan-500/30 cursor-pointer"
                >
                  {copied === "skill" ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                  {copied === "skill" ? "已复制" : "复制链接"}
                </button>
              </div>
            </div>
            <div
              className="px-3 py-2 rounded-lg border font-mono text-[11px] truncate"
              style={{
                backgroundColor: "var(--studio-bg)",
                borderColor: "var(--studio-border)",
              }}
            >
              {skillUrl}
            </div>
          </div>

          {/* Browser API Token */}
          <div
            className="pt-4 border-t space-y-2"
            style={{ borderColor: "var(--studio-border)" }}
          >
            <div className="flex items-center gap-1.5 font-semibold">
              <KeyRound className="w-3.5 h-3.5 text-amber-400" />
              浏览器访问令牌 {info?.authEnabled ? "（当前服务器已开启鉴权，必填）" : "（当前免密模式，可选）"}
            </div>
            <div className="flex gap-2">
              <input
                type="password"
                value={token}
                onChange={(e) => setToken(e.target.value)}
                placeholder="输入你在服务器 .env 中自定义的 API_TOKEN"
                className="flex-1 rounded-lg px-3 py-2 border text-xs font-mono"
                style={{
                  backgroundColor: "var(--studio-bg)",
                  borderColor: "var(--studio-border)",
                }}
              />
              <button
                onClick={() => {
                  setSavedToken(token);
                  onTokenSaved();
                  onClose();
                }}
                className="px-4 py-2 rounded-lg bg-indigo-500 hover:bg-indigo-400 text-white font-semibold cursor-pointer"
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
  onChangeResolution: (width: number, height: number) => Promise<void>;
  onStartRender: (
    kind: "mp4" | "still" | "contact-sheet",
    opts?: { codec?: "h264" | "h265" | "vp9-alpha"; crf?: number },
  ) => void;
  onExportJianying: (mode: "zip" | "local-worker") => Promise<void>;
  onClose: () => void;
}> = ({
  jobs,
  currentFrame,
  serverInfo,
  resolutionLabel,
  currentWidth,
  currentHeight,
  onChangeResolution,
  onStartRender,
  onExportJianying,
  onClose,
}) => {
  const [codec, setCodec] = useState<"h264" | "h265" | "vp9-alpha">("h264");
  const [crf, setCrf] = useState<number>(18);
  const [jyBusy, setJyBusy] = useState<null | "zip" | "local-worker">(null);
  const [resBusy, setResBusy] = useState(false);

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
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
      <div
        className="w-full max-w-2xl rounded-2xl border shadow-2xl overflow-hidden flex flex-col max-h-[85vh]"
        style={{
          backgroundColor: "var(--studio-panel)",
          borderColor: "var(--studio-border)",
        }}
      >
        <div
          className="px-5 py-3.5 border-b flex items-center justify-between"
          style={{ borderColor: "var(--studio-border)" }}
        >
          <div className="flex items-center gap-2 font-semibold text-sm">
            <Film className="w-4 h-4 text-indigo-400" />
            渲染队列与视觉自检（{resolutionLabel}）
          </div>
          <button onClick={onClose} className="p-1 opacity-60 hover:opacity-100 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-5 overflow-y-auto text-xs">
          {isRemoteOnly && (
            <div
              className={`px-3.5 py-2.5 rounded-xl border flex items-center justify-between gap-3 ${
                workerOnline
                  ? "bg-emerald-500/12 border-emerald-500/35 text-emerald-200"
                  : "bg-amber-500/12 border-amber-500/35 text-amber-200"
              }`}
            >
              <div>
                <div className="font-semibold">
                  {workerOnline
                    ? `本机 4K 渲染 Worker 已在线（${serverInfo?.worker?.workerName}）`
                    : "等待本机 4K 渲染 Worker 上线（当前服务器为仅本机渲染模式）"}
                </div>
                <div className="text-[11px] opacity-80 mt-0.5">
                  {workerOnline
                    ? "4K / 1080p 渲染将直接由你的本机满速执行，成片同步落盘在 ./local-renders/。"
                    : "在本机终端运行 npm run worker 即可自动领取队列中的 4K 渲染任务。"}
                </div>
              </div>
            </div>
          )}

          {/* One-Click 1080p / 2K / 4K Resolution Selector */}
          <div
            className="p-3 rounded-xl border space-y-2"
            style={{ backgroundColor: "var(--studio-panel-2)", borderColor: "var(--studio-border)" }}
          >
            <div className="flex items-center justify-between">
              <div className="font-semibold text-[11px]">一键选择导出清晰度（HyperFrames 原生矢量无损缩放）</div>
              {resBusy && <Loader2 className="w-3.5 h-3.5 animate-spin text-indigo-400" />}
            </div>
            <div className="grid grid-cols-4 gap-2">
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
                    className={`py-2 px-2 rounded-lg border text-center transition cursor-pointer ${
                      active
                        ? "border-indigo-400 bg-indigo-500/20 text-indigo-200 font-bold"
                        : "border-white/10 hover:border-indigo-400/50 opacity-75 hover:opacity-100"
                    }`}
                  >
                    <div className="text-xs">{p.label}</div>
                    <div className="text-[10px] font-mono opacity-65">{p.sub}</div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Codec & Quality selector */}
          <div
            className="p-3 rounded-xl border flex flex-wrap items-center justify-between gap-3"
            style={{ backgroundColor: "var(--studio-panel-2)", borderColor: "var(--studio-border)" }}
          >
            <div className="space-y-0.5">
              <div className="font-semibold text-[11px]">视频编码格式与画质（CRF）</div>
              <div className="text-[10px] opacity-60">
                4K 推荐 H.265 省一半体积；需叠加到剪映/PR 选 VP9 透明通道
              </div>
            </div>
            <div className="flex items-center gap-2">
              <select
                value={codec}
                onChange={(e) => {
                  const next = e.target.value as "h264" | "h265" | "vp9-alpha";
                  setCodec(next);
                  setCrf(next === "h265" ? 20 : next === "vp9-alpha" ? 24 : 18);
                }}
                className="rounded-lg px-2.5 py-1.5 border text-[11px] font-medium"
                style={{ backgroundColor: "var(--studio-bg)", borderColor: "var(--studio-border)" }}
              >
                <option value="h264">H.264 通用 MP4（兼容性最强）</option>
                <option value="h265">H.265 / HEVC 4K MP4（体积减半）</option>
                <option value="vp9-alpha">VP9 透明通道 WebM（Alpha 叠层）</option>
              </select>
              <select
                value={crf}
                onChange={(e) => setCrf(Number(e.target.value))}
                className="rounded-lg px-2 py-1.5 border text-[11px] font-mono"
                style={{ backgroundColor: "var(--studio-bg)", borderColor: "var(--studio-border)" }}
              >
                <option value={15}>CRF 15 极高</option>
                <option value={18}>CRF 18 母带</option>
                <option value={20}>CRF 20 均衡</option>
                <option value={24}>CRF 24 轻量</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <button
              onClick={() => onStartRender("mp4", { codec, crf })}
              className="p-3.5 rounded-xl border border-indigo-500/45 bg-indigo-500/15 hover:bg-indigo-500/25 text-left space-y-1.5 transition cursor-pointer"
            >
              <Film className="w-5 h-5 text-indigo-400" />
              <div className="font-semibold text-slate-100">
                导出 {codec === "vp9-alpha" ? "透明 WebM" : "成片 MP4"}（{resolutionLabel}）
              </div>
              <div className="text-[11px] opacity-65">
                {codec.toUpperCase()} · CRF {crf} 异步渲染
              </div>
            </button>

            <button
              onClick={() => onStartRender("contact-sheet")}
              className="p-3.5 rounded-xl border border-cyan-500/35 bg-cyan-500/10 hover:bg-cyan-500/20 text-left space-y-1.5 transition cursor-pointer"
            >
              <Grid2x2 className="w-5 h-5 text-cyan-400" />
              <div className="font-semibold text-slate-100">4×2 抽帧拼图自检</div>
              <div className="text-[11px] opacity-65">等距采样 8 帧供人工或 Agent 审片</div>
            </button>

            <button
              onClick={() => onStartRender("still")}
              className="p-3.5 rounded-xl border border-white/12 bg-white/5 hover:bg-white/10 text-left space-y-1.5 transition cursor-pointer"
            >
              <ImageIcon className="w-5 h-5 text-purple-400" />
              <div className="font-semibold text-slate-100">导出当前帧 PNG</div>
              <div className="text-[11px] opacity-65">截取第 #{currentFrame} 帧高清静帧</div>
            </button>
          </div>

          {/* Dual-Mode JianYing Pro Draft Export */}
          <div
            className="p-3.5 rounded-xl border space-y-2.5"
            style={{ backgroundColor: "var(--studio-panel-2)", borderColor: "var(--studio-border)" }}
          >
            <div className="flex items-center justify-between gap-2">
              <div>
                <div className="font-semibold text-xs text-amber-200">
                  剪映专业版草稿导出（双模式 · 零 Python 依赖）
                </div>
                <div className="text-[11px] opacity-65 mt-0.5">
                  打包完整时间轴、视频/图片/音频素材、标题节点与同步字幕，可在剪映内继续精剪
                </div>
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                disabled={jyBusy !== null}
                onClick={() => void triggerJianying("zip")}
                className="px-3 py-2 rounded-lg border border-amber-500/40 bg-amber-500/12 hover:bg-amber-500/22 text-amber-200 font-semibold text-xs flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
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
                className="px-3 py-2 rounded-lg border border-emerald-500/35 bg-emerald-500/12 hover:bg-emerald-500/22 text-emerald-200 font-semibold text-xs flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
              >
                {jyBusy === "local-worker" ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Film className="w-3.5 h-3.5" />
                )}
                {workerOnline ? "直写本机剪映草稿目录" : "直写本机剪映（需 Worker 在线）"}
              </button>
            </div>
          </div>

          <div className="space-y-2.5">
            <div className="text-[11px] font-semibold tracking-wider opacity-65">
              最近渲染任务（{jobs.length}）
            </div>

            {jobs.length === 0 ? (
              <div className="py-8 text-center opacity-50">
                暂无渲染记录，点击上方按钮开始导出 MP4 或生成视觉自检图。
              </div>
            ) : (
              jobs.map((job) => (
                <div
                  key={job.id}
                  className="p-3.5 rounded-xl border space-y-2"
                  style={{
                    backgroundColor: "var(--studio-panel-2)",
                    borderColor: "var(--studio-border)",
                  }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="px-1.5 py-0.5 rounded bg-white/10 text-[10px]">
                        {job.kind === "mp4"
                          ? `视频 (${String(job.params?.codec || "h264").toUpperCase()})`
                          : job.kind === "still"
                            ? "单帧 PNG"
                            : job.kind === "jianying-draft"
                              ? "剪映直写草稿"
                              : "4×2 拼图"}
                      </span>
                      <span className="font-mono text-[11px] opacity-70">{job.id}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      {job.status === "running" && (
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-cyan-400" />
                      )}
                      <span
                        className={`text-[11px] font-semibold uppercase ${
                          job.status === "completed"
                            ? "text-emerald-400"
                            : job.status === "failed"
                              ? "text-rose-400"
                              : "text-cyan-300"
                        }`}
                      >
                        {job.status === "completed"
                          ? "已完成"
                          : job.status === "failed"
                            ? "失败"
                            : job.status === "running"
                              ? `渲染中 ${job.progress}%`
                              : "排队中"}
                      </span>
                      {job.status === "completed" && job.outputUrl && (
                        <a
                          href={job.outputUrl}
                          target="_blank"
                          rel="noreferrer"
                          download
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-emerald-500/20 text-emerald-300 hover:bg-emerald-500/30 font-semibold"
                        >
                          <Download className="w-3 h-3" /> 打开 / 下载
                        </a>
                      )}
                    </div>
                  </div>
                  {job.status === "completed" && !job.outputUrl && job.outputPath && (
                    <div className="text-[11px] font-mono text-emerald-300/90 break-all">
                      本机落盘路径：{job.outputPath}
                    </div>
                  )}

                  {(job.status === "running" || job.status === "queued") && (
                    <div className="h-1.5 rounded-full bg-white/10 overflow-hidden">
                      <div
                        className="h-full bg-gradient-to-r from-indigo-500 to-cyan-400 transition-all"
                        style={{ width: `${Math.max(4, job.progress)}%` }}
                      />
                    </div>
                  )}

                  {job.error && <div className="text-rose-400 font-mono text-[11px]">{job.error}</div>}

                  {job.status === "completed" &&
                    job.outputUrl &&
                    job.outputUrl.endsWith(".png") && (
                      <img
                        src={job.outputUrl}
                        alt={job.id}
                        className="w-full rounded-lg border border-white/10 mt-1"
                      />
                    )}
                </div>
              ))
            )}
          </div>
        </div>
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
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
      <div
        className="w-full max-w-md rounded-2xl border shadow-2xl overflow-hidden"
        style={{
          backgroundColor: "var(--studio-panel)",
          borderColor: "var(--studio-border)",
        }}
      >
        <div
          className="px-5 py-3.5 border-b flex items-center justify-between"
          style={{ borderColor: "var(--studio-border)" }}
        >
          <span className="font-semibold text-sm">新建视频工程</span>
          <button onClick={onClose} className="p-1 opacity-60 hover:opacity-100 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-5 space-y-4 text-xs">
          <label className="block space-y-1">
            <span className="opacity-70">工程名称</span>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full rounded-lg px-3 py-2 border text-xs"
              style={{
                backgroundColor: "var(--studio-bg)",
                borderColor: "var(--studio-border)",
              }}
            />
          </label>

          <div className="space-y-1.5">
            <span className="opacity-70 block">选择创作工作流（自动加载专属模板与推荐卡片）</span>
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
                  className={`py-2 px-2.5 rounded-lg border font-medium text-left text-[11px] cursor-pointer ${
                    workflowId === id
                      ? "border-indigo-500 bg-indigo-500/20 text-indigo-300"
                      : "opacity-75 hover:opacity-100"
                  } ${id === "freeform" ? "col-span-2 text-center" : ""}`}
                  style={{ borderColor: workflowId === id ? undefined : "var(--studio-border)" }}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <span className="opacity-70 block">分辨率与画幅</span>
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
                  className={`py-2 rounded-lg border font-mono text-[11px] cursor-pointer ${
                    aspect === id
                      ? "border-cyan-500 bg-cyan-500/20 text-cyan-300"
                      : "opacity-70 hover:opacity-100"
                  }`}
                  style={{ borderColor: aspect === id ? undefined : "var(--studio-border)" }}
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
                  className="rounded-lg px-3 py-1.5 border text-xs font-mono"
                  style={{
                    backgroundColor: "var(--studio-bg)",
                    borderColor: "var(--studio-border)",
                  }}
                />
                <span className="opacity-60">×</span>
                <input
                  type="number"
                  min={320}
                  max={4096}
                  step={2}
                  value={customH}
                  onChange={(e) => setCustomH(Number(e.target.value))}
                  placeholder="高 (px)"
                  className="rounded-lg px-3 py-1.5 border text-xs font-mono"
                  style={{
                    backgroundColor: "var(--studio-bg)",
                    borderColor: "var(--studio-border)",
                  }}
                />
              </div>
            )}
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              onClick={onClose}
              className="px-4 py-2 rounded-lg border opacity-75 hover:opacity-100 cursor-pointer"
              style={{ borderColor: "var(--studio-border)" }}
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
              className="px-4 py-2 rounded-lg bg-indigo-500 hover:bg-indigo-400 text-white font-semibold cursor-pointer"
            >
              创建工程
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
