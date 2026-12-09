import type {
  HistoryEntry,
  MediaAsset,
  RenderJob,
  TimelineOperation,
  TimelineProject,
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
  cardCount: number;
}

export interface ProjectSummary {
  id: string;
  name: string;
  description: string;
  version: number;
  width: number;
  height: number;
  fps: number;
  durationInFrames: number;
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

  listProjects: () => apiFetch<{ projects: ProjectSummary[] }>("/api/v1/projects"),

  createProject: (body: {
    name: string;
    template?: "blank" | "demo";
    width?: number;
    height?: number;
    fps?: number;
    durationInFrames?: number;
  }) =>
    apiFetch<{ project: TimelineProject }>("/api/v1/projects", {
      method: "POST",
      body: JSON.stringify(body),
    }),

  getProject: (id: string) =>
    apiFetch<{
      project: TimelineProject;
      history: HistoryEntry[];
      renderJobs: RenderJob[];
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

  startRender: (
    projectId: string,
    body: { kind: "mp4" | "still" | "contact-sheet"; frame?: number; count?: number },
  ) =>
    apiFetch<{ job: RenderJob }>(
      `/api/v1/projects/${encodeURIComponent(projectId)}/render`,
      {
        method: "POST",
        body: JSON.stringify(body),
      },
    ),
};

export function createStudioWebSocket(
  projectId: string,
  handlers: {
    onProject: (project: TimelineProject, entry?: HistoryEntry) => void;
    onRenderJob: (job: RenderJob) => void;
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
