import type {
  AudioTrackItem,
  CoverAspectRatio,
  HistoryEntry,
  HyperframesLintReport,
  MediaAsset,
  RenderJob,
  ThemeSkinPreset,
  TimelineOperation,
  TimelineProject,
  VideoCollection,
  VideoCoverItem,
  WorkflowId,
} from "@studio/schema";

const TOKEN_STORAGE_KEY = "avs_api_token";

export function getSavedToken(): string {
  return localStorage.getItem(TOKEN_STORAGE_KEY) || "";
}

export function setSavedToken(token: string) {
  if (token.trim()) {
    localStorage.setItem(TOKEN_STORAGE_KEY, token.trim());
  } else {
    localStorage.removeItem(TOKEN_STORAGE_KEY);
  }
}

export interface ServerInfo {
  publicBaseUrl: string;
  mcpUrl: string;
  skillUrl: string;
  authEnabled: boolean;
  renderConcurrency: number;
  renderMode?: "local" | "remote-only" | "hybrid";
  worker?: {
    online: boolean;
    workerName: string | null;
    lastSeenAt: string | null;
    renderMode: string;
  };
  upload?: {
    chunkThresholdKb: number;
    chunkSizeKb: number;
  };
  cardCount: number;
}

export interface RenderUploadProgress {
  jobId: string;
  filename: string;
  percent: number;
  uploadedBytes: number;
  totalBytes: number;
  uploadedChunks: number;
  totalChunks: number;
  chunkSizeBytes: number;
  speedBps: number;
  etaSec: number;
  retryingAttempt?: number;
}

export interface VideoCollectionSummary extends VideoCollection {
  projectCount: number;
  sharedAssetCount: number;
}

export interface RenderVaultItem extends RenderJob {
  title: string;
  note: string;
  coverUrl: string | null;
  covers: VideoCoverItem[];
  publishTitle: string;
  publishBody: string;
  projectName: string;
  collectionId: string | null;
  collectionName: string | null;
  collectionColor: string | null;
  fileSizeBytes: number;
  fileExists: boolean;
  filename: string;
}

export interface ProjectSummary {
  id: string;
  name: string;
  description: string;
  collectionId: string | null;
  collectionName: string | null;
  episodeNumber: number | null;
  coverUrl: string | null;
  covers: VideoCoverItem[];
  publishTitle: string;
  publishBody: string;
  version: number;
  width: number;
  height: number;
  fps: number;
  durationInFrames: number;
  workflowId?: WorkflowId;
  updatedAt: string;
}

async function apiFetch<T>(url: string, init?: RequestInit): Promise<T> {
  const token = getSavedToken();
  const headers = new Headers(init?.headers || {});
  if (token) headers.set("Authorization", `Bearer ${token}`);
  if (
    init?.body &&
    !(init.body instanceof FormData) &&
    !(init.body instanceof ArrayBuffer) &&
    !(init.body instanceof Blob) &&
    !headers.has("Content-Type")
  ) {
    headers.set("Content-Type", "application/json");
  }

  const res = await fetch(url, { ...init, headers });
  if (!res.ok) {
    const errBody = await res.json().catch(() => ({ error: res.statusText }));
    const err = new Error(errBody.error || `HTTP ${res.status}`) as Error & {
      status?: number;
      code?: string;
    };
    err.status = res.status;
    err.code = errBody.code;
    throw err;
  }
  return res.json() as Promise<T>;
}

