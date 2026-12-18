import path from "node:path";
import fs from "node:fs";
import type { RenderJob } from "@studio/schema";
import { config } from "./config.js";
import type { StudioStore } from "./db.js";
import type { RealtimeHub } from "./hub.js";
import { renderHyperframesJob } from "./tools/hyperframes-engine.js";

/**
 * Pure HyperFrames + Independent FFmpeg Async Render Queue (Zero Remotion Dependency).
 * Supports 1080p / 2K / 4K H.264, H.265 (HEVC), VP9 Alpha WebM, single PNG still, and 4x2 QA contact sheets.
 */
export class RenderQueue {
  private activeCount = 0;
  private lastWorkerSeenAt = 0;
  private lastWorkerName: string | null = null;

  constructor(
    private readonly store: StudioStore,
    private readonly hub: RealtimeHub,
  ) {}

  recordWorkerHeartbeat(workerName: string) {
    this.lastWorkerSeenAt = Date.now();
    this.lastWorkerName = workerName;
  }

  getWorkerStatus() {
    const online = Date.now() - this.lastWorkerSeenAt < 45_000;
    return {
      online,
      workerName: online ? this.lastWorkerName : null,
      lastSeenAt: this.lastWorkerSeenAt ? new Date(this.lastWorkerSeenAt).toISOString() : null,
      renderMode: config.renderMode,
    };
  }

  enqueue(
    projectId: string,
    kind: RenderJob["kind"],
    params: Record<string, unknown> = {},
  ): RenderJob {
    const job = this.store.createRenderJob(projectId, kind, params);
    this.hub.broadcastRenderJob(job);
    if (config.renderMode === "local") {
      void this.pump();
    } else if (config.renderMode === "hybrid" && !this.getWorkerStatus().online) {
      void this.pump();
    }
    return job;
  }

  private async pump() {
    if (this.activeCount >= config.renderConcurrency) return;
    const queued = this.store.listQueuedJobs();
    if (queued.length === 0) return;

    const job = queued[0];
    this.activeCount++;
    try {
      await this.executeJob(job);
    } finally {
      this.activeCount--;
      void this.pump();
    }
  }

  private updateJob(
    jobId: string,
    patch: Parameters<StudioStore["updateRenderJob"]>[1],
  ) {
    const updated = this.store.updateRenderJob(jobId, patch);
    if (updated) this.hub.broadcastRenderJob(updated);
  }

