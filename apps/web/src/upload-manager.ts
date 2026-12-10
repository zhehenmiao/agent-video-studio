import type { MediaAsset, TimelineProject } from "@studio/schema";
import { getSavedToken, type ServerInfo } from "./api";

export type UploadChannelKind = "lan" | "public" | "degraded-cf";

export type UploadItemStatus =
  | "queued"
  | "checking"
  | "uploading"
  | "retrying"
  | "verifying"
  | "done"
  | "failed";

export interface UploadProgressEvent {
  status: UploadItemStatus;
  percent: number;
  uploadedBytes: number;
  totalBytes: number;
  speedBps: number;
  etaSec: number | null;
  chunkIndex?: number;
  totalChunks?: number;
  retryAttempt?: number;
  maxRetries?: number;
  channel: UploadChannelKind;
  detail: string;
  error?: string;
}

export interface BatchChannelContext {
  activeBaseUrl: string; // "" means same-origin
  channel: UploadChannelKind;
  fallbackPublicUrl: string | null;
  consecutiveLanErrors: number;
}

const RESUME_STORAGE_KEY = "studio_resumable_uploads_v1";
const PROBE_CACHE_KEY = "studio_lan_probe_v1";
const FALLBACK_PUBLIC_KEY = "studio_fallback_public_url_v1";
const PROBE_TTL_MS = 5 * 60_000; // 5 minutes per session
const RESUME_TTL_MS = 6 * 60 * 60_000; // 6 hours

export const CHUNK_THRESHOLD_BYTES = 2 * 1024 * 1024; // > 2 MB uses resumable chunked upload
export const CHUNK_SIZE_BYTES = 3 * 1024 * 1024; // 3 MB per chunk (within 2-5 MB spec)
export const MAX_RETRIES = 5;
const RETRY_DELAYS_MS = [1000, 2000, 4000, 8000, 16000];
const STALL_WARN_MS = 4500; // < 5s guaranteed UI feedback
const STALL_ABORT_MS = 28_000; // abort completely stalled socket so retry kicks in

