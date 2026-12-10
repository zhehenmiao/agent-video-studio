import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type { Actor, MediaAsset, TimelineProject } from "@studio/schema";
import { config } from "../config.js";
import type { StudioStore } from "../db.js";
import type { RealtimeHub } from "../hub.js";

const execFileAsync = promisify(execFile);

export function sanitizeAssetFilename(name: string): string {
  return name.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 120) || "file.bin";
}

export function inferAssetKindFromMeta(
  mimeType: string,
  filename: string,
): MediaAsset["kind"] {
  const lower = `${mimeType} ${filename}`.toLowerCase();
  if (lower.includes("model/gltf") || /\.(glb|gltf)$/.test(lower)) return "model";
  if (lower.includes("video") || /\.(mp4|webm|mov|mkv)$/.test(lower)) return "video";
  if (lower.includes("audio") || /\.(mp3|wav|m4a|ogg|aac|flac)$/.test(lower)) return "audio";
  return "image";
}

/**
 * Probes media duration / dimensions via ffprobe when available (Docker / Linux),
 * safely falling back to undefined on hosts without global ffmpeg (e.g. dev Windows).
 */
export async function probeMediaFile(filePath: string): Promise<{
  durationSec?: number;
  width?: number;
  height?: number;
}> {
  try {
    const { stdout } = await execFileAsync(
      "ffprobe",
      [
        "-v",
        "error",
        "-print_format",
        "json",
        "-show_format",
        "-show_streams",
        filePath,
      ],
      { timeout: 10_000 },
    );
    const parsed = JSON.parse(stdout) as {
      format?: { duration?: string };
      streams?: Array<{ width?: number; height?: number; duration?: string }>;
    };
    const durationRaw =
      parsed.format?.duration ?? parsed.streams?.find((s) => s.duration)?.duration;
    const durationSec = durationRaw ? Number(durationRaw) : undefined;
    const videoStream = parsed.streams?.find((s) => s.width && s.height);
    return {
      durationSec: Number.isFinite(durationSec) && durationSec! > 0 ? Number(durationSec!.toFixed(2)) : undefined,
      width: videoStream?.width,
      height: videoStream?.height,
    };
  } catch {
    return {};
  }
}

/** Estimate MP3 duration cleanly when ffprobe is unavailable (Edge-TTS outputs 48kbps mono MP3). */
export function estimateMp3DurationSec(bytes: number, kbps = 48): number {
  if (bytes <= 0) return 1;
  return Math.max(0.5, Number(((bytes * 8) / (kbps * 1000)).toFixed(2)));
}

export async function saveBufferAsProjectAsset(params: {
  store: StudioStore;
  hub: RealtimeHub;
  projectId: string;
  buffer: Buffer;
  filename: string;
  displayName?: string;
  mimeType: string;
  kind?: MediaAsset["kind"];
  durationSec?: number;
  width?: number;
  height?: number;
  actor?: Actor;
  toolName?: string;
}): Promise<{ asset: MediaAsset; project: TimelineProject }> {
  const safeName = sanitizeAssetFilename(params.filename);
  const assetId = `asset_${Date.now().toString(36)}_${crypto.randomBytes(3).toString("hex")}`;
  const storedName = `${assetId}_${safeName}`;
  const destPath = path.join(config.assetsDir, storedName);
  fs.writeFileSync(destPath, params.buffer);

  const probed = await probeMediaFile(destPath);
  const asset: MediaAsset = {
    id: assetId,
    name: params.displayName || params.filename,
    kind: params.kind ?? inferAssetKindFromMeta(params.mimeType, safeName),
    url: `/media/assets/${storedName}`,
    localPath: destPath,
    mimeType: params.mimeType,
    sizeBytes: params.buffer.length,
    durationSec: params.durationSec ?? probed.durationSec,
    width: params.width ?? probed.width,
    height: params.height ?? probed.height,
    createdAt: new Date().toISOString(),
  };

  const applied = params.store.applyOperation(
    params.projectId,
    { type: "asset.upsert", asset },
    params.actor ?? "agent",
    params.toolName ?? "asset_save",
  );
  params.hub.broadcastProject(applied.project, applied.entry);
  return { asset, project: applied.project };
}
