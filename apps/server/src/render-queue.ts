import path from "node:path";
import fs from "node:fs";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { bundle } from "@remotion/bundler";
import { renderMedia, renderStill, selectComposition } from "@remotion/renderer";
import type { RenderJob } from "@studio/schema";
import { config } from "./config.js";
import type { StudioStore } from "./db.js";
import type { RealtimeHub } from "./hub.js";

const execFileAsync = promisify(execFile);

export class RenderQueue {
  private bundlePromise: Promise<string> | null = null;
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

  private async ensureBundle(): Promise<string> {
    if (!this.bundlePromise) {
      this.bundlePromise = bundle({
        entryPoint: config.remotionEntryPath,
        webpackOverride: (cfg) => ({
          ...cfg,
          resolve: {
            ...cfg.resolve,
            extensionAlias: {
              ...(cfg.resolve?.extensionAlias ?? {}),
              ".js": [".ts", ".tsx", ".js"],
              ".mjs": [".mts", ".mjs"],
            },
          },
        }),
      }).catch((err) => {
        this.bundlePromise = null;
        throw err;
      });
    }
    return this.bundlePromise;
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

    try {
      const project = this.store.getProject(job.projectId);
      if (!project) {
        throw new Error(`Project "${job.projectId}" not found.`);
      }

      const serveUrl = await this.ensureBundle();
      this.updateJob(job.id, { progress: 12 });

      const internalAssetBase = `http://127.0.0.1:${config.port}`;
      const inputProps = {
        project,
        assetBaseUrl: internalAssetBase,
      };

      const composition = await selectComposition({
        serveUrl,
        id: "AgentVideoMain",
        inputProps,
      });

      if (job.kind === "mp4") {
        const videoCodec = String(job.params.codec || "h264") as
          | "h264"
          | "h265"
          | "vp9-alpha";
        const isAlphaWebm = videoCodec === "vp9-alpha";
        const ext = isAlphaWebm ? "webm" : "mp4";
        const crf =
          typeof job.params.crf === "number"
            ? job.params.crf
            : videoCodec === "h265"
              ? 20
              : isAlphaWebm
                ? 24
                : 18;
        const filename = `${project.id}-${videoCodec}-${job.id}.${ext}`;
        const outputPath = path.join(config.rendersDir, filename);

        await renderMedia({
          composition,
          serveUrl,
          codec: isAlphaWebm ? "vp9" : videoCodec,
          crf,
          ...(isAlphaWebm ? { pixelFormat: "yuva420p" as const, imageFormat: "png" as const } : {}),
          outputLocation: outputPath,
          inputProps,
          concurrency: config.remotionConcurrency,
          onProgress: ({ progress }) => {
            const pct = Math.min(99, Math.round(15 + progress * 84));
            this.updateJob(job.id, { progress: pct });
          },
        });

        const outputUrl = `/media/renders/${filename}`;
        this.updateJob(job.id, {
          status: "completed",
          progress: 100,
          outputPath,
          outputUrl,
          error: null,
        });
        return;
      }

      if (job.kind === "still") {
        const frame = Math.max(
          0,
          Math.min(
            composition.durationInFrames - 1,
            Math.round(Number(job.params.frame ?? 0)),
          ),
        );
        const filename = `${project.id}-f${frame}-${job.id}.png`;
        const outputPath = path.join(config.qaDir, filename);

        await renderStill({
          composition,
          serveUrl,
          output: outputPath,
          frame,
          imageFormat: "png",
          inputProps,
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
        const rawFrames = Array.isArray(job.params.frames)
          ? (job.params.frames as number[])
          : null;
        const count = Math.max(2, Math.min(8, Number(job.params.count ?? 8)));
        const maxFrame = Math.max(0, composition.durationInFrames - 1);
        const frames =
          rawFrames && rawFrames.length > 0
            ? rawFrames
                .slice(0, 8)
                .map((f) => Math.max(0, Math.min(maxFrame, Math.round(Number(f)))))
            : Array.from({ length: count }, (_, idx) =>
                count === 1 ? 0 : Math.round((idx / (count - 1)) * maxFrame),
              );

        const jobDir = path.join(config.qaDir, job.id);
        fs.mkdirSync(jobDir, { recursive: true });

        const frameFiles: string[] = [];
        const frameUrls: string[] = [];

        for (let i = 0; i < frames.length; i++) {
          const f = frames[i];
          const fname = `tile_${String(i).padStart(2, "0")}_f${f}.png`;
          const outFile = path.join(jobDir, fname);
          await renderStill({
            composition,
            serveUrl,
            output: outFile,
            frame: f,
            imageFormat: "png",
            scale: 0.5,
            inputProps,
          });
          frameFiles.push(outFile);
          frameUrls.push(`/media/qa/${job.id}/${fname}`);
          this.updateJob(job.id, {
            progress: Math.round(15 + ((i + 1) / frames.length) * 75),
          });
        }

        // Try tiling with system ffmpeg if available; otherwise publish first frame + manifest JSON
        const sheetName = `${project.id}-sheet-${job.id}.png`;
        const sheetPath = path.join(config.qaDir, sheetName);
        let tiledOk = false;

        try {
          const cols = Math.min(4, frames.length);
          const rows = Math.ceil(frames.length / cols);
          const inputs = frameFiles.flatMap((fp) => ["-i", fp]);
          const filter = `${frameFiles.map((_, idx) => `[${idx}:v]scale=480:-1[v${idx}]`).join(";")};${frameFiles
            .map((_, idx) => `[v${idx}]`)
            .join("")}concat=n=${frameFiles.length}:v=1:a=0,tile=${cols}x${rows}[out]`;

          await execFileAsync("ffmpeg", [
            "-y",
            ...inputs,
            "-filter_complex",
            filter,
            "-map",
            "[out]",
            "-frames:v",
            "1",
            sheetPath,
          ]);
          tiledOk = fs.existsSync(sheetPath);
        } catch {
          tiledOk = false;
        }

        const manifestPath = path.join(jobDir, "manifest.json");
        fs.writeFileSync(
          manifestPath,
          JSON.stringify(
            {
              projectId: project.id,
              frames,
              frameUrls,
              contactSheetUrl: tiledOk ? `/media/qa/${sheetName}` : null,
            },
            null,
            2,
          ),
        );

        this.updateJob(job.id, {
          status: "completed",
          progress: 100,
          outputPath: tiledOk ? sheetPath : manifestPath,
          outputUrl: tiledOk ? `/media/qa/${sheetName}` : `/media/qa/${job.id}/manifest.json`,
          error: null,
        });
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.updateJob(job.id, {
        status: "failed",
        error: msg,
      });
    }
  }
}