export function isPrivateLanHost(hostname: string): boolean {
  const h = hostname.toLowerCase();
  if (h === "localhost" || h === "127.0.0.1" || h === "::1" || h.endsWith(".local")) return true;
  if (/^10\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(h)) return true;
  if (/^192\.168\.\d{1,3}\.\d{1,3}$/.test(h)) return true;
  if (/^172\.(1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3}$/.test(h)) return true;
  return false;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function formatSpeed(bps: number): string {
  if (!Number.isFinite(bps) || bps <= 0) return "计算中...";
  if (bps < 1024) return `${Math.round(bps)} B/s`;
  if (bps < 1024 * 1024) return `${(bps / 1024).toFixed(1)} KB/s`;
  return `${(bps / (1024 * 1024)).toFixed(2)} MB/s`;
}

export function formatEta(sec: number | null): string {
  if (sec === null || !Number.isFinite(sec) || sec < 0) return "";
  if (sec < 60) return `剩余 ${Math.max(1, Math.round(sec))}s`;
  const m = Math.floor(sec / 60);
  const s = Math.round(sec % 60);
  return `剩余 ${m}m ${s}s`;
}

export interface ChannelProbeResult {
  currentChannel: "lan" | "public";
  lanBaseUrl: string | null;
  publicBaseUrl: string | null;
  lanReachable: "yes" | "no" | "mixed-blocked" | "unconfigured";
  probedAt: number;
  redirecting?: boolean;
}

export function getSavedFallbackPublicUrl(serverInfo: ServerInfo | null): string | null {
  try {
    const hash = window.location.hash || "";
    const m = hash.match(/via_cf=([^&]+)/);
    if (m?.[1]) {
      const decoded = decodeURIComponent(m[1]).replace(/\/+$/, "");
      if (/^https?:\/\//i.test(decoded)) {
        localStorage.setItem(FALLBACK_PUBLIC_KEY, decoded);
      }
      // Remove hash fragment cleanly without reload
      const cleanUrl = `${window.location.pathname}${window.location.search}`;
      window.history.replaceState(null, "", cleanUrl);
    }
  } catch {}

  const serverPub = serverInfo?.publicBaseUrl?.replace(/\/+$/, "") || "";
  if (serverPub && !isPrivateLanHost(safeHostname(serverPub))) {
    try {
      localStorage.setItem(FALLBACK_PUBLIC_KEY, serverPub);
    } catch {}
    return serverPub;
  }

  try {
    const stored = localStorage.getItem(FALLBACK_PUBLIC_KEY);
    if (stored && /^https?:\/\//i.test(stored)) return stored.replace(/\/+$/, "");
  } catch {}
  return null;
}

function safeHostname(urlStr: string): string {
  try {
    return new URL(urlStr).hostname;
  } catch {
    return "";
  }
}

export function buildLanSwitchUrl(lanBaseUrl: string): string {
  const cleanLan = lanBaseUrl.replace(/\/+$/, "");
  const suffix = `${window.location.pathname}${window.location.search}`;
  const via = !isPrivateLanHost(window.location.hostname)
    ? `#via_cf=${encodeURIComponent(window.location.origin)}`
    : "";
  return `${cleanLan}${suffix}${via}`;
}

/**
 * Dual-channel probe:
 * - On LAN host: immediately reports currentChannel="lan".
 * - On Public CF host with lanBaseUrl + preferLan:
 *   Checks 5-min sessionStorage cache; if stale, probes `${lanBaseUrl}/health` with 800ms timeout.
 *   If reachable -> top-level redirect to LAN entrance (zero mixed-content issues for uploads/APIs).
 *   If blocked by browser Mixed Content (HTTPS -> HTTP <120ms fail) -> marks "mixed-blocked" so UI offers 1-click LAN switch.
 *   If unreachable (timeout / outside dorm) -> caches 5 min and stays on CF tunnel seamlessly.
 */
export async function probeDualChannel(
  serverInfo: ServerInfo | null,
  options?: { forceReprobe?: boolean; autoRedirect?: boolean },
): Promise<ChannelProbeResult> {
  const fallbackPublic = getSavedFallbackPublicUrl(serverInfo);
  const lanBaseUrl = serverInfo?.lanBaseUrl?.replace(/\/+$/, "") || null;
  const preferLan = serverInfo?.preferLan !== false;
  const onLanNow = isPrivateLanHost(window.location.hostname);

  if (onLanNow) {
    return {
      currentChannel: "lan",
      lanBaseUrl: lanBaseUrl || window.location.origin,
      publicBaseUrl: fallbackPublic,
      lanReachable: "yes",
      probedAt: Date.now(),
    };
  }

  if (!lanBaseUrl) {
    return {
      currentChannel: "public",
      lanBaseUrl: null,
      publicBaseUrl: window.location.origin,
      lanReachable: "unconfigured",
      probedAt: Date.now(),
    };
  }

  // Respect 5-min session cache unless forced
  if (!options?.forceReprobe) {
    try {
      const raw = sessionStorage.getItem(PROBE_CACHE_KEY);
      if (raw) {
        const cached = JSON.parse(raw) as {
          lanBaseUrl: string;
          lanReachable: "yes" | "no" | "mixed-blocked";
          probedAt: number;
        };
        if (
          cached.lanBaseUrl === lanBaseUrl &&
          Date.now() - cached.probedAt < PROBE_TTL_MS
        ) {
          return {
            currentChannel: "public",
            lanBaseUrl,
            publicBaseUrl: window.location.origin,
            lanReachable: cached.lanReachable,
            probedAt: cached.probedAt,
          };
        }
      }
    } catch {}
  }

  const start = performance.now();
  let lanReachable: "yes" | "no" | "mixed-blocked" = "no";
  try {
    const res = await fetch(`${lanBaseUrl}/health`, {
      method: "GET",
      mode: "cors",
      cache: "no-store",
      signal: AbortSignal.timeout(850),
    });
    if (res.ok) {
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean };
      if (data.ok) {
        lanReachable = "yes";
      }
    }
  } catch {
    const elapsed = performance.now() - start;
    // Instant (<120ms) failure on HTTPS -> HTTP is typically browser Mixed Content / PNA block
    if (
      window.location.protocol === "https:" &&
      lanBaseUrl.toLowerCase().startsWith("http://") &&
      elapsed < 120
    ) {
      lanReachable = "mixed-blocked";
    } else {
      lanReachable = "no";
    }
  }

  const now = Date.now();
  try {
    sessionStorage.setItem(
      PROBE_CACHE_KEY,
      JSON.stringify({ lanBaseUrl, lanReachable, probedAt: now }),
    );
  } catch {}

  if (lanReachable === "yes" && preferLan && options?.autoRedirect !== false) {
    const target = buildLanSwitchUrl(lanBaseUrl);
    window.location.assign(target);
    return {
      currentChannel: "public",
      lanBaseUrl,
      publicBaseUrl: window.location.origin,
      lanReachable: "yes",
      probedAt: now,
      redirecting: true,
    };
  }

  return {
    currentChannel: "public",
    lanBaseUrl,
    publicBaseUrl: window.location.origin,
    lanReachable,
    probedAt: now,
  };
}

export function createBatchChannelContext(serverInfo: ServerInfo | null): BatchChannelContext {
  const onLan = isPrivateLanHost(window.location.hostname);
  const fallbackPublicUrl = onLan ? getSavedFallbackPublicUrl(serverInfo) : null;
  return {
    activeBaseUrl: "",
    channel: onLan ? "lan" : "public",
    fallbackPublicUrl,
    consecutiveLanErrors: 0,
  };
}

interface ResumableRecord {
  uploadId: string;
  chunkSize: number;
  totalChunks: number;
  createdAt: number;
}

function getFileFingerprint(projectId: string, file: File): string {
  return `${projectId}::${file.name}::${file.size}::${file.lastModified}`;
}

function readResumeStore(): Record<string, ResumableRecord> {
  try {
    const raw = localStorage.getItem(RESUME_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, ResumableRecord>;
    const now = Date.now();
    const cleaned: Record<string, ResumableRecord> = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (v && now - v.createdAt < RESUME_TTL_MS) cleaned[k] = v;
    }
    return cleaned;
  } catch {
    return {};
  }
}

function saveResumeRecord(fingerprint: string, rec: ResumableRecord) {
  try {
    const store = readResumeStore();
    store[fingerprint] = rec;
    localStorage.setItem(RESUME_STORAGE_KEY, JSON.stringify(store));
  } catch {}
}

function clearResumeRecord(fingerprint: string) {
  try {
    const store = readResumeStore();
    delete store[fingerprint];
    localStorage.setItem(RESUME_STORAGE_KEY, JSON.stringify(store));
  } catch {}
}

async function computeFileSha256(file: File): Promise<string | undefined> {
  // crypto.subtle is unavailable on plain HTTP non-localhost LAN origins; gracefully skip >100MB too
  if (typeof crypto === "undefined" || !crypto.subtle || file.size > 100 * 1024 * 1024) {
    return undefined;
  }
  try {
    const buf = await file.arrayBuffer();
    const digest = await crypto.subtle.digest("SHA-256", buf);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
  } catch {
    return undefined;
  }
}

interface XhrResult {
  status: number;
  text: string;
}

class NetworkUploadError extends Error {
  readonly retryable: boolean;
  readonly status?: number;
  constructor(message: string, retryable: boolean, status?: number) {
    super(message);
    this.retryable = retryable;
    this.status = status;
  }
}

function xhrSendWithWatchdog(opts: {
  method: "POST";
  url: string;
  body: FormData | ArrayBuffer | Blob;
  headers?: Record<string, string>;
  onBytesLoaded: (loaded: number) => void;
  onStallTick: (stalledSec: number) => void;
}): Promise<XhrResult> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    let lastActivityAt = Date.now();
    let settled = false;

    const cleanup = () => {
      window.clearInterval(watchdog);
    };

    const fail = (err: NetworkUploadError) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(err);
    };

    const watchdog = window.setInterval(() => {
      if (settled) return;
      const stalledMs = Date.now() - lastActivityAt;
      if (stalledMs >= STALL_ABORT_MS) {
        try {
          xhr.abort();
        } catch {}
        fail(
          new NetworkUploadError(
            `连接超时无响应（超过 ${Math.round(STALL_ABORT_MS / 1000)}s 无字节传输）`,
            true,
          ),
        );
      } else if (stalledMs >= STALL_WARN_MS) {
        opts.onStallTick(Math.round(stalledMs / 1000));
      }
    }, 1000);

    xhr.open(opts.method, opts.url, true);
    const token = getSavedToken();
    if (token) xhr.setRequestHeader("Authorization", `Bearer ${token}`);
    if (opts.headers) {
      for (const [k, v] of Object.entries(opts.headers)) {
        xhr.setRequestHeader(k, v);
      }
    }

    xhr.upload.onprogress = (ev) => {
      lastActivityAt = Date.now();
      opts.onBytesLoaded(ev.loaded);
    };
    xhr.upload.onload = () => {
      lastActivityAt = Date.now();
    };
    xhr.onreadystatechange = () => {
      if (xhr.readyState >= 2) lastActivityAt = Date.now();
    };

    xhr.onload = () => {
      if (settled) return;
      settled = true;
      cleanup();
      const status = xhr.status;
      const text = xhr.responseText || "";
      if (status >= 200 && status < 300) {
        resolve({ status, text });
        return;
      }
      let errMsg = `HTTP ${status}`;
      try {
        const j = JSON.parse(text) as { error?: string };
        if (j.error) errMsg = j.error;
      } catch {}
      const retryable = status === 0 || status === 408 || status === 429 || status >= 500;
      reject(new NetworkUploadError(errMsg, retryable, status));
    };

    xhr.onerror = () => {
      fail(new NetworkUploadError("网络连接中断（可能因网络抖动或隧道断开）", true, 0));
    };
    xhr.ontimeout = () => {
      fail(new NetworkUploadError("上传请求超时", true, 0));
    };
    xhr.onabort = () => {
      fail(new NetworkUploadError("上传连接被中止", true, 0));
    };

    xhr.send(opts.body);
  });
}