export const studioApi = {
  getServerInfo: () => apiFetch<ServerInfo>("/api/v1/server-info"),

  listProjects: (collectionId?: string) =>
    apiFetch<{ projects: ProjectSummary[]; collections: VideoCollectionSummary[] }>(
      collectionId !== undefined
        ? `/api/v1/projects?collectionId=${encodeURIComponent(collectionId)}`
        : "/api/v1/projects",
    ),

  listCollections: () =>
    apiFetch<{ collections: VideoCollectionSummary[] }>("/api/v1/collections"),

  createCollection: (body: {
    name: string;
    description?: string;
    color?: string;
    defaultWidth?: number;
    defaultHeight?: number;
    defaultFps?: number;
    defaultWorkflowId?: WorkflowId;
    defaultThemePreset?: ThemeSkinPreset;
  }) =>
    apiFetch<{ collection: VideoCollection }>("/api/v1/collections", {
      method: "POST",
      body: JSON.stringify(body),
    }),

  updateCollection: (
    colId: string,
    patch: {
      name?: string;
      description?: string;
      color?: string;
      defaultWidth?: number;
      defaultHeight?: number;
      defaultFps?: number;
      defaultWorkflowId?: WorkflowId;
      defaultThemePreset?: ThemeSkinPreset;
    },
  ) =>
    apiFetch<{ collection: VideoCollection }>(
      `/api/v1/collections/${encodeURIComponent(colId)}`,
      {
        method: "PATCH",
        body: JSON.stringify(patch),
      },
    ),

  deleteCollection: (colId: string) =>
    apiFetch<{ ok: boolean; movedProjectIds: string[]; freedBytes: number }>(
      `/api/v1/collections/${encodeURIComponent(colId)}`,
      { method: "DELETE" },
    ),

  assignProjectCollection: (
    projectId: string,
    collectionId: string | null,
    episodeNumber?: number | null,
  ) =>
    apiFetch<{
      project: TimelineProject;
      collection: VideoCollection | null;
      sharedAssets: Record<string, MediaAsset>;
    }>(`/api/v1/projects/${encodeURIComponent(projectId)}/collection`, {
      method: "POST",
      body: JSON.stringify({ collectionId, ...(episodeNumber !== undefined ? { episodeNumber } : {}) }),
    }),

  promoteAssetToCollection: (projectId: string, assetId: string) =>
    apiFetch<{
      ok: boolean;
      asset: MediaAsset;
      project: TimelineProject;
      collection: VideoCollection;
      sharedAssets: Record<string, MediaAsset>;
    }>(
      `/api/v1/projects/${encodeURIComponent(projectId)}/assets/${encodeURIComponent(assetId)}/promote`,
      { method: "POST" },
    ),

  uploadProjectCover: (projectId: string, file: File, renderJobId?: string) => {
    const fd = new FormData();
    fd.append("file", file);
    const qs = renderJobId ? `?renderJobId=${encodeURIComponent(renderJobId)}` : "";
    return apiFetch<{
      ok: boolean;
      coverUrl: string | null;
      covers: VideoCoverItem[];
      project: TimelineProject;
      job?: RenderJob;
    }>(`/api/v1/projects/${encodeURIComponent(projectId)}/cover${qs}`, {
      method: "POST",
      body: fd,
    });
  },

  listProjectCovers: (projectId: string) =>
    apiFetch<{ coverUrl: string | null; covers: VideoCoverItem[] }>(
      `/api/v1/projects/${encodeURIComponent(projectId)}/covers`,
    ),

  addProjectCoverFile: (
    projectId: string,
    file: File,
    opts?: {
      label?: string;
      aspect?: CoverAspectRatio;
      width?: number;
      height?: number;
      isPrimary?: boolean;
      renderJobId?: string;
    },
  ) => {
    const fd = new FormData();
    fd.append("file", file);
    const qs = new URLSearchParams();
    if (opts?.label) qs.set("label", opts.label);
    if (opts?.aspect) qs.set("aspect", opts.aspect);
    if (opts?.width) qs.set("width", String(opts.width));
    if (opts?.height) qs.set("height", String(opts.height));
    if (opts?.isPrimary !== undefined) qs.set("isPrimary", opts.isPrimary ? "1" : "0");
    if (opts?.renderJobId) qs.set("renderJobId", opts.renderJobId);
    const q = qs.toString();
    return apiFetch<{
      ok: boolean;
      cover: VideoCoverItem;
      coverUrl: string | null;
      covers: VideoCoverItem[];
      project: TimelineProject;
    }>(`/api/v1/projects/${encodeURIComponent(projectId)}/covers${q ? `?${q}` : ""}`, {
      method: "POST",
      body: fd,
    });
  },

  updateProjectCover: (
    projectId: string,
    coverId: string,
    patch: { label?: string; aspect?: CoverAspectRatio; isPrimary?: boolean },
  ) =>
    apiFetch<{
      ok: boolean;
      cover: VideoCoverItem;
      coverUrl: string | null;
      covers: VideoCoverItem[];
      project: TimelineProject;
    }>(
      `/api/v1/projects/${encodeURIComponent(projectId)}/covers/${encodeURIComponent(coverId)}`,
      { method: "PATCH", body: JSON.stringify(patch) },
    ),

  deleteProjectCover: (projectId: string, coverId: string) =>
    apiFetch<{
      ok: boolean;
      deletedId: string;
      coverUrl: string | null;
      covers: VideoCoverItem[];
      project: TimelineProject;
    }>(
      `/api/v1/projects/${encodeURIComponent(projectId)}/covers/${encodeURIComponent(coverId)}`,
      { method: "DELETE" },
    ),

  updateProjectPublishCopy: (
    projectId: string,
    patch: { publishTitle?: string; publishBody?: string },
  ) =>
    apiFetch<{
      ok: boolean;
      publishTitle: string;
      publishBody: string;
      project: TimelineProject;
    }>(`/api/v1/projects/${encodeURIComponent(projectId)}/publish`, {
      method: "PATCH",
      body: JSON.stringify(patch),
    }),

  setProjectCover: (
    projectId: string,
    body: {
      coverUrl?: string | null;
      assetId?: string | null;
      label?: string;
      aspect?: CoverAspectRatio;
      width?: number;
      height?: number;
      isPrimary?: boolean;
      renderJobId?: string | null;
      clear?: boolean;
    },
  ) =>
    apiFetch<{
      ok: boolean;
      coverUrl: string | null;
      covers: VideoCoverItem[];
      project: TimelineProject;
      job?: RenderJob;
    }>(`/api/v1/projects/${encodeURIComponent(projectId)}/cover`, {
      method: "POST",
      body: JSON.stringify(body),
    }),

  deleteCollectionAsset: (colId: string, assetId: string) =>
    apiFetch<{
      ok: boolean;
      deletedAssetId: string;
      deletedName: string;
      fileRemoved: boolean;
      freedBytes: number;
      collection: VideoCollection;
      sharedAssets: Record<string, MediaAsset>;
    }>(
      `/api/v1/collections/${encodeURIComponent(colId)}/assets/${encodeURIComponent(assetId)}`,
      { method: "DELETE" },
    ),

  createProject: (body: {
    name: string;
    template?: "blank" | "demo";
    workflowId?: WorkflowId;
    brief?: string;
    width?: number;
    height?: number;
    fps?: number;
    durationInFrames?: number;
    collectionId?: string | null;
    episodeNumber?: number | null;
  }) =>
    apiFetch<{
      project: TimelineProject;
      collection?: VideoCollection | null;
      sharedAssets?: Record<string, MediaAsset>;
    }>("/api/v1/projects", {
      method: "POST",
      body: JSON.stringify(body),
    }),

  getProject: (id: string) =>
    apiFetch<{
      project: TimelineProject;
      collection?: VideoCollection | null;
      sharedAssets?: Record<string, MediaAsset>;
      history: HistoryEntry[];
      renderJobs: RenderJob[];
      comments: ReviewCommentItem[];
      handoffTasks: HandoffTaskItem[];
    }>(`/api/v1/projects/${encodeURIComponent(id)}`),

  deleteProject: (id: string) =>
    apiFetch<{ ok: boolean }>(`/api/v1/projects/${encodeURIComponent(id)}`, {
      method: "DELETE",
    }),

  cloneProject: (id: string, name?: string) =>
    apiFetch<{ project: TimelineProject }>(`/api/v1/projects/${encodeURIComponent(id)}/clone`, {
      method: "POST",
      body: JSON.stringify({ name }),
    }),

  importProject: (projectJson: unknown) =>
    apiFetch<{ project: TimelineProject }>("/api/v1/projects/import", {
      method: "POST",
      body: JSON.stringify(projectJson),
    }),

  applyOperation: (projectId: string, operation: TimelineOperation, toolName = "ui_edit") =>
    apiFetch<{ project: TimelineProject; entry: HistoryEntry }>(
      `/api/v1/projects/${encodeURIComponent(projectId)}/operations`,
      {
        method: "POST",
        headers: { "X-Studio-Actor": "human" },
        body: JSON.stringify({ operation, toolName, actor: "human" }),
      },
    ),

  undo: (projectId: string) =>
    apiFetch<{ project: TimelineProject; history: HistoryEntry[] }>(
      `/api/v1/projects/${encodeURIComponent(projectId)}/undo`,
      { method: "POST" },
    ),

  redo: (projectId: string) =>
    apiFetch<{ project: TimelineProject; history: HistoryEntry[] }>(
      `/api/v1/projects/${encodeURIComponent(projectId)}/redo`,
      { method: "POST" },
    ),

  // ── HyperFrames Composition, Guardrail Audit & FFmpeg Audio ────────────
  setComposition: (
    projectId: string,
    body: { html: string; css: string; script: string; runRuntimeAudit?: boolean },
  ) =>
    apiFetch<{
      project: TimelineProject;
      lint: HyperframesLintReport;
      runtimeAudit: { ok: boolean; runtimeErrors: string[]; checkedTimes: number[] } | null;
    }>(`/api/v1/projects/${encodeURIComponent(projectId)}/composition`, {
      method: "POST",
      headers: { "X-Studio-Actor": "human" },
      body: JSON.stringify(body),
    }),

  auditComposition: (projectId: string) =>
    apiFetch<{
      project: TimelineProject;
      lint: HyperframesLintReport;
      runtimeAudit: { ok: boolean; runtimeErrors: string[]; checkedTimes: number[] };
    }>(`/api/v1/projects/${encodeURIComponent(projectId)}/composition/audit`, {
      method: "POST",
    }),

  upsertAudioTrack: (projectId: string, track: AudioTrackItem) =>
    apiFetch<{ project: TimelineProject; track: AudioTrackItem }>(
      `/api/v1/projects/${encodeURIComponent(projectId)}/audio`,
      {
        method: "POST",
        headers: { "X-Studio-Actor": "human" },
        body: JSON.stringify(track),
      },
    ),

  deleteAudioTrack: (projectId: string, audioTrackId: string) =>
    apiFetch<{ project: TimelineProject }>(
      `/api/v1/projects/${encodeURIComponent(projectId)}/audio/${encodeURIComponent(audioTrackId)}`,
      {
        method: "DELETE",
        headers: { "X-Studio-Actor": "human" },
      },
    ),

  extractBeats: (
    projectId: string,
    body: { assetId: string; minIntervalSec?: number; maxBeats?: number },
  ) =>
    apiFetch<{
      beats: number[];
      estimatedBpm: number;
      durationSec: number;
      project: TimelineProject;
    }>(`/api/v1/projects/${encodeURIComponent(projectId)}/tools/extract-beats`, {
      method: "POST",
      headers: { "X-Studio-Actor": "human" },
      body: JSON.stringify(body),
    }),

  trimSilences: (
    projectId: string,
    body: { assetId: string; noiseDb?: number; minSilenceSec?: number; marginSec?: number },
  ) =>
    apiFetch<{
      trimmed: boolean;
      reason?: string;
      originalDurationSec: number;
      newDurationSec: number;
      removedSec: number;
      silenceCount: number;
      newAsset: MediaAsset | null;
      project: TimelineProject;
    }>(`/api/v1/projects/${encodeURIComponent(projectId)}/tools/trim-silences`, {
      method: "POST",
      headers: { "X-Studio-Actor": "human" },
      body: JSON.stringify(body),
    }),

  analyzeReferenceVideo: (projectId: string, assetId: string) =>
    apiFetch<ReferenceAnalysisResult>(
      `/api/v1/projects/${encodeURIComponent(projectId)}/tools/analyze-reference`,
      {
        method: "POST",
        headers: { "X-Studio-Actor": "human" },
        body: JSON.stringify({ assetId }),
      },
    ),

  restoreHistoryVersion: (projectId: string, version: number) =>
    apiFetch<{
      project: TimelineProject;
      entry: HistoryEntry;
      history: HistoryEntry[];
    }>(`/api/v1/projects/${encodeURIComponent(projectId)}/history/${version}/restore`, {
      method: "POST",
    }),

  listShareLinks: (projectId: string) =>
    apiFetch<{ shares: ShareLinkItem[] }>(
      `/api/v1/projects/${encodeURIComponent(projectId)}/shares`,
    ),

  createShareLink: (projectId: string, body?: { title?: string; allowComments?: boolean }) =>
    apiFetch<{ share: ShareLinkItem }>(
      `/api/v1/projects/${encodeURIComponent(projectId)}/shares`,
      { method: "POST", body: JSON.stringify(body ?? {}) },
    ),

  revokeShareLink: (projectId: string, token: string) =>
    apiFetch<{ ok: boolean }>(
      `/api/v1/projects/${encodeURIComponent(projectId)}/shares/${encodeURIComponent(token)}`,
      { method: "DELETE" },
    ),

  // ── Video Templates Library ─────────────────────────────────────────────
  listTemplates: (params?: { source?: string; category?: string; query?: string }) => {
    const qs = new URLSearchParams();
    if (params?.source) qs.set("source", params.source);
    if (params?.category) qs.set("category", params.category);
    if (params?.query) qs.set("query", params.query);
    return apiFetch<{ templates: VideoTemplateItem[] }>(
      `/api/v1/templates${qs.toString() ? `?${qs.toString()}` : ""}`,
    );
  },

  syncOfficialTemplates: () =>
    apiFetch<{ syncedCount: number; source: string; message: string }>(
      "/api/v1/templates/sync-official",
      { method: "POST" },
    ),

  applyTemplate: (projectId: string, slug: string, resizeCanvas = true) =>
    apiFetch<{ template: VideoTemplateItem; project: TimelineProject; entry: HistoryEntry }>(
      `/api/v1/projects/${encodeURIComponent(projectId)}/templates/apply`,
      { method: "POST", body: JSON.stringify({ slug, resizeCanvas }) },
    ),

  saveProjectAsTemplate: (
    projectId: string,
    body: { title: string; category?: string; description?: string; tags?: string[] },
  ) =>
    apiFetch<{ template: VideoTemplateItem }>(
      `/api/v1/projects/${encodeURIComponent(projectId)}/templates/save`,
      { method: "POST", body: JSON.stringify(body) },
    ),

  deleteCustomTemplate: (slug: string) =>
    apiFetch<{ ok: boolean }>(`/api/v1/templates/${encodeURIComponent(slug)}`, {
      method: "DELETE",
    }),

  // ── Shared Copilot <-> External MCP Agent Handoff Board ─────────────────
  listHandoffTasks: (projectId: string) =>
    apiFetch<{ tasks: HandoffTaskItem[] }>(
      `/api/v1/projects/${encodeURIComponent(projectId)}/handoff`,
    ),

  createHandoffTask: (
    projectId: string,
    body: {
      title: string;
      instruction: string;
      priority?: "high" | "normal" | "low";
      createdBy?: "copilot" | "human" | "client-review";
      timeSec?: number | null;
      xPercent?: number | null;
      yPercent?: number | null;
      templateSlug?: string | null;
      assetIds?: string[];
    },
  ) =>
    apiFetch<{ task: HandoffTaskItem; tasks: HandoffTaskItem[] }>(
      `/api/v1/projects/${encodeURIComponent(projectId)}/handoff`,
      { method: "POST", body: JSON.stringify(body) },
    ),

  updateHandoffTask: (
    projectId: string,
    taskId: string,
    patch: { status?: "open" | "in_progress" | "done"; resolutionNote?: string | null },
  ) =>
    apiFetch<{ task: HandoffTaskItem; tasks: HandoffTaskItem[] }>(
      `/api/v1/projects/${encodeURIComponent(projectId)}/handoff/${encodeURIComponent(taskId)}`,
      { method: "PATCH", body: JSON.stringify(patch) },
    ),

  deleteHandoffTask: (projectId: string, taskId: string) =>
    apiFetch<{ ok: boolean; tasks: HandoffTaskItem[] }>(
      `/api/v1/projects/${encodeURIComponent(projectId)}/handoff/${encodeURIComponent(taskId)}`,
      { method: "DELETE" },
    ),

  listComments: (projectId: string) =>
    apiFetch<{ comments: ReviewCommentItem[] }>(
      `/api/v1/projects/${encodeURIComponent(projectId)}/comments`,
    ),

  addComment: (
    projectId: string,
    body: { authorName?: string; timeSec: number; xPercent?: number; yPercent?: number; content: string },
  ) =>
    apiFetch<{ comment: ReviewCommentItem }>(
      `/api/v1/projects/${encodeURIComponent(projectId)}/comments`,
      { method: "POST", body: JSON.stringify(body) },
    ),

  setCommentResolved: (projectId: string, commentId: string, resolved: boolean) =>
    apiFetch<{ ok: boolean; comments: ReviewCommentItem[] }>(
      `/api/v1/projects/${encodeURIComponent(projectId)}/comments/${encodeURIComponent(commentId)}`,
      { method: "PATCH", body: JSON.stringify({ resolved }) },
    ),

  deleteComment: (projectId: string, commentId: string) =>
    apiFetch<{ ok: boolean; comments: ReviewCommentItem[] }>(
      `/api/v1/projects/${encodeURIComponent(projectId)}/comments/${encodeURIComponent(commentId)}`,
      { method: "DELETE" },
    ),

  getPublicShare: async (token: string): Promise<PublicSharePayload> => {
    const res = await fetch(`/api/public/share/${encodeURIComponent(token)}`);
    if (!res.ok) {
      const err = await res.json().catch(() => ({ error: res.statusText }));
      throw new Error(err.error || `HTTP ${res.status}`);
    }
    return res.json() as Promise<PublicSharePayload>;
  },

  postPublicComment: async (
    token: string,
    body: { authorName?: string; timeSec: number; xPercent?: number; yPercent?: number; content: string },
  ): Promise<{ comment: ReviewCommentItem }> => {
    const res = await fetch(`/api/public/share/${encodeURIComponent(token)}/comments`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({ error: res.statusText }));
      throw new Error(err.error || `HTTP ${res.status}`);
    }
    return res.json() as Promise<{ comment: ReviewCommentItem }>;
  },

  /** Automatically uses 10MB chunked upload for files > 20MB to stay well under Cloudflare 100MB cap */
  async uploadAsset(
    projectId: string,
    file: File,
    onProgress?: (pct: number) => void,
  ): Promise<{ asset: MediaAsset; project: TimelineProject }> {
    const CHUNK_THRESHOLD = 20 * 1024 * 1024;
    const CHUNK_SIZE = 10 * 1024 * 1024;

    if (file.size <= CHUNK_THRESHOLD) {
      const form = new FormData();
      form.append("file", file);
      onProgress?.(40);
      const res = await apiFetch<{ asset: MediaAsset; project: TimelineProject }>(
        `/api/v1/projects/${encodeURIComponent(projectId)}/assets`,
        {
          method: "POST",
          headers: { "X-Studio-Actor": "human" },
          body: form,
        },
      );
      onProgress?.(100);
      return res;
    }

    const uploadId = `up_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
    const totalChunks = Math.ceil(file.size / CHUNK_SIZE);
    for (let i = 0; i < totalChunks; i++) {
      const slice = file.slice(i * CHUNK_SIZE, Math.min(file.size, (i + 1) * CHUNK_SIZE));
      const buf = await slice.arrayBuffer();
      await apiFetch(
        `/api/v1/projects/${encodeURIComponent(projectId)}/assets/chunk?uploadId=${encodeURIComponent(uploadId)}&index=${i}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/octet-stream" },
          body: buf,
        },
      );
      onProgress?.(Math.round(((i + 1) / totalChunks) * 90));
    }

    const res = await apiFetch<{ asset: MediaAsset; project: TimelineProject }>(
      `/api/v1/projects/${encodeURIComponent(projectId)}/assets/chunk/complete`,
      {
        method: "POST",
        headers: { "X-Studio-Actor": "human" },
        body: JSON.stringify({
          uploadId,
          filename: file.name,
          mimeType: file.type,
          totalChunks,
        }),
      },
    );
    onProgress?.(100);
    return res;
  },

  importUrlAsset: (projectId: string, url: string, name?: string) =>
    apiFetch<{ asset: MediaAsset }>(
      `/api/v1/projects/${encodeURIComponent(projectId)}/assets/import-url`,
      {
        method: "POST",
        body: JSON.stringify({ url, name }),
      },
    ),

  deleteAsset: (projectId: string, assetId: string) =>
    apiFetch<{
      ok: boolean;
      deletedAssetId: string;
      deletedName: string;
      fileRemoved: boolean;
      freedBytes: number;
      project: TimelineProject;
    }>(
      `/api/v1/projects/${encodeURIComponent(projectId)}/assets/${encodeURIComponent(assetId)}`,
      {
        method: "DELETE",
        headers: { "X-Studio-Actor": "human" },
      },
    ),

  startRender: (
    projectId: string,
    body: {
      kind: "mp4" | "still" | "contact-sheet" | "jianying-draft";
      frame?: number;
      count?: number;
      codec?: "h264" | "h265" | "vp9-alpha";
      rateControl?: "crf" | "vbr";
      crf?: number;
      tenBit?: boolean;
      bitrateMbps?: number;
      maxrateMbps?: number;
      draftName?: string;
    },
  ) =>
    apiFetch<{ job: RenderJob }>(
      `/api/v1/projects/${encodeURIComponent(projectId)}/render`,
      {
        method: "POST",
        body: JSON.stringify(body),
      },
    ),

  listRenderVault: (opts?: {
    projectId?: string;
    collectionId?: string;
    kind?: "all" | "video" | "image" | "mp4" | "still" | "contact-sheet";
    includeIncomplete?: boolean;
    limit?: number;
  }) => {
    const qs = new URLSearchParams();
    if (opts?.projectId) qs.set("projectId", opts.projectId);
    if (opts?.collectionId) qs.set("collectionId", opts.collectionId);
    if (opts?.kind) qs.set("kind", opts.kind);
    if (opts?.includeIncomplete) qs.set("includeIncomplete", "1");
    if (opts?.limit) qs.set("limit", String(opts.limit));
    const q = qs.toString();
    return apiFetch<{
      items: RenderVaultItem[];
      totalBytes: number;
      counts: { all: number; video: number; image: number };
    }>(`/api/v1/renders${q ? `?${q}` : ""}`);
  },

  updateRenderItem: (jobId: string, patch: { title?: string; note?: string; coverUrl?: string | null }) =>
    apiFetch<{ job: RenderJob }>(`/api/v1/renders/${encodeURIComponent(jobId)}`, {
      method: "PATCH",
      body: JSON.stringify(patch),
    }),

  deleteRenderItem: (jobId: string) =>
    apiFetch<{ ok: boolean; id: string; freedBytes: number }>(
      `/api/v1/renders/${encodeURIComponent(jobId)}`,
      { method: "DELETE" },
    ),

  getRenderUploadConfig: () =>
    apiFetch<{
      chunkThresholdKb: number;
      chunkSizeKb: number;
      chunkThresholdBytes: number;
      chunkSizeBytes: number;
    }>("/api/v1/renders/upload-config"),

  retryRenderUpload: (jobId: string) =>
    apiFetch<{ job: RenderJob }>(`/api/v1/renders/${encodeURIComponent(jobId)}/retry-upload`, {
      method: "POST",
    }),

  cancelRenderUpload: (jobId: string, opts?: { deleteIfManual?: boolean }) =>
    apiFetch<{ ok: boolean; deleted: boolean; job?: RenderJob }>(
      `/api/v1/renders/${encodeURIComponent(jobId)}/cancel-upload`,
      {
        method: "POST",
        body: JSON.stringify(opts ?? {}),
      },
    ),

  uploadRenderFileChunked: async (opts: {
    file: File;
    projectId: string;
    jobId?: string;
    kind?: "mp4" | "still" | "contact-sheet";
    title?: string;
    note?: string;
    chunkThresholdKb?: number;
    chunkSizeKb?: number;
    signal?: AbortSignal;
    onProgress?: (p: RenderUploadProgress) => void;
  }): Promise<{ job: RenderJob }> => {
    const { file, projectId, onProgress, signal } = opts;
    const totalBytes = file.size;
    let thresholdKb = opts.chunkThresholdKb ?? 1024;
    let sizeKb = opts.chunkSizeKb ?? 1024;
    if (opts.chunkThresholdKb === undefined || opts.chunkSizeKb === undefined) {
      try {
        const cfg = await studioApi.getRenderUploadConfig();
        if (opts.chunkThresholdKb === undefined) thresholdKb = cfg.chunkThresholdKb;
        if (opts.chunkSizeKb === undefined) sizeKb = cfg.chunkSizeKb;
      } catch {}
    }
    const thresholdBytes = Math.max(256, thresholdKb) * 1024;
    const chunkSizeBytes = totalBytes <= thresholdBytes ? Math.max(1, totalBytes) : Math.max(256, sizeKb) * 1024;
    const totalChunks = Math.max(1, Math.ceil(totalBytes / chunkSizeBytes));

    const isNewManualUpload = !opts.jobId;
    let jobId = opts.jobId || "";
    let targetFilename = file.name;

    if (!jobId) {
      const initRes = await apiFetch<{ job: RenderJob }>("/api/v1/renders/manual/init", {
        method: "POST",
        body: JSON.stringify({
          projectId,
          kind: opts.kind,
          filename: file.name,
          totalBytes,
          totalChunks,
          chunkSizeBytes,
          title: opts.title,
          note: opts.note,
          source: "manual",
        }),
      });
      jobId = initRes.job.id;
      if (typeof initRes.job.params?.filename === "string" && initRes.job.params.filename) {
        targetFilename = initRes.job.params.filename;
      }
    }

    const uploadedSet = new Set<number>();
    let uploadedBytes = 0;
    try {
      const st = await apiFetch<{ uploadedIndices?: number[]; uploadedBytes?: number }>(
        `/api/v1/renders/${encodeURIComponent(jobId)}/chunk/status`,
      );
      for (const idx of st.uploadedIndices ?? []) uploadedSet.add(idx);
      uploadedBytes = Number(st.uploadedBytes || 0);
    } catch {}

    let uploadedChunks = uploadedSet.size;
    let sessionSentBytes = 0;
    const startMs = Date.now();
    const token = getSavedToken();

    onProgress?.({
      jobId,
      filename: file.name,
      percent: totalBytes > 0 ? Math.min(99, Math.round((uploadedBytes / totalBytes) * 100)) : 0,
      uploadedBytes,
      totalBytes,
      uploadedChunks,
      totalChunks,
      chunkSizeBytes,
      speedBps: 0,
      etaSec: 0,
    });

    const notifyCancelled = async () => {
      if (!jobId) return;
      await apiFetch(`/api/v1/renders/${encodeURIComponent(jobId)}/cancel-upload`, {
        method: "POST",
        body: JSON.stringify({ deleteIfManual: isNewManualUpload }),
      }).catch(() => {});
    };

    for (let i = 0; i < totalChunks; i++) {
      if (signal?.aborted) {
        await notifyCancelled();
        throw new Error("已手动取消上传");
      }
      if (uploadedSet.has(i)) continue;

      const start = i * chunkSizeBytes;
      const end = Math.min(totalBytes, start + chunkSizeBytes);
      const slice = file.slice(start, end);
      const len = end - start;

      let sent = false;
      let lastErr: Error | null = null;
      for (let attempt = 1; attempt <= 5; attempt++) {
        if (signal?.aborted) {
          await notifyCancelled();
          throw new Error("已手动取消上传");
        }
        try {
          const elapsedSec = Math.max(0.15, (Date.now() - startMs) / 1000);
          const speedBps = Math.round((sessionSentBytes + len) / elapsedSec);
          const nextUploadedBytes = Math.min(totalBytes, uploadedBytes + len);
          const etaSec = speedBps > 0 ? Math.ceil(Math.max(0, totalBytes - nextUploadedBytes) / speedBps) : 0;

          const qs = new URLSearchParams({
            index: String(i),
            totalChunks: String(totalChunks),
            totalBytes: String(totalBytes),
            uploadedBytes: String(nextUploadedBytes),
            speedBps: String(speedBps),
            etaSec: String(etaSec),
            filename: targetFilename,
            source: "manual",
            chunkSizeBytes: String(chunkSizeBytes),
          });
          const headers: Record<string, string> = { "Content-Type": "application/octet-stream" };
          if (token) headers.Authorization = `Bearer ${token}`;

          const res = await fetch(`/api/v1/renders/${encodeURIComponent(jobId)}/chunk?${qs.toString()}`, {
            method: "POST",
            headers,
            body: slice,
            signal,
          });
          if (!res.ok) throw new Error(`分片 ${i + 1}/${totalChunks} 上传失败 (HTTP ${res.status})`);
          sent = true;
          sessionSentBytes += len;
          uploadedBytes = nextUploadedBytes;
          uploadedChunks += 1;
          onProgress?.({
            jobId,
            filename: file.name,
            percent: totalBytes > 0 ? Math.min(99, Math.round((uploadedBytes / totalBytes) * 100)) : 99,
            uploadedBytes,
            totalBytes,
            uploadedChunks,
            totalChunks,
            chunkSizeBytes,
            speedBps,
            etaSec,
          });
          break;
        } catch (err) {
          if (signal?.aborted) {
            await notifyCancelled();
            throw new Error("已手动取消上传");
          }
          lastErr = err instanceof Error ? err : new Error(String(err));
          if (attempt < 5) {
            onProgress?.({
              jobId,
              filename: file.name,
              percent: totalBytes > 0 ? Math.min(99, Math.round((uploadedBytes / totalBytes) * 100)) : 0,
              uploadedBytes,
              totalBytes,
              uploadedChunks,
              totalChunks,
              chunkSizeBytes,
              speedBps: 0,
              etaSec: 0,
              retryingAttempt: attempt,
            });
            await new Promise((r) => setTimeout(r, Math.min(8000, attempt * 1500)));
          }
        }
      }
      if (!sent) {
        const errMsg = lastErr?.message || `分片 ${i + 1}/${totalChunks} 上传失败`;
        await apiFetch(`/api/v1/renders/${encodeURIComponent(jobId)}/upload-fail`, {
          method: "POST",
          body: JSON.stringify({
            error: errMsg,
            filename: targetFilename,
            totalBytes,
            uploadedBytes,
            uploadedChunks,
            totalChunks,
          }),
        }).catch(() => {});
        throw new Error(errMsg);
      }
    }

    const done = await apiFetch<{ job: RenderJob }>(
      `/api/v1/renders/${encodeURIComponent(jobId)}/chunk/complete`,
      {
        method: "POST",
        body: JSON.stringify({
          filename: targetFilename,
          totalBytes,
          totalChunks,
        }),
      },
    );
    onProgress?.({
      jobId,
      filename: file.name,
      percent: 100,
      uploadedBytes: totalBytes,
      totalBytes,
      uploadedChunks: totalChunks,
      totalChunks,
      chunkSizeBytes,
      speedBps: 0,
      etaSec: 0,
    });
    return done;
  },

  exportJianying: (
    projectId: string,
    body: { mode: "zip" | "local-worker"; draftName?: string; draftsDir?: string },
  ) =>
    apiFetch<{
      mode: "zip" | "local-worker";
      draftName?: string;
      zipFilename?: string;
      downloadUrl?: string;
      sizeBytes?: number;
      stats?: { videoSegments: number; audioSegments: number; textSegments: number };
      job?: RenderJob;
    }>(`/api/v1/projects/${encodeURIComponent(projectId)}/export/jianying`, {
      method: "POST",
      body: JSON.stringify(body),
    }),

  // ── Settings Center ─────────────────────────────────────────────────────
  getSettings: () =>
    apiFetch<{
      settings: StudioClientSettings;
      edgeVoices: Array<{ id: string; label: string; locale: string }>;
    }>("/api/v1/settings"),

  saveSettings: (patch: Record<string, unknown>) =>
    apiFetch<{ settings: StudioClientSettings }>("/api/v1/settings", {
      method: "PUT",
      body: JSON.stringify(patch),
    }),

  testSettings: (provider: string, overrides?: Record<string, unknown>) =>
    apiFetch<{ ok: boolean; latencyMs: number; message: string }>("/api/v1/settings/test", {
      method: "POST",
      body: JSON.stringify({ provider, overrides }),
    }),

  // ── Media & AI Production Tools ─────────────────────────────────────────
  ttsSynthesize: (
    projectId: string,
    body: {
      text: string;
      provider?: "edge" | "breezeblue" | "fish" | "openai";
      voice?: string;
      rate?: string;
      instructions?: string;
      model?: string;
      referenceId?: string;
      updateCaptions?: boolean;
      addToTimeline?: boolean;
      startFrame?: number;
    },
  ) =>
    apiFetch<{
      provider: string;
      asset: MediaAsset;
      durationSec: number;
      captionMode: string;
      captions: Array<{ text: string; startMs: number; endMs: number }>;
      project: TimelineProject;
    }>(`/api/v1/projects/${encodeURIComponent(projectId)}/tools/tts`, {
      method: "POST",
      headers: { "X-Studio-Actor": "human" },
      body: JSON.stringify(body),
    }),

  transcribeAsset: (
    projectId: string,
    body: { assetId: string; language?: string; updateCaptions?: boolean },
  ) =>
    apiFetch<{
      text: string;
      captions: Array<{ text: string; startMs: number; endMs: number }>;
      project: TimelineProject;
    }>(`/api/v1/projects/${encodeURIComponent(projectId)}/tools/transcribe`, {
      method: "POST",
      headers: { "X-Studio-Actor": "human" },
      body: JSON.stringify(body),
    }),

  captureWebpage: (
    projectId: string,
    body: {
      url: string;
      viewportWidth?: number;
      viewportHeight?: number;
      deviceScaleFactor?: number;
      fullPage?: boolean;
      selectors?: string[];
      name?: string;
    },
  ) =>
    apiFetch<{
      asset: MediaAsset;
      pageTitle: string;
      elements: Array<{
        selector: string;
        found: boolean;
        text?: string;
        centerXPercent?: number;
        centerYPercent?: number;
        widthPercent?: number;
        heightPercent?: number;
      }>;
      project: TimelineProject;
    }>(`/api/v1/projects/${encodeURIComponent(projectId)}/tools/capture-webpage`, {
      method: "POST",
      headers: { "X-Studio-Actor": "human" },
      body: JSON.stringify(body),
    }),

  searchStock: (body: {
    query: string;
    kind?: "image" | "video";
    provider?: "auto" | "pexels" | "pixabay";
    orientation?: "landscape" | "portrait" | "square";
    limit?: number;
  }) =>
    apiFetch<{
      items: Array<{
        id: string;
        provider: string;
        kind: "image" | "video";
        title: string;
        author: string;
        width: number;
        height: number;
        durationSec?: number;
        previewUrl: string;
        downloadUrl: string;
      }>;
      usedProviders: string[];
      warnings: string[];
    }>("/api/v1/tools/stock/search", {
      method: "POST",
      body: JSON.stringify(body),
    }),

  searchSfx: (body: { query: string; limit?: number; maxDurationSec?: number }) =>
    apiFetch<{
      items: Array<{
        id: string;
        name: string;
        author: string;
        durationSec: number;
        license: string;
        previewUrl: string;
      }>;
    }>("/api/v1/tools/sfx/search", {
      method: "POST",
      body: JSON.stringify(body),
    }),

  generateAiImage: (
    projectId: string,
    body: {
      prompt: string;
      provider?: "auto" | "openai" | "gemini";
      aspectRatio?: string;
      size?: string;
      name?: string;
    },
  ) =>
    apiFetch<{ task: AiMediaTask; asset: MediaAsset; project: TimelineProject }>(
      `/api/v1/projects/${encodeURIComponent(projectId)}/tools/ai-image`,
      {
        method: "POST",
        headers: { "X-Studio-Actor": "human" },
        body: JSON.stringify(body),
      },
    ),

  generateAiVideo: (
    projectId: string,
    body: {
      prompt: string;
      provider?: "auto" | "veo" | "kling" | "seedance";
      aspectRatio?: "16:9" | "9:16" | "1:1";
      durationSec?: number;
      imageUrl?: string;
    },
  ) =>
    apiFetch<{ task: AiMediaTask; webhookUrl: string }>(
      `/api/v1/projects/${encodeURIComponent(projectId)}/tools/ai-video`,
      {
        method: "POST",
        headers: { "X-Studio-Actor": "human" },
        body: JSON.stringify(body),
      },
    ),

  listAiMediaTasks: (projectId: string) =>
    apiFetch<{ tasks: AiMediaTask[] }>(
      `/api/v1/projects/${encodeURIComponent(projectId)}/ai-media-tasks`,
    ),

  pollAiMediaTask: (taskId: string) =>
    apiFetch<{ task: AiMediaTask }>(
      `/api/v1/ai-media-tasks/${encodeURIComponent(taskId)}?poll=1`,
    ),

  // ── SQLite Skill Knowledge Base ─────────────────────────────────────────
  listSkills: (params?: { category?: string; workflowId?: string; q?: string }) => {
    const qs = new URLSearchParams();
    if (params?.category) qs.set("category", params.category);
    if (params?.workflowId) qs.set("workflowId", params.workflowId);
    if (params?.q) qs.set("q", params.q);
    const suffix = qs.toString() ? `?${qs.toString()}` : "";
    return apiFetch<{ skills: SkillModuleItem[] }>(`/api/v1/skills${suffix}`);
  },

  createSkill: (body: {
    slug?: string;
    title: string;
    category: SkillModuleItem["category"];
    tier: SkillModuleItem["tier"];
    workflows: string[];
    sourceAttribution?: string;
    summary?: string;
    contentMd: string;
    priority?: number;
    enabled?: boolean;
  }) =>
    apiFetch<{ skill: SkillModuleItem }>("/api/v1/skills", {
      method: "POST",
      body: JSON.stringify(body),
    }),

  updateSkill: (
    slug: string,
    patch: Partial<Omit<SkillModuleItem, "slug" | "isBuiltin" | "updatedAt">>,
  ) =>
    apiFetch<{ skill: SkillModuleItem }>(`/api/v1/skills/${encodeURIComponent(slug)}`, {
      method: "PUT",
      body: JSON.stringify(patch),
    }),

  deleteSkill: (slug: string) =>
    apiFetch<{ ok: boolean }>(`/api/v1/skills/${encodeURIComponent(slug)}`, {
      method: "DELETE",
    }),

  resetBuiltinSkills: () =>
    apiFetch<{ ok: boolean; resetCount: number; skills: SkillModuleItem[] }>(
      "/api/v1/skills/reset-builtin",
      { method: "POST" },
    ),

  getMergedSkill: (workflowId: string, full = false) =>
    apiFetch<MergedSkillPreview>(
      `/api/v1/skills/merged/${encodeURIComponent(workflowId)}${full ? "?full=1" : ""}`,
    ),

  // ── Built-in Web AI Director Chat ───────────────────────────────────────
  getDirectorMessages: (projectId: string) =>
    apiFetch<{
      messages: DirectorMessageItem[];
      directorConfigured: boolean;
      directorModel: string;
    }>(`/api/v1/projects/${encodeURIComponent(projectId)}/director/messages`),

  clearDirectorMessages: (projectId: string) =>
    apiFetch<{ ok: boolean }>(
      `/api/v1/projects/${encodeURIComponent(projectId)}/director/messages`,
      { method: "DELETE" },
    ),

  async streamDirectorChat(
    projectId: string,
    message: string,
    onEvent: (ev: DirectorStreamEvent) => void,
  ): Promise<void> {
    const token = getSavedToken();
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (token) headers.Authorization = `Bearer ${token}`;

    const res = await fetch(
      `/api/v1/projects/${encodeURIComponent(projectId)}/director/chat`,
      {
        method: "POST",
        headers,
        body: JSON.stringify({ message }),
      },
    );
    if (!res.ok || !res.body) {
      const errBody = await res.json().catch(() => ({ error: res.statusText }));
      throw new Error(errBody.error || `HTTP ${res.status}`);
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        try {
          onEvent(JSON.parse(trimmed) as DirectorStreamEvent);
        } catch {}
      }
    }
    if (buffer.trim()) {
      try {
        onEvent(JSON.parse(buffer.trim()) as DirectorStreamEvent);
      } catch {}
    }
  },
};

