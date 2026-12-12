import type { MediaAsset, TimelineProject, VideoCollection } from "@studio/schema";
import { getSavedToken } from "./api";

export type UploadItemStatus =
  | "queued"
  | "checking"
  | "uploading"
  | "retrying"
  | "verifying"
  | "done"
  | "cancelled"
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
  detail: string;
  error?: string;
}

const RESUME_STORAGE_KEY = "studio_resumable_uploads_v1";
const RESUME_TTL_MS = 6 * 60 * 60_000; // 6 hours

/**
 * Centralized chunked upload configuration (single source of truth).
 * 512 KB chunks take ~5.5s at ~93 KB/s over HTTP/2 tunnel, avoiding long stalls
 * and bounding mid-chunk disconnect retransmission to <= 512 KB.
 */
export const UPLOAD_CHUNK_CONFIG = {
  chunkThresholdBytes: 512 * 1024, // > 512 KB uses resumable chunked upload
  chunkSizeBytes: 512 * 1024, // 512 KB per chunk
  maxConcurrency: 1, // strictly serial on thin uplinks so retries never compete for bandwidth
  maxRetries: 5,
  retryDelaysMs: [1000, 2000, 4000, 8000, 16000] as const,
  stallWarnMs: 4500, // < 5s guaranteed UI feedback
  stallAbortMs: 28_000, // abort completely stalled socket so retry kicks in
} as const;

export const CHUNK_THRESHOLD_BYTES = UPLOAD_CHUNK_CONFIG.chunkThresholdBytes;
export const CHUNK_SIZE_BYTES = UPLOAD_CHUNK_CONFIG.chunkSizeBytes;
export const MAX_RETRIES = UPLOAD_CHUNK_CONFIG.maxRetries;
const RETRY_DELAYS_MS = UPLOAD_CHUNK_CONFIG.retryDelaysMs;
const STALL_WARN_MS = UPLOAD_CHUNK_CONFIG.stallWarnMs;
const STALL_ABORT_MS = UPLOAD_CHUNK_CONFIG.stallAbortMs;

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

