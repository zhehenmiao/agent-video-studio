import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  Archive,
  BookOpen,
  Bot,
  ChevronDown,
  Clapperboard,
  Copy,
  Download,
  FileText,
  Film,
  ImagePlus,
  Layers,
  LayoutGrid,
  MonitorCheck,
  Moon,
  MoreHorizontal,
  PanelLeftClose,
  PanelLeftOpen,
  Pencil,
  Plus,
  Redo2,
  Settings,
  Share2,
  Sun,
  Terminal,
  Trash2,
  Type,
  Undo2,
  Upload,
  Wifi,
  WifiOff,
} from "lucide-react";
import type {
  HistoryEntry,
  MediaAsset,
  RenderJob,
  TimelineOperation,
  TimelineProject,
  VideoCollection,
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
  type VideoCollectionSummary,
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
import { CollectionManagerModal } from "./components/CollectionManagerModal";
import { RenderVaultModal } from "./components/RenderVaultModal";
import { VideoCoverManagerModal } from "./components/VideoCoverManagerModal";
import { VideoPublishCopyModal } from "./components/VideoPublishCopyModal";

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
  const [collections, setCollections] = useState<VideoCollectionSummary[]>([]);
  const [currentCollection, setCurrentCollection] = useState<VideoCollection | null>(null);
  const [sharedAssets, setSharedAssets] = useState<Record<string, MediaAsset>>({});
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [project, setProject] = useState<TimelineProject | null>(null);
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [renderJobs, setRenderJobs] = useState<RenderJob[]>([]);
  const [comments, setComments] = useState<ReviewCommentItem[]>([]);
  const [handoffTasks, setHandoffTasks] = useState<HandoffTaskItem[]>([]);
  const [currentFrame, setCurrentFrame] = useState(0);
  const [wsConnected, setWsConnected] = useState(false);
  const [showAssetBox, setShowAssetBox] = useState(true);
  const [uiTheme, setUiTheme] = useState<"light" | "dark">(() =>
    typeof window !== "undefined" && localStorage.getItem("studio_ui_theme") === "dark"
      ? "dark"
      : "light",
  );
  const [uiFont, setUiFont] = useState<"normal" | "large">(() =>
    typeof window !== "undefined" && localStorage.getItem("studio_ui_font") === "large"
      ? "large"
      : "normal",
  );

  useEffect(() => {
    if (uiTheme === "dark") {
      document.documentElement.dataset.theme = "dark";
    } else {
      delete document.documentElement.dataset.theme;
    }
    try {
      localStorage.setItem("studio_ui_theme", uiTheme);
    } catch {}
  }, [uiTheme]);

  useEffect(() => {
    if (uiFont === "large") {
      document.documentElement.dataset.font = "large";
    } else {
      delete document.documentElement.dataset.font;
    }
    try {
      localStorage.setItem("studio_ui_font", uiFont);
    } catch {}
  }, [uiFont]);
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
  const [showCollectionsModal, setShowCollectionsModal] = useState(false);
  const [showRenderVault, setShowRenderVault] = useState(false);
  const [showCoverManager, setShowCoverManager] = useState(false);
  const [showPublishCopyModal, setShowPublishCopyModal] = useState(false);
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
        setCurrentCollection(data.collection ?? null);
        setSharedAssets(data.sharedAssets ?? {});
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
      setCollections(list.collections ?? []);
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

  // Periodically refresh worker online/standby status (and immediately when tab regains focus)
  useEffect(() => {
    let disposed = false;
    const refreshServerInfo = () => {
      if (document.visibilityState === "hidden") return;
      void studioApi
        .getServerInfo()
        .then((info) => {
          if (!disposed) setServerInfo(info);
        })
        .catch(() => undefined);
    };
    const timer = window.setInterval(refreshServerInfo, 15_000);
    window.addEventListener("focus", refreshServerInfo);
    return () => {
      disposed = true;
      window.clearInterval(timer);
      window.removeEventListener("focus", refreshServerInfo);
    };
  }, []);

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
      setCollections(list.collections ?? []);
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
    opts?: {
      codec?: "h264" | "h265" | "vp9-alpha";
      rateControl?: "crf" | "vbr";
      crf?: number;
      tenBit?: boolean;
      bitrateMbps?: number;
      maxrateMbps?: number;
    },
  ) => {
    if (!project) return;
    try {
      const res = await studioApi.startRender(project.id, {
        kind,
        ...(kind === "still" ? { frame: currentFrame } : {}),
        ...(kind === "contact-sheet" ? { count: 8 } : {}),
        ...(kind === "mp4" && opts?.codec ? { codec: opts.codec } : {}),
        ...(kind === "mp4" && opts?.rateControl ? { rateControl: opts.rateControl } : {}),
        ...(kind === "mp4" && opts?.crf !== undefined ? { crf: opts.crf } : {}),
        ...(kind === "mp4" && opts?.codec === "h265" && opts?.tenBit ? { tenBit: true } : {}),
        ...(kind === "mp4" && opts?.bitrateMbps !== undefined ? { bitrateMbps: opts.bitrateMbps } : {}),
        ...(kind === "mp4" && opts?.maxrateMbps !== undefined ? { maxrateMbps: opts.maxrateMbps } : {}),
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
      className="h-screen w-screen flex flex-col overflow-hidden bg-[var(--ba-bg)] text-[var(--ba-text)]"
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

      {/* ── Top Clean Eye-Care Blue Archive Director Console Bar ────────── */}
      <header className="h-14 shrink-0 px-3 border-b border-[var(--ba-border)] bg-[var(--ba-panel)] flex items-center justify-between gap-2 ba-shadow-sm z-20">
        {/* Left: Collapse + Brand + Project Picker */}
        <div className="flex items-center gap-1.5 min-w-0 shrink">
          <button
            onClick={() => setShowAssetBox((v) => !v)}
            title={showAssetBox ? "收起左侧素材箱（大屏审片）" : "展开左侧素材箱"}
            className="h-8.5 w-8.5 inline-flex items-center justify-center rounded-lg border border-[var(--ba-border)] bg-[var(--ba-panel-2)] hover:bg-[var(--ba-soft)] text-[var(--ba-icon)] hover:text-[var(--ba-blue-text)] transition cursor-pointer shrink-0"
          >
            {showAssetBox ? (
              <PanelLeftClose className="w-4 h-4" />
            ) : (
              <PanelLeftOpen className="w-4 h-4" />
            )}
          </button>

          <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-[var(--ba-primary)] to-[var(--ba-accent)] flex items-center justify-center text-white font-black text-xs shadow-sm shrink-0">
            HF
          </div>
          <span className="font-bold text-sm tracking-tight text-[var(--ba-text)] hidden 2xl:inline whitespace-nowrap shrink-0">
            视频导演台
          </span>

          <button
            onClick={() => setShowCollectionsModal(true)}
            title={
              project
                ? `${currentCollection ? `合集：${currentCollection.name} · ` : "未分组 · "}${project.name}（点击切换合集或分集）`
                : "打开视频合集与分集面板"
            }
            className="h-8.5 max-w-56 xl:max-w-72 min-w-0 inline-flex items-center gap-1.5 rounded-lg px-2.5 border border-[var(--ba-border)] bg-[var(--ba-elevated)] hover:bg-[var(--ba-soft)] text-[var(--ba-text)] text-[0.8125rem] font-semibold cursor-pointer transition"
          >
            <Layers
              className="w-3.5 h-3.5 shrink-0"
              style={{ color: currentCollection?.color || "var(--ba-icon)" }}
            />
            {currentCollection && (
              <span className="text-xs font-bold text-[var(--ba-blue-text)] shrink-0 max-w-24 truncate">
                {currentCollection.name}
              </span>
            )}
            {currentCollection && <span className="text-[var(--ba-border-strong)] shrink-0">/</span>}
            {project?.episodeNumber && (
              <span className="px-1 py-0.2 rounded bg-[var(--ba-soft)] text-[var(--ba-blue-text)] text-xs font-mono font-bold shrink-0">
                EP{String(project.episodeNumber).padStart(2, "0")}
              </span>
            )}
            <span className="truncate">{project?.name || "选择视频工程"}</span>
            <ChevronDown className="w-3.5 h-3.5 text-[var(--ba-muted)] shrink-0" />
          </button>

          <button
            onClick={() => setShowNewModal(true)}
            title="新建视频工程"
            className="h-8.5 w-8.5 inline-flex items-center justify-center rounded-lg border border-[var(--ba-border)] bg-[var(--ba-elevated)] hover:bg-[var(--ba-soft)] text-[var(--ba-icon)] hover:text-[var(--ba-blue-text)] transition cursor-pointer shrink-0"
          >
            <Plus className="w-4 h-4" />
          </button>

          {/* Compact Project Actions Menu */}
          {project && (
            <div ref={projectMenuRef} className="relative shrink-0">
              <button
                onClick={() => setShowProjectMenu((v) => !v)}
                title="工程管理（重命名 / 克隆 / 导入导出 / 删除）"
                className="h-8.5 w-8.5 inline-flex items-center justify-center rounded-lg border border-[var(--ba-border)] bg-[var(--ba-elevated)] hover:bg-[var(--ba-soft)] text-[var(--ba-text)] transition cursor-pointer"
              >
                <MoreHorizontal className="w-4 h-4" />
              </button>
              {showProjectMenu && (
                <div className="absolute left-0 top-10 z-50 w-48 rounded-xl border border-[var(--ba-border)] bg-[var(--ba-panel)] ba-shadow-md p-1.5 space-y-0.5 text-sm text-[var(--ba-text)]">
                  <button
                    onClick={() => void handleRenameProject()}
                    className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-[var(--ba-soft)] text-left cursor-pointer whitespace-nowrap"
                  >
                    <Pencil className="w-3.5 h-3.5 text-[var(--ba-icon)]" />
                    重命名工程
                  </button>
                  <button
                    onClick={() => {
                      setShowProjectMenu(false);
                      setShowCoverManager(true);
                    }}
                    className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-[var(--ba-soft)] text-left cursor-pointer whitespace-nowrap"
                  >
                    <ImagePlus className="w-3.5 h-3.5 text-[var(--ba-icon)]" />
                    配套封面管理 ({project.covers?.length ?? (project.coverUrl ? 1 : 0)})
                  </button>
                  <button
                    onClick={() => {
                      setShowProjectMenu(false);
                      setShowPublishCopyModal(true);
                    }}
                    className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-[var(--ba-soft)] text-left cursor-pointer whitespace-nowrap"
                  >
                    <FileText className="w-3.5 h-3.5 text-[var(--ba-icon)]" />
                    视频标题与正文
                  </button>
                  <button
                    onClick={() => void handleCloneProject()}
                    className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-[var(--ba-soft)] text-left cursor-pointer whitespace-nowrap"
                  >
                    <Copy className="w-3.5 h-3.5 text-[var(--ba-icon)]" />
                    克隆一份副本
                  </button>
                  <button
                    onClick={handleExportJson}
                    className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-[var(--ba-soft)] text-left cursor-pointer whitespace-nowrap"
                  >
                    <Download className="w-3.5 h-3.5 text-[var(--ba-icon)]" />
                    导出工程 JSON
                  </button>
                  <button
                    onClick={() => {
                      setShowProjectMenu(false);
                      importJsonRef.current?.click();
                    }}
                    className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-[var(--ba-soft)] text-left cursor-pointer whitespace-nowrap"
                  >
                    <Upload className="w-3.5 h-3.5 text-[var(--ba-icon)]" />
                    导入工程 JSON
                  </button>
                  <div className="my-1 border-t border-[var(--ba-border)]" />
                  <button
                    onClick={() => void handleDeleteProject()}
                    className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-[var(--ba-pink-bg)] text-[var(--ba-pink-text)] text-left cursor-pointer whitespace-nowrap"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    删除当前工程
                  </button>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Right: Single-Line Uniform-Height Controls */}
        <div className="flex items-center gap-1.5 shrink-0">
          {/* Unified Compact Status Capsule (WS Sync + 4K Worker) */}
          <div className="hidden xl:inline-flex items-center h-8.5 rounded-lg border border-[var(--ba-border)] bg-[var(--ba-elevated)] overflow-hidden text-xs font-semibold whitespace-nowrap shrink-0">
            <span
              title={wsConnected ? "WebSocket 实时同步正常" : "WebSocket 重连中"}
              className={`h-full px-2 inline-flex items-center gap-1 ${
                wsConnected ? "text-[var(--ba-blue-text)]" : "bg-[var(--ba-yellow-bg)] text-[var(--ba-yellow-text)]"
              }`}
            >
              {wsConnected ? <Wifi className="w-3.5 h-3.5 text-[var(--ba-icon)]" /> : <WifiOff className="w-3.5 h-3.5" />}
              <span>{wsConnected ? "同步" : "重连"}</span>
            </span>

            {isRemoteOnly && (
              <button
                onClick={() => setShowExportModal(true)}
                title={
                  workerOnline
                    ? `本机 4K 渲染节点已在线（${serverInfo?.worker?.workerName}）`
                    : "本机 4K 渲染节点待机，点击查看导出与启动命令"
                }
                className={`h-full px-2 border-l border-[var(--ba-border)] inline-flex items-center gap-1 transition cursor-pointer ${
                  workerOnline
                    ? "bg-[var(--ba-soft)] text-[var(--ba-blue-text)] hover:bg-[var(--ba-soft-hover)]"
                    : "bg-[var(--ba-yellow-bg)] text-[var(--ba-yellow-text)] hover:bg-[var(--ba-yellow-hover)]"
                }`}
              >
                <MonitorCheck className="w-3.5 h-3.5" />
                <span>{workerOnline ? "4K在线" : "4K待机"}</span>
              </button>
            )}
          </div>

          {/* Segmented Utility Group: Undo / Redo / Font Scale / Theme */}
          <div className="inline-flex items-center h-8.5 rounded-lg border border-[var(--ba-border)] bg-[var(--ba-elevated)] overflow-hidden shrink-0">
            <button
              onClick={() => void handleUndo()}
              title="撤销 (Ctrl+Z)"
              className="h-full px-2 hover:bg-[var(--ba-soft)] text-[var(--ba-text)] transition cursor-pointer inline-flex items-center"
            >
              <Undo2 className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={() => void handleRedo()}
              title="重做 (Ctrl+Shift+Z)"
              className="h-full px-2 border-l border-[var(--ba-border)] hover:bg-[var(--ba-soft)] text-[var(--ba-text)] transition cursor-pointer inline-flex items-center"
            >
              <Redo2 className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={() => setUiFont((f) => (f === "normal" ? "large" : "normal"))}
              title={uiFont === "large" ? "当前：大字模式（点击恢复标准字号）" : "切换大字模式（高分屏更清晰）"}
              className={`h-full px-2 border-l border-[var(--ba-border)] text-xs font-bold inline-flex items-center gap-0.5 whitespace-nowrap transition cursor-pointer ${
                uiFont === "large"
                  ? "bg-[var(--ba-soft)] text-[var(--ba-blue-text)]"
                  : "hover:bg-[var(--ba-soft)] text-[var(--ba-text)]"
              }`}
            >
              <Type className="w-3.5 h-3.5" />
              <span>{uiFont === "large" ? "大" : "A+"}</span>
            </button>
            <button
              onClick={() => setUiTheme((t) => (t === "light" ? "dark" : "light"))}
              title={uiTheme === "dark" ? "切换回护眼柔光浅蓝" : "切换到深空护眼暗色模式"}
              className="h-full px-2 border-l border-[var(--ba-border)] hover:bg-[var(--ba-soft)] text-[var(--ba-text)] transition cursor-pointer inline-flex items-center"
            >
              {uiTheme === "dark" ? (
                <Sun className="w-3.5 h-3.5 text-[var(--ba-yellow-text)]" />
              ) : (
                <Moon className="w-3.5 h-3.5 text-[var(--ba-icon)]" />
              )}
            </button>
          </div>

          {/* Primary Studio Tools (Strict Single-Line whitespace-nowrap) */}
          <button
            onClick={() => setShowWorkflowLobby(true)}
            title="6 大视频工作流大厅"
            className="h-8.5 inline-flex items-center gap-1.5 px-2.5 rounded-lg border border-[var(--ba-border)] bg-[var(--ba-elevated)] hover:bg-[var(--ba-soft)] text-[var(--ba-text)] text-[0.8125rem] font-semibold whitespace-nowrap shrink-0 transition cursor-pointer"
          >
            <Clapperboard className="w-3.5 h-3.5 text-[var(--ba-icon)] shrink-0" />
            <span className="hidden md:inline">工作流</span>
          </button>

          {project && (
            <button
              onClick={() => setShowTemplateLibrary(true)}
              title="视频模板库（中文精选 + 官方 456 开源库 + 我的模板）"
              className="h-8.5 inline-flex items-center gap-1.5 px-2.5 rounded-lg border border-[var(--ba-border)] bg-[var(--ba-elevated)] hover:bg-[var(--ba-soft)] text-[var(--ba-text)] text-[0.8125rem] font-semibold whitespace-nowrap shrink-0 transition cursor-pointer"
            >
              <LayoutGrid className="w-3.5 h-3.5 text-[var(--ba-icon)] shrink-0" />
              <span className="hidden md:inline">模板库</span>
            </button>
          )}

          <button
            onClick={() => setShowSkillLibrary(true)}
            title="SQLite Skill 数据库知识库"
            className="h-8.5 inline-flex items-center gap-1.5 px-2.5 rounded-lg border border-[var(--ba-border)] bg-[var(--ba-elevated)] hover:bg-[var(--ba-soft)] text-[var(--ba-text)] text-[0.8125rem] font-semibold whitespace-nowrap shrink-0 transition cursor-pointer"
          >
            <BookOpen className="w-3.5 h-3.5 text-[var(--ba-icon)] shrink-0" />
            <span className="hidden lg:inline">Skill 库</span>
          </button>

          <button
            onClick={() => setShowRenderVault(true)}
            title="成片与渲染图仓库（查看、预览、改名、删除已渲染视频与图片）"
            className="h-8.5 inline-flex items-center gap-1.5 px-2.5 rounded-lg border border-[var(--ba-border)] bg-[var(--ba-elevated)] hover:bg-[var(--ba-soft)] text-[var(--ba-text)] text-[0.8125rem] font-semibold whitespace-nowrap shrink-0 transition cursor-pointer"
          >
            <Archive className="w-3.5 h-3.5 text-[var(--ba-icon)] shrink-0" />
            <span className="hidden md:inline">成片库</span>
          </button>

          {/* Settings + MCP + Share compact group */}
          <div className="inline-flex items-center h-8.5 rounded-lg border border-[var(--ba-border)] bg-[var(--ba-elevated)] overflow-hidden shrink-0">
              <button
                onClick={() => setShowSettingsModal(true)}
                title="设置中心（API 密钥与大模型）"
                className="h-full px-2.5 hover:bg-[var(--ba-soft)] text-[var(--ba-text)] text-[0.8125rem] font-medium inline-flex items-center gap-1 whitespace-nowrap transition cursor-pointer"
              >
              <Settings className="w-3.5 h-3.5 text-[var(--ba-icon)] shrink-0" />
              <span className="hidden 2xl:inline">设置</span>
            </button>
            <button
              onClick={() => setShowConnectModal(true)}
              title="接入外部 Agent MCP"
              className="h-full px-2.5 border-l border-[var(--ba-border)] hover:bg-[var(--ba-soft)] text-[var(--ba-text)] text-[0.8125rem] font-medium inline-flex items-center gap-1 whitespace-nowrap transition cursor-pointer"
            >
              <Terminal className="w-3.5 h-3.5 text-[var(--ba-icon)] shrink-0" />
              <span className="hidden 2xl:inline">MCP</span>
            </button>
            {project && (
              <button
                onClick={() => setShowShareModal(true)}
                title="生成免登录客户审片分享链接"
                className="h-full px-2.5 border-l border-[var(--ba-border)] hover:bg-[var(--ba-soft)] text-[var(--ba-text)] text-[0.8125rem] font-medium inline-flex items-center gap-1 whitespace-nowrap transition cursor-pointer"
              >
                <Share2 className="w-3.5 h-3.5 text-[var(--ba-icon)] shrink-0" />
                <span className="hidden xl:inline">分享</span>
              </button>
            )}
          </div>

          {/* MomoTalk Peach-Pink Accent: AI Copilot & Handoff Board */}
          <button
            onClick={() => setShowAiDirector((v) => !v)}
            title="展开 / 收起右侧 MomoTalk 风格 AI 现场副导与外部 Agent 交接任务板"
            className={`h-8.5 inline-flex items-center gap-1.5 px-2.5 rounded-lg border text-[0.8125rem] font-semibold whitespace-nowrap shrink-0 transition cursor-pointer relative ${
              showAiDirector
                ? "border-[var(--ba-pink-border)] bg-[var(--ba-pink-bg)] text-[var(--ba-text)] shadow-xs"
                : "border-[var(--ba-border)] bg-[var(--ba-elevated)] hover:bg-[var(--ba-pink-bg)] hover:border-[var(--ba-pink-border)] text-[var(--ba-text)]"
            }`}
          >
            <Bot className="w-3.5 h-3.5 text-[var(--ba-pink-text)] shrink-0" />
            <span className="hidden sm:inline">AI 副导</span>
            {pendingHandoffCount > 0 && (
              <span className="px-1.5 py-0.2 rounded-full bg-[var(--ba-pink-solid)] text-white text-xs font-extrabold leading-tight">
                {pendingHandoffCount}
              </span>
            )}
          </button>

          {/* THE Single Saturated Primary Blue CTA (#128AFA) */}
          <button
            onClick={() => setShowExportModal(true)}
            className="h-8.5 inline-flex items-center gap-1.5 px-3 rounded-lg bg-[var(--ba-primary)] hover:bg-[var(--ba-primary-hover)] text-white text-[0.8125rem] font-bold whitespace-nowrap shrink-0 shadow-sm transition cursor-pointer"
          >
            <Film className="w-3.5 h-3.5 shrink-0" />
            导出 MP4
          </button>
        </div>
      </header>

      {/* ── Main 3-Column Director Review Console Body ─────────────────── */}
      {!project ? (
        <div className="flex-1 flex flex-col items-center justify-center gap-3 text-[0.9375rem] text-[var(--ba-muted)] ba-stage-bg">
          {authNeeded ? (
            <div className="bg-[var(--ba-panel)] border border-[var(--ba-border)] rounded-2xl p-6 text-center space-y-3 ba-shadow-md">
              <div className="text-[var(--ba-text)] font-semibold">当前服务器已开启访问鉴权，请先输入 API 令牌。</div>
              <button
                onClick={() => setShowConnectModal(true)}
                className="px-4 py-2 rounded-lg bg-[var(--ba-primary)] hover:bg-[var(--ba-primary-hover)] text-white text-sm font-bold cursor-pointer shadow-sm"
              >
                输入 API 令牌
              </button>
            </div>
          ) : (
            <div className="bg-[var(--ba-elevated)]/90 border border-[var(--ba-border)] px-5 py-3 rounded-xl text-[var(--ba-text)] font-medium ba-shadow-sm">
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
                collection={currentCollection}
                sharedAssets={sharedAssets}
                onCollectionAssetsUpdated={(col, shared) => {
                  setCurrentCollection(col);
                  setSharedAssets(shared);
                }}
                onOpenCollections={() => setShowCollectionsModal(true)}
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
              sharedAssets={sharedAssets}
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
              className={`absolute top-14 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-xl border text-sm font-semibold ba-shadow-md flex items-center gap-2 ${
                toast.tone === "agent"
                  ? "bg-[var(--ba-panel)] border-[var(--ba-pink-border)] text-[var(--ba-text)]"
                  : toast.tone === "error"
                    ? "bg-[var(--ba-pink-bg)] border-[var(--ba-pink-border)] text-[var(--ba-pink-text)]"
                    : "bg-[var(--ba-panel)] border-[var(--ba-border)] text-[var(--ba-text)]"
              }`}
            >
              {toast.tone === "agent" && <Bot className="w-3.5 h-3.5 text-[var(--ba-pink-text)]" />}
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
          resolutionLabel={`${project.meta.width}×${project.meta.height} · ${project.meta.fps}fps`}
          currentWidth={project.meta.width}
          currentHeight={project.meta.height}
          currentFps={project.meta.fps}
          onChangeResolution={async (width, height, fps) => {
            const nextMeta: { width: number; height: number; fps?: number; durationInFrames?: number } = {
              width,
              height,
            };
            if (fps && fps !== project.meta.fps) {
              nextMeta.fps = fps;
              nextMeta.durationInFrames = Math.max(
                1,
                Math.round(project.meta.durationInFrames * (fps / Math.max(1, project.meta.fps))),
              );
            }
            await handleApplyOp(
              { type: "project.updateMeta", meta: nextMeta },
              "ui_export_resolution",
            );
          }}
          onStartRender={handleStartRender}
          onExportJianying={handleExportJianying}
          onDeleteJob={async (jobId) => {
            if (!window.confirm("确定删除该渲染记录及其输出文件吗？")) return;
            try {
              const res = await studioApi.deleteRenderItem(jobId);
              setRenderJobs((prev) => prev.filter((j) => j.id !== jobId));
              flashToast(
                res.freedBytes > 0
                  ? `已删除渲染文件（释放 ${(res.freedBytes / (1024 * 1024)).toFixed(2)} MB）`
                  : "已删除渲染记录",
                "info",
              );
            } catch (err) {
              flashToast(err instanceof Error ? err.message : "删除渲染记录失败", "error");
            }
          }}
          onOpenVault={() => {
            setShowExportModal(false);
            setShowRenderVault(true);
          }}
          onClose={() => setShowExportModal(false)}
        />
      )}

      {showRenderVault && (
        <RenderVaultModal
          currentProjectId={project?.id ?? null}
          projects={projects}
          collections={collections}
          onSelectProject={(pid) => void loadProject(pid)}
          onRenderDeleted={(jobId) => setRenderJobs((prev) => prev.filter((j) => j.id !== jobId))}
          onCoverChanged={async () => {
            const list = await studioApi.listProjects();
            setProjects(list.projects);
            setCollections(list.collections ?? []);
            if (project?.id) {
              const cur = await studioApi.getProject(project.id);
              setProject(cur.project);
            }
          }}
          onToast={flashToast}
          onClose={() => setShowRenderVault(false)}
        />
      )}

      {showCoverManager && project && (
        <VideoCoverManagerModal
          projectId={project.id}
          projectName={project.name}
          initialCovers={project.covers}
          onCoversUpdated={async () => {
            const list = await studioApi.listProjects();
            setProjects(list.projects);
            setCollections(list.collections ?? []);
            const cur = await studioApi.getProject(project.id);
            setProject(cur.project);
          }}
          onToast={flashToast}
          onClose={() => setShowCoverManager(false)}
        />
      )}

      {showPublishCopyModal && project && (
        <VideoPublishCopyModal
          projectId={project.id}
          projectName={project.name}
          initialTitle={project.publishTitle ?? ""}
          initialBody={project.publishBody ?? ""}
          onSaved={async () => {
            const list = await studioApi.listProjects();
            setProjects(list.projects);
            setCollections(list.collections ?? []);
            const cur = await studioApi.getProject(project.id);
            setProject(cur.project);
          }}
          onToast={flashToast}
          onClose={() => setShowPublishCopyModal(false)}
        />
      )}

      {showNewModal && (
        <NewProjectModal
          onCreate={handleCreateProject}
          onClose={() => setShowNewModal(false)}
        />
      )}

      {showCollectionsModal && (
        <CollectionManagerModal
          collections={collections}
          projects={projects}
          currentProjectId={project?.id ?? null}
          onSelectProject={(pid) => void loadProject(pid)}
          onProjectCreated={(createdProj, createdCol) => {
            setCurrentCollection(createdCol);
            setSharedAssets(createdCol?.sharedAssets ?? {});
            void loadProject(createdProj.id);
          }}
          onProjectDeleted={async (deletedId) => {
            if (project?.id === deletedId) {
              await bootstrap();
            } else {
              const list = await studioApi.listProjects();
              setProjects(list.projects);
              setCollections(list.collections ?? []);
            }
          }}
          onCollectionsChanged={async () => {
            const list = await studioApi.listProjects();
            setProjects(list.projects);
            setCollections(list.collections ?? []);
            if (project?.id) {
              const cur = await studioApi.getProject(project.id);
              setProject(cur.project);
              setCurrentCollection(cur.collection ?? null);
              setSharedAssets(cur.sharedAssets ?? {});
            }
          }}
          onToast={flashToast}
          onClose={() => setShowCollectionsModal(false)}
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