export interface DirectorToolEventItem {
  id: string;
  toolName: string;
  status: "running" | "done" | "error";
  argsPreview?: string;
  resultPreview?: string;
}

export interface DirectorMessageItem {
  id: string;
  projectId: string;
  role: "user" | "assistant";
  content: string;
  toolEvents: DirectorToolEventItem[];
  createdAt: string;
}

export type DirectorStreamEvent =
  | { type: "status"; text: string }
  | { type: "tool_start"; event: DirectorToolEventItem }
  | { type: "tool_end"; event: DirectorToolEventItem }
  | { type: "assistant"; content: string; toolEvents: DirectorToolEventItem[] }
  | { type: "error"; error: string };

export interface SkillModuleItem {
  slug: string;
  title: string;
  category:
    | "shared-core"
    | "product-promo"
    | "talking-head"
    | "data-story"
    | "ai-drama"
    | "short-viral"
    | "video-recap"
    | "model-syntax"
    | "custom";
  tier: "core" | "deep";
  workflows: string[];
  sourceAttribution: string;
  summary: string;
  contentMd: string;
  priority: number;
  enabled: boolean;
  isBuiltin: boolean;
  updatedAt: string;
}

export interface MergedSkillPreview {
  workflowId: string;
  workflowName: string;
  markdown: string;
  coreModules: Array<{
    slug: string;
    title: string;
    category: string;
    sourceAttribution: string;
  }>;
  deepModules: Array<{
    slug: string;
    title: string;
    category: string;
    summary: string;
    sourceAttribution: string;
  }>;
  charCount: number;
}