async function fetchJsonWithAuth<T>(
  baseUrl: string,
  pathStr: string,
  init: RequestInit = {},
  timeoutMs = 30_000,
): Promise<T> {
  const headers = new Headers(init.headers || {});
  const token = getSavedToken();
  if (token) headers.set("Authorization", `Bearer ${token}`);
  if (init.body && typeof init.body === "string" && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  const res = await fetch(`${baseUrl}${pathStr}`, {
    ...init,
    headers,
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) {
    let msg = `HTTP ${res.status}`;
    try {
      const j = (await res.json()) as { error?: string };
      if (j.error) msg = j.error;
    } catch {}
    const retryable = res.status === 408 || res.status === 429 || res.status >= 500;
    throw new NetworkUploadError(msg, retryable, res.status);
  }
  return res.json() as Promise<T>;
}

function sleepWithCountdown(
  ms: number,
  onTick: (remainSec: number) => void,
): Promise<void> {
  return new Promise((resolve) => {
    const end = Date.now() + ms;
    onTick(Math.ceil(ms / 1000));
    const iv = window.setInterval(() => {
      const rem = end - Date.now();
      if (rem <= 0) {
        window.clearInterval(iv);
        resolve();
      } else {
        onTick(Math.ceil(rem / 1000));
      }
    }, 500);
    window.setTimeout(() => {
      window.clearInterval(iv);
      resolve();
    }, ms);
  });
}

/**
 * Resumable, byte-progress, exponential-backoff auto-retrying asset uploader
 * with LAN -> CF Tunnel mid-batch auto-degrade.
 */
export async function uploadFileResumable(opts: {
  projectId: string;
  file: File;
  channelCtx: BatchChannelContext;
  onUpdate: (ev: UploadProgressEvent) => void;
  onChannelDegraded?: (fallbackUrl: string) => void;
}): Promise<{ asset: MediaAsset; project: TimelineProject }> {
  const { projectId, file, channelCtx, onUpdate, onChannelDegraded } = opts;
  const totalBytes = Math.max(1, file.size);

  // Rolling speed window
  let speedStartAt = Date.now();
  let speedStartBytes = 0;
  let smoothedSpeedBps = 0;

  const updateSpeed = (currentUploaded: number) => {
    const now = Date.now();
    const dt = (now - speedStartAt) / 1000;
    if (dt >= 0.4) {
      const delta = Math.max(0, currentUploaded - speedStartBytes);
      const instant = delta / dt;
      smoothedSpeedBps = smoothedSpeedBps > 0 ? smoothedSpeedBps * 0.65 + instant * 0.35 : instant;
      speedStartAt = now;
      speedStartBytes = currentUploaded;
    }
    const remaining = Math.max(0, totalBytes - currentUploaded);
    const etaSec = smoothedSpeedBps > 100 ? remaining / smoothedSpeedBps : null;
    return { speedBps: smoothedSpeedBps, etaSec };
  };

  const maybeDegradeLanToPublic = (err: unknown): boolean => {
    if (channelCtx.channel !== "lan" || !channelCtx.fallbackPublicUrl) return false;
    const isNetworkErr =
      !(err instanceof NetworkUploadError) || err.retryable || err.status === 0;
    if (!isNetworkErr) return false;

    channelCtx.consecutiveLanErrors += 1;
    if (channelCtx.consecutiveLanErrors >= 2) {
      channelCtx.activeBaseUrl = channelCtx.fallbackPublicUrl;
      channelCtx.channel = "degraded-cf";
      onChannelDegraded?.(channelCtx.fallbackPublicUrl);
      return true;
    }
    return false;
  };

  // ── Path A: Small file (<= 2 MB) -> Single XHR Multipart with real progress + 5x retry ─
  if (file.size <= CHUNK_THRESHOLD_BYTES) {
    let lastErr: Error | null = null;
    for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
      try {
        speedStartAt = Date.now();
        speedStartBytes = 0;
        onUpdate({
          status: "uploading",
          percent: 0,
          uploadedBytes: 0,
          totalBytes,
          speedBps: smoothedSpeedBps,
          etaSec: null,
          channel: channelCtx.channel,
          detail: attempt > 1 ? `第 ${attempt} 次重连上传中...` : "正在建立连接...",
        });

        const form = new FormData();
        form.append("file", file);
        const res = await xhrSendWithWatchdog({
          method: "POST",
          url: `${channelCtx.activeBaseUrl}/api/v1/projects/${encodeURIComponent(projectId)}/assets`,
          body: form,
          headers: { "X-Studio-Actor": "human" },
          onBytesLoaded: (loaded) => {
            const clamped = Math.min(totalBytes, loaded);
            const pct = Math.min(99, Math.round((clamped / totalBytes) * 100));
            const { speedBps, etaSec } = updateSpeed(clamped);
            const etaText = formatEta(etaSec);
            onUpdate({
              status: "uploading",
              percent: pct,
              uploadedBytes: clamped,
              totalBytes,
              speedBps,
              etaSec,
              channel: channelCtx.channel,
              detail: `${pct}% · ${formatSpeed(speedBps)}${etaText ? ` · ${etaText}` : ""}`,
            });
          },
          onStallTick: (stalledSec) => {
            onUpdate({
              status: "uploading",
              percent: Math.min(99, Math.round((speedStartBytes / totalBytes) * 100)),
              uploadedBytes: speedStartBytes,
              totalBytes,
              speedBps: 0,
              etaSec: null,
              channel: channelCtx.channel,
              detail: `网络较慢，等待服务器响应（已等待 ${stalledSec}s）...`,
            });
          },
        });

        channelCtx.consecutiveLanErrors = 0;
        const parsed = JSON.parse(res.text) as { asset: MediaAsset; project: TimelineProject };
        onUpdate({
          status: "done",
          percent: 100,
          uploadedBytes: totalBytes,
          totalBytes,
          speedBps: smoothedSpeedBps,
          etaSec: 0,
          channel: channelCtx.channel,
          detail: `已完成 · ${formatBytes(file.size)}`,
        });
        return parsed;
      } catch (err) {
        const e = err instanceof Error ? err : new Error(String(err));
        lastErr = e;
        const retryable = err instanceof NetworkUploadError ? err.retryable : true;
        const degraded = maybeDegradeLanToPublic(err);
        if (!retryable || attempt === MAX_RETRIES) {
          onUpdate({
            status: "failed",
            percent: 0,
            uploadedBytes: 0,
            totalBytes,
            speedBps: 0,
            etaSec: null,
            channel: channelCtx.channel,
            detail: `上传失败：${e.message}`,
            error: e.message,
          });
          throw e;
        }
        const delayMs = degraded ? 800 : RETRY_DELAYS_MS[Math.min(attempt - 1, RETRY_DELAYS_MS.length - 1)];
        await sleepWithCountdown(delayMs, (rem) => {
          onUpdate({
            status: "retrying",
            percent: 0,
            uploadedBytes: 0,
            totalBytes,
            speedBps: 0,
            etaSec: null,
            retryAttempt: attempt,
            maxRetries: MAX_RETRIES,
            channel: channelCtx.channel,
            detail: degraded
              ? `局域网断开，已切公网隧道，${rem}s 后继续（第 ${attempt}/${MAX_RETRIES} 次）`
              : `连接中断，第 ${attempt}/${MAX_RETRIES} 次重试（${rem}s 后）: ${e.message}`,
          });
        });
      }
    }
    throw lastErr ?? new Error("上传失败");
  }

  // ── Path B: Large file (> 2 MB) -> 3 MB Resumable Chunked Upload ─────────
  const fingerprint = getFileFingerprint(projectId, file);
  const existing = readResumeStore()[fingerprint];
  const chunkSize = existing?.chunkSize || CHUNK_SIZE_BYTES;
  const totalChunks = Math.ceil(file.size / chunkSize);
  const uploadId =
    existing && existing.totalChunks === totalChunks
      ? existing.uploadId
      : `up_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;

  saveResumeRecord(fingerprint, {
    uploadId,
    chunkSize,
    totalChunks,
    createdAt: Date.now(),
  });

  // 1. Check already-uploaded chunks on server (supports disconnect + page-refresh resume)
  onUpdate({
    status: "checking",
    percent: 0,
    uploadedBytes: 0,
    totalBytes,
    speedBps: 0,
    etaSec: null,
    totalChunks,
    channel: channelCtx.channel,
    detail: "检查断点续传进度...",
  });

  const uploadedSet = new Set<number>();
  const queryServerStatus = async () => {
    try {
      const status = await fetchJsonWithAuth<{
        uploadedIndices: number[];
        chunkSizes: Record<number, number>;
      }>(
        channelCtx.activeBaseUrl,
        `/api/v1/projects/${encodeURIComponent(projectId)}/assets/chunk/status?uploadId=${encodeURIComponent(uploadId)}`,
        { method: "GET" },
        15_000,
      );
      uploadedSet.clear();
      for (const idx of status.uploadedIndices || []) {
        const expectedLen = Math.min(chunkSize, file.size - idx * chunkSize);
        if (status.chunkSizes?.[idx] === expectedLen) {
          uploadedSet.add(idx);
        }
      }
    } catch {
      // If status check fails transiently, we'll still upload chunks with retry
    }
  };

  await queryServerStatus();

  const calcCommittedBytes = () => {
    let bytes = 0;
    for (const idx of uploadedSet) {
      bytes += Math.min(chunkSize, file.size - idx * chunkSize);
    }
    return bytes;
  };

  let committedBytes = calcCommittedBytes();
  speedStartAt = Date.now();
  speedStartBytes = committedBytes;

  if (uploadedSet.size > 0) {
    const pct = Math.min(98, Math.round((committedBytes / totalBytes) * 100));
    onUpdate({
      status: "uploading",
      percent: pct,
      uploadedBytes: committedBytes,
      totalBytes,
      speedBps: 0,
      etaSec: null,
      chunkIndex: uploadedSet.size,
      totalChunks,
      channel: channelCtx.channel,
      detail: `断点续传已跳过 ${uploadedSet.size}/${totalChunks} 个已完成分片 (${pct}%)`,
    });
  }

  // 2. Upload each missing chunk with real byte progress + stall watchdog + 5x exponential backoff
  for (let i = 0; i < totalChunks; i++) {
    if (uploadedSet.has(i)) continue;
    const startByte = i * chunkSize;
    const endByte = Math.min(file.size, startByte + chunkSize);
    const slice = file.slice(startByte, endByte);

    let chunkUploaded = false;
    let lastErr: Error | null = null;

    for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
      try {
        const chunkUrl =
          `${channelCtx.activeBaseUrl}/api/v1/projects/${encodeURIComponent(projectId)}/assets/chunk` +
          `?uploadId=${encodeURIComponent(uploadId)}&index=${i}&totalChunks=${totalChunks}&totalSize=${file.size}&filename=${encodeURIComponent(file.name)}`;

        await xhrSendWithWatchdog({
          method: "POST",
          url: chunkUrl,
          body: slice,
          headers: { "Content-Type": "application/octet-stream" },
          onBytesLoaded: (loadedInChunk) => {
            const curTotal = Math.min(totalBytes, committedBytes + loadedInChunk);
            const pct = Math.min(98, Math.round((curTotal / totalBytes) * 100));
            const { speedBps, etaSec } = updateSpeed(curTotal);
            const etaText = formatEta(etaSec);
            onUpdate({
              status: "uploading",
              percent: pct,
              uploadedBytes: curTotal,
              totalBytes,
              speedBps,
              etaSec,
              chunkIndex: i + 1,
              totalChunks,
              channel: channelCtx.channel,
              detail: `${pct}% · ${formatSpeed(speedBps)}${etaText ? ` · ${etaText}` : ""} · 分片 ${i + 1}/${totalChunks}`,
            });
          },
          onStallTick: (stalledSec) => {
            const pct = Math.min(98, Math.round((committedBytes / totalBytes) * 100));
            onUpdate({
              status: "uploading",
              percent: pct,
              uploadedBytes: committedBytes,
              totalBytes,
              speedBps: 0,
              etaSec: null,
              chunkIndex: i + 1,
              totalChunks,
              channel: channelCtx.channel,
              detail: `分片 ${i + 1}/${totalChunks} 等待响应（已等待 ${stalledSec}s）...`,
            });
          },
        });

        channelCtx.consecutiveLanErrors = 0;
        uploadedSet.add(i);
        committedBytes = calcCommittedBytes();
        chunkUploaded = true;
        break;
      } catch (err) {
        const e = err instanceof Error ? err : new Error(String(err));
        lastErr = e;
        const retryable = err instanceof NetworkUploadError ? err.retryable : true;
        const degraded = maybeDegradeLanToPublic(err);
        if (degraded) {
          // Re-check server chunk status over CF tunnel in case the chunk actually landed before LAN dropped
          await queryServerStatus();
          if (uploadedSet.has(i)) {
            committedBytes = calcCommittedBytes();
            chunkUploaded = true;
            break;
          }
        }
        if (!retryable || attempt === MAX_RETRIES) {
          const pct = Math.min(98, Math.round((committedBytes / totalBytes) * 100));
          onUpdate({
            status: "failed",
            percent: pct,
            uploadedBytes: committedBytes,
            totalBytes,
            speedBps: 0,
            etaSec: null,
            chunkIndex: i + 1,
            totalChunks,
            channel: channelCtx.channel,
            detail: `分片 ${i + 1}/${totalChunks} 失败：${e.message}`,
            error: e.message,
          });
          throw e;
        }
        const delayMs = degraded ? 800 : RETRY_DELAYS_MS[Math.min(attempt - 1, RETRY_DELAYS_MS.length - 1)];
        const pct = Math.min(98, Math.round((committedBytes / totalBytes) * 100));
        await sleepWithCountdown(delayMs, (rem) => {
          onUpdate({
            status: "retrying",
            percent: pct,
            uploadedBytes: committedBytes,
            totalBytes,
            speedBps: 0,
            etaSec: null,
            chunkIndex: i + 1,
            totalChunks,
            retryAttempt: attempt,
            maxRetries: MAX_RETRIES,
            channel: channelCtx.channel,
            detail: degraded
              ? `局域网断开，已切公网隧道继续分片 ${i + 1}/${totalChunks}（${rem}s 后）`
              : `分片 ${i + 1}/${totalChunks} 中断，第 ${attempt}/${MAX_RETRIES} 次重试（${rem}s 后）`,
          });
        });
      }
    }

    if (!chunkUploaded) {
      throw lastErr ?? new Error(`分片 ${i + 1}/${totalChunks} 上传失败`);
    }
  }

  // 3. Finalize & verify total size (+ optional SHA-256)
  onUpdate({
    status: "verifying",
    percent: 99,
    uploadedBytes: totalBytes,
    totalBytes,
    speedBps: smoothedSpeedBps,
    etaSec: 1,
    chunkIndex: totalChunks,
    totalChunks,
    channel: channelCtx.channel,
    detail: "服务端正在合并分片并校验完整性...",
  });

  const sha256 = await computeFileSha256(file);
  let finalizeErr: Error | null = null;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await fetchJsonWithAuth<{
        asset: MediaAsset;
        project: TimelineProject;
      }>(
        channelCtx.activeBaseUrl,
        `/api/v1/projects/${encodeURIComponent(projectId)}/assets/chunk/complete`,
        {
          method: "POST",
          headers: { "X-Studio-Actor": "human" },
          body: JSON.stringify({
            uploadId,
            filename: file.name,
            mimeType: file.type || "application/octet-stream",
            totalChunks,
            totalSize: file.size,
            ...(sha256 ? { sha256 } : {}),
          }),
        },
        120_000,
      );
      clearResumeRecord(fingerprint);
      onUpdate({
        status: "done",
        percent: 100,
        uploadedBytes: totalBytes,
        totalBytes,
        speedBps: smoothedSpeedBps,
        etaSec: 0,
        chunkIndex: totalChunks,
        totalChunks,
        channel: channelCtx.channel,
        detail: `已完成并校验通过 · ${formatBytes(file.size)}`,
      });
      return res;
    } catch (err) {
      const e = err instanceof Error ? err : new Error(String(err));
      finalizeErr = e;
      const retryable = err instanceof NetworkUploadError ? err.retryable : true;
      maybeDegradeLanToPublic(err);
      if (!retryable || attempt === 3) {
        onUpdate({
          status: "failed",
          percent: 99,
          uploadedBytes: totalBytes,
          totalBytes,
          speedBps: 0,
          etaSec: null,
          chunkIndex: totalChunks,
          totalChunks,
          channel: channelCtx.channel,
          detail: `合并校验失败：${e.message}`,
          error: e.message,
        });
        throw e;
      }
      await sleepWithCountdown(attempt * 1500, (rem) => {
        onUpdate({
          status: "retrying",
          percent: 99,
          uploadedBytes: totalBytes,
          totalBytes,
          speedBps: 0,
          etaSec: null,
          retryAttempt: attempt,
          maxRetries: 3,
          channel: channelCtx.channel,
          detail: `合并请求中断，第 ${attempt}/3 次重试（${rem}s 后）...`,
        });
      });
    }
  }
  throw finalizeErr ?? new Error("合并分片失败");
}