  private async executeJob(job: RenderJob) {
    this.updateJob(job.id, { status: "running", progress: 2 });
    const tempDir = path.join(config.qaDir, `_tmp_${job.id}`);

    try {
      const project = this.store.getProjectForRender(job.projectId);
      if (!project) {
        throw new Error(`Project "${job.projectId}" not found.`);
      }

      if (job.kind === "jianying-draft") {
        throw new Error("直写本机剪映草稿任务需由本机 Windows Worker (npm run worker) 领取执行。");
      }

      const internalBase = `http://127.0.0.1:${config.port}`;
      const tokenSuffix = config.apiToken ? `&token=${encodeURIComponent(config.apiToken)}` : "";
      const previewUrl = `${internalBase}/api/v1/projects/${encodeURIComponent(project.id)}/preview.html?render=1${tokenSuffix}`;

      const resolveAssetLocalPath = (assetId: string) => {
        const asset = project.assets[assetId];
        return asset?.localPath && fs.existsSync(asset.localPath) ? asset.localPath : null;
      };

      if (job.kind === "mp4") {
        const videoCodec = String(job.params.codec || "h264") as "h264" | "h265" | "vp9-alpha";
        const ext = videoCodec === "vp9-alpha" ? "webm" : "mp4";
        const crf = typeof job.params.crf === "number" ? job.params.crf : undefined;
        const tenBit = videoCodec === "h265" && Boolean(job.params.tenBit);
        const rateControl =
          job.params.rateControl === "vbr" || job.params.rateControl === "crf"
            ? job.params.rateControl
            : undefined;
        const parseBitrateMbps = (val: unknown): number | undefined => {
          if (typeof val === "number" && Number.isFinite(val) && val > 0) return val >= 500 ? val / 1000 : val;
          if (typeof val === "string") {
            const m = val.trim().match(/^(\d+(?:\.\d+)?)\s*([mMkK])?$/);
            if (m) {
              const num = Number(m[1]);
              const unit = (m[2] || "").toLowerCase();
              if (num > 0) return unit === "k" ? num / 1000 : unit === "m" ? num : num >= 500 ? num / 1000 : num;
            }
          }
          return undefined;
        };
        const bitrateMbps =
          parseBitrateMbps(job.params.bitrateMbps) ??
          (typeof job.params.bitrateKbps === "number" && job.params.bitrateKbps > 0
            ? job.params.bitrateKbps / 1000
            : undefined) ??
          parseBitrateMbps(job.params.videoBitrate);
        const maxrateMbps = parseBitrateMbps(job.params.maxrateMbps);
        const filename = `${project.id}-${project.meta.width}x${project.meta.height}-${videoCodec}-${job.id}.${ext}`;
        const outputPath = path.join(config.rendersDir, filename);

        const handleWebglDetected = (info: {
          webglMode: "hardware-gpu" | "software-gl";
          webglRenderer: string;
        }) => {
          this.updateJob(job.id, {
            params: {
              webglMode: info.webglMode,
              webglRenderer: info.webglRenderer,
              ...(info.webglMode === "software-gl"
                ? { softwareGlWarning: "software-gl (无 GPU，SwiftShader 软件渲染速度较慢)" }
                : {}),
            },
          });
        };

        await renderHyperframesJob({
          project,
          previewUrl,
          kind: "mp4",
          outputPath,
          tempDir,
          codec: videoCodec,
          crf,
          tenBit,
          rateControl,
          bitrateMbps,
          maxrateMbps,
          resolveAssetLocalPath,
          onProgress: (pct) => this.updateJob(job.id, { progress: Math.min(99, pct) }),
          onWebglDetected: handleWebglDetected,
        });

        this.updateJob(job.id, {
          status: "completed",
          progress: 100,
          outputPath,
          outputUrl: `/media/renders/${filename}`,
          error: null,
        });
        return;
      }

      if (job.kind === "still") {
        const frame = Math.max(0, Math.round(Number(job.params.frame ?? 0)));
        const filename = `${project.id}-f${frame}-${job.id}.png`;
        const outputPath = path.join(config.qaDir, filename);

        await renderHyperframesJob({
          project,
          previewUrl,
          kind: "still",
          frame,
          outputPath,
          tempDir,
          resolveAssetLocalPath,
          onWebglDetected: (info) =>
            this.updateJob(job.id, {
              params: {
                webglMode: info.webglMode,
                webglRenderer: info.webglRenderer,
                ...(info.webglMode === "software-gl"
                  ? { softwareGlWarning: "software-gl (无 GPU，SwiftShader 软件渲染速度较慢)" }
                  : {}),
              },
            }),
        });

        this.updateJob(job.id, {
          status: "completed",
          progress: 100,
          outputPath,
          outputUrl: `/media/qa/${filename}`,
          error: null,
        });
        return;
      }

      if (job.kind === "contact-sheet") {
        const count = Math.max(1, Math.min(16, Number(job.params.count ?? 8)));
        const frames = Array.isArray(job.params.frames)
          ? (job.params.frames as number[])
          : undefined;
        const timestampsSec = Array.isArray(job.params.timestampsSec)
          ? (job.params.timestampsSec as number[])
          : undefined;
        const filename = `${project.id}-sheet-${job.id}.png`;
        const outputPath = path.join(config.qaDir, filename);

        await renderHyperframesJob({
          project,
          previewUrl,
          kind: "contact-sheet",
          count,
          frames,
          timestampsSec,
          outputPath,
          tempDir,
          resolveAssetLocalPath,
          onProgress: (pct) => this.updateJob(job.id, { progress: Math.min(99, pct) }),
          onWebglDetected: (info) =>
            this.updateJob(job.id, {
              params: {
                webglMode: info.webglMode,
                webglRenderer: info.webglRenderer,
                ...(info.webglMode === "software-gl"
                  ? { softwareGlWarning: "software-gl (无 GPU，SwiftShader 软件渲染速度较慢)" }
                  : {}),
              },
            }),
        });

        this.updateJob(job.id, {
          status: "completed",
          progress: 100,
          outputPath,
          outputUrl: `/media/qa/${filename}`,
          error: null,
        });
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.updateJob(job.id, { status: "failed", error: msg });
    } finally {
      try {
        fs.rmSync(tempDir, { recursive: true, force: true });
      } catch {}
    }
  }
}