export class UploadCancelledError extends Error {
  constructor(message = "已手动取消上传") {
    super(message);
    this.name = "UploadCancelledError";
  }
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
  signal?: AbortSignal;
  onBytesLoaded: (loaded: number) => void;
  onStallTick: (stalledSec: number) => void;
}): Promise<XhrResult> {
  return new Promise((resolve, reject) => {
    if (opts.signal?.aborted) {
      reject(new UploadCancelledError());
      return;
    }
    const xhr = new XMLHttpRequest();
    let lastActivityAt = Date.now();
    let settled = false;

    const onSignalAbort = () => {
      if (settled) return;
      settled = true;
      cleanup();
      try {
        xhr.abort();
      } catch {}
      reject(new UploadCancelledError());
    };

    const cleanup = () => {
      window.clearInterval(watchdog);
      opts.signal?.removeEventListener("abort", onSignalAbort);
    };

    opts.signal?.addEventListener("abort", onSignalAbort, { once: true });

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
  const res = await fetch(pathStr, {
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
  signal?: AbortSignal,
): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new UploadCancelledError());
      return;
    }
    const end = Date.now() + ms;
    onTick(Math.ceil(ms / 1000));
    const onAbort = () => {
      window.clearInterval(iv);
      window.clearTimeout(to);
      reject(new UploadCancelledError());
    };
    signal?.addEventListener("abort", onAbort, { once: true });
    const iv = window.setInterval(() => {
      const rem = end - Date.now();
      if (rem <= 0) {
        window.clearInterval(iv);
        window.clearTimeout(to);
        signal?.removeEventListener("abort", onAbort);
        resolve();
      } else {
        onTick(Math.ceil(rem / 1000));
      }
    }, 500);
    const to = window.setTimeout(() => {
      window.clearInterval(iv);
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
  });
}

/**
 * Resumable, byte-progress, exponential-backoff auto-retrying asset uploader.
 */
export async function uploadFileResumable(opts: {
  projectId: string;
  collectionId?: string | null;
  file: File;
  signal?: AbortSignal;
  onUpdate: (ev: UploadProgressEvent) => void;
}): Promise<{
  asset: MediaAsset;
  project?: TimelineProject;
  collection?: VideoCollection;
  sharedAssets?: Record<string, MediaAsset>;
}> {
  const { projectId, collectionId, file, signal, onUpdate } = opts;
  const checkCancelled = () => {
    if (signal?.aborted) throw new UploadCancelledError();
  };
  checkCancelled();
  const endpointBase = collectionId
    ? `/api/v1/collections/${encodeURIComponent(collectionId)}/assets`
    : `/api/v1/projects/${encodeURIComponent(projectId)}/assets`;
  const scopeKey = collectionId ? `col:${collectionId}` : projectId;
  const totalBytes = Math.max(1, file.size);

  let speedStartAt = Date.now();
  let speedStartBytes = 0;
  let smoothedSpeedBps = 0;

  const updateSpeed = (currentUploaded: number) => {
    const now = Date.now();
    const dt = (now - speedStartAt) / 1000;
    if (dt >= 0.25) {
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

  // Path A: Small file (<= 2 MB) -> Single XHR Multipart with real progress + 5x retry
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
          detail: attempt > 1 ? `第 ${attempt} 次重连上传中...` : "正在建立连接...",
        });

        const form = new FormData();
        form.append("file", file);
        const res = await xhrSendWithWatchdog({
          method: "POST",
          url: endpointBase,
          body: form,
          headers: { "X-Studio-Actor": "human" },
          signal,
          onBytesLoaded: (loaded) => {
            const clamped = Math.min(totalBytes, loaded);
            const pct = Math.min(99.5, Number(((clamped / totalBytes) * 100).toFixed(1)));
            const { speedBps, etaSec } = updateSpeed(clamped);
            const etaText = formatEta(etaSec);
            onUpdate({
              status: "uploading",
              percent: pct,
              uploadedBytes: clamped,
              totalBytes,
              speedBps,
              etaSec,
              detail: `${pct.toFixed(1)}% · ${formatSpeed(speedBps)}${etaText ? ` · ${etaText}` : ""}`,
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
              detail: `网络较慢，等待服务器响应（已等待 ${stalledSec}s）...`,
            });
          },
        });

        const parsed = JSON.parse(res.text) as {
          asset: MediaAsset;
          project?: TimelineProject;
          collection?: VideoCollection;
          sharedAssets?: Record<string, MediaAsset>;
        };
        onUpdate({
          status: "done",
          percent: 100,
          uploadedBytes: totalBytes,
          totalBytes,
          speedBps: smoothedSpeedBps,
          etaSec: 0,
          detail: `已完成 · ${formatBytes(file.size)}`,
        });
        return parsed;
      } catch (err) {
        if (err instanceof UploadCancelledError || signal?.aborted) {
          onUpdate({
            status: "cancelled",
            percent: 0,
            uploadedBytes: 0,
            totalBytes,
            speedBps: 0,
            etaSec: null,
            detail: "已手动取消上传",
          });
          throw err instanceof UploadCancelledError ? err : new UploadCancelledError();
        }
        const e = err instanceof Error ? err : new Error(String(err));
        lastErr = e;
        const retryable = err instanceof NetworkUploadError ? err.retryable : true;
        if (!retryable || attempt === MAX_RETRIES) {
          onUpdate({
            status: "failed",
            percent: 0,
            uploadedBytes: 0,
            totalBytes,
            speedBps: 0,
            etaSec: null,
            detail: `上传失败：${e.message}`,
            error: e.message,
          });
          throw e;
        }
        const delayMs = RETRY_DELAYS_MS[Math.min(attempt - 1, RETRY_DELAYS_MS.length - 1)];
        await sleepWithCountdown(
          delayMs,
          (rem) => {
            onUpdate({
              status: "retrying",
              percent: 0,
              uploadedBytes: 0,
              totalBytes,
              speedBps: 0,
              etaSec: null,
              retryAttempt: attempt,
              maxRetries: MAX_RETRIES,
              detail: `连接中断，第 ${attempt}/${MAX_RETRIES} 次重试（${rem}s 后）: ${e.message}`,
            });
          },
          signal,
        );
      }
    }
    throw lastErr ?? new Error("上传失败");
  }

  // Path B: Large file (> 512 KB) -> 512 KB Resumable Serial Chunked Upload
  const fingerprint = getFileFingerprint(scopeKey, file);
  const existing = readResumeStore()[fingerprint];
  const chunkSize =
    existing && existing.chunkSize === CHUNK_SIZE_BYTES ? existing.chunkSize : CHUNK_SIZE_BYTES;
  const totalChunks = Math.ceil(file.size / chunkSize);
  const uploadId =
    existing && existing.chunkSize === chunkSize && existing.totalChunks === totalChunks
      ? existing.uploadId
      : `up_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;

  saveResumeRecord(fingerprint, {
    uploadId,
    chunkSize,
    totalChunks,
    createdAt: Date.now(),
  });

  onUpdate({
    status: "checking",
    percent: 0,
    uploadedBytes: 0,
    totalBytes,
    speedBps: 0,
    etaSec: null,
    totalChunks,
    detail: "检查断点续传进度...",
  });

  const uploadedSet = new Set<number>();
  try {
    const status = await fetchJsonWithAuth<{
      uploadedIndices: number[];
      chunkSizes: Record<number, number>;
    }>(
      `${endpointBase}/chunk/status?uploadId=${encodeURIComponent(uploadId)}`,
      { method: "GET" },
      15_000,
    );
    for (const idx of status.uploadedIndices || []) {
      const expectedLen = Math.min(chunkSize, file.size - idx * chunkSize);
      if (status.chunkSizes?.[idx] === expectedLen) {
        uploadedSet.add(idx);
      }
    }
  } catch {}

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
      detail: `断点续传已跳过 ${uploadedSet.size}/${totalChunks} 个已完成分片 (${pct}%)`,
    });
  }

  for (let i = 0; i < totalChunks; i++) {
    checkCancelled();
    if (uploadedSet.has(i)) continue;
    const startByte = i * chunkSize;
    const endByte = Math.min(file.size, startByte + chunkSize);
    const slice = file.slice(startByte, endByte);

    let chunkUploaded = false;
    let lastErr: Error | null = null;

    for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
      checkCancelled();
      try {
        const chunkUrl =
          `${endpointBase}/chunk` +
          `?uploadId=${encodeURIComponent(uploadId)}&index=${i}&totalChunks=${totalChunks}&totalSize=${file.size}&filename=${encodeURIComponent(file.name)}`;

        await xhrSendWithWatchdog({
          method: "POST",
          url: chunkUrl,
          body: slice,
          headers: { "Content-Type": "application/octet-stream" },
          signal,
          onBytesLoaded: (loadedInChunk) => {
            const curTotal = Math.min(totalBytes, committedBytes + loadedInChunk);
            const pct = Math.min(99.0, Number(((curTotal / totalBytes) * 100).toFixed(1)));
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
              detail: `${pct.toFixed(1)}% · ${formatSpeed(speedBps)}${etaText ? ` · ${etaText}` : ""} · 片 ${i + 1}/${totalChunks}`,
            });
          },
          onStallTick: (stalledSec) => {
            const pct = Math.min(99.0, Number(((committedBytes / totalBytes) * 100).toFixed(1)));
            onUpdate({
              status: "uploading",
              percent: pct,
              uploadedBytes: committedBytes,
              totalBytes,
              speedBps: 0,
              etaSec: null,
              chunkIndex: i + 1,
              totalChunks,
              detail: `分片 ${i + 1}/${totalChunks} 等待响应（已等待 ${stalledSec}s）...`,
            });
          },
        });

        uploadedSet.add(i);
        committedBytes = calcCommittedBytes();
        chunkUploaded = true;
        break;
      } catch (err) {
        if (err instanceof UploadCancelledError || signal?.aborted) {
          const pct = Math.min(98, Math.round((committedBytes / totalBytes) * 100));
          onUpdate({
            status: "cancelled",
            percent: pct,
            uploadedBytes: committedBytes,
            totalBytes,
            speedBps: 0,
            etaSec: null,
            chunkIndex: i + 1,
            totalChunks,
            detail: `已手动取消（已传 ${uploadedSet.size}/${totalChunks} 片，可随时继续）`,
          });
          throw err instanceof UploadCancelledError ? err : new UploadCancelledError();
        }
        const e = err instanceof Error ? err : new Error(String(err));
        lastErr = e;
        const retryable = err instanceof NetworkUploadError ? err.retryable : true;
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
            detail: `分片 ${i + 1}/${totalChunks} 失败：${e.message}`,
            error: e.message,
          });
          throw e;
        }
        const delayMs = RETRY_DELAYS_MS[Math.min(attempt - 1, RETRY_DELAYS_MS.length - 1)];
        const pct = Math.min(98, Math.round((committedBytes / totalBytes) * 100));
        await sleepWithCountdown(
          delayMs,
          (rem) => {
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
              detail: `分片 ${i + 1}/${totalChunks} 中断，第 ${attempt}/${MAX_RETRIES} 次重试（${rem}s 后）`,
            });
          },
          signal,
        );
      }
    }

    if (!chunkUploaded) {
      throw lastErr ?? new Error(`分片 ${i + 1}/${totalChunks} 上传失败`);
    }
  }

  onUpdate({
    status: "verifying",
    percent: 99,
    uploadedBytes: totalBytes,
    totalBytes,
    speedBps: smoothedSpeedBps,
    etaSec: 1,
    chunkIndex: totalChunks,
    totalChunks,
    detail: "服务端正在合并分片并校验完整性...",
  });

  const sha256 = await computeFileSha256(file);
  let finalizeErr: Error | null = null;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await fetchJsonWithAuth<{
        asset: MediaAsset;
        project?: TimelineProject;
        collection?: VideoCollection;
        sharedAssets?: Record<string, MediaAsset>;
      }>(
        `${endpointBase}/chunk/complete`,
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
        detail: `已完成并校验通过 · ${formatBytes(file.size)}`,
      });
      return res;
    } catch (err) {
      const e = err instanceof Error ? err : new Error(String(err));
      finalizeErr = e;
      const retryable = err instanceof NetworkUploadError ? err.retryable : true;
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
          detail: `合并请求中断，第 ${attempt}/3 次重试（${rem}s 后）...`,
        });
      });
    }
  }
  throw finalizeErr ?? new Error("合并分片失败");
}