export interface AiMediaTask {
  id: string;
  projectId: string;
  kind: "image" | "video";
  provider: string;
  externalTaskId: string | null;
  status: "queued" | "running" | "completed" | "failed";
  prompt: string;
  resultAssetId: string | null;
  resultUrl: string | null;
  error: string | null;
  createdAt: string;
  updatedAt: string;
}

export type ReasoningEffortLevel = "" | "off" | "low" | "medium" | "high" | "max";

export interface StudioClientSettings {
  director: {
    apiBase: string;
    apiKey: string;
    configured: boolean;
    model: string;
    maxSteps: number;
    reasoningEffort: ReasoningEffortLevel;
  };
  tts: {
    defaultProvider: "edge" | "breezeblue" | "fish" | "openai";
    edge: { defaultVoice: string; configured: boolean };
    breezeblue: {
      apiBase: string;
      apiKey: string;
      configured: boolean;
      defaultModel: string;
      defaultVoiceId: string;
      defaultInstructions: string;
    };
    fish: {
      apiBase: string;
      apiKey: string;
      configured: boolean;
      defaultReferenceId: string;
      defaultModel: string;
    };
    openai: {
      apiBase: string;
      apiKey: string;
      configured: boolean;
      ttsModel: string;
      ttsVoice: string;
      whisperModel: string;
    };
  };
  stock: {
    pexels: { apiKey: string; configured: boolean };
    pixabay: { apiKey: string; configured: boolean };
    freesound: { apiKey: string; configured: boolean };
  };
  aiMedia: {
    openaiImage: { apiBase: string; apiKey: string; configured: boolean; model: string };
    gemini: {
      apiBase: string;
      apiKey: string;
      configured: boolean;
      imageModel: string;
      veoModel: string;
    };
    kling: {
      apiBase: string;
      apiKey: string;
      accessKey: string;
      secretKey: string;
      configured: boolean;
      model: string;
    };
    seedance: { apiBase: string; apiKey: string; configured: boolean; model: string };
  };
  upload?: {
    chunkThresholdKb: number;
    chunkSizeKb: number;
  };
}

