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
  const [resIndex, setResIndex] = useState(0);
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

  const modeBadgeClass = (mode: WorkflowDefinition["productionMode"]) =>
    mode === "code-first"
      ? "bg-[var(--ba-soft)] text-[var(--ba-blue-text)] border-[var(--ba-border)]"
      : mode === "hybrid"
        ? "bg-[var(--ba-pink-bg)] text-[var(--ba-pink-text)] border-[var(--ba-pink-border)]"
        : mode === "ai-video-first"
          ? "bg-[var(--ba-yellow-bg)] text-[var(--ba-yellow-text)] border-[var(--ba-yellow-border)]"
          : "bg-[var(--ba-panel-2)] text-[var(--ba-text)] border-[var(--ba-border)]";

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 bg-[var(--ba-backdrop)] backdrop-blur-xs flex items-center justify-center p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-5xl max-h-[90vh] rounded-2xl border border-[var(--ba-border)] bg-[var(--ba-panel)] ba-shadow-md overflow-hidden flex flex-col text-[var(--ba-text)]"
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-[var(--ba-border)] flex items-center justify-between shrink-0 bg-[var(--ba-panel)]">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-[var(--ba-primary)] to-[var(--ba-accent)] flex items-center justify-center text-white shadow-xs">
              <Clapperboard className="w-4 h-4" />
            </div>
            <div>
              <h2 className="font-bold text-[0.9375rem]">视频创作工作流大厅 · 6 大专精工作室 + 高星 Skill 矩阵</h2>
              <p className="text-[0.8125rem] text-[var(--ba-muted)]">
                按创作类型自动匹配专属中文模板、推荐镜头配方、顶部阶段进度条与 GitHub 高星 Agent 导演手册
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

        {/* Body */}
        <div className="flex-1 flex flex-col md:flex-row overflow-hidden bg-[var(--ba-panel-2)]">
          {/* Left list */}
          <div className="w-full md:w-72 shrink-0 border-b md:border-b-0 md:border-r border-[var(--ba-border)] bg-[var(--ba-panel)] p-3 space-y-2 overflow-y-auto">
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
                      ? "border-[var(--ba-primary)] bg-[var(--ba-soft)] ba-shadow-sm"
                      : "border-[var(--ba-border)] bg-[var(--ba-panel)] hover:bg-[var(--ba-panel-2)]"
                  }`}
                >
                  <div
                    className="h-1 w-full absolute top-0 left-0"
                    style={{
                      background: active
                        ? "linear-gradient(90deg, #128AFA, #4FB3FF)"
                        : "rgba(159,216,255,0.45)",
                    }}
                  />
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <span className="font-bold text-sm text-[var(--ba-text)]">{wf.shortName}</span>
                    {isCurrent && (
                      <span className="px-1.5 py-0.5 rounded-full bg-[var(--ba-primary)] text-white text-xs font-bold">
                        当前使用
                      </span>
                    )}
                  </div>
                  <p className="text-[0.8125rem] text-[var(--ba-muted)] leading-snug line-clamp-2">
                    {wf.tagline}
                  </p>
                  <div className="mt-1.5">
                    <span
                      className={`inline-block px-1.5 py-0.5 rounded-md text-xs font-bold border ${modeBadgeClass(wf.productionMode)}`}
                    >
                      {wf.productionBadge}
                    </span>
                  </div>
                  <div className="mt-1.5 flex items-center justify-between text-xs text-[var(--ba-muted)]">
                    <span>{wf.steps.length} 步流水线</span>
                    <span>{wf.curatedSkills.length} 个高星 Skill</span>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Right detail view */}
          <div className="flex-1 overflow-y-auto p-5 space-y-5 text-sm">
            {/* Hero banner */}
            <div className="p-4 rounded-2xl border border-[var(--ba-border)] bg-[var(--ba-panel)] ba-shadow-sm space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-base font-extrabold text-[var(--ba-text)]">{selected.name}</h3>
                  <span
                    className={`px-2 py-0.5 rounded-full text-xs font-bold border ${modeBadgeClass(selected.productionMode)}`}
                  >
                    {selected.productionBadge}
                  </span>
                </div>
                <span className="px-2.5 py-0.5 rounded-full bg-[var(--ba-soft)] border border-[var(--ba-border)] text-[var(--ba-blue-text)] text-xs font-mono font-semibold">
                  {selected.recommendedResolution.label}
                </span>
              </div>
              <p className="text-sm text-[var(--ba-muted)] leading-relaxed">{selected.description}</p>
              <div className="px-3 py-2 rounded-xl bg-[var(--ba-panel-2)] border border-[var(--ba-border)] text-[0.8125rem] leading-relaxed">
                <span className="font-bold text-[var(--ba-blue-text)]">
                  推荐分工（{selected.productionRatio}）：
                </span>
                <span className="text-[var(--ba-text)]">{selected.productionGuidance}</span>
              </div>
            </div>

            {/* Pipeline Steps */}
            <div className="space-y-2">
              <div className="text-[0.8125rem] font-bold text-[var(--ba-text)] flex items-center gap-1.5">
                <Wand2 className="w-3.5 h-3.5 text-[var(--ba-icon)]" />
                标准创作流水线（进入工作台后顶部实时引导，Agent 也可自动点亮）
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-5 gap-2">
                {selected.steps.map((st, idx) => (
                  <div
                    key={st.id}
                    className="p-2.5 rounded-xl border border-[var(--ba-border)] bg-[var(--ba-panel)] space-y-1 ba-shadow-sm"
                  >
                    <div className="text-xs font-mono text-[var(--ba-blue-text)] font-bold">
                      STEP 0{idx + 1}
                    </div>
                    <div className="font-bold text-[0.8125rem] text-[var(--ba-text)]">{st.title}</div>
                    <div className="text-xs text-[var(--ba-muted)] leading-snug">{st.description}</div>
                  </div>
                ))}
              </div>
            </div>

            {/* Curated High-Star GitHub Skills */}
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[0.8125rem] font-bold text-[var(--ba-text)] flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-[var(--ba-yellow-text)]" />
                  本类融合的 GitHub 高星视频 Skill
                </span>
                <div className="flex items-center gap-1.5">
                  {onOpenSkillLibrary && (
                    <button
                      onClick={onOpenSkillLibrary}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[var(--ba-border)] bg-[var(--ba-panel)] hover:bg-[var(--ba-soft)] text-[var(--ba-blue-text)] text-xs font-bold cursor-pointer"
                    >
                      编辑 / 预览数据库融合手册
                    </button>
                  )}
                  <button
                    onClick={() => void copyText("skillUrl", fullSkillUrl)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[var(--ba-border)] bg-[var(--ba-soft)] hover:bg-[var(--ba-soft-hover)] text-[var(--ba-blue-text)] text-xs font-mono font-semibold cursor-pointer"
                  >
                    {copiedKey === "skillUrl" ? (
                      <Check className="w-3 h-3" />
                    ) : (
                      <Copy className="w-3 h-3" />
                    )}
                    复制专项 Skill URL
                  </button>
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {selected.curatedSkills.map((sk) => (
                  <div
                    key={sk.name}
                    className="p-3 rounded-xl border border-[var(--ba-border)] bg-[var(--ba-panel)] ba-shadow-sm space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="font-bold text-sm text-[var(--ba-text)] truncate">{sk.name}</span>
                        <span className="px-1.5 py-0.5 rounded-md bg-[var(--ba-soft)] text-[var(--ba-blue-text)] text-xs font-bold shrink-0">
                          {sk.role}
                        </span>
                      </div>
                      <a
                        href={sk.url}
                        target="_blank"
                        rel="noreferrer"
                        className="text-[var(--ba-icon)] hover:text-[var(--ba-blue-text)] shrink-0"
                        title={`查看 ${sk.repo}`}
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                    </div>
                    <div className="text-xs font-mono text-[var(--ba-muted)] truncate">{sk.repo}</div>
                    <p className="text-[0.8125rem] text-[var(--ba-muted)] leading-snug">{sk.highlights}</p>
                  </div>
                ))}
              </div>
            </div>

            {/* Recommended HyperFrames Shot Recipes */}
            {selected.recommendedCards.length > 0 && (
              <div className="space-y-1.5">
                <div className="text-[0.8125rem] font-bold text-[var(--ba-text)] flex items-center gap-1.5">
                  <Layers className="w-3.5 h-3.5 text-[var(--ba-icon)]" />
                  本工作流核心 HyperFrames 镜头配方（{selected.recommendedCards.length} 类）
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {selected.recommendedCards.map((recipe) => (
                    <span
                      key={recipe}
                      className="px-2.5 py-1 rounded-lg border border-[var(--ba-border)] bg-[var(--ba-panel)] text-[var(--ba-text)] text-[0.8125rem] font-medium"
                    >
                      {recipe}
                    </span>
                  ))}
                </div>
              </div>
            )}

            {/* One-click Agent Prompt */}
            <div className="p-3.5 rounded-2xl border border-[var(--ba-border)] bg-[var(--ba-panel)] space-y-1.5 ba-shadow-sm">
              <div className="flex items-center justify-between">
                <span className="text-[0.8125rem] font-bold text-[var(--ba-text)]">
                  给外部 Agent（Claude Code / Codex / Cursor）的一键导演指令
                </span>
                <button
                  onClick={() =>
                    void copyText(
                      "prompt",
                      `连接工作台 MCP（${baseUrl}/mcp）并先阅读专项 Skill：${fullSkillUrl}\n\n${selected.agentPromptSample}`,
                    )
                  }
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[var(--ba-soft)] hover:bg-[var(--ba-soft-hover)] border border-[var(--ba-border)] text-[var(--ba-blue-text)] font-bold text-xs cursor-pointer"
                >
                  {copiedKey === "prompt" ? (
                    <Check className="w-3 h-3" />
                  ) : (
                    <Copy className="w-3 h-3" />
                  )}
                  复制指令
                </button>
              </div>
              <p className="text-[0.8125rem] text-[var(--ba-muted)] font-mono leading-relaxed">
                {selected.agentPromptSample}
              </p>
            </div>

            {/* Create new project from this workflow */}
            <div className="p-4 rounded-2xl border border-[var(--ba-border)] bg-[var(--ba-panel)] ba-shadow-sm space-y-3">
              <div className="font-bold text-sm text-[var(--ba-text)]">
                以「{selected.shortName}」专属模板新建工程
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <input
                  type="text"
                  value={projectName}
                  onChange={(e) => setProjectName(e.target.value)}
                  placeholder={`工程名，如：${selected.shortName}演示片`}
                  className="rounded-xl px-3 py-2 border border-[var(--ba-border)] bg-[var(--ba-panel-2)] text-sm text-[var(--ba-text)]"
                />
                <select
                  value={resIndex}
                  onChange={(e) => setResIndex(Number(e.target.value))}
                  className="rounded-xl px-3 py-2 border border-[var(--ba-border)] bg-[var(--ba-panel-2)] text-sm text-[var(--ba-text)]"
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
                    className="rounded-xl px-3 py-1.5 border border-[var(--ba-border)] bg-[var(--ba-panel-2)] text-sm font-mono text-[var(--ba-text)]"
                  />
                  <span className="text-[0.8125rem] text-[var(--ba-muted)]">×</span>
                  <input
                    type="number"
                    min={320}
                    max={4096}
                    step={2}
                    value={customHeight}
                    onChange={(e) => setCustomHeight(Number(e.target.value))}
                    placeholder="高 (px)"
                    className="rounded-xl px-3 py-1.5 border border-[var(--ba-border)] bg-[var(--ba-panel-2)] text-sm font-mono text-[var(--ba-text)]"
                  />
                </div>
              )}
              <input
                type="text"
                value={brief}
                onChange={(e) => setBrief(e.target.value)}
                placeholder="可选：一句话简报（如目标产品网址、口播主题或剧情梗概，方便 Agent 读取）"
                className="w-full rounded-xl px-3 py-2 border border-[var(--ba-border)] bg-[var(--ba-panel-2)] text-sm text-[var(--ba-text)]"
              />
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    onSwitchCurrentWorkflow(selected.id, brief.trim() || undefined);
                    onClose();
                  }}
                  className="px-3.5 py-2 rounded-xl border border-[var(--ba-border)] bg-[var(--ba-panel)] hover:bg-[var(--ba-soft)] text-[var(--ba-text)] font-semibold text-sm cursor-pointer"
                >
                  仅将当前工程切换为此工作流
                </button>
                <button
                  disabled={busy}
                  onClick={() => void handleCreate()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[var(--ba-primary)] hover:bg-[var(--ba-primary-hover)] text-white font-bold text-sm shadow-sm cursor-pointer disabled:opacity-50"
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
