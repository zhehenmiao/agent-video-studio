import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Player, type PlayerRef } from "@remotion/player";
import {
  BookOpen,
  Bot,
  ChevronLeft,
  ChevronRight,
  Clapperboard,
  Film,
  Grid,
  Moon,
  Pause,
  Play,
  Plus,
  Redo2,
  Settings,
  SkipBack,
  Sun,
  Terminal,
  Undo2,
  Wifi,
  WifiOff,
} from "lucide-react";
import { MainComposition } from "@studio/remotion";
import type {
  Clip,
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
import { LeftLibraryPanel } from "./components/LeftLibraryPanel";
import { InspectorPanel } from "./components/InspectorPanel";
import { TimelinePanel } from "./components/TimelinePanel";
import { ConnectAgentModal, ExportAndQaModal, NewProjectModal } from "./components/Modals";
import { SettingsModal } from "./components/SettingsModal";
import { WorkflowLobbyModal } from "./components/WorkflowLobbyModal";
import { WorkflowGuideBar } from "./components/WorkflowGuideBar";
import { SkillLibraryModal } from "./components/SkillLibraryModal";
import { AiDirectorDrawer } from "./components/AiDirectorDrawer";

function formatTimecode(frame: number, fps: number): string {
  const totalSec = Math.floor(frame / fps);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  const rem = frame % fps;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}:${String(rem).padStart(2, "0")}`;
}

export const App: React.FC = () => {
  const [serverInfo, setServerInfo] = useState<ServerInfo | null>(null);
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [project, setProject] = useState<TimelineProject | null>(null);
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [renderJobs, setRenderJobs] = useState<RenderJob[]>([]);
  const [selectedClipId, setSelectedClipId] = useState<string | null>(null);
  const [currentFrame, setCurrentFrame] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [wsConnected, setWsConnected] = useState(false);
  const [showSafeGrid, setShowSafeGrid] = useState(false);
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
  const [showAiDirector, setShowAiDirector] = useState(false);
  const [pickingCoords, setPickingCoords] = useState(false);
  const [leftNav, setLeftNav] = useState<{
    tab?: "cards" | "assets" | "tools" | "log";
    tool?: "tts" | "capture" | "stock" | "ai";
    aiKind?: "image" | "video";
    nonce: number;
  }>({ nonce: 0 });

  const playerRef = useRef<PlayerRef>(null);

  const flashToast = useCallback(
    (text: string, tone: "info" | "agent" | "error" = "info") => {
      setToast({ text, tone });
      window.setTimeout(() => {
        setToast((cur) => (cur?.text === text ? null : cur));
      }, 3200);
    },
    [],
  );

  const loadProject = useCallback(async (projectId: string) => {
    try {
      const data = await studioApi.getProject(projectId);
      setProject(data.project);
      setHistory(data.history);
      setRenderJobs(data.renderJobs);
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
  }, [flashToast]);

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
            flashToast(`Agent · ${entry.summary}`, "agent");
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

  // Sync playhead from Remotion Player
  useEffect(() => {
    const player = playerRef.current;
    if (!player) return;
    const onFrame = () => setCurrentFrame(player.getCurrentFrame());
    const onPlay = () => setIsPlaying(true);
    const onPause = () => setIsPlaying(false);
    player.addEventListener("frameupdate", onFrame);
    player.addEventListener("play", onPlay);
    player.addEventListener("pause", onPause);
    return () => {
      player.removeEventListener("frameupdate", onFrame);
      player.removeEventListener("play", onPlay);
      player.removeEventListener("pause", onPause);
    };
  }, [project?.id]);

  const handleApplyOp = useCallback(
    async (op: TimelineOperation, toolName = "ui_edit") => {
      if (!project) return;
      try {
        const res = await studioApi.applyOperation(project.id, op, toolName);
        setProject(res.project);
        setHistory((prev) => [res.entry, ...prev.filter((h) => h.id !== res.entry.id)].slice(0, 50));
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

  const seekTo = useCallback((frame: number) => {
    setCurrentFrame(frame);
    playerRef.current?.seekTo(frame);
  }, []);

  const selectedClip: Clip | null = useMemo(() => {
    if (!project || !selectedClipId) return null;
    for (const track of project.tracks) {
      const found = track.clips.find((c) => c.id === selectedClipId);
      if (found) return found;
    }
    return null;
  }, [project, selectedClipId]);

  // Keyboard shortcuts (Space, Arrows, Ctrl+Z/Shift+Z, S split, Ctrl+D duplicate, Delete, Esc)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inInput =
        target && ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName);
      if (inInput) return;

      if (e.key === "Escape" && pickingCoords) {
        setPickingCoords(false);
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) void handleRedo();
        else void handleUndo();
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "d" && selectedClip) {
        e.preventDefault();
        void handleApplyOp({ type: "clip.duplicate", clipId: selectedClip.id }, "clip_duplicate");
      } else if (e.key.toLowerCase() === "s" && !e.metaKey && !e.ctrlKey && selectedClip) {
        if (
          currentFrame > selectedClip.fromFrame + 2 &&
          currentFrame < selectedClip.fromFrame + selectedClip.durationInFrames - 2
        ) {
          e.preventDefault();
          void handleApplyOp(
            { type: "clip.split", clipId: selectedClip.id, atFrame: currentFrame },
            "clip_split",
          );
        }
      } else if ((e.key === "Delete" || e.key === "Backspace") && selectedClip && !selectedClip.locked) {
        e.preventDefault();
        void handleApplyOp({ type: "clip.delete", clipId: selectedClip.id }, "clip_delete");
        setSelectedClipId(null);
      } else if (e.code === "Space") {
        e.preventDefault();
        if (isPlaying) playerRef.current?.pause();
        else playerRef.current?.play();
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        seekTo(Math.max(0, currentFrame - 1));
      } else if (e.key === "ArrowRight" && project) {
        e.preventDefault();
        seekTo(Math.min(project.meta.durationInFrames - 1, currentFrame + 1));
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    currentFrame,
    handleApplyOp,
    handleRedo,
    handleUndo,
    isPlaying,
    pickingCoords,
    project,
    seekTo,
    selectedClip,
  ]);

  const handleCloneProject = async () => {
    if (!project) return;
    const res = await studioApi.cloneProject(project.id);
    const list = await studioApi.listProjects();
    setProjects(list.projects);
    setSelectedClipId(null);
    await loadProject(res.project.id);
    flashToast(`已克隆工程「${res.project.name}」`, "info");
  };

  const handleDeleteProject = async () => {
    if (!project) return;
    if (!window.confirm(`确定要永久删除工程「${project.name}」吗？`)) return;
    await studioApi.deleteProject(project.id);
    setSelectedClipId(null);
    await bootstrap();
    flashToast("已删除工程", "info");
  };

  const handleExportJson = () => {
    if (!project) return;
    const blob = new Blob([JSON.stringify(project, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${project.id}-v${project.version}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportJson = async (raw: unknown) => {
    try {
      const res = await studioApi.importProject(raw);
      const list = await studioApi.listProjects();
      setProjects(list.projects);
      setSelectedClipId(null);
      await loadProject(res.project.id);
      flashToast(`已导入工程「${res.project.name}」`, "info");
    } catch (err) {
      flashToast(err instanceof Error ? err.message : "导入失败", "error");
    }
  };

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
    setSelectedClipId(null);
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
      setLeftNav((n) => ({ tab: "cards", nonce: n.nonce + 1 }));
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

  const inputProps = useMemo(
    () => ({
      project: project!,
      assetBaseUrl: window.location.origin,
    }),
    [project],
  );

  return (
    <div
      className={`h-screen w-screen flex flex-col overflow-hidden ${lightUi ? "studio-light" : ""}`}
      style={{ backgroundColor: "var(--studio-bg)", color: "var(--studio-text)" }}
    >
      {/* ── Top Studio Header ───────────────────────────────────────────── */}
      <header
        className="h-12 shrink-0 px-3 border-b flex items-center justify-between gap-3"
        style={{
          backgroundColor: "var(--studio-panel)",
          borderColor: "var(--studio-border)",
        }}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-7 h-7 rounded-lg bg-gradient-to-br from-indigo-500 to-cyan-400 flex items-center justify-center text-white font-black text-xs shadow">
            AV
          </div>
          <span className="font-bold text-xs tracking-tight hidden sm:inline">
            Agent 视频制作台
          </span>

          <span className="opacity-25">/</span>

          <select
            value={project?.id ?? ""}
            onChange={(e) => {
              setSelectedClipId(null);
              void loadProject(e.target.value);
            }}
            className="max-w-52 rounded-md px-2 py-1 border text-xs font-medium truncate"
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
            title="新建工程"
            className="p-1.5 rounded-md border hover:border-indigo-500/60 transition cursor-pointer"
            style={{ borderColor: "var(--studio-border)" }}
          >
            <Plus className="w-3.5 h-3.5" />
          </button>

          {project && (
            <span className="hidden md:inline-flex items-center px-2 py-0.5 rounded bg-white/5 font-mono text-[10px] opacity-65 tabular-nums">
              {project.meta.width}×{project.meta.height} · {project.meta.fps}fps · v{project.version}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          <div
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-medium ${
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
            onClick={() => setShowAiDirector((v) => !v)}
            title="打开 / 收起网页内置 AI 导演（自动读融合 Skill、调 API 并直接编写 Remotion TSX 动效）"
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
            onClick={() => setShowWorkflowLobby(true)}
            title="打开 4 大视频工作流大厅与高星 Skill 矩阵"
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-amber-500/40 bg-amber-500/12 text-amber-200 hover:bg-amber-500/22 text-xs font-semibold transition cursor-pointer"
          >
            <Clapperboard className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">工作流大厅</span>
          </button>

          <button
            onClick={() => setShowSkillLibrary(true)}
            title="打开 SQLite Skill 数据库知识库（编辑模块与预览融合手册）"
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/12 text-emerald-200 hover:bg-emerald-500/22 text-xs font-semibold transition cursor-pointer"
          >
            <BookOpen className="w-3.5 h-3.5" />
            <span className="hidden lg:inline">Skill 知识库</span>
          </button>

          <button
            onClick={() => setShowSettingsModal(true)}
            title="设置中心（API 密钥与模型配置）"
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border hover:border-indigo-500/60 text-xs font-medium transition cursor-pointer"
            style={{ borderColor: "var(--studio-border)" }}
          >
            <Settings className="w-3.5 h-3.5" />
            <span className="hidden md:inline">设置中心</span>
          </button>

          <button
            onClick={() => setShowConnectModal(true)}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-cyan-500/35 bg-cyan-500/10 text-cyan-300 hover:bg-cyan-500/20 text-xs font-medium transition cursor-pointer"
          >
            <Terminal className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">连接 Agent</span>
          </button>

          <button
            onClick={() => setShowExportModal(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-500 hover:bg-indigo-400 text-white text-xs font-semibold shadow-sm transition cursor-pointer"
          >
            <Film className="w-3.5 h-3.5" />
            导出 / 自检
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

      {/* ── Main Workbench Body ─────────────────────────────────────────── */}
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
            <div>正在加载视频工作台...</div>
          )}
        </div>
      ) : (
        <div className="flex-1 flex flex-col overflow-hidden">
          {/* Top Collapsible Workflow Stage Guide Bar */}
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
            {/* Left Library */}
            <LeftLibraryPanel
              project={project}
              history={history}
              currentFrame={currentFrame}
              onApplyOp={handleApplyOp}
              onAssetUploaded={(next) => setProject(next)}
              onOpenSettings={() => setShowSettingsModal(true)}
              requestedTab={leftNav.tab}
              requestedTool={leftNav.tool}
              requestedAiKind={leftNav.aiKind}
              navNonce={leftNav.nonce}
            />

            {/* Center Video Preview Stage */}
            <main className="flex-1 flex flex-col overflow-hidden relative">
              <div className="flex-1 flex items-center justify-center p-6 overflow-hidden relative">
                <div
                  className="relative rounded-xl overflow-hidden shadow-[0_24px_80px_rgba(0,0,0,0.6)] border border-white/10"
                  style={{
                    aspectRatio: `${project.meta.width} / ${project.meta.height}`,
                    maxHeight: "100%",
                    maxWidth: "100%",
                    width:
                      project.meta.width >= project.meta.height ? "min(100%, 920px)" : "auto",
                    height:
                      project.meta.width < project.meta.height ? "100%" : "auto",
                  }}
                >
                  <Player
                    ref={playerRef}
                    component={MainComposition}
                    inputProps={inputProps}
                    durationInFrames={Math.max(1, project.meta.durationInFrames)}
                    compositionWidth={project.meta.width}
                    compositionHeight={project.meta.height}
                    fps={project.meta.fps}
                    style={{ width: "100%", height: "100%" }}
                    loop
                  />

                  {showSafeGrid && (
                    <div className="pointer-events-none absolute inset-0">
                      <div className="absolute inset-[5%] border border-dashed border-cyan-400/45" />
                      <div className="absolute inset-[10%] border border-dashed border-amber-400/45" />
                    </div>
                  )}

                  {pickingCoords && selectedClip && (
                    <div
                      onClick={(e) => {
                        const rect = e.currentTarget.getBoundingClientRect();
                        const xPct = Math.round(((e.clientX - rect.left) / rect.width) * 100);
                        const yPct = Math.round(((e.clientY - rect.top) / rect.height) * 100);
                        void handleApplyOp(
                          {
                            type: "clip.update",
                            clipId: selectedClip.id,
                            patch: {
                              props: {
                                ...selectedClip.props,
                                targetXPercent: Math.max(5, Math.min(95, xPct)),
                                targetYPercent: Math.max(5, Math.min(95, yPct)),
                              },
                            },
                          },
                          "canvas_pick_coords",
                        );
                        setPickingCoords(false);
                        flashToast(`已拾取聚光坐标：X=${xPct}%，Y=${yPct}%`, "info");
                      }}
                      className="absolute inset-0 z-40 cursor-crosshair bg-cyan-500/10 border-2 border-cyan-400 flex items-start justify-center pt-3"
                    >
                      <span className="px-3 py-1 rounded-full bg-slate-950/90 border border-cyan-400/60 text-cyan-200 text-xs font-medium shadow-lg">
                        点击画布任意位置拾取聚光中心坐标（按 ESC 取消）
                      </span>
                    </div>
                  )}
                </div>

                {toast && (
                  <div
                    className={`absolute top-4 right-4 px-3.5 py-2 rounded-xl border text-xs font-medium shadow-xl flex items-center gap-2 ${
                      toast.tone === "agent"
                        ? "bg-cyan-950/90 border-cyan-500/50 text-cyan-200"
                        : toast.tone === "error"
                          ? "bg-rose-950/90 border-rose-500/50 text-rose-200"
                          : "bg-slate-900/90 border-white/15 text-slate-100"
                    }`}
                  >
                    {toast.tone === "agent" && <Bot className="w-3.5 h-3.5 text-cyan-400" />}
                    {toast.text}
                  </div>
                )}
              </div>

              {/* Transport Bar */}
              <div
                className="h-11 shrink-0 px-4 border-t flex items-center justify-between text-xs"
                style={{
                  backgroundColor: "var(--studio-panel)",
                  borderColor: "var(--studio-border)",
                }}
              >
                <div className="font-mono text-[11px] tabular-nums opacity-80">
                  {formatTimecode(currentFrame, project.meta.fps)}
                  <span className="opacity-45">
                    {" "}
                    / {formatTimecode(project.meta.durationInFrames, project.meta.fps)}
                  </span>
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    onClick={() => seekTo(0)}
                    title="回到开头"
                    className="p-1.5 rounded hover:bg-white/10 cursor-pointer"
                  >
                    <SkipBack className="w-3.5 h-3.5" />
                  </button>
                  <button
                    onClick={() => seekTo(Math.max(0, currentFrame - 1))}
                    title="上一帧 (←)"
                    className="p-1.5 rounded hover:bg-white/10 cursor-pointer"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <button
                    onClick={() => {
                      if (isPlaying) playerRef.current?.pause();
                      else playerRef.current?.play();
                    }}
                    title="播放 / 暂停 (空格)"
                    className="w-8 h-8 rounded-full bg-indigo-500 hover:bg-indigo-400 text-white flex items-center justify-center cursor-pointer transition"
                  >
                    {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5 ml-0.5" />}
                  </button>
                  <button
                    onClick={() =>
                      seekTo(Math.min(project.meta.durationInFrames - 1, currentFrame + 1))
                    }
                    title="下一帧 (→)"
                    className="p-1.5 rounded hover:bg-white/10 cursor-pointer"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>

                <div className="flex items-center gap-2">
                  <span className="font-mono text-[11px] opacity-60 tabular-nums">
                    第 {currentFrame} 帧
                  </span>
                  <button
                    onClick={() => setShowSafeGrid((v) => !v)}
                    title="显示 / 隐藏安全区辅助线"
                    className={`p-1.5 rounded cursor-pointer ${
                      showSafeGrid ? "bg-cyan-500/20 text-cyan-300" : "opacity-55 hover:opacity-100"
                    }`}
                  >
                    <Grid className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </main>

            {/* Right Inspector */}
            <InspectorPanel
              project={project}
              selectedClip={selectedClip}
              pickingCoords={pickingCoords}
              onTogglePickCoords={() => setPickingCoords((v) => !v)}
              onApplyOp={handleApplyOp}
              onClearSelection={() => {
                setSelectedClipId(null);
                setPickingCoords(false);
              }}
              onCloneProject={() => void handleCloneProject()}
              onDeleteProject={() => void handleDeleteProject()}
              onExportJson={handleExportJson}
              onImportJson={(raw) => void handleImportJson(raw)}
            />

            {/* Built-in Web AI Director Drawer */}
            {showAiDirector && (
              <AiDirectorDrawer
                project={project}
                onOpenSettings={() => setShowSettingsModal(true)}
                onClose={() => setShowAiDirector(false)}
              />
            )}
          </div>

          {/* Bottom Multi-Track Timeline */}
          <TimelinePanel
            project={project}
            currentFrame={currentFrame}
            selectedClipId={selectedClipId}
            onSeek={seekTo}
            onSelectClip={setSelectedClipId}
            onApplyOp={handleApplyOp}
          />
        </div>
      )}

      {showConnectModal && (
        <ConnectAgentModal
          info={serverInfo}
          onClose={() => setShowConnectModal(false)}
          onTokenSaved={() => void bootstrap()}
        />
      )}

      {showExportModal && (
        <ExportAndQaModal
          jobs={renderJobs}
          currentFrame={currentFrame}
          serverInfo={serverInfo}
          resolutionLabel={
            project
              ? project.meta.width >= 3840 || project.meta.height >= 3840
                ? `4K ${project.meta.width}×${project.meta.height}`
                : `${project.meta.width}×${project.meta.height}`
              : "1080p"
          }
          onStartRender={(kind, opts) => void handleStartRender(kind, opts)}
          onExportJianying={(mode) => handleExportJianying(mode)}
          onClose={() => setShowExportModal(false)}
        />
      )}

      {showNewModal && (
        <NewProjectModal
          onCreate={(opts) => void handleCreateProject(opts)}
          onClose={() => setShowNewModal(false)}
        />
      )}

      {showSettingsModal && (
        <SettingsModal
          onClose={() => setShowSettingsModal(false)}
          onSaved={() => flashToast("设置中心配置已更新", "info")}
        />
      )}

      {showWorkflowLobby && (
        <WorkflowLobbyModal
          currentWorkflowId={project?.workflow?.workflowId ?? "freeform"}
          serverInfo={serverInfo}
          onCreateFromWorkflow={(opts) => handleCreateProject(opts)}
          onSwitchCurrentWorkflow={(workflowId, brief) =>
            void handleApplyOp(
              { type: "workflow.update", workflowId, ...(brief ? { brief } : {}) },
              "workflow_switch",
            )
          }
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
