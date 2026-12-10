import React, { useState } from "react";
import {
  ArrowRight,
  Check,
  Clapperboard,
  Copy,
  ExternalLink,
  Layers,
  Sparkles,
  Wand2,
  X,
} from "lucide-react";
import {
  WORKFLOW_CATALOG,
  type WorkflowDefinition,
  type WorkflowId,
} from "@studio/schema";
import type { ServerInfo } from "../api";

interface WorkflowLobbyModalProps {
  currentWorkflowId: WorkflowId;
  serverInfo: ServerInfo | null;
  onCreateFromWorkflow: (opts: {
    workflowId: WorkflowId;
    name: string;
    brief: string;
    width: number;
    height: number;
  }) => Promise<void>;
  onSwitchCurrentWorkflow: (workflowId: WorkflowId, brief?: string) => void;
  onOpenSkillLibrary?: () => void;
  onClose: () => void;
}

const RES_PRESETS = [
  { label: "16:9 横屏 1080p (1920×1080)", width: 1920, height: 1080 },
  { label: "16:9 横屏 4K (3840×2160)", width: 3840, height: 2160 },
  { label: "9:16 竖屏 1080p (1080×1920)", width: 1080, height: 1920 },
  { label: "9:16 竖屏 4K (2160×3840)", width: 2160, height: 3840 },
  { label: "3:4 小红书竖屏 (1080×1440)", width: 1080, height: 1440 },
  { label: "1:1 社交方屏 (1080×1080)", width: 1080, height: 1080 },
  { label: "4:3 经典横屏 (1440×1080)", width: 1440, height: 1080 },
  { label: "21:9 电影宽屏 (2560×1080)", width: 2560, height: 1080 },
];

function clampEvenDim(v: number, fallback: number): number {
  const n = Math.round(Number.isFinite(v) ? v : fallback);
  const clamped = Math.max(320, Math.min(4096, n));
  return clamped % 2 === 0 ? clamped : clamped - 1;
}

