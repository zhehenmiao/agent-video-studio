import React, { useCallback, useEffect, useState } from "react";
import {
  BookOpen,
  Bot,
  Clapperboard,
  Film,
  Moon,
  Plus,
  Redo2,
  Settings,
  Sun,
  Terminal,
  Undo2,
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
  type ProjectSummary,
  type ServerInfo,
} from "./api";
import { AssetBoxPanel } from "./components/AssetBoxPanel";
import { HyperframesPlayer } from "./components/HyperframesPlayer";
import { ConnectAgentModal, ExportAndQaModal, NewProjectModal } from "./components/Modals";
import { SettingsModal } from "./components/SettingsModal";
import { WorkflowLobbyModal } from "./components/WorkflowLobbyModal";
import { WorkflowGuideBar } from "./components/WorkflowGuideBar";
import { SkillLibraryModal } from "./components/SkillLibraryModal";
import { AiDirectorDrawer } from "./components/AiDirectorDrawer";

export const App: React.FC = () => {
  const [serverInfo, setServerInfo] = useState<ServerInfo | null>(null);
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [project, setProject] = useState<TimelineProject | null>(null);
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [renderJobs, setRenderJobs] = useState<RenderJob[]>([]);
  const [currentFrame, setCurrentFrame] = useState(0);
  const [wsConnected, setWsConnected] = useState(false);
  const [lightUi, setLightUi] = useState(false);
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
  // Director Review Console: AI Director right pane is OPEN by default!
  const [showAiDirector, setShowAiDirector] = useState(true);
  const [directorPrompt, setDirectorPrompt] = useState<{ text: string; nonce: number } | null>(
    null,
  );
  const [leftNav, setLeftNav] = useState<{
    tab?: "assets" | "tools" | "log";
    tool?: "tts" | "capture" | "stock" | "ai";
    aiKind?: "image" | "video";
    nonce: number;
  }>({ nonce: 0 });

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
    setDirectorPrompt({ text: prompt, nonce: Date.now() });
  }, []);

  const loadProject = useCallback(
    async (projectId: string) => {
      try {
        const data = await studioApi.getProject(projectId);
        setProject(data.project);
        setHistory(data.history);
        setRenderJobs(data.renderJobs);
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

  // WebSocket live synchronization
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

  // Global Undo/Redo shortcut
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
      setLeftNav((n) => ({ tab: "tools", tool: "capture", nonce: n.nonce + 1 }));
      return;
    }
    if (action === "open-tts") {
      setLeftNav((n) => ({ tab: "tools", tool: "tts", nonce: n.nonce + 1 }));
      return;
    }
    if (action === "open-stock") {
      setLeftNav((n) => ({ tab: "tools", tool: "stock", nonce: n.nonce + 1 }));
      return;
    }
    if (action === "open-ai-image") {
      setLeftNav((n) => ({ tab: "tools", tool: "ai", aiKind: "image", nonce: n.nonce + 1 }));
      return;
    }
    if (action === "open-ai-video") {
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

  return (
    <div
      className={`h-screen w-screen flex flex-col overflow-hidden ${lightUi ? "studio-light" : ""}`}
      style={{ backgroundColor: "var(--studio-bg)", color: "var(--studio-text)" }}
    >
      {/* ── Top Compact Director Console Bar (Pane 4) ──────────────────── */}
      <header
        className="h-12 shrink-0 px-3 border-b flex items-center justify-between gap-2.5"
        style={{
          backgroundColor: "var(--studio-panel)",
          borderColor: "var(--studio-border)",
        }}
      >
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-7 h-7 rounded-lg bg-gradient-to-br from-indigo-500 to-cyan-400 flex items-center justify-center text-white font-black text-xs shadow">
            HF
          </div>
          <span className="font-bold text-xs tracking-tight hidden sm:inline">
            Agent 视频导演台
          </span>
          <span className="hidden lg:inline-flex px-1.5 py-0.5 rounded bg-indigo-500/15 text-indigo-300 font-mono text-[10px] border border-indigo-500/30">
            v2.0
          </span>

          <span className="opacity-25">/</span>

          <select
            value={project?.id ?? ""}
            onChange={(e) => void loadProject(e.target.value)}
            className="max-w-48 rounded-md px-2 py-1 border text-xs font-medium truncate"
            style={{
              backgroundColor: "var(--studio-panel-2)",
              borderColor: "var(--studio-border)",
            }}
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
            className="p-1.5 rounded-md border hover:border-indigo-500/60 transition cursor-pointer"
            style={{ borderColor: "var(--studio-border)" }}
          >
            <Plus className="w-3.5 h-3.5" />
          </button>

          {project && (
            <span className="hidden xl:inline-flex items-center px-2 py-0.5 rounded bg-white/5 font-mono text-[10px] opacity-60 tabular-nums">
              {project.meta.width}×{project.meta.height} · {project.meta.fps}fps · v{project.version}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          <div
            className={`hidden md:inline-flex items-center gap-1 px-2 py-1 rounded-full text-[10px] font-medium ${
              wsConnected
                ? "bg-emerald-500/12 text-emerald-400 border border-emerald-500/30"
                : "bg-amber-500/12 text-amber-300 border border-amber-500/30"
            }`}
          >
            {wsConnected ? <Wifi className="w-3 h-3" /> : <WifiOff className="w-3 h-3" />}
            {wsConnected ? "实时同步" : "重连中"}
          </div>

          <div
            className="flex items-center rounded-md border overflow-hidden"
            style={{ borderColor: "var(--studio-border)" }}
          >
            <button
              onClick={() => void handleUndo()}
              title="撤销 (Ctrl+Z)"
              className="p-1.5 hover:bg-white/8 transition cursor-pointer"
            >
              <Undo2 className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={() => void handleRedo()}
              title="重做 (Ctrl+Shift+Z)"
              className="p-1.5 border-l hover:bg-white/8 transition cursor-pointer"
              style={{ borderColor: "var(--studio-border)" }}
            >
              <Redo2 className="w-3.5 h-3.5" />
            </button>
          </div>

          <button
            onClick={() => setShowWorkflowLobby(true)}
            title="4 大视频工作流大厅"
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-amber-500/40 bg-amber-500/12 text-amber-200 hover:bg-amber-500/22 text-xs font-semibold transition cursor-pointer"
          >
            <Clapperboard className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">工作流</span>
          </button>

          <button
            onClick={() => setShowSkillLibrary(true)}
            title="SQLite Skill 数据库知识库"
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/12 text-emerald-200 hover:bg-emerald-500/22 text-xs font-semibold transition cursor-pointer"
          >
            <BookOpen className="w-3.5 h-3.5" />
            <span className="hidden lg:inline">Skill 库</span>
          </button>

          <button
            onClick={() => setShowSettingsModal(true)}
            title="设置中心（API 密钥与大模型）"
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border hover:border-indigo-500/60 text-xs font-medium transition cursor-pointer"
            style={{ borderColor: "var(--studio-border)" }}
          >
            <Settings className="w-3.5 h-3.5" />
            <span className="hidden md:inline">设置</span>
          </button>

          <button
            onClick={() => setShowConnectModal(true)}
            title="接入外部 Agent MCP"
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-cyan-500/35 bg-cyan-500/10 text-cyan-300 hover:bg-cyan-500/20 text-xs font-medium transition cursor-pointer"
          >
            <Terminal className="w-3.5 h-3.5" />
            <span className="hidden lg:inline">连接 MCP</span>
          </button>

          <button
            onClick={() => setShowAiDirector((v) => !v)}
            title="展开 / 收起右侧 AI 导演对话"
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-semibold transition cursor-pointer ${
              showAiDirector
                ? "border-purple-400 bg-gradient-to-r from-purple-600 to-indigo-600 text-white shadow"
                : "border-purple-500/45 bg-purple-500/15 text-purple-200 hover:bg-purple-500/25"
            }`}
          >
            <Bot className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">AI 导演</span>
          </button>

          <button
            onClick={() => setShowExportModal(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-500 hover:bg-indigo-400 text-white text-xs font-semibold shadow-sm transition cursor-pointer"
          >
            <Film className="w-3.5 h-3.5" />
            导出 MP4
          </button>

          <button
            onClick={() => setLightUi((v) => !v)}
            title="切换深色 / 浅色界面"
            className="p-1.5 rounded-md border opacity-70 hover:opacity-100 cursor-pointer"
            style={{ borderColor: "var(--studio-border)" }}
          >
            {lightUi ? <Moon className="w-3.5 h-3.5" /> : <Sun className="w-3.5 h-3.5" />}
          </button>
        </div>
      </header>

      {/* ── Main 3-Column Director Review Console Body ─────────────────── */}
      {!project ? (
        <div className="flex-1 flex flex-col items-center justify-center gap-3 text-sm opacity-70">
          {authNeeded ? (
            <>
              <div>当前服务器已开启访问鉴权，请先输入 API 令牌。</div>
              <button
                onClick={() => setShowConnectModal(true)}
                className="px-4 py-2 rounded-lg bg-indigo-500 text-white text-xs font-semibold cursor-pointer"
              >
                输入 API 令牌
              </button>
            </>
          ) : (
            <div>正在加载 HyperFrames 导演审片台...</div>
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
            {/* Pane 1: Left Asset Box & Independent FFmpeg Audio + AI Media Tools */}
            <AssetBoxPanel
              project={project}
              history={history}
              currentFrame={currentFrame}
              onProjectUpdated={setProject}
              onOpenSettings={() => setShowSettingsModal(true)}
              onSendToDirector={dispatchToDirector}
              onToast={flashToast}
              requestedTab={leftNav.tab}
              requestedTool={leftNav.tool}
              requestedAiKind={leftNav.aiKind}
              navNonce={leftNav.nonce}
            />

            {/* Pane 2: Center Large HyperFrames Review Player */}
            <HyperframesPlayer
              project={project}
              currentFrame={currentFrame}
              onFrameChange={setCurrentFrame}
              onApplyOp={handleApplyOp}
              onProjectUpdated={setProject}
              onAskDirector={dispatchToDirector}
              onToast={flashToast}
            />

            {/* Pane 3: Right AI Director Chat / MCP Entry (Open by Default!) */}
            {showAiDirector && (
              <AiDirectorDrawer
                project={project}
                onOpenSettings={() => setShowSettingsModal(true)}
                onOpenConnectMcp={() => setShowConnectModal(true)}
                onClose={() => setShowAiDirector(false)}
                externalPrompt={directorPrompt}
              />
            )}
          </div>

          {toast && (
            <div
              className={`absolute top-14 left-1/2 -translate-x-1/2 z-50 px-3.5 py-2 rounded-xl border text-xs font-medium shadow-xl flex items-center gap-2 ${
                toast.tone === "agent"
                  ? "bg-cyan-950/92 border-cyan-500/50 text-cyan-200"
                  : toast.tone === "error"
                    ? "bg-rose-950/92 border-rose-500/50 text-rose-200"
                    : "bg-slate-900/92 border-white/15 text-slate-100"
              }`}
            >
              {toast.tone === "agent" && <Bot className="w-3.5 h-3.5 text-cyan-400" />}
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
    </div>
  );
};
