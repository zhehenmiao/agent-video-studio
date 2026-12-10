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
  requestedTab?: { tab: "chat" | "handoff"; nonce: number } | null;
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
  requestedTab,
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
    if (!requestedTab) return;
    setSubTab(requestedTab.tab === "handoff" ? "handoff" : "copilot");
  }, [requestedTab]);

  useEffect(() => {
    if (subTab === "copilot") {
      bottomRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [messages, liveTools, liveStatus, subTab]);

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
            className={`px-2.5 py-1.5 rounded-lg border text-xs space-y-0.5 ${
              ev.status === "error"
                ? "bg-[var(--ba-pink-bg)] border-[var(--ba-pink-border)] text-[var(--ba-pink-text)]"
                : ev.status === "done"
                  ? "bg-[var(--ba-panel-2)] border-[var(--ba-border)] text-[var(--ba-text)]"
                  : "bg-[var(--ba-yellow-bg)] border-[var(--ba-yellow-border)] text-[var(--ba-yellow-text)]"
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1 font-semibold">
                {ev.status === "running" ? (
                  <Loader2 className="w-3 h-3 animate-spin text-[var(--ba-blue-text)]" />
                ) : ev.status === "done" ? (
                  <CheckCircle2 className="w-3 h-3 text-[var(--ba-blue-text)]" />
                ) : (
                  <XCircle className="w-3 h-3 text-[var(--ba-pink-text)]" />
                )}
                <Wrench className="w-2.5 h-2.5 text-[var(--ba-icon)]" />
                {TOOL_CN[ev.toolName] ?? ev.toolName}
              </span>
              <span className="font-mono text-[var(--ba-muted)]">{ev.toolName}</span>
            </div>
            {ev.resultPreview && (
              <div className="font-mono text-[var(--ba-muted)] truncate">{ev.resultPreview}</div>
            )}
          </div>
        ))}
      </div>
    );
  };

  return (
    <aside className="w-96 shrink-0 border-l border-[var(--ba-border)] bg-[var(--ba-panel)] flex flex-col overflow-hidden text-[var(--ba-text)]">
      {/* MomoTalk-style Peach-Pink Header Bar */}
      <div className="px-3.5 py-2.5 border-b border-[var(--ba-pink-border)] bg-[var(--ba-pink-bg)] flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-7 h-7 rounded-xl bg-[var(--ba-pink-solid)] flex items-center justify-center text-white shadow-xs shrink-0">
            <Bot className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="text-sm font-bold truncate flex items-center gap-1.5 text-[var(--ba-text)]">
              AI 现场副导
              <span className="px-1.5 py-0.2 rounded-full bg-[var(--ba-panel)] border border-[var(--ba-pink-border)] text-[var(--ba-pink-text)] text-xs font-bold">
                MomoTalk 协作
              </span>
            </div>
            <div className="text-xs text-[var(--ba-muted)] truncate font-mono">
              {configured
                ? `副导大脑: ${modelName || "已配置"} · 微调/备料/派单`
                : "可配置副导 Key 或直接用交接板派单"}
            </div>
          </div>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button
            onClick={onOpenSettings}
            title="配置副导大脑模型与思考强度"
            className="p-1 rounded-lg hover:bg-[var(--ba-elevated)]/85 text-[var(--ba-muted)] hover:text-[var(--ba-text)] cursor-pointer transition"
          >
            <Settings className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => void handleClear()}
            title="清空副导聊天记录"
            className="p-1 rounded-lg hover:bg-[var(--ba-elevated)]/85 text-[var(--ba-muted)] hover:text-[var(--ba-pink-text)] cursor-pointer transition"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={onClose}
            title="收起副导协作面板"
            className="p-1 rounded-lg hover:bg-[var(--ba-elevated)]/85 text-[var(--ba-muted)] hover:text-[var(--ba-text)] cursor-pointer transition"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* 2-Tab Switcher */}
      <div className="grid grid-cols-2 border-b border-[var(--ba-border)] bg-[var(--ba-panel)] text-[0.8125rem] font-bold shrink-0">
        <button
          onClick={() => setSubTab("copilot")}
          className={`py-2.5 flex items-center justify-center gap-1.5 border-b-2 transition cursor-pointer ${
            subTab === "copilot"
              ? "border-[var(--ba-pink-border)] text-[var(--ba-pink-text)] bg-[var(--ba-pink-bg)]/80"
              : "border-transparent text-[var(--ba-muted)] hover:text-[var(--ba-text)] hover:bg-[var(--ba-panel-2)]"
          }`}
        >
          <MessageSquare className="w-3.5 h-3.5" />
          现场副导
        </button>
        <button
          onClick={() => setSubTab("handoff")}
          className={`py-2.5 flex items-center justify-center gap-1.5 border-b-2 transition cursor-pointer ${
            subTab === "handoff"
              ? "border-[var(--ba-primary)] text-[var(--ba-blue-text)] bg-[var(--ba-soft)]/85"
              : "border-transparent text-[var(--ba-muted)] hover:text-[var(--ba-text)] hover:bg-[var(--ba-panel-2)]"
          }`}
        >
          <ClipboardList className="w-3.5 h-3.5" />
          交接任务板
          {openTasks.length > 0 && (
            <span className="px-1.5 py-0.2 rounded-full bg-[var(--ba-pink-solid)] text-white text-xs font-extrabold">
              {openTasks.length}
            </span>
          )}
        </button>
      </div>

      {/* ── Tab A: Built-in MomoTalk Copilot Chat ──────────────────────── */}
      {subTab === "copilot" && (
        <>
          {!configured && (
            <div className="m-3 p-3 rounded-xl border border-[var(--ba-yellow-border)] bg-[var(--ba-yellow-bg)] text-sm space-y-2 shrink-0">
              <div className="font-bold text-[var(--ba-yellow-text)]">外部 Agent 主力 + 网页现场副导</div>
              <p className="text-[0.8125rem] text-[var(--ba-muted)] leading-snug">
                你可以直接切到「交接任务板」给外部 MCP Agent 派单，或配一个轻量大脑 Key（如 DeepSeek / GPT）让副导在网页里帮你备料、挑模板、秒改小细节！
              </p>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  onClick={onOpenSettings}
                  className="py-1.5 rounded-lg bg-[var(--ba-primary)] hover:bg-[var(--ba-primary-hover)] text-white font-bold text-[0.8125rem] cursor-pointer"
                >
                  配置副导 Key
                </button>
                <button
                  onClick={onOpenConnectMcp}
                  className="py-1.5 rounded-lg border border-[var(--ba-border)] bg-[var(--ba-panel)] hover:bg-[var(--ba-soft)] text-[var(--ba-blue-text)] font-semibold text-[0.8125rem] cursor-pointer"
                >
                  接入外部 MCP
                </button>
              </div>
            </div>
          )}

          <div className="flex-1 overflow-y-auto p-3 space-y-3 text-sm bg-[var(--ba-panel-2)]">
            {messages.length === 0 && !running && (
              <div className="space-y-3 py-1">
                <div className="p-3.5 rounded-2xl border border-[var(--ba-border)] bg-[var(--ba-panel)] space-y-2 ba-shadow-sm">
                  <div className="font-bold flex items-center gap-1.5 text-[var(--ba-text)]">
                    <Code2 className="w-3.5 h-3.5 text-[var(--ba-icon)]" />
                    外部主力 Agent 的现场协作者（{wf.shortName}）
                  </div>
                  <p className="text-[0.8125rem] text-[var(--ba-muted)] leading-relaxed">
                    <strong className="text-[var(--ba-text)]">轻活我秒改</strong>：改字换色、填模板变量、去气口、提鼓点、2× 网页抓图；
                    <br />
                    <strong className="text-[var(--ba-text)]">重活我派单</strong>：审片挑刺、整理客户意见与模板源码写入「交接任务板」，外部 Agent 连 MCP 一键认领！
                  </p>
                  <button
                    onClick={onOpenTemplates}
                    className="mt-1 inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[var(--ba-soft)] hover:bg-[var(--ba-soft-hover)] border border-[var(--ba-border)] text-[var(--ba-blue-text)] text-xs font-bold cursor-pointer transition"
                  >
                    <Sparkles className="w-3 h-3 text-[var(--ba-icon)]" />
                    去模板库挑套模板（含官方 450+ 开源库）
                  </button>
                </div>

                <div className="space-y-1.5">
                  <div className="text-xs text-[var(--ba-muted)] font-semibold px-0.5">
                    副导高频协作指令：
                  </div>
                  {QUICK_PROMPTS.map((q) => (
                    <button
                      key={q}
                      disabled={!configured || running}
                      onClick={() => void handleSend(q)}
                      className="w-full text-left p-2.5 rounded-xl border border-[var(--ba-border)] bg-[var(--ba-panel)] hover:border-[var(--ba-pink-border)] hover:bg-[var(--ba-pink-bg)]/80 text-[var(--ba-text)] text-[0.8125rem] leading-snug transition cursor-pointer disabled:opacity-45"
                    >
                      <Sparkles className="w-3 h-3 inline mr-1.5 text-[var(--ba-pink-text)]" />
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
                  className={`max-w-[94%] rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed whitespace-pre-wrap break-words ${
                    m.role === "user"
                      ? "bg-[var(--ba-primary)] text-white rounded-br-sm shadow-xs"
                      : "bg-[var(--ba-panel)] border border-[var(--ba-border)] text-[var(--ba-text)] rounded-bl-sm ba-shadow-sm"
                  }`}
                >
                  {m.role === "assistant" && renderToolBadges(m.toolEvents)}
                  <div>{m.content}</div>
                </div>
              </div>
            ))}

            {running && (
              <div className="rounded-2xl p-3 border border-[var(--ba-pink-border)] bg-[var(--ba-panel)] ba-shadow-sm space-y-1.5">
                <div className="flex items-center gap-2 text-[var(--ba-pink-text)] text-[0.8125rem] font-semibold">
                  <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0 text-[var(--ba-pink-text)]" />
                  <span>{liveStatus || "现场副导正在执行..."}</span>
                </div>
                {renderToolBadges(liveTools)}
              </div>
            )}

            {errMsg && (
              <div className="p-2.5 rounded-xl bg-[var(--ba-pink-bg)] border border-[var(--ba-pink-border)] text-[var(--ba-pink-text)] text-[0.8125rem]">
                {errMsg}
              </div>
            )}
            <div ref={bottomRef} />
          </div>

          <div className="p-2.5 border-t border-[var(--ba-border)] bg-[var(--ba-panel)] space-y-1.5 shrink-0">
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
                className="flex-1 rounded-xl px-2.5 py-2 border border-[var(--ba-border)] bg-[var(--ba-panel-2)] text-sm text-[var(--ba-text)] placeholder:text-[var(--ba-muted)]/80 resize-none"
              />
              <button
                disabled={running || !input.trim()}
                onClick={() => void handleSend()}
                className="p-2.5 rounded-xl bg-[var(--ba-primary)] hover:bg-[var(--ba-primary-hover)] text-white cursor-pointer disabled:opacity-40 transition shadow-xs"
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
        <div className="flex-1 flex flex-col overflow-hidden text-sm bg-[var(--ba-panel-2)]">
          <div className="p-3 border-b border-[var(--ba-border)] bg-[var(--ba-panel)] space-y-2 shrink-0">
            <button
              onClick={() => void handleCopyExternalAgentPrompt()}
              className="w-full py-2 px-3 rounded-xl bg-[var(--ba-primary)] hover:bg-[var(--ba-primary-hover)] text-white font-bold text-sm flex items-center justify-center gap-1.5 shadow-sm cursor-pointer transition"
            >
              {copiedHandoff ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              一键复制外部 Agent 接单指令（{openTasks.length} 项待办）
            </button>
            <p className="text-xs text-[var(--ba-muted)] leading-snug">
              粘贴给 Claude Code / Antigravity / Cursor 后，它会自动调{" "}
              <code className="px-1 rounded bg-[var(--ba-soft)] text-[var(--ba-blue-text)] font-semibold">
                handoff_list_tasks
              </code>{" "}
              拉取全部任务、参考模板与坐标并实时勾掉完成项。
            </p>
          </div>

          <div className="p-3 border-b border-[var(--ba-border)] bg-[var(--ba-panel)] space-y-1.5 shrink-0">
            <input
              type="text"
              value={newTaskTitle}
              onChange={(e) => setNewTaskTitle(e.target.value)}
              placeholder="新增给外部 Agent 的任务标题..."
              className="w-full rounded-lg px-2.5 py-1.5 border border-[var(--ba-border)] bg-[var(--ba-panel-2)] text-sm text-[var(--ba-text)]"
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
                className="flex-1 rounded-lg px-2.5 py-1.5 border border-[var(--ba-border)] bg-[var(--ba-panel-2)] text-sm text-[var(--ba-text)]"
              />
              <button
                disabled={addingTask || (!newTaskTitle.trim() && !newTaskDesc.trim())}
                onClick={() => void handleCreateManualTask()}
                className="px-2.5 py-1.5 rounded-lg bg-[var(--ba-soft)] hover:bg-[var(--ba-soft-hover)] border border-[var(--ba-border)] text-[var(--ba-blue-text)] font-bold text-sm inline-flex items-center gap-1 cursor-pointer disabled:opacity-45"
              >
                {addingTask ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Plus className="w-3.5 h-3.5" />
                )}
                派单
              </button>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-3 space-y-2">
            {handoffTasks.length === 0 ? (
              <div className="py-10 text-center space-y-2 text-[var(--ba-muted)] text-[0.8125rem]">
                <ClipboardList className="w-7 h-7 mx-auto text-[var(--ba-border-strong)]" />
                <div className="font-semibold text-[var(--ba-text)]">交接任务板目前是空的</div>
                <div>可在画布「指哪改哪」、模板库或「现场副导」里一键派单给外部 Agent。</div>
              </div>
            ) : (
              handoffTasks.map((t) => {
                const isDone = t.status === "done";
                const isWorking = t.status === "in_progress";
                return (
                  <div
                    key={t.id}
                    className={`p-3 rounded-xl border bg-[var(--ba-panel)] space-y-1.5 transition ba-shadow-sm ${
                      isDone
                        ? "opacity-60 border-[var(--ba-border)]"
                        : isWorking
                          ? "border-[var(--ba-primary)]"
                          : "border-[var(--ba-border)]"
                    }`}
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
                              ? "text-[var(--ba-blue-text)]"
                              : isWorking
                                ? "text-[var(--ba-icon)]"
                                : "text-[var(--ba-border-strong)] hover:text-[var(--ba-blue-text)]"
                          }`}
                        />
                        <span
                          className={`font-bold text-[0.8125rem] leading-snug text-[var(--ba-text)] ${
                            isDone ? "line-through text-[var(--ba-muted)]" : ""
                          }`}
                        >
                          {t.title}
                        </span>
                      </button>
                      <button
                        onClick={() => void handleDeleteTask(t.id)}
                        className="p-0.5 text-[var(--ba-muted)] hover:text-[var(--ba-pink-text)] cursor-pointer shrink-0"
                        title="删除任务"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>

                    <p className="text-[0.8125rem] text-[var(--ba-muted)] whitespace-pre-wrap leading-relaxed pl-5">
                      {t.instruction}
                    </p>

                    <div className="flex flex-wrap items-center gap-1 pl-5 text-xs font-mono">
                      <span
                        className={`px-1.5 py-0.5 rounded-full font-semibold ${
                          t.createdBy === "copilot"
                            ? "bg-[var(--ba-pink-bg)] text-[var(--ba-pink-text)] border border-[var(--ba-pink-border)]"
                            : "bg-[var(--ba-soft)] text-[var(--ba-blue-text)] border border-[var(--ba-border)]"
                        }`}
                      >
                        {t.createdBy === "copilot"
                          ? "副导派单"
                          : t.createdBy === "client-review"
                            ? "审片意见"
                            : "手动派单"}
                      </span>
                      {isWorking && (
                        <span className="px-1.5 py-0.5 rounded-full bg-[var(--ba-soft)] text-[var(--ba-blue-text)] border border-[var(--ba-border-strong)] font-semibold">
                          外部 Agent 处理中
                        </span>
                      )}
                      {t.templateSlug && (
                        <span className="px-1.5 py-0.5 rounded-full bg-[var(--ba-yellow-bg)] text-[var(--ba-yellow-text)] border border-[var(--ba-yellow-border)]">
                          模板: {t.templateSlug}
                        </span>
                      )}
                      {t.timeSec !== null && (
                        <button
                          onClick={() => onJumpToSec?.(t.timeSec!)}
                          className="px-1.5 py-0.5 rounded-full bg-[var(--ba-panel-2)] hover:bg-[var(--ba-soft)] border border-[var(--ba-border)] text-[var(--ba-blue-text)] font-semibold cursor-pointer"
                        >
                          @{t.timeSec}s
                          {t.xPercent !== null && t.yPercent !== null
                            ? ` (${t.xPercent}%,${t.yPercent}%)`
                            : ""}
                        </button>
                      )}
                    </div>

                    {t.resolutionNote && (
                      <div className="ml-5 px-2.5 py-1.5 rounded-lg bg-[var(--ba-soft)] border border-[var(--ba-border)] text-[var(--ba-text)] text-xs">
                        <span className="font-bold text-[var(--ba-blue-text)]">外部 Agent 交付说明：</span>
                        {t.resolutionNote}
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
