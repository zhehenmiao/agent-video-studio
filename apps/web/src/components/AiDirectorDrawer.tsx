import React, { useEffect, useRef, useState } from "react";
import {
  Bot,
  Check,
  CheckCircle2,
  ClipboardList,
  Code2,
  Copy,
  Loader2,
  MessageSquare,
  Plus,
  Send,
  Settings,
  Sparkles,
  Trash2,
  Wrench,
  X,
  XCircle,
} from "lucide-react";
import { getWorkflowDefinition, type TimelineProject } from "@studio/schema";
import {
  studioApi,
  type DirectorMessageItem,
  type DirectorToolEventItem,
  type HandoffTaskItem,
  type ServerInfo,
} from "../api";

interface AiDirectorDrawerProps {
  project: TimelineProject;
  serverInfo: ServerInfo | null;
  handoffTasks: HandoffTaskItem[];
  onHandoffUpdated: (tasks: HandoffTaskItem[]) => void;
  onJumpToSec?: (sec: number) => void;
  onOpenTemplates: () => void;
  onOpenSettings: () => void;
  onOpenConnectMcp: () => void;
  onToast: (text: string, tone?: "info" | "agent" | "error") => void;
  onClose: () => void;
  externalPrompt?: { text: string; nonce: number } | null;
}

const TOOL_CN: Record<string, string> = {
  skill_search: "检索 Skill 知识库",
  skill_get: "读取深度 Skill",
  composition_get: "读取当前画面与素材",
  composition_set: "微调 HyperFrames 画面 + 质检",
  composition_patch_vars: "更新模板变量槽",
  project_update_meta: "调整画幅比例 / 时长",
  audio_upsert: "配置 FFmpeg 独立音轨",
  audio_delete: "删除独立音轨",
  audio_extract_beats: "FFmpeg 提取音乐鼓点",
  audio_trim_silences: "FFmpeg 智能去气口",
  reference_analyze_video: "参考视频自动拆镜",
  qa_visual_inspect: "AI 睁眼审片挑刺（4×2 拼图）",
  workflow_update_step: "更新工作流进度条",
  tts_synthesize: "AI 配音 + 自动同步字幕",
  capture_webpage: "抓取网页 2× 高清截图",
  stock_search_media: "搜索免版权素材",
  sfx_search: "搜索转场音效",
  asset_import_url: "导入素材到素材箱",
  ai_generate_image: "AI 生图关键帧",
  ai_generate_video: "提交 AI 生视频",
  ai_media_task_status: "查询 AI 视频进度",
  qa_render_contact_sheet: "生成 4×2 审片拼图",
  render_mp4: "提交 1080p/2K/4K 渲染",
  export_jianying_draft: "导出剪映草稿",
  template_list: "检索视频模板库",
  template_apply: "套用视频模板",
  handoff_list_tasks: "读取交接任务板",
  handoff_create_task: "派单给外部主力 Agent",
};

const QUICK_PROMPTS = [
  "先跑一次 4×2 审片自检，挑出画面遮挡/字号/节奏问题，整理成高优任务单派给外部 Agent 修复",
  "把当前未解决的客户审片意见汇总成结构化修改任务单，写进「交接任务板」等外部 Agent 接单",
  "按当前工作流推荐 3 个合适的视频模板（中文精选或官方 450+ 开源库），帮我选一个最搭的",
  "现场快速微调：把主标题字号微调更醒目，帮我核对一下音频和字幕是否对齐",
];

