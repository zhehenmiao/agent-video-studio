import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  BookOpen,
  Bot,
  Clapperboard,
  Copy,
  Download,
  Film,
  LayoutGrid,
  MonitorCheck,
  MoreHorizontal,
  PanelLeftClose,
  PanelLeftOpen,
  Pencil,
  Plus,
  Redo2,
  Settings,
  Share2,
  Terminal,
  Trash2,
  Undo2,
  Upload,
  Wifi,
  WifiOff,
} from "lucide-react";
import type {
  HistoryEntry,
  RenderJob,
  TimelineOperation,
  TimelineProject,
  WorkflowId,
  WorkflowQuickAction,
  WorkflowStepStatus,
} from "@studio/schema";
import {
  createStudioWebSocket,
  studioApi,
  type HandoffTaskItem,
  type ProjectSummary,
  type ReviewCommentItem,
  type ServerInfo,
} from "./api";
import { AssetBoxPanel } from "./components/AssetBoxPanel";
import { HyperframesPlayer } from "./components/HyperframesPlayer";
import { ConnectAgentModal, ExportAndQaModal, NewProjectModal } from "./components/Modals";
import { SettingsModal } from "./components/SettingsModal";
import { WorkflowLobbyModal } from "./components/WorkflowLobbyModal";
import { WorkflowGuideBar } from "./components/WorkflowGuideBar";
import { SkillLibraryModal } from "./components/SkillLibraryModal";
import { TemplateLibraryModal } from "./components/TemplateLibraryModal";
import { AiDirectorDrawer } from "./components/AiDirectorDrawer";
import { ShareReviewModal } from "./components/ShareReviewModal";
import { PublicShareView } from "./components/PublicShareView";

function getShareRouteToken(): string | null {
  const m = window.location.pathname.match(/^\/share\/([a-zA-Z0-9_-]+)\/?$/);
  return m ? m[1] : null;
}

export const App: React.FC = () => {
  const shareToken = getShareRouteToken();
  if (shareToken) {
    return <PublicShareView token={shareToken} />;
  }

  return <DirectorConsoleApp />;
};

