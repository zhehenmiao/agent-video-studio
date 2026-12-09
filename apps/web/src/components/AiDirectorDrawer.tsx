import React, { useEffect, useRef, useState } from "react";
import {
  Bot,
  CheckCircle2,
  Code2,
  Loader2,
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
} from "../api";

interface AiDirectorDrawerProps {
  project: TimelineProject;
  onOpenSettings: () => void;
  onOpenConnectMcp: () => void;
  onClose: () => void;
  externalPrompt?: { text: string; nonce: number } | null;
}

const TOOL_CN: Record<string, string> = {
  skill_search: "检索 Skill 知识库",
  skill_get: "读取深度 Skill",
  composition_get: "读取当前画面与素材",
  composition_set: "编写 HyperFrames 画面 + 护栏质检",
  composition_patch_vars: "更新 Hypit 模板变量",
  project_update_meta: "调整分辨率 / 时长",
  audio_upsert: "配置 FFmpeg 独立音轨",
  audio_delete: "删除独立音轨",
  audio_extract_beats: "FFmpeg 提取音乐鼓点",
  reference_analyze_video: "Hypit 参考视频自动拆镜",
  qa_visual_inspect: "AI 睁眼看片自检（4×2 拼图）",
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
};

const QUICK_PROMPTS = [
  "按当前工作流融合 Skill 重新编排这支 15 秒视频的画面与 GSAP 动效节奏，并自动过护栏质检",
  "把第 10 秒到第 15 秒节奏再加快一点，加一个更有冲击力的数据卡点收尾",
  "写一段 15 秒高转化中文口播旁白，用免费 Edge-TTS 合成配音并自动同步字幕",
  "做一次全片 4×2 抽帧审片拼图，帮我检查画面构图与安全边距",
];

export const AiDirectorDrawer: React.FC<AiDirectorDrawerProps> = ({
  project,
  onOpenSettings,
  onOpenConnectMcp,
  onClose,
  externalPrompt,
}) => {
  const [messages, setMessages] = useState<DirectorMessageItem[]>([]);
  const [configured, setConfigured] = useState(true);
  const [modelName, setModelName] = useState("");
  const [input, setInput] = useState("");
  const [running, setRunning] = useState(false);
  const [liveStatus, setLiveStatus] = useState<string | null>(null);
  const [liveTools, setLiveTools] = useState<DirectorToolEventItem[]>([]);
  const [errMsg, setErrMsg] = useState<string | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);

  const wf = getWorkflowDefinition(project.workflow?.workflowId);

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
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, liveTools, liveStatus]);

  // Accept one-click prompts dispatched from AssetBox ("交给 AI 编进画面") or Guardrail ("一键自动修复")
  useEffect(() => {
    if (!externalPrompt?.text) return;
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
    setLiveStatus("正在连接 AI 导演大脑...");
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
    if (!window.confirm("确定清空当前工程的 AI 导演聊天记录吗？")) return;
    await studioApi.clearDirectorMessages(project.id);
    setMessages([]);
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
          <div className="w-6 h-6 rounded-lg bg-gradient-to-br from-purple-500 to-indigo-500 flex items-center justify-center text-white shrink-0">
            <Bot className="w-3.5 h-3.5" />
          </div>
          <div className="min-w-0">
            <div className="text-xs font-bold truncate flex items-center gap-1.5">
              网页内置 AI 导演
              <span className="px-1.5 py-0.2 rounded bg-purple-500/20 text-purple-300 text-[9px] font-mono">
                {wf.shortName}
              </span>
            </div>
            <div className="text-[10px] opacity-55 truncate font-mono">
              {configured ? `大脑: ${modelName || "已配置"} · HyperFrames 自动质检` : "可配置网页大脑或接外部 MCP"}
            </div>
          </div>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button
            onClick={onOpenSettings}
            title="配置 AI 导演大脑模型"
            className="p-1 rounded hover:bg-white/10 opacity-65 hover:opacity-100 cursor-pointer"
          >
            <Settings className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => void handleClear()}
            title="清空聊天记录"
            className="p-1 rounded hover:bg-white/10 opacity-65 hover:opacity-100 cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={onClose}
            title="收起 AI 导演面板"
            className="p-1 rounded hover:bg-white/10 opacity-65 hover:opacity-100 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Missing LLM Key CTA */}
      {!configured && (
        <div className="m-3 p-3 rounded-xl border border-amber-500/40 bg-amber-500/10 text-xs space-y-2 shrink-0">
          <div className="font-semibold text-amber-200">两种方式指挥 AI 帮你剪片（零剪辑门槛）</div>
          <p className="text-[11px] opacity-80 leading-snug">
            ① 配一个网页内置大模型 Key（OpenAI / DeepSeek / Claude / Gemini）直接在此对话；② 或者点下方直接接外部 Claude / Cursor / Antigravity MCP！
          </p>
          <div className="grid grid-cols-2 gap-1.5">
            <button
              onClick={onOpenSettings}
              className="py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-[11px] cursor-pointer"
            >
              配置内置大脑 Key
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
          <div className="space-y-3 py-2">
            <div
              className="p-3 rounded-xl border space-y-1.5"
              style={{
                backgroundColor: "var(--studio-panel-2)",
                borderColor: "var(--studio-border)",
              }}
            >
              <div className="font-semibold flex items-center gap-1.5 text-purple-300">
                <Code2 className="w-3.5 h-3.5" />
                已接入「{wf.shortName}」融合 Skill + 防翻车护栏
              </div>
              <p className="text-[11px] opacity-70 leading-relaxed">
                像平时使唤助理一样直接说需求（比如“第 12 秒节奏加快 / 这里加点击特效”）——AI 写完画面会自动跑规范质检与无头浏览器自查，有错自己修好，你只管审片。
              </p>
            </div>
            <div className="space-y-1.5">
              <div className="text-[10px] opacity-55 font-semibold">快捷导演指令：</div>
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

        {/* Live streaming step indicators */}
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
              <span>{liveStatus || "AI 导演正在执行..."}</span>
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
            placeholder="直接说你想改什么，如“第 12 秒节奏再快点 / 加个点击特效”（Enter 发送）..."
            className="flex-1 rounded-lg px-2.5 py-2 border text-xs resize-none"
            style={{
              backgroundColor: "var(--studio-bg)",
              borderColor: "var(--studio-border)",
            }}
          />
          <button
            disabled={running || !input.trim()}
            onClick={() => void handleSend()}
            className="p-2.5 rounded-lg bg-gradient-to-r from-purple-500 to-indigo-500 hover:opacity-90 text-white cursor-pointer disabled:opacity-40"
            title="发送给 AI 导演"
          >
            {running ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
          </button>
        </div>
      </div>
    </aside>
  );
};