export const WorkflowLobbyModal: React.FC<WorkflowLobbyModalProps> = ({
  currentWorkflowId,
  serverInfo,
  onCreateFromWorkflow,
  onSwitchCurrentWorkflow,
  onOpenSkillLibrary,
  onClose,
}) => {
  const [selectedId, setSelectedId] = useState<WorkflowId>(
    currentWorkflowId === "freeform" ? "product-promo" : currentWorkflowId,
  );
  const [projectName, setProjectName] = useState("");
  const [brief, setBrief] = useState("");
  const [resIndex, setResIndex] = useState(0); // -1 means custom WxH
  const [customWidth, setCustomWidth] = useState(1080);
  const [customHeight, setCustomHeight] = useState(1440);
  const [busy, setBusy] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const selected: WorkflowDefinition =
    WORKFLOW_CATALOG.find((w) => w.id === selectedId) ?? WORKFLOW_CATALOG[0];
  const baseUrl = (serverInfo?.publicBaseUrl || window.location.origin).replace(/\/$/, "");
  const fullSkillUrl = `${baseUrl}${selected.skillPath}`;

  const copyText = async (key: string, text: string) => {
    await navigator.clipboard.writeText(text);
    setCopiedKey(key);
    window.setTimeout(() => setCopiedKey(null), 1800);
  };

  const handleCreate = async () => {
    setBusy(true);
    try {
      const dims =
        resIndex === -1
          ? {
              width: clampEvenDim(customWidth, 1920),
              height: clampEvenDim(customHeight, 1080),
            }
          : RES_PRESETS[resIndex] ?? RES_PRESETS[0];
      await onCreateFromWorkflow({
        workflowId: selected.id,
        name: projectName.trim() || `${selected.shortName} · 新工程`,
        brief: brief.trim(),
        width: dims.width,
        height: dims.height,
      });
      onClose();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
      <div
        className="w-full max-w-5xl max-h-[90vh] rounded-2xl border shadow-2xl overflow-hidden flex flex-col"
        style={{
          backgroundColor: "var(--studio-panel)",
          borderColor: "var(--studio-border)",
        }}
      >
        {/* Header */}
        <div
          className="px-5 py-4 border-b flex items-center justify-between shrink-0"
          style={{ borderColor: "var(--studio-border)" }}
        >
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-indigo-500 to-cyan-400 flex items-center justify-center text-white shadow">
              <Clapperboard className="w-4 h-4" />
            </div>
            <div>
              <h2 className="font-bold text-sm">视频创作工作流大厅 · 6 大专精工作室 + 高星 Skill 矩阵</h2>
              <p className="text-[11px] opacity-60">
                按创作类型自动匹配专属中文模板、推荐动效卡池、顶部阶段进度条与 GitHub 高星 Agent 导演手册
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg opacity-65 hover:opacity-100 hover:bg-white/10 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body: Left 5 Workflow Cards + Right Deep Details */}
        <div className="flex-1 flex flex-col md:flex-row overflow-hidden">
          {/* Left list */}
          <div
            className="w-full md:w-72 shrink-0 border-b md:border-b-0 md:border-r p-3 space-y-2 overflow-y-auto"
            style={{ borderColor: "var(--studio-border)" }}
          >
            {WORKFLOW_CATALOG.map((wf) => {
              const active = wf.id === selectedId;
              const isCurrent = wf.id === currentWorkflowId;
              return (
                <button
                  key={wf.id}
                  onClick={() => {
                    setSelectedId(wf.id);
                    setResIndex(wf.id === "short-viral" ? 2 : 0);
                  }}
                  className={`w-full text-left p-3 rounded-xl border transition cursor-pointer relative overflow-hidden ${
                    active
                      ? "border-indigo-400/70 bg-indigo-500/12 shadow-md"
                      : "hover:border-white/25 bg-white/[0.02]"
                  }`}
                  style={!active ? { borderColor: "var(--studio-border)" } : undefined}
                >
                  <div
                    className="h-1 w-full absolute top-0 left-0"
                    style={{
                      background: `linear-gradient(90deg, ${wf.accentFrom}, ${wf.accentTo})`,
                      opacity: active ? 1 : 0.4,
                    }}
                  />
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <span className="font-bold text-xs">{wf.shortName}</span>
                    {isCurrent && (
                      <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 text-[9px] font-semibold">
                        当前使用
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] opacity-65 leading-snug line-clamp-2">{wf.tagline}</p>
                  <div className="mt-1.5">
                    <span
                      className={`inline-block px-1.5 py-0.5 rounded text-[9px] font-semibold border ${
                        wf.productionMode === "code-first"
                          ? "bg-emerald-500/12 text-emerald-300 border-emerald-500/30"
                          : wf.productionMode === "hybrid"
                            ? "bg-fuchsia-500/12 text-fuchsia-300 border-fuchsia-500/30"
                            : wf.productionMode === "ai-video-first"
                              ? "bg-amber-500/12 text-amber-300 border-amber-500/30"
                              : "bg-cyan-500/12 text-cyan-300 border-cyan-500/30"
                      }`}
                    >
                      {wf.productionBadge}
                    </span>
                  </div>
                  <div className="mt-1.5 flex items-center justify-between text-[10px] opacity-55">
                    <span>{wf.steps.length} 步流水线</span>
                    <span>{wf.curatedSkills.length} 个高星 Skill</span>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Right detail view */}
          <div className="flex-1 overflow-y-auto p-5 space-y-5 text-xs">
            {/* Hero banner */}
            <div
              className="p-4 rounded-xl border relative overflow-hidden"
              style={{
                borderColor: `${selected.accentFrom}55`,
                background: `linear-gradient(135deg, ${selected.accentFrom}1c 0%, ${selected.accentTo}12 100%)`,
              }}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-base font-extrabold">{selected.name}</h3>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                      selected.productionMode === "code-first"
                        ? "bg-emerald-500/15 text-emerald-200 border-emerald-500/35"
                        : selected.productionMode === "hybrid"
                          ? "bg-fuchsia-500/15 text-fuchsia-200 border-fuchsia-500/35"
                          : selected.productionMode === "ai-video-first"
                            ? "bg-amber-500/15 text-amber-200 border-amber-500/35"
                            : "bg-cyan-500/15 text-cyan-200 border-cyan-500/35"
                    }`}
                  >
                    {selected.productionBadge}
                  </span>
                </div>
                <span className="px-2.5 py-0.5 rounded-full bg-black/30 border border-white/15 text-[10px] font-mono">
                  {selected.recommendedResolution.label}
                </span>
              </div>
              <p className="text-xs opacity-80 mt-1.5 leading-relaxed">{selected.description}</p>
              <div className="mt-2.5 px-3 py-2 rounded-lg bg-black/25 border border-white/10 text-[11px] leading-relaxed">
                <span className="font-bold text-indigo-300">推荐分工（{selected.productionRatio}）：</span>
                <span className="opacity-80">{selected.productionGuidance}</span>
              </div>
            </div>

            {/* Pipeline Steps */}
            <div className="space-y-2">
              <div className="text-[11px] font-semibold opacity-70 flex items-center gap-1.5">
                <Wand2 className="w-3.5 h-3.5 text-indigo-400" />
                标准创作流水线（进入工作台后顶部实时引导，Agent 也可自动点亮）
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-5 gap-2">
                {selected.steps.map((st, idx) => (
                  <div
                    key={st.id}
                    className="p-2.5 rounded-lg border space-y-1"
                    style={{
                      backgroundColor: "var(--studio-panel-2)",
                      borderColor: "var(--studio-border)",
                    }}
                  >
                    <div className="text-[10px] font-mono text-cyan-300 font-bold">
                      STEP 0{idx + 1}
                    </div>
                    <div className="font-semibold text-[11px]">{st.title}</div>
                    <div className="text-[10px] opacity-60 leading-snug">{st.description}</div>
                  </div>
                ))}
              </div>
            </div>

            {/* Curated High-Star GitHub Skills */}
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold opacity-70 flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-amber-400" />
                  本类融合的 GitHub 高星视频 Skill
                </span>
                <div className="flex items-center gap-1.5">
                  {onOpenSkillLibrary && (
                    <button
                      onClick={onOpenSkillLibrary}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-emerald-500/35 bg-emerald-500/12 hover:bg-emerald-500/22 text-emerald-300 text-[10px] font-semibold cursor-pointer"
                    >
                      编辑 / 预览数据库融合手册
                    </button>
                  )}
                  <button
                    onClick={() => void copyText("skillUrl", fullSkillUrl)}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-cyan-500/35 bg-cyan-500/10 hover:bg-cyan-500/20 text-cyan-300 text-[10px] font-mono cursor-pointer"
                  >
                    {copiedKey === "skillUrl" ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                    复制专项 Skill URL
                  </button>
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {selected.curatedSkills.map((sk) => (
                  <div
                    key={sk.name}
                    className="p-3 rounded-xl border space-y-1"
                    style={{
                      backgroundColor: "var(--studio-panel-2)",
                      borderColor: "var(--studio-border)",
                    }}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="font-bold text-xs truncate">{sk.name}</span>
                        <span className="px-1.5 py-0.5 rounded bg-indigo-500/20 text-indigo-300 text-[9px] shrink-0">
                          {sk.role}
                        </span>
                      </div>
                      <a
                        href={sk.url}
                        target="_blank"
                        rel="noreferrer"
                        className="opacity-55 hover:opacity-100 text-cyan-300 shrink-0"
                        title={`查看 ${sk.repo}`}
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                    </div>
                    <div className="text-[10px] font-mono opacity-50 truncate">{sk.repo}</div>
                    <p className="text-[11px] opacity-75 leading-snug">{sk.highlights}</p>
                  </div>
                ))}
              </div>
            </div>

            {/* Recommended HyperFrames Shot Recipes */}
            {selected.recommendedCards.length > 0 && (
              <div className="space-y-1.5">
                <div className="text-[11px] font-semibold opacity-70 flex items-center gap-1.5">
                  <Layers className="w-3.5 h-3.5 text-emerald-400" />
                  本工作流核心 HyperFrames 镜头配方（{selected.recommendedCards.length} 类）
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {selected.recommendedCards.map((recipe) => (
                    <span
                      key={recipe}
                      className="px-2 py-1 rounded-md border text-[11px]"
                      style={{
                        backgroundColor: "var(--studio-panel-2)",
                        borderColor: "var(--studio-border)",
                      }}
                    >
                      {recipe}
                    </span>
                  ))}
                </div>
              </div>
            )}

            {/* One-click Agent Prompt */}
            <div
              className="p-3 rounded-xl border space-y-1.5"
              style={{
                backgroundColor: "var(--studio-bg)",
                borderColor: "var(--studio-border)",
              }}
            >
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold opacity-75">
                  给外部 Agent（Claude Code / Codex / Cursor）的一键导演指令
                </span>
                <button
                  onClick={() =>
                    void copyText(
                      "prompt",
                      `连接工作台 MCP（${baseUrl}/mcp）并先阅读专项 Skill：${fullSkillUrl}\n\n${selected.agentPromptSample}`,
                    )
                  }
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-white/10 hover:bg-white/20 text-[10px] cursor-pointer"
                >
                  {copiedKey === "prompt" ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                  复制指令
                </button>
              </div>
              <p className="text-[11px] opacity-75 font-mono leading-relaxed">
                {selected.agentPromptSample}
              </p>
            </div>

            {/* Create new project from this workflow */}
            <div
              className="p-4 rounded-xl border space-y-3"
              style={{
                backgroundColor: "var(--studio-panel-2)",
                borderColor: "var(--studio-border)",
              }}
            >
              <div className="font-semibold text-xs">以「{selected.shortName}」专属模板新建工程</div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <input
                  type="text"
                  value={projectName}
                  onChange={(e) => setProjectName(e.target.value)}
                  placeholder={`工程名，如：${selected.shortName}演示片`}
                  className="rounded-lg px-3 py-2 border text-xs"
                  style={{
                    backgroundColor: "var(--studio-bg)",
                    borderColor: "var(--studio-border)",
                  }}
                />
                <select
                  value={resIndex}
                  onChange={(e) => setResIndex(Number(e.target.value))}
                  className="rounded-lg px-3 py-2 border text-xs"
                  style={{
                    backgroundColor: "var(--studio-bg)",
                    borderColor: "var(--studio-border)",
                  }}
                >
                  {RES_PRESETS.map((r, i) => (
                    <option key={r.label} value={i}>
                      {r.label}
                    </option>
                  ))}
                  <option value={-1}>自定义宽 × 高…</option>
                </select>
              </div>
              {resIndex === -1 && (
                <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
                  <input
                    type="number"
                    min={320}
                    max={4096}
                    step={2}
                    value={customWidth}
                    onChange={(e) => setCustomWidth(Number(e.target.value))}
                    placeholder="宽 (px)"
                    className="rounded-lg px-3 py-1.5 border text-xs font-mono"
                    style={{
                      backgroundColor: "var(--studio-bg)",
                      borderColor: "var(--studio-border)",
                    }}
                  />
                  <span className="text-[11px] opacity-60">×</span>
                  <input
                    type="number"
                    min={320}
                    max={4096}
                    step={2}
                    value={customHeight}
                    onChange={(e) => setCustomHeight(Number(e.target.value))}
                    placeholder="高 (px)"
                    className="rounded-lg px-3 py-1.5 border text-xs font-mono"
                    style={{
                      backgroundColor: "var(--studio-bg)",
                      borderColor: "var(--studio-border)",
                    }}
                  />
                </div>
              )}
              <input
                type="text"
                value={brief}
                onChange={(e) => setBrief(e.target.value)}
                placeholder="可选：一句话简报（如目标产品网址、口播主题或剧情梗概，方便 Agent 读取）"
                className="w-full rounded-lg px-3 py-2 border text-xs"
                style={{
                  backgroundColor: "var(--studio-bg)",
                  borderColor: "var(--studio-border)",
                }}
              />
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    onSwitchCurrentWorkflow(selected.id, brief.trim() || undefined);
                    onClose();
                  }}
                  className="px-3.5 py-2 rounded-lg border text-xs hover:bg-white/5 cursor-pointer"
                  style={{ borderColor: "var(--studio-border)" }}
                >
                  仅将当前工程切换为此工作流
                </button>
                <button
                  disabled={busy}
                  onClick={() => void handleCreate()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-indigo-500 hover:bg-indigo-400 text-white font-semibold text-xs shadow cursor-pointer disabled:opacity-50"
                >
                  用专属模板创建工程
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