const DirectorConsoleApp: React.FC = () => {
  const [serverInfo, setServerInfo] = useState<ServerInfo | null>(null);
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [project, setProject] = useState<TimelineProject | null>(null);
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [renderJobs, setRenderJobs] = useState<RenderJob[]>([]);
  const [comments, setComments] = useState<ReviewCommentItem[]>([]);
  const [handoffTasks, setHandoffTasks] = useState<HandoffTaskItem[]>([]);
  const [currentFrame, setCurrentFrame] = useState(0);
  const [wsConnected, setWsConnected] = useState(false);
  const [showAssetBox, setShowAssetBox] = useState(true);
  const [toast, setToast] = useState<{ text: string; tone: "info" | "agent" | "error" } | null>(
    null,
  );
  const [authNeeded, setAuthNeeded] = useState(false);

  const [showConnectModal, setShowConnectModal] = useState(false);
  const [showExportModal, setShowExportModal] = useState(false);
  const [showNewModal, setShowNewModal] = useState(false);
  const [showSettingsModal, setShowSettingsModal] = useState(false);
  const [showWorkflowLobby, setShowWorkflowLobby] = useState(false);
  const [showSkillLibrary, setShowSkillLibrary] = useState(false);
  const [showTemplateLibrary, setShowTemplateLibrary] = useState(false);
  const [showShareModal, setShowShareModal] = useState(false);
  const [showProjectMenu, setShowProjectMenu] = useState(false);
  const [showAiDirector, setShowAiDirector] = useState(true);
  const [directorPrompt, setDirectorPrompt] = useState<{ text: string; nonce: number } | null>(
    null,
  );
  const [directorTabReq, setDirectorTabReq] = useState<{
    tab: "chat" | "handoff";
    nonce: number;
  } | null>(null);
  const [leftNav, setLeftNav] = useState<{
    tab?: "assets" | "tools" | "log";
    tool?: "tts" | "capture" | "stock" | "ai";
    aiKind?: "image" | "video";
    nonce: number;
  }>({ nonce: 0 });

  const importJsonRef = useRef<HTMLInputElement>(null);
  const projectMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!showProjectMenu) return;
    const onDocDown = (e: MouseEvent) => {
      if (projectMenuRef.current && !projectMenuRef.current.contains(e.target as Node)) {
        setShowProjectMenu(false);
      }
    };
    document.addEventListener("mousedown", onDocDown);
    return () => document.removeEventListener("mousedown", onDocDown);
  }, [showProjectMenu]);

  const flashToast = useCallback(
    (text: string, tone: "info" | "agent" | "error" = "info") => {
      setToast({ text, tone });
      window.setTimeout(() => {
        setToast((cur) => (cur?.text === text ? null : cur));
      }, 3400);
    },
    [],
  );

  const dispatchToDirector = useCallback((prompt: string) => {
    setShowAiDirector(true);
    setDirectorTabReq({ tab: "chat", nonce: Date.now() });
    setDirectorPrompt({ text: prompt, nonce: Date.now() });
  }, []);

  const handleDispatchHandoff = useCallback(
    async (input: {
      title: string;
      details: string;
      priority?: "low" | "normal" | "high";
      timeSec?: number;
      xPct?: number;
      yPct?: number;
      createdBy?: "copilot" | "human" | "client-review";
    }) => {
      if (!project) return;
      try {
        const res = await studioApi.createHandoffTask(project.id, {
          title: input.title,
          instruction: input.details,
          priority: input.priority ?? "high",
          timeSec: input.timeSec ?? null,
          xPercent: input.xPct ?? null,
          yPercent: input.yPct ?? null,
          createdBy: input.createdBy ?? "human",
        });
        setHandoffTasks(res.tasks);
        setShowAiDirector(true);
        setDirectorTabReq({ tab: "handoff", nonce: Date.now() });
        flashToast(`已直派外部 Agent 任务：「${input.title}」`, "agent");
      } catch (err) {
        flashToast(err instanceof Error ? err.message : "派单失败", "error");
      }
    },
    [project, flashToast],
  );

  const loadProject = useCallback(
    async (projectId: string) => {
      try {
        const data = await studioApi.getProject(projectId);
        setProject(data.project);
        setHistory(data.history);
        setRenderJobs(data.renderJobs);
        setComments(data.comments ?? []);
        setHandoffTasks(data.handoffTasks ?? []);
        setCurrentFrame(0);
        setAuthNeeded(false);
        const url = new URL(window.location.href);
        url.searchParams.set("project", projectId);
        window.history.replaceState({}, "", url.toString());
      } catch (err) {
        const e = err as Error & { status?: number };
        if (e.status === 401) {
          setAuthNeeded(true);
          setShowConnectModal(true);
        } else {
          flashToast(e.message, "error");
        }
      }
    },
    [flashToast],
  );

  const bootstrap = useCallback(async () => {
    try {
      const info = await studioApi.getServerInfo();
      setServerInfo(info);
      const list = await studioApi.listProjects();
      setProjects(list.projects);
      setAuthNeeded(false);

      const urlProject = new URLSearchParams(window.location.search).get("project");
      const targetId =
        (urlProject && list.projects.some((p) => p.id === urlProject) ? urlProject : null) ??
        list.projects[0]?.id;
      if (targetId) {
        await loadProject(targetId);
      }
    } catch (err) {
      const e = err as Error & { status?: number };
      if (e.status === 401) {
        setAuthNeeded(true);
        setShowConnectModal(true);
      } else {
        flashToast(e.message, "error");
      }
    }
  }, [flashToast, loadProject]);

  useEffect(() => {
    void bootstrap();
  }, [bootstrap]);

  // WebSocket live synchronization (project updates, renders, AND live client review comments!)
  useEffect(() => {
    if (!project?.id) return;
    return createStudioWebSocket(project.id, {
      onProject: (nextProject, entry) => {
        setProject(nextProject);
        if (entry) {
          setHistory((prev) => [entry, ...prev.filter((h) => h.id !== entry.id)].slice(0, 50));
          if (entry.actor === "agent") {
            flashToast(`AI 导演 · ${entry.summary}`, "agent");
          }
        }
      },
      onRenderJob: (job) => {
        setRenderJobs((prev) => {
          const exists = prev.some((j) => j.id === job.id);
          return exists ? prev.map((j) => (j.id === job.id ? job : j)) : [job, ...prev];
        });
        if (job.status === "completed") {
          flashToast(`渲染任务已完成（${job.kind.toUpperCase()}）`, "info");
        }
      },
      onComment: (comment) => {
        setComments((prev) => [comment, ...prev.filter((c) => c.id !== comment.id)]);
        flashToast(`收到「${comment.authorName}」的新审片意见（${comment.timeSec}s）`, "agent");
      },
      onHandoff: (tasks) => {
        setHandoffTasks(tasks);
      },
      onStatusChange: setWsConnected,
    });
  }, [project?.id, flashToast]);

  const handleApplyOp = useCallback(
    async (op: TimelineOperation, toolName = "ui_edit") => {
      if (!project) return;
      try {
        const res = await studioApi.applyOperation(project.id, op, toolName);
        setProject(res.project);
        setHistory((prev) =>
          [res.entry, ...prev.filter((h) => h.id !== res.entry.id)].slice(0, 50),
        );
      } catch (err) {
        flashToast(err instanceof Error ? err.message : String(err), "error");
      }
    },
    [project, flashToast],
  );

  const handleUndo = useCallback(async () => {
    if (!project) return;
    const res = await studioApi.undo(project.id);
    setProject(res.project);
    setHistory(res.history);
  }, [project]);

  const handleRedo = useCallback(async () => {
    if (!project) return;
    const res = await studioApi.redo(project.id);
    setProject(res.project);
    setHistory(res.history);
  }, [project]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName)) return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) void handleRedo();
        else void handleUndo();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [handleRedo, handleUndo]);

  const handleCreateProject = async (opts: {
    name: string;
    template?: "blank" | "demo";
    workflowId?: WorkflowId;
    brief?: string;
    width: number;
    height: number;
  }) => {
    const res = await studioApi.createProject(opts);
    const list = await studioApi.listProjects();
    setProjects(list.projects);
    await loadProject(res.project.id);
  };

  const handleRenameProject = async () => {
    if (!project) return;
    setShowProjectMenu(false);
    const nextName = window.prompt("输入新的工程名称：", project.name)?.trim();
    if (!nextName || nextName === project.name) return;
    await handleApplyOp({ type: "project.updateMeta", name: nextName }, "ui_rename_project");
    const list = await studioApi.listProjects();
    setProjects(list.projects);
    flashToast(`已重命名为「${nextName}」`, "info");
  };

  const handleCloneProject = async () => {
    if (!project) return;
    setShowProjectMenu(false);
    const res = await studioApi.cloneProject(project.id);
    const list = await studioApi.listProjects();
    setProjects(list.projects);
    await loadProject(res.project.id);
    flashToast(`已克隆工程「${res.project.name}」`, "info");
  };

  const handleDeleteProject = async () => {
    if (!project) return;
    setShowProjectMenu(false);
    if (!window.confirm(`确定要永久删除工程「${project.name}」吗？`)) return;
    await studioApi.deleteProject(project.id);
    await bootstrap();
    flashToast("已删除工程", "info");
  };

  const handleExportJson = () => {
    if (!project) return;
    setShowProjectMenu(false);
    const blob = new Blob([JSON.stringify(project, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${project.id}-v${project.version}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportJsonFile = async (file: File) => {
    try {
      const parsed = JSON.parse(await file.text());
      const res = await studioApi.importProject(parsed);
      const list = await studioApi.listProjects();
      setProjects(list.projects);
      await loadProject(res.project.id);
      flashToast(`已导入工程「${res.project.name}」`, "info");
    } catch (err) {
      flashToast(err instanceof Error ? err.message : "JSON 导入失败", "error");
    }
  };

  const handleWorkflowQuickAction = (action: WorkflowQuickAction) => {
    if (action === "open-export") {
      setShowExportModal(true);
      return;
    }
    if (action === "open-settings") {
      setShowSettingsModal(true);
      return;
    }
    if (action === "open-cards") {
      setShowAiDirector(true);
      return;
    }
    if (action === "open-capture") {
      setShowAssetBox(true);
      setLeftNav((n) => ({ tab: "tools", tool: "capture", nonce: n.nonce + 1 }));
      return;
    }
    if (action === "open-tts") {
      setShowAssetBox(true);
      setLeftNav((n) => ({ tab: "tools", tool: "tts", nonce: n.nonce + 1 }));
      return;
    }
    if (action === "open-stock") {
      setShowAssetBox(true);
      setLeftNav((n) => ({ tab: "tools", tool: "stock", nonce: n.nonce + 1 }));
      return;
    }
    if (action === "open-ai-image") {
      setShowAssetBox(true);
      setLeftNav((n) => ({ tab: "tools", tool: "ai", aiKind: "image", nonce: n.nonce + 1 }));
      return;
    }
    if (action === "open-ai-video") {
      setShowAssetBox(true);
      setLeftNav((n) => ({ tab: "tools", tool: "ai", aiKind: "video", nonce: n.nonce + 1 }));
    }
  };

  const handleStartRender = async (
    kind: "mp4" | "still" | "contact-sheet",
    opts?: { codec?: "h264" | "h265" | "vp9-alpha"; crf?: number },
  ) => {
    if (!project) return;
    try {
      const res = await studioApi.startRender(project.id, {
        kind,
        ...(kind === "still" ? { frame: currentFrame } : {}),
        ...(kind === "contact-sheet" ? { count: 8 } : {}),
        ...(kind === "mp4" && opts?.codec ? { codec: opts.codec } : {}),
        ...(kind === "mp4" && opts?.crf !== undefined ? { crf: opts.crf } : {}),
      });
      setRenderJobs((prev) => [res.job, ...prev]);
      flashToast(`已加入渲染队列（${res.job.id}）`, "info");
    } catch (err) {
      flashToast(err instanceof Error ? err.message : String(err), "error");
    }
  };

  const handleExportJianying = async (mode: "zip" | "local-worker") => {
    if (!project) return;
    try {
      const res = await studioApi.exportJianying(project.id, { mode });
      if (res.mode === "zip" && res.downloadUrl) {
        const a = document.createElement("a");
        a.href = res.downloadUrl;
        a.download = res.zipFilename || `${project.id}_jianying.zip`;
        a.click();
        flashToast(`剪映草稿包已生成并开始下载（${res.draftName}）`, "info");
      } else if (res.job) {
        setRenderJobs((prev) => [res.job!, ...prev]);
        flashToast(`已发送本机剪映草稿直写任务（${res.job.id}）`, "info");
      }
    } catch (err) {
      flashToast(err instanceof Error ? err.message : String(err), "error");
    }
  };

  const pendingHandoffCount = handoffTasks.filter((t) => t.status !== "done").length;
  const workerOnline = Boolean(serverInfo?.worker?.online);
  const isRemoteOnly = serverInfo?.renderMode === "remote-only";

  return (
    <div
      className="h-screen w-screen flex flex-col overflow-hidden bg-[#EAF6FF] text-[#2B3B5E]"
    >
      <input
        ref={importJsonRef}
        type="file"
        accept="application/json"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void handleImportJsonFile(f);
          e.target.value = "";
        }}
      />

      {/* ── Top Clean Blue Archive Director Console Bar ─────────────────── */}
      <header className="h-13 shrink-0 px-3.5 border-b border-[#9FD8FF]/70 bg-white flex items-center justify-between gap-2 ba-shadow-sm z-20">
        <div className="flex items-center gap-2 min-w-0">
          <button
            onClick={() => setShowAssetBox((v) => !v)}
            title={showAssetBox ? "收起左侧素材箱（大屏审片）" : "展开左侧素材箱"}
            className="p-1.5 rounded-lg border border-[#9FD8FF]/70 bg-[#F4FAFF] hover:bg-[#EAF6FF] text-[#4FB3FF] hover:text-[#128AFA] transition cursor-pointer shrink-0"
          >
            {showAssetBox ? (
              <PanelLeftClose className="w-3.5 h-3.5" />
            ) : (
              <PanelLeftOpen className="w-3.5 h-3.5" />
            )}
          </button>

          <div className="w-7 h-7 rounded-lg bg-gradient-to-br from-[#128AFA] to-[#4FB3FF] flex items-center justify-center text-white font-black text-xs shadow-sm shrink-0">
            HF
          </div>
          <span className="font-bold text-xs tracking-tight text-[#2B3B5E] hidden sm:inline shrink-0">
            Agent 视频导演台
          </span>

          <span className="text-[#9FD8FF] font-light">/</span>

          <select
            value={project?.id ?? ""}
            onChange={(e) => void loadProject(e.target.value)}
            className="max-w-44 rounded-lg px-2.5 py-1 border border-[#9FD8FF]/80 bg-[#F4FAFF] text-[#2B3B5E] text-xs font-semibold truncate cursor-pointer"
          >
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>

          <button
            onClick={() => setShowNewModal(true)}
            title="新建视频工程"
            className="p-1.5 rounded-lg border border-[#9FD8FF]/70 bg-white hover:bg-[#EAF6FF] text-[#4FB3FF] hover:text-[#128AFA] transition cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
          </button>

          {/* Compact Project Actions Menu */}
          {project && (
            <div ref={projectMenuRef} className="relative">
              <button
                onClick={() => setShowProjectMenu((v) => !v)}
                title="工程管理（重命名 / 克隆 / 导入导出 / 删除）"
                className="p-1.5 rounded-lg border border-[#9FD8FF]/70 bg-white hover:bg-[#EAF6FF] text-[#2B3B5E] transition cursor-pointer"
              >
                <MoreHorizontal className="w-3.5 h-3.5" />
              </button>
              {showProjectMenu && (
                <div className="absolute left-0 top-9 z-50 w-44 rounded-xl border border-[#9FD8FF] bg-white ba-shadow-md p-1.5 space-y-0.5 text-xs text-[#2B3B5E]">
                  <button
                    onClick={() => void handleRenameProject()}
                    className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-[#EAF6FF] text-left cursor-pointer"
                  >
                    <Pencil className="w-3.5 h-3.5 text-[#4FB3FF]" />
                    重命名工程
                  </button>
                  <button
                    onClick={() => void handleCloneProject()}
                    className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-[#EAF6FF] text-left cursor-pointer"
                  >
                    <Copy className="w-3.5 h-3.5 text-[#4FB3FF]" />
                    克隆一份副本
                  </button>
                  <button
                    onClick={handleExportJson}
                    className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-[#EAF6FF] text-left cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5 text-[#4FB3FF]" />
                    导出工程 JSON
                  </button>
                  <button
                    onClick={() => {
                      setShowProjectMenu(false);
                      importJsonRef.current?.click();
                    }}
                    className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-[#EAF6FF] text-left cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5 text-[#4FB3FF]" />
                    导入工程 JSON
                  </button>
                  <div className="my-1 border-t border-[#9FD8FF]/50" />
                  <button
                    onClick={() => void handleDeleteProject()}
                    className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-[#FFF1F5] text-[#D6557A] text-left cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    删除当前工程
                  </button>
                </div>
              )}
            </div>
          )}

          {project && (
            <span className="hidden 2xl:inline-flex items-center px-2 py-0.5 rounded-md bg-[#EAF6FF] border border-[#9FD8FF]/60 font-mono text-[10px] text-[#62789B] tabular-nums">
              {project.meta.width}×{project.meta.height} · v{project.version}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          {/* Live WS Sync + Local 4K Worker Status Pill */}
          <div
            title={wsConnected ? "WebSocket 实时同步正常" : "WebSocket 重连中"}
            className={`hidden xl:inline-flex items-center gap-1 px-2 py-1 rounded-full text-[10px] font-semibold border ${
              wsConnected
                ? "bg-[#EAF6FF] text-[#128AFA] border-[#9FD8FF]"
                : "bg-[#FFF9E3] text-[#9C6C00] border-[#FFC93F]"
            }`}
          >
            {wsConnected ? <Wifi className="w-3 h-3 text-[#4FB3FF]" /> : <WifiOff className="w-3 h-3" />}
            {wsConnected ? "同步" : "重连"}
          </div>

          {isRemoteOnly && (
            <button
              onClick={() => setShowExportModal(true)}
              title={
                workerOnline
                  ? `本机 4K 渲染 Worker 已在线（${serverInfo?.worker?.workerName}）`
                  : "本机 4K Worker 离线，点击查看导出与启动命令"
              }
              className={`hidden xl:inline-flex items-center gap-1 px-2 py-1 rounded-full text-[10px] font-semibold border transition cursor-pointer ${
                workerOnline
                  ? "bg-[#EAF6FF] text-[#128AFA] border-[#9FD8FF] hover:bg-[#DFF1FF]"
                  : "bg-[#FFF9E3] text-[#9C6C00] border-[#FFC93F] hover:bg-[#FFF2C2]"
              }`}
            >
              <MonitorCheck className="w-3 h-3" />
              {workerOnline ? "4K 就绪" : "4K 待机"}
            </button>
          )}

          {/* Undo / Redo */}
          <div className="flex items-center rounded-lg border border-[#9FD8FF]/70 bg-white overflow-hidden">
            <button
              onClick={() => void handleUndo()}
              title="撤销 (Ctrl+Z)"
              className="p-1.5 hover:bg-[#EAF6FF] text-[#2B3B5E] transition cursor-pointer"
            >
              <Undo2 className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={() => void handleRedo()}
              title="重做 (Ctrl+Shift+Z)"
              className="p-1.5 border-l border-[#9FD8FF]/60 hover:bg-[#EAF6FF] text-[#2B3B5E] transition cursor-pointer"
            >
              <Redo2 className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Unified Clean Secondary Studio Tools (White + Sky Blue Border + Bright Blue Icons) */}
          <button
            onClick={() => setShowWorkflowLobby(true)}
            title="6 大视频工作流大厅"
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#9FD8FF]/80 bg-white hover:bg-[#EAF6FF] text-[#2B3B5E] text-xs font-semibold transition cursor-pointer"
          >
            <Clapperboard className="w-3.5 h-3.5 text-[#4FB3FF]" />
            <span className="hidden sm:inline">工作流</span>
          </button>

          {project && (
            <button
              onClick={() => setShowTemplateLibrary(true)}
              title="视频模板库（中文精选 + 官方 450+ GitHub 开源库 + 我的模板）"
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#9FD8FF]/80 bg-white hover:bg-[#EAF6FF] text-[#2B3B5E] text-xs font-semibold transition cursor-pointer"
            >
              <LayoutGrid className="w-3.5 h-3.5 text-[#4FB3FF]" />
              <span className="hidden sm:inline">模板库</span>
            </button>
          )}

          <button
            onClick={() => setShowSkillLibrary(true)}
            title="SQLite Skill 数据库知识库"
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#9FD8FF]/80 bg-white hover:bg-[#EAF6FF] text-[#2B3B5E] text-xs font-semibold transition cursor-pointer"
          >
            <BookOpen className="w-3.5 h-3.5 text-[#4FB3FF]" />
            <span className="hidden lg:inline">Skill 库</span>
          </button>

          <button
            onClick={() => setShowSettingsModal(true)}
            title="设置中心（API 密钥与大模型）"
            className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg border border-[#9FD8FF]/80 bg-white hover:bg-[#EAF6FF] text-[#2B3B5E] text-xs font-medium transition cursor-pointer"
          >
            <Settings className="w-3.5 h-3.5 text-[#4FB3FF]" />
            <span className="hidden md:inline">设置</span>
          </button>

          <button
            onClick={() => setShowConnectModal(true)}
            title="接入外部 Agent MCP"
            className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg border border-[#9FD8FF]/80 bg-white hover:bg-[#EAF6FF] text-[#2B3B5E] text-xs font-medium transition cursor-pointer"
          >
            <Terminal className="w-3.5 h-3.5 text-[#4FB3FF]" />
            <span className="hidden lg:inline">MCP</span>
          </button>

          {project && (
            <button
              onClick={() => setShowShareModal(true)}
              title="生成免登录客户审片分享链接"
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#9FD8FF]/80 bg-white hover:bg-[#EAF6FF] text-[#2B3B5E] text-xs font-semibold transition cursor-pointer"
            >
              <Share2 className="w-3.5 h-3.5 text-[#4FB3FF]" />
              <span className="hidden md:inline">分享审片</span>
            </button>
          )}

          {/* MomoTalk Peach-Pink Accent: AI Copilot & Handoff Board */}
          <button
            onClick={() => setShowAiDirector((v) => !v)}
            title="展开 / 收起右侧 MomoTalk 风格 AI 现场副导与外部 Agent 交接任务板"
            className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-xs font-semibold transition cursor-pointer relative ${
              showAiDirector
                ? "border-[#FF8FAB] bg-[#FFF1F5] text-[#2B3B5E] shadow-xs"
                : "border-[#9FD8FF]/80 bg-white hover:bg-[#FFF1F5] hover:border-[#FF8FAB]/70 text-[#2B3B5E]"
            }`}
          >
            <Bot className="w-3.5 h-3.5 text-[#FF8FAB]" />
            <span className="hidden sm:inline">AI 副导</span>
            {pendingHandoffCount > 0 && (
              <span className="px-1.5 py-0.2 rounded-full bg-[#FF8FAB] text-white text-[9px] font-extrabold leading-tight">
                {pendingHandoffCount}
              </span>
            )}
          </button>

          {/* THE Single Saturated Primary Blue CTA (#128AFA) */}
          <button
            onClick={() => setShowExportModal(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#128AFA] hover:bg-[#0B78E5] text-white text-xs font-bold shadow-sm transition cursor-pointer"
          >
            <Film className="w-3.5 h-3.5" />
            导出 MP4
          </button>
        </div>
      </header>

      {/* ── Main 3-Column Director Review Console Body ─────────────────── */}
      {!project ? (
        <div className="flex-1 flex flex-col items-center justify-center gap-3 text-sm text-[#62789B] ba-stage-bg">
          {authNeeded ? (
            <div className="bg-white border border-[#9FD8FF] rounded-2xl p-6 text-center space-y-3 ba-shadow-md">
              <div className="text-[#2B3B5E] font-semibold">当前服务器已开启访问鉴权，请先输入 API 令牌。</div>
              <button
                onClick={() => setShowConnectModal(true)}
                className="px-4 py-2 rounded-lg bg-[#128AFA] hover:bg-[#0B78E5] text-white text-xs font-bold cursor-pointer shadow-sm"
              >
                输入 API 令牌
              </button>
            </div>
          ) : (
            <div className="bg-white/85 border border-[#9FD8FF]/70 px-5 py-3 rounded-xl text-[#2B3B5E] font-medium ba-shadow-sm">
              正在加载 HyperFrames 导演审片台...
            </div>
          )}
        </div>
      ) : (
        <div className="flex-1 flex flex-col overflow-hidden relative">
          <WorkflowGuideBar
            project={project}
            onOpenLobby={() => setShowWorkflowLobby(true)}
            onToggleStepStatus={(stepId: string, nextStatus: WorkflowStepStatus) =>
              void handleApplyOp(
                { type: "workflow.update", stepStatus: { [stepId]: nextStatus } },
                "workflow_update_step",
              )
            }
            onQuickAction={handleWorkflowQuickAction}
          />

          <div className="flex-1 flex overflow-hidden">
            {/* Pane 1: Collapsible Left Asset Box */}
            {showAssetBox && (
              <AssetBoxPanel
                project={project}
                history={history}
                comments={comments}
                currentFrame={currentFrame}
                onJumpToFrame={setCurrentFrame}
                onApplyOp={handleApplyOp}
                onProjectUpdated={setProject}
                onHistoryRestored={(nextProject, nextHistory) => {
                  setProject(nextProject);
                  setHistory(nextHistory);
                }}
                onCommentsUpdated={setComments}
                onOpenSettings={() => setShowSettingsModal(true)}
                onSendToDirector={dispatchToDirector}
                onDispatchHandoff={handleDispatchHandoff}
                onToast={flashToast}
                requestedTab={leftNav.tab}
                requestedTool={leftNav.tool}
                requestedAiKind={leftNav.aiKind}
                navNonce={leftNav.nonce}
              />
            )}

            {/* Pane 2: Center Large HyperFrames Review Player */}
            <HyperframesPlayer
              project={project}
              comments={comments}
              currentFrame={currentFrame}
              onFrameChange={setCurrentFrame}
              onApplyOp={handleApplyOp}
              onProjectUpdated={setProject}
              onAskDirector={dispatchToDirector}
              onDispatchHandoff={handleDispatchHandoff}
              onToast={flashToast}
            />

            {/* Pane 3: Right MomoTalk-Style AI Copilot & Shared External Agent Handoff Board */}
            {showAiDirector && (
              <AiDirectorDrawer
                project={project}
                serverInfo={serverInfo}
                handoffTasks={handoffTasks}
                onHandoffUpdated={setHandoffTasks}
                onJumpToSec={(sec) => setCurrentFrame(Math.round(sec * (project.meta.fps || 30)))}
                onOpenTemplates={() => setShowTemplateLibrary(true)}
                onOpenSettings={() => setShowSettingsModal(true)}
                onOpenConnectMcp={() => setShowConnectModal(true)}
                onToast={flashToast}
                onClose={() => setShowAiDirector(false)}
                externalPrompt={directorPrompt}
                requestedTab={directorTabReq}
              />
            )}
          </div>

          {toast && (
            <div
              className={`absolute top-14 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-xl border text-xs font-semibold ba-shadow-md flex items-center gap-2 ${
                toast.tone === "agent"
                  ? "bg-white border-[#FF8FAB] text-[#2B3B5E]"
                  : toast.tone === "error"
                    ? "bg-[#FFF1F5] border-[#FF8FAB] text-[#B8325A]"
                    : "bg-white border-[#9FD8FF] text-[#2B3B5E]"
              }`}
            >
              {toast.tone === "agent" && <Bot className="w-3.5 h-3.5 text-[#FF8FAB]" />}
              {toast.text}
            </div>
          )}
        </div>
      )}

      {/* ── Modals ─────────────────────────────────────────────────────── */}
      {showConnectModal && (
        <ConnectAgentModal
          info={serverInfo}
          onClose={() => setShowConnectModal(false)}
          onTokenSaved={() => {
            setShowConnectModal(false);
            void bootstrap();
          }}
        />
      )}

      {showShareModal && project && (
        <ShareReviewModal
          projectId={project.id}
          projectName={project.name}
          publicBaseUrl={serverInfo?.publicBaseUrl || window.location.origin}
          onClose={() => setShowShareModal(false)}
          onToast={flashToast}
        />
      )}

      {showExportModal && project && (
        <ExportAndQaModal
          jobs={renderJobs}
          currentFrame={currentFrame}
          serverInfo={serverInfo}
          resolutionLabel={`${project.meta.width}×${project.meta.height}`}
          currentWidth={project.meta.width}
          currentHeight={project.meta.height}
          onChangeResolution={async (width, height) => {
            await handleApplyOp(
              { type: "project.updateMeta", meta: { width, height } },
              "ui_export_resolution",
            );
          }}
          onStartRender={handleStartRender}
          onExportJianying={handleExportJianying}
          onClose={() => setShowExportModal(false)}
        />
      )}

      {showNewModal && (
        <NewProjectModal
          onCreate={handleCreateProject}
          onClose={() => setShowNewModal(false)}
        />
      )}

      {showSettingsModal && (
        <SettingsModal onClose={() => setShowSettingsModal(false)} />
      )}

      {showWorkflowLobby && (
        <WorkflowLobbyModal
          currentWorkflowId={project?.workflow?.workflowId ?? "product-promo"}
          serverInfo={serverInfo}
          onCreateFromWorkflow={async (opts) => {
            await handleCreateProject(opts);
            setShowWorkflowLobby(false);
            flashToast(`已创建专属工作流工程「${opts.name}」`, "info");
          }}
          onSwitchCurrentWorkflow={(workflowId, brief) => {
            void handleApplyOp(
              { type: "workflow.update", workflowId, ...(brief !== undefined ? { brief } : {}) },
              "workflow_switch",
            );
            setShowWorkflowLobby(false);
          }}
          onOpenSkillLibrary={() => {
            setShowWorkflowLobby(false);
            setShowSkillLibrary(true);
          }}
          onClose={() => setShowWorkflowLobby(false)}
        />
      )}

      {showSkillLibrary && (
        <SkillLibraryModal
          initialWorkflowId={project?.workflow?.workflowId ?? "product-promo"}
          serverInfo={serverInfo}
          onClose={() => setShowSkillLibrary(false)}
        />
      )}

      {showTemplateLibrary && project && (
        <TemplateLibraryModal
          project={project}
          onProjectUpdated={setProject}
          onHandoffUpdated={(tasks) => {
            setHandoffTasks(tasks);
            setShowAiDirector(true);
          }}
          onToast={flashToast}
          onClose={() => setShowTemplateLibrary(false)}
        />
      )}
    </div>
  );
};
