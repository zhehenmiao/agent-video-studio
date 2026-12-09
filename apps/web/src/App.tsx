import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Player, type PlayerRef } from "@remotion/player";
import {
  Bot,
  ChevronLeft,
  ChevronRight,
  Film,
  Grid,
  Moon,
  Pause,
  Play,
  Plus,
  Redo2,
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
          flashToast(`${job.kind.toUpperCase()} ready!`, "info");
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

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inInput =
        target && ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName);
      if (inInput) return;

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) void handleRedo();
        else void handleUndo();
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
  }, [currentFrame, handleRedo, handleUndo, isPlaying, project, seekTo]);

  const selectedClip: Clip | null = useMemo(() => {
    if (!project || !selectedClipId) return null;
    for (const track of project.tracks) {
      const found = track.clips.find((c) => c.id === selectedClipId);
      if (found) return found;
    }
    return null;
  }, [project, selectedClipId]);

  const handleCreateProject = async (opts: {
    name: string;
    template: "blank" | "demo";
    width: number;
    height: number;
  }) => {
    const res = await studioApi.createProject(opts);
    const list = await studioApi.listProjects();
    setProjects(list.projects);
    setSelectedClipId(null);
    await loadProject(res.project.id);
  };

  const handleStartRender = async (kind: "mp4" | "still" | "contact-sheet") => {
    if (!project) return;
    try {
      const res = await studioApi.startRender(project.id, {
        kind,
        ...(kind === "still" ? { frame: currentFrame } : {}),
        ...(kind === "contact-sheet" ? { count: 8 } : {}),
      });
      setRenderJobs((prev) => [res.job, ...prev]);
      flashToast(`Queued ${kind} job (${res.job.id})`, "info");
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
            Agent Video Studio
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
            title="New Project"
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
            {wsConnected ? "Live Sync" : "Reconnecting"}
          </div>

          <div
            className="flex items-center rounded-md border overflow-hidden"
            style={{ borderColor: "var(--studio-border)" }}
          >
            <button
              onClick={() => void handleUndo()}
              title="Undo (Ctrl+Z)"
              className="p-1.5 hover:bg-white/8 transition cursor-pointer"
            >
              <Undo2 className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={() => void handleRedo()}
              title="Redo (Ctrl+Shift+Z)"
              className="p-1.5 border-l hover:bg-white/8 transition cursor-pointer"
              style={{ borderColor: "var(--studio-border)" }}
            >
              <Redo2 className="w-3.5 h-3.5" />
            </button>
          </div>

          <button
            onClick={() => setShowConnectModal(true)}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-cyan-500/35 bg-cyan-500/10 text-cyan-300 hover:bg-cyan-500/20 text-xs font-medium transition cursor-pointer"
          >
            <Terminal className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Connect Agent</span>
          </button>

          <button
            onClick={() => setShowExportModal(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-500 hover:bg-indigo-400 text-white text-xs font-semibold shadow-sm transition cursor-pointer"
          >
            <Film className="w-3.5 h-3.5" />
            Export / QA
          </button>

          <button
            onClick={() => setLightUi((v) => !v)}
            title="Toggle Light/Dark Workbench"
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
              <div>This Studio server requires an API Token.</div>
              <button
                onClick={() => setShowConnectModal(true)}
                className="px-4 py-2 rounded-lg bg-indigo-500 text-white text-xs font-semibold cursor-pointer"
              >
                Enter API Token
              </button>
            </>
          ) : (
            <div>Loading Studio workspace...</div>
          )}
        </div>
      ) : (
        <div className="flex-1 flex flex-col overflow-hidden">
          <div className="flex-1 flex overflow-hidden">
            {/* Left Library */}
            <LeftLibraryPanel
              project={project}
              history={history}
              currentFrame={currentFrame}
              onApplyOp={handleApplyOp}
              onAssetUploaded={(next) => setProject(next)}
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
                    title="Jump to start"
                    className="p-1.5 rounded hover:bg-white/10 cursor-pointer"
                  >
                    <SkipBack className="w-3.5 h-3.5" />
                  </button>
                  <button
                    onClick={() => seekTo(Math.max(0, currentFrame - 1))}
                    title="Previous frame"
                    className="p-1.5 rounded hover:bg-white/10 cursor-pointer"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <button
                    onClick={() => {
                      if (isPlaying) playerRef.current?.pause();
                      else playerRef.current?.play();
                    }}
                    title="Play / Pause (Space)"
                    className="w-8 h-8 rounded-full bg-indigo-500 hover:bg-indigo-400 text-white flex items-center justify-center cursor-pointer transition"
                  >
                    {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5 ml-0.5" />}
                  </button>
                  <button
                    onClick={() =>
                      seekTo(Math.min(project.meta.durationInFrames - 1, currentFrame + 1))
                    }
                    title="Next frame"
                    className="p-1.5 rounded hover:bg-white/10 cursor-pointer"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>

                <div className="flex items-center gap-2">
                  <span className="font-mono text-[11px] opacity-60 tabular-nums">
                    F {currentFrame}
                  </span>
                  <button
                    onClick={() => setShowSafeGrid((v) => !v)}
                    title="Toggle Safe Area Overlay"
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
              onApplyOp={handleApplyOp}
              onClearSelection={() => setSelectedClipId(null)}
            />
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
          onStartRender={(kind) => void handleStartRender(kind)}
          onClose={() => setShowExportModal(false)}
        />
      )}

      {showNewModal && (
        <NewProjectModal
          onCreate={(opts) => void handleCreateProject(opts)}
          onClose={() => setShowNewModal(false)}
        />
      )}
    </div>
  );
};