export interface ShareLinkItem {
  token: string;
  projectId: string;
  title: string;
  allowComments: boolean;
  createdAt: string;
  revokedAt: string | null;
}

export interface ReviewCommentItem {
  id: string;
  projectId: string;
  shareToken: string | null;
  authorName: string;
  timeSec: number;
  xPercent: number | null;
  yPercent: number | null;
  content: string;
  resolved: boolean;
  createdAt: string;
}

export interface ReferenceAnalysisResult {
  durationSec: number;
  width: number;
  height: number;
  fps: number;
  hasAudio: boolean;
  shotCount: number;
  shots: Array<{ index: number; startSec: number; endSec: number; durationSec: number; midSec: number }>;
  estimatedBpm: number;
  beats: number[];
  contactSheetUrl: string;
  blueprintMarkdown: string;
  project: TimelineProject;
}

export interface PublicSharePayload {
  share: { token: string; title: string; allowComments: boolean; createdAt: string };
  project: {
    id: string;
    name: string;
    version: number;
    meta: { width: number; height: number; fps: number; durationInFrames: number };
    beats: number[];
    audioPreviewTracks: Array<{
      id: string;
      url: string;
      startSec: number;
      trimStartSec: number;
      durationSec?: number;
      volume: number;
    }>;
  };
  completedRenders: Array<{ id: string; outputUrl: string; updatedAt: string }>;
  comments: ReviewCommentItem[];
}