export const AiDirectorDrawer: React.FC<AiDirectorDrawerProps> = ({
  project,
  serverInfo,
  handoffTasks,
  onHandoffUpdated,
  onJumpToSec,
  onOpenTemplates,
  onOpenSettings,
  onOpenConnectMcp,
  onToast,
  onClose,
  externalPrompt,
}) => {
  const [subTab, setSubTab] = useState<"copilot" | "handoff">("copilot");
  const [messages, setMessages] = useState<DirectorMessageItem[]>([]);
  const [configured, setConfigured] = useState(true);
  const [modelName, setModelName] = useState("");
  const [input, setInput] = useState("");
  const [running, setRunning] = useState(false);
  const [liveStatus, setLiveStatus] = useState<string | null>(null);
  const [liveTools, setLiveTools] = useState<DirectorToolEventItem[]>([]);
  const [errMsg, setErrMsg] = useState<string | null>(null);

  // Manual Handoff task input state
  const [newTaskTitle, setNewTaskTitle] = useState("");
  const [newTaskDesc, setNewTaskDesc] = useState("");
  const [addingTask, setAddingTask] = useState(false);
  const [copiedHandoff, setCopiedHandoff] = useState(false);

  const bottomRef = useRef<HTMLDivElement>(null);
  const wf = getWorkflowDefinition(project.workflow?.workflowId);
  const openTasks = handoffTasks.filter((t) => t.status !== "done");

  const loadHistory = async () => {
    try {
      const res = await studioApi.getDirectorMessages(project.id);
      setMessages(res.messages);
      setConfigured(res.directorConfigured);
      setModelName(res.directorModel);
    } catch {}
  };

  useEffect(() => {
    void loadHistory();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project.id]);

  useEffect(() => {
    if (subTab === "copilot") {
      bottomRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [messages, liveTools, liveStatus, subTab]);

  // Accept one-click prompts dispatched from AssetBox ("交给 AI 编进画面") or Player ("指哪改哪")
  useEffect(() => {
    if (!externalPrompt?.text) return;
    setSubTab("copilot");
    if (configured && !running) {
      void handleSend(externalPrompt.text);
    } else {
      setInput(externalPrompt.text);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [externalPrompt?.nonce]);

  const handleSend = async (customText?: string) => {
    const text = (customText ?? input).trim();
    if (!text || running) return;
    if (!customText) setInput("");
    setErrMsg(null);
    setRunning(true);
    setLiveStatus("现场副导正在分析任务...");
    setLiveTools([]);

    const optimisticUser: DirectorMessageItem = {
      id: `tmp_u_${Date.now()}`,
      projectId: project.id,
      role: "user",
      content: text,
      toolEvents: [],
      createdAt: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, optimisticUser]);

    try {
      await studioApi.streamDirectorChat(project.id, text, (ev) => {
        if (ev.type === "status") {
          setLiveStatus(ev.text);
        } else if (ev.type === "tool_start") {
          setLiveTools((prev) => [...prev, ev.event]);
        } else if (ev.type === "tool_end") {
          setLiveTools((prev) =>
            prev.map((t) => (t.id === ev.event.id ? ev.event : t)),
          );
        } else if (ev.type === "assistant") {
          setMessages((prev) => [
            ...prev,
            {
              id: `tmp_a_${Date.now()}`,
              projectId: project.id,
              role: "assistant",
              content: ev.content,
              toolEvents: ev.toolEvents,
              createdAt: new Date().toISOString(),
            },
          ]);
          setLiveTools([]);
          setLiveStatus(null);
        } else if (ev.type === "error") {
          setErrMsg(ev.error);
        }
      });
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setRunning(false);
      setLiveStatus(null);
    }
  };

  const handleClear = async () => {
    if (!window.confirm("确定清空当前工程的 AI 现场副导聊天记录吗？")) return;
    await studioApi.clearDirectorMessages(project.id);
    setMessages([]);
  };

  const handleCreateManualTask = async () => {
    if (!newTaskTitle.trim() && !newTaskDesc.trim()) return;
    setAddingTask(true);
    try {
      const res = await studioApi.createHandoffTask(project.id, {
        title: newTaskTitle.trim() || newTaskDesc.trim().slice(0, 28),
        instruction: newTaskDesc.trim() || newTaskTitle.trim(),
        priority: "high",
        createdBy: "human",
      });
      onHandoffUpdated(res.tasks);
      setNewTaskTitle("");
      setNewTaskDesc("");
      onToast("已加入外部 Agent 交接任务板", "info");
    } catch (err) {
      onToast(err instanceof Error ? err.message : "添加任务失败", "error");
    } finally {
      setAddingTask(false);
    }
  };

  const handleToggleTaskDone = async (task: HandoffTaskItem) => {
    try {
      const nextStatus = task.status === "done" ? "open" : "done";
      const res = await studioApi.updateHandoffTask(project.id, task.id, {
        status: nextStatus,
      });
      onHandoffUpdated(res.tasks);
    } catch (err) {
      onToast(err instanceof Error ? err.message : "更新状态失败", "error");
    }
  };

  const handleDeleteTask = async (taskId: string) => {
    try {
      const res = await studioApi.deleteHandoffTask(project.id, taskId);
      onHandoffUpdated(res.tasks);
    } catch (err) {
      onToast(err instanceof Error ? err.message : "删除失败", "error");
    }
  };

  const handleCopyExternalAgentPrompt = async () => {
    const baseUrl = (serverInfo?.publicBaseUrl || window.location.origin).replace(/\/$/, "");
    const pendingList = openTasks
      .map((t, idx) => {
        const meta: string[] = [];
        if (t.timeSec !== null) meta.push(`@${t.timeSec}s`);
        if (t.xPercent !== null && t.yPercent !== null) meta.push(`坐标(${t.xPercent}%,${t.yPercent}%)`);
        if (t.templateSlug) meta.push(`参考模板=${t.templateSlug}`);
        if (t.assetIds.length) meta.push(`素材=${t.assetIds.join(",")}`);
        return `${idx + 1}. [${t.id}] ${t.title}${meta.length ? ` (${meta.join(" · ")})` : ""}\n   ${t.instruction}`;
      })
      .join("\n");

    const promptText = [
      `请连接 Agent Video Studio MCP（${baseUrl}/mcp），接管工程「${project.name}」（projectId: "${project.id}"，当前工作流: ${wf.id}，画幅 ${project.meta.width}×${project.meta.height}）。`,
      ``,
      `执行步骤：`,
      `1. 先调用 \`handoff_list_tasks({ projectId: "${project.id}" })\` 和 \`composition_get({ projectId: "${project.id}" })\` 拉取全部待办任务、客户意见与当前画面源码；`,
      `2. 如任务附带 \`templateSlug\`，先调 \`template_get({ slug })\` 读取已缓存的官方/精选模板源码作为视觉基础；`,
      `3. 按任务单逐项修改并通过 Guardrail #1 质检与 \`qa_render_contact_sheet\` 审片；每完成一项调用 \`handoff_update_task({ projectId: "${project.id}", taskId, status: "done", resolutionNote })\` 实时勾选网页进度。`,
      pendingList ? `\n当前待办任务摘要（共 ${openTasks.length} 项）：\n${pendingList}` : "",
    ]
      .filter(Boolean)
      .join("\n");

    await navigator.clipboard.writeText(promptText);
    setCopiedHandoff(true);
    onToast("已复制外部 Agent 接单指令！直接粘贴给 Claude Code / Antigravity / Cursor 即可开干", "agent");
    window.setTimeout(() => setCopiedHandoff(false), 2000);
  };

  const renderToolBadges = (events: DirectorToolEventItem[]) => {
    if (events.length === 0) return null;
    return (
      <div className="space-y-1 my-1.5">
        {events.map((ev) => (
          <div
            key={ev.id}
            className="px-2.5 py-1.5 rounded-lg border text-[10px] space-y-0.5"
            style={{
              backgroundColor: "var(--studio-bg)",
              borderColor:
                ev.status === "error"
                  ? "rgba(244,63,94,0.45)"
                  : ev.status === "done"
                    ? "rgba(16,185,129,0.35)"
                    : "rgba(99,102,241,0.45)",
            }}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1 font-semibold">
                {ev.status === "running" ? (
                  <Loader2 className="w-3 h-3 animate-spin text-indigo-400" />
                ) : ev.status === "done" ? (
                  <CheckCircle2 className="w-3 h-3 text-emerald-400" />
                ) : (
                  <XCircle className="w-3 h-3 text-rose-400" />
                )}
                <Wrench className="w-2.5 h-2.5 opacity-60" />
                {TOOL_CN[ev.toolName] ?? ev.toolName}
              </span>
              <span className="font-mono opacity-45">{ev.toolName}</span>
            </div>
            {ev.resultPreview && (
              <div className="font-mono opacity-60 truncate">{ev.resultPreview}</div>
            )}
          </div>
        ))}
      </div>
    );
  };

  return (
    <aside
      className="w-88 shrink-0 border-l flex flex-col overflow-hidden"
      style={{
        backgroundColor: "var(--studio-panel)",
        borderColor: "var(--studio-border)",
      }}
    >
      {/* Header */}
      <div
        className="px-3.5 py-2.5 border-b flex items-center justify-between gap-2 shrink-0"
        style={{ borderColor: "var(--studio-border)" }}
      >
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-6 h-6 rounded-lg bg-gradient-to-br from-purple-500 to-cyan-500 flex items-center justify-center text-white shrink-0">
            <Bot className="w-3.5 h-3.5" />
          </div>
          <div className="min-w-0">
            <div className="text-xs font-bold truncate flex items-center gap-1.5">
              AI 现场副导
              <span className="px-1.5 py-0.2 rounded bg-cyan-500/20 text-cyan-300 text-[9px] font-mono">
                辅助外部 Agent
              </span>
            </div>
            <div className="text-[10px] opacity-55 truncate font-mono">
              {configured ? `副导大脑: ${modelName || "已配置"} · 微调/备料/派单` : "可配置副导 Key 或直接用交接板派单"}
            </div>
          </div>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button
            onClick={onOpenSettings}
            title="配置副导大脑模型与思考强度"
            className="p-1 rounded hover:bg-white/10 opacity-65 hover:opacity-100 cursor-pointer"
          >
            <Settings className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => void handleClear()}
            title="清空副导聊天记录"
            className="p-1 rounded hover:bg-white/10 opacity-65 hover:opacity-100 cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={onClose}
            title="收起副导协作面板"
            className="p-1 rounded hover:bg-white/10 opacity-65 hover:opacity-100 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* 2-Tab Switcher: 现场副导对话 vs 外部 Agent 交接任务板 */}
      <div
        className="grid grid-cols-2 border-b text-[11px] font-semibold shrink-0"
        style={{ borderColor: "var(--studio-border)" }}
      >
        <button
          onClick={() => setSubTab("copilot")}
          className={`py-2 flex items-center justify-center gap-1.5 border-b-2 transition cursor-pointer ${
            subTab === "copilot"
              ? "border-purple-400 text-purple-200 bg-purple-500/10"
              : "border-transparent opacity-65 hover:opacity-100"
          }`}
        >
          <MessageSquare className="w-3.5 h-3.5" />
          现场副导
        </button>
        <button
          onClick={() => setSubTab("handoff")}
          className={`py-2 flex items-center justify-center gap-1.5 border-b-2 transition cursor-pointer ${
            subTab === "handoff"
              ? "border-cyan-400 text-cyan-200 bg-cyan-500/10"
              : "border-transparent opacity-65 hover:opacity-100"
          }`}
        >
          <ClipboardList className="w-3.5 h-3.5" />
          交接任务板
          {openTasks.length > 0 && (
            <span className="px-1.5 py-0.2 rounded-full bg-cyan-400 text-slate-950 text-[9px] font-extrabold">
              {openTasks.length}
            </span>
          )}
        </button>
      </div>

      {/* ── Tab A: Built-in Copilot Chat ───────────────────────────────── */}
      {subTab === "copilot" && (
        <>
          {!configured && (
            <div className="m-3 p-3 rounded-xl border border-amber-500/40 bg-amber-500/10 text-xs space-y-2 shrink-0">
              <div className="font-semibold text-amber-200">外部 Agent 主力 + 网页现场副导</div>
              <p className="text-[11px] opacity-80 leading-snug">
                你可以直接切到「交接任务板」给外部 MCP Agent 派单，或配一个轻量大脑 Key（如 DeepSeek / GPT）让副导在网页里帮你备料、挑模板、秒改小细节！
              </p>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  onClick={onOpenSettings}
                  className="py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-[11px] cursor-pointer"
                >
                  配置副导 Key
                </button>
                <button
                  onClick={onOpenConnectMcp}
                  className="py-1.5 rounded-lg border border-cyan-400/50 bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-200 font-semibold text-[11px] cursor-pointer"
                >
                  接入外部 MCP
                </button>
              </div>
            </div>
          )}

          {/* Messages List */}
          <div className="flex-1 overflow-y-auto p-3 space-y-3 text-xs">
            {messages.length === 0 && !running && (
              <div className="space-y-3 py-1">
                <div
                  className="p-3 rounded-xl border space-y-1.5"
                  style={{
                    backgroundColor: "var(--studio-panel-2)",
                    borderColor: "var(--studio-border)",
                  }}
                >
                  <div className="font-semibold flex items-center gap-1.5 text-cyan-300">
                    <Code2 className="w-3.5 h-3.5" />
                    外部主力 Agent 的现场协作者（{wf.shortName}）
                  </div>
                  <p className="text-[11px] opacity-70 leading-relaxed">
                    <strong>轻活我秒改</strong>：改字换色、填模板变量、去气口、提鼓点、2× 网页抓图；
                    <br />
                    <strong>重活我派单</strong>：审片挑刺、整理客户意见与模板源码写入「交接任务板」，外部 Agent 连 MCP 一键认领！
                  </p>
                  <button
                    onClick={onOpenTemplates}
                    className="mt-1 inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-indigo-500/20 hover:bg-indigo-500/30 border border-indigo-400/35 text-indigo-200 text-[10px] font-semibold cursor-pointer"
                  >
                    <Sparkles className="w-3 h-3" />
                    去模板库挑套模板（含官方 450+ 开源库）
                  </button>
                </div>

                <div className="space-y-1.5">
                  <div className="text-[10px] opacity-55 font-semibold">副导高频协作指令：</div>
                  {QUICK_PROMPTS.map((q) => (
                    <button
                      key={q}
                      disabled={!configured || running}
                      onClick={() => void handleSend(q)}
                      className="w-full text-left p-2.5 rounded-lg border hover:border-purple-400/50 bg-white/[0.02] hover:bg-purple-500/10 text-[11px] leading-snug transition cursor-pointer disabled:opacity-45"
                      style={{ borderColor: "var(--studio-border)" }}
                    >
                      <Sparkles className="w-3 h-3 inline mr-1.5 text-purple-400" />
                      {q}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {messages.map((m) => (
              <div
                key={m.id}
                className={`flex flex-col ${m.role === "user" ? "items-end" : "items-start"}`}
              >
                <div
                  className={`max-w-[94%] rounded-xl px-3 py-2 text-xs leading-relaxed whitespace-pre-wrap break-words ${
                    m.role === "user" ? "bg-indigo-500 text-white" : "border"
                  }`}
                  style={
                    m.role === "assistant"
                      ? {
                          backgroundColor: "var(--studio-panel-2)",
                          borderColor: "var(--studio-border)",
                        }
                      : undefined
                  }
                >
                  {m.role === "assistant" && renderToolBadges(m.toolEvents)}
                  <div>{m.content}</div>
                </div>
              </div>
            ))}

            {running && (
              <div
                className="rounded-xl p-3 border space-y-1.5"
                style={{
                  backgroundColor: "var(--studio-panel-2)",
                  borderColor: "rgba(139,92,246,0.45)",
                }}
              >
                <div className="flex items-center gap-2 text-purple-300 text-[11px] font-medium">
                  <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                  <span>{liveStatus || "现场副导正在执行..."}</span>
                </div>
                {renderToolBadges(liveTools)}
              </div>
            )}

            {errMsg && (
              <div className="p-2.5 rounded-lg bg-rose-500/15 border border-rose-500/40 text-rose-300 text-[11px]">
                {errMsg}
              </div>
            )}
            <div ref={bottomRef} />
          </div>

          {/* Input Box */}
          <div
            className="p-2.5 border-t space-y-1.5 shrink-0"
            style={{ borderColor: "var(--studio-border)" }}
          >
            <div className="flex gap-1.5 items-end">
              <textarea
                rows={2}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    void handleSend();
                  }
                }}
                placeholder="小修直接改，大改说“整理派单给外部 Agent”（Enter 发送）..."
                className="flex-1 rounded-lg px-2.5 py-2 border text-xs resize-none"
                style={{
                  backgroundColor: "var(--studio-bg)",
                  borderColor: "var(--studio-border)",
                }}
              />
              <button
                disabled={running || !input.trim()}
                onClick={() => void handleSend()}
                className="p-2.5 rounded-lg bg-gradient-to-r from-purple-500 to-cyan-500 hover:opacity-90 text-white cursor-pointer disabled:opacity-40"
                title="发送给 AI 现场副导"
              >
                {running ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
              </button>
            </div>
          </div>
        </>
      )}

      {/* ── Tab B: Shared External Agent Handoff Board ─────────────────── */}
      {subTab === "handoff" && (
        <div className="flex-1 flex flex-col overflow-hidden text-xs">
          {/* Top One-Click Copy External Agent Command */}
          <div
            className="p-3 border-b space-y-2 shrink-0 bg-cyan-500/6"
            style={{ borderColor: "var(--studio-border)" }}
          >
            <button
              onClick={() => void handleCopyExternalAgentPrompt()}
              className="w-full py-2 px-3 rounded-lg bg-gradient-to-r from-cyan-500 to-indigo-500 hover:opacity-95 text-white font-bold text-xs flex items-center justify-center gap-1.5 shadow cursor-pointer"
            >
              {copiedHandoff ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              一键复制外部 Agent 接单指令（{openTasks.length} 项待办）
            </button>
            <p className="text-[10px] opacity-65 leading-snug">
              粘贴给 Claude Code / Antigravity / Cursor 后，它会自动调 <code className="text-cyan-300">handoff_list_tasks</code> 拉取全部任务、参考模板与坐标并实时勾掉完成项。
            </p>
          </div>

          {/* Quick manual task creation */}
          <div
            className="p-3 border-b space-y-1.5 shrink-0"
            style={{ borderColor: "var(--studio-border)" }}
          >
            <input
              type="text"
              value={newTaskTitle}
              onChange={(e) => setNewTaskTitle(e.target.value)}
              placeholder="新增给外部 Agent 的任务标题..."
              className="w-full rounded-lg px-2.5 py-1.5 border text-xs"
              style={{
                backgroundColor: "var(--studio-bg)",
                borderColor: "var(--studio-border)",
              }}
            />
            <div className="flex gap-1.5">
              <input
                type="text"
                value={newTaskDesc}
                onChange={(e) => setNewTaskDesc(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") void handleCreateManualTask();
                }}
                placeholder="具体要求（如第 4 秒换成 3D 卡片墙）..."
                className="flex-1 rounded-lg px-2.5 py-1.5 border text-xs"
                style={{
                  backgroundColor: "var(--studio-bg)",
                  borderColor: "var(--studio-border)",
                }}
              />
              <button
                disabled={addingTask || (!newTaskTitle.trim() && !newTaskDesc.trim())}
                onClick={() => void handleCreateManualTask()}
                className="px-2.5 py-1.5 rounded-lg bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-400/40 text-cyan-200 font-semibold text-xs inline-flex items-center gap-1 cursor-pointer disabled:opacity-45"
              >
                {addingTask ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
                派单
              </button>
            </div>
          </div>

          {/* Task List */}
          <div className="flex-1 overflow-y-auto p-3 space-y-2">
            {handoffTasks.length === 0 ? (
              <div className="py-10 text-center space-y-2 opacity-55 text-[11px]">
                <ClipboardList className="w-7 h-7 mx-auto opacity-45" />
                <div>交接任务板目前是空的</div>
                <div>可在「模板库」点「派给外部 Agent」，或让「现场副导」帮你审片派单。</div>
              </div>
            ) : (
              handoffTasks.map((t) => {
                const isDone = t.status === "done";
                const isWorking = t.status === "in_progress";
                return (
                  <div
                    key={t.id}
                    className={`p-2.5 rounded-xl border space-y-1.5 transition ${
                      isDone ? "opacity-55" : ""
                    }`}
                    style={{
                      backgroundColor: "var(--studio-panel-2)",
                      borderColor: isWorking
                        ? "rgba(34,211,238,0.55)"
                        : isDone
                          ? "rgba(16,185,129,0.3)"
                          : "var(--studio-border)",
                    }}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <button
                        onClick={() => void handleToggleTaskDone(t)}
                        className="flex items-start gap-1.5 text-left cursor-pointer min-w-0"
                        title={isDone ? "重新打开任务" : "标记已完成"}
                      >
                        <CheckCircle2
                          className={`w-3.5 h-3.5 mt-0.5 shrink-0 ${
                            isDone
                              ? "text-emerald-400"
                              : isWorking
                                ? "text-cyan-400"
                                : "opacity-40 hover:opacity-100"
                          }`}
                        />
                        <span
                          className={`font-semibold text-[11px] leading-snug ${
                            isDone ? "line-through" : ""
                          }`}
                        >
                          {t.title}
                        </span>
                      </button>
                      <button
                        onClick={() => void handleDeleteTask(t.id)}
                        className="p-0.5 opacity-40 hover:opacity-100 hover:text-rose-400 cursor-pointer shrink-0"
                        title="删除任务"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>

                    <p className="text-[11px] opacity-75 whitespace-pre-wrap leading-relaxed pl-5">
                      {t.instruction}
                    </p>

                    <div className="flex flex-wrap items-center gap-1 pl-5 text-[9px] font-mono">
                      <span
                        className={`px-1.5 py-0.5 rounded ${
                          t.createdBy === "copilot"
                            ? "bg-purple-500/20 text-purple-200"
                            : "bg-indigo-500/20 text-indigo-200"
                        }`}
                      >
                        {t.createdBy === "copilot" ? "副导派单" : "手动派单"}
                      </span>
                      {isWorking && (
                        <span className="px-1.5 py-0.5 rounded bg-cyan-500/20 text-cyan-200">
                          外部 Agent 处理中
                        </span>
                      )}
                      {t.templateSlug && (
                        <span className="px-1.5 py-0.5 rounded bg-amber-500/18 text-amber-200">
                          模板: {t.templateSlug}
                        </span>
                      )}
                      {t.timeSec !== null && (
                        <button
                          onClick={() => onJumpToSec?.(t.timeSec!)}
                          className="px-1.5 py-0.5 rounded bg-white/10 hover:bg-white/20 text-cyan-300 cursor-pointer"
                        >
                          @{t.timeSec}s
                          {t.xPercent !== null && t.yPercent !== null
                            ? ` (${t.xPercent}%,${t.yPercent}%)`
                            : ""}
                        </button>
                      )}
                    </div>

                    {t.resolutionNote && (
                      <div className="ml-5 px-2 py-1 rounded bg-emerald-500/10 border border-emerald-500/30 text-emerald-200 text-[10px]">
                        外部 Agent 交付说明：{t.resolutionNote}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}
    </aside>
  );
};