export interface VideoTemplateItem {
  slug: string;
  title: string;
  source: "builtin-cn" | "hyperframes-registry" | "custom";
  category: string;
  aspectRatio: string;
  width: number;
  height: number;
  durationSec: number;
  tags: string[];
  description: string;
  variables?: Array<{ key: string; label: string; type: string; value: string }>;
  registryType: "block" | "component" | "example" | null;
  cachedAt: string | null;
  sourceUrl: string | null;
}

export interface HandoffTaskItem {
  id: string;
  projectId: string;
  title: string;
  instruction: string;
  priority: "high" | "normal" | "low";
  status: "open" | "in_progress" | "done";
  createdBy: "copilot" | "human" | "client-review";
  claimedBy: string | null;
  timeSec: number | null;
  xPercent: number | null;
  yPercent: number | null;
  templateSlug: string | null;
  assetIds: string[];
  resolutionNote: string | null;
  createdAt: string;
  updatedAt: string;
}

export function createStudioWebSocket(
  projectId: string,
  handlers: {
    onProject: (project: TimelineProject, entry?: HistoryEntry) => void;
    onRenderJob: (job: RenderJob) => void;
    onComment?: (comment: ReviewCommentItem) => void;
    onHandoff?: (tasks: HandoffTaskItem[]) => void;
    onStatusChange: (connected: boolean) => void;
  },
): () => void {
  let closed = false;
  let ws: WebSocket | null = null;
  let retryTimer: number | null = null;

  const connect = () => {
    if (closed) return;
    const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
    const token = getSavedToken();
    const params = new URLSearchParams({ projectId });
    if (token) params.set("token", token);
    ws = new WebSocket(`${proto}//${window.location.host}/ws?${params.toString()}`);

    ws.onopen = () => handlers.onStatusChange(true);
    ws.onclose = () => {
      handlers.onStatusChange(false);
      if (!closed) {
        retryTimer = window.setTimeout(connect, 2000);
      }
    };
    ws.onerror = () => {
      handlers.onStatusChange(false);
    };
    ws.onmessage = (evt) => {
      try {
        const msg = JSON.parse(evt.data);
        if (msg.type === "project.updated" && msg.project) {
          handlers.onProject(msg.project, msg.historyEntry);
        } else if (msg.type === "render.updated" && msg.job) {
          handlers.onRenderJob(msg.job);
        } else if (msg.type === "comment.added" && msg.comment) {
          handlers.onComment?.(msg.comment);
        } else if (msg.type === "handoff.updated" && Array.isArray(msg.tasks)) {
          handlers.onHandoff?.(msg.tasks);
        }
      } catch {
        // ignore non-json
      }
    };
  };

  connect();

  return () => {
    closed = true;
    if (retryTimer !== null) window.clearTimeout(retryTimer);
    ws?.close();
  };
}
