import fs from "node:fs";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type { TimelineProject } from "@studio/schema";

const execFileAsync = promisify(execFile);

let cachedFfmpegPath: string | null = null;

/**
 * Resolves FFmpeg binary reliably across Docker Linux (system ffmpeg)
 * and local Windows PCs (bundled ffmpeg-static with zero manual install).
 */
export async function resolveFfmpegBin(): Promise<string> {
  if (cachedFfmpegPath) return cachedFfmpegPath;

  // 1. Prefer ffmpeg-static when available so Windows hosts without system ffmpeg always work
  try {
    const mod = (await import("ffmpeg-static")) as unknown as { default?: string | null };
    const candidate = mod.default;
    if (typeof candidate === "string" && candidate && fs.existsSync(candidate)) {
      cachedFfmpegPath = candidate;
      return candidate;
    }
  } catch {
    // fallback to PATH
  }

  // 2. Fallback to system ffmpeg in PATH (Docker Debian bookworm-slim has apt ffmpeg)
  cachedFfmpegPath = "ffmpeg";
  return "ffmpeg";
}

/**
 * Extracts strong musical beat timestamps (in seconds) from an audio file using FFmpeg
 * PCM energy onset detection (zero Python/librosa dependency, runs in ~150ms).
 */
export async function extractAudioBeats(
  audioPath: string,
  options?: { minIntervalSec?: number; maxBeats?: number },
): Promise<{ beats: number[]; estimatedBpm: number; durationSec: number }> {
  if (!fs.existsSync(audioPath)) {
    throw new Error(`音频文件不存在: ${audioPath}`);
  }
  const ffmpeg = await resolveFfmpegBin();
  const sampleRate = 8000;
  const { stdout } = await execFileAsync(
    ffmpeg,
    [
      "-v",
      "error",
      "-i",
      audioPath,
      "-ac",
      "1",
      "-ar",
      String(sampleRate),
      "-f",
      "s16le",
      "pipe:1",
    ],
    { encoding: "buffer", maxBuffer: 64 * 1024 * 1024, timeout: 25_000 },
  );

  const pcm = stdout as unknown as Buffer;
  const totalSamples = Math.floor(pcm.length / 2);
  const durationSec = Number((totalSamples / sampleRate).toFixed(2));
  if (totalSamples < sampleRate * 0.2) {
    return { beats: [0], estimatedBpm: 120, durationSec };
  }

  // Compute 50ms RMS energy windows (20 windows/sec)
  const winSize = Math.floor(sampleRate * 0.05);
  const energies: number[] = [];
  for (let off = 0; off + winSize <= totalSamples; off += winSize) {
    let sumSq = 0;
    for (let i = 0; i < winSize; i++) {
      const sample = pcm.readInt16LE((off + i) * 2) / 32768;
      sumSq += sample * sample;
    }
    energies.push(Math.sqrt(sumSq / winSize));
  }

  // Compute onset flux (positive energy jump) & local adaptive threshold
  const flux: number[] = energies.map((e, i) => (i === 0 ? 0 : Math.max(0, e - energies[i - 1])));
  const minIntervalWindows = Math.max(4, Math.round((options?.minIntervalSec ?? 0.32) / 0.05));
  const maxBeats = options?.maxBeats ?? 120;

  const beats: number[] = [];
  let lastBeatWin = -minIntervalWindows;

  for (let i = 2; i < flux.length - 1; i++) {
    if (i - lastBeatWin < minIntervalWindows) continue;
    const localStart = Math.max(0, i - 16);
    const localEnd = Math.min(flux.length, i + 16);
    let localAvg = 0;
    for (let k = localStart; k < localEnd; k++) localAvg += flux[k];
    localAvg /= Math.max(1, localEnd - localStart);

    const isPeak = flux[i] >= flux[i - 1] && flux[i] >= flux[i + 1];
    if (isPeak && flux[i] > Math.max(0.015, localAvg * 1.65)) {
      beats.push(Number((i * 0.05).toFixed(2)));
      lastBeatWin = i;
      if (beats.length >= maxBeats) break;
    }
  }

  // Estimate BPM from median inter-beat interval
  let estimatedBpm = 120;
  if (beats.length >= 3) {
    const diffs: number[] = [];
    for (let i = 1; i < beats.length; i++) {
      const d = beats[i] - beats[i - 1];
      if (d >= 0.3 && d <= 1.2) diffs.push(d);
    }
    if (diffs.length > 0) {
      diffs.sort((a, b) => a - b);
      const med = diffs[Math.floor(diffs.length / 2)];
      estimatedBpm = Math.round(60 / med);
    }
  }

  return { beats, estimatedBpm, durationSec };
}

/**
 * Independent FFmpeg Multi-Track Audio Mixer (Guardrail #2):
 * Mixes all enabled project.audioTracks (voice / bgm / sfx) with exact millisecond adelay,
 * automatic >=30ms fade-in/fade-out anti-pop envelopes, per-track volume, and -14 LUFS loudness normalization.
 */
export async function mixProjectAudioWithFfmpeg(params: {
  project: TimelineProject;
  outputWavPath: string;
  resolveAssetLocalPath: (assetId: string) => string | null;
}): Promise<{ hasAudio: boolean; trackCount: number; outputWavPath: string | null }> {
  const activeTracks = (params.project.audioTracks ?? []).filter((t) => !t.muted);
  const resolved: Array<{
    filePath: string;
    startSec: number;
    durationSec?: number;
    trimStartSec: number;
    volume: number;
    fadeInSec: number;
    fadeOutSec: number;
  }> = [];

  for (const t of activeTracks) {
    const fp = params.resolveAssetLocalPath(t.assetId);
    if (!fp || !fs.existsSync(fp)) continue;
    resolved.push({
      filePath: fp,
      startSec: Math.max(0, t.startSec ?? 0),
      durationSec: t.durationSec,
      trimStartSec: Math.max(0, t.trimStartSec ?? 0),
      volume: Math.max(0, Math.min(2, t.volume ?? 1)),
      fadeInSec: Math.max(0.03, t.fadeInSec ?? 0.03),
      fadeOutSec: Math.max(0.03, t.fadeOutSec ?? 0.03),
    });
  }

  if (resolved.length === 0) {
    return { hasAudio: false, trackCount: 0, outputWavPath: null };
  }

  const totalSec = Math.max(
    1,
    params.project.meta.durationInFrames / Math.max(1, params.project.meta.fps),
  );
  const ffmpeg = await resolveFfmpegBin();

  const inputs: string[] = [];
  const filterChains: string[] = [];
  const mixLabels: string[] = [];

  resolved.forEach((tr, idx) => {
    inputs.push("-i", tr.filePath);
    const maxPlayDur = Math.max(0.1, totalSec - tr.startSec);
    const clipDur = tr.durationSec ? Math.min(tr.durationSec, maxPlayDur) : maxPlayDur;
    const fadeIn = Math.min(tr.fadeInSec, clipDur * 0.4);
    const fadeOut = Math.min(tr.fadeOutSec, clipDur * 0.4);
    const fadeOutStart = Math.max(0, clipDur - fadeOut);
    const delayMs = Math.round(tr.startSec * 1000);

    const chainParts = [
      `atrim=start=${tr.trimStartSec.toFixed(3)}:duration=${clipDur.toFixed(3)}`,
      `asetpts=PTS-STARTPTS`,
      `aresample=48000`,
      `aformat=channel_layouts=stereo`,
      `volume=${tr.volume.toFixed(3)}`,
      `afade=t=in:st=0:d=${fadeIn.toFixed(3)}`,
      `afade=t=out:st=${fadeOutStart.toFixed(3)}:d=${fadeOut.toFixed(3)}`,
    ];
    if (delayMs > 0) {
      chainParts.push(`adelay=${delayMs}|${delayMs}`);
    }
    filterChains.push(`[${idx}:a]${chainParts.join(",")}[a${idx}]`);
    mixLabels.push(`[a${idx}]`);
  });

  // Pad to exact project duration and normalize to -14 LUFS broadcast/web standard
  const mixExpr =
    mixLabels.length === 1
      ? `${mixLabels[0]}apad=whole_dur=${totalSec.toFixed(3)},atrim=0:${totalSec.toFixed(3)},loudnorm=I=-14:TP=-1.5:LRA=11[aout]`
      : `${mixLabels.join("")}amix=inputs=${mixLabels.length}:duration=longest:normalize=0:dropout_transition=0,apad=whole_dur=${totalSec.toFixed(3)},atrim=0:${totalSec.toFixed(3)},loudnorm=I=-14:TP=-1.5:LRA=11[aout]`;

  filterChains.push(mixExpr);

  fs.mkdirSync(path.dirname(params.outputWavPath), { recursive: true });
  await execFileAsync(
    ffmpeg,
    [
      "-y",
      ...inputs,
      "-filter_complex",
      filterChains.join(";"),
      "-map",
      "[aout]",
      "-ar",
      "48000",
      "-ac",
      "2",
      "-c:a",
      "pcm_s16le",
      params.outputWavPath,
    ],
    { timeout: 60_000 },
  );

  return {
    hasAudio: true,
    trackCount: resolved.length,
    outputWavPath: params.outputWavPath,
  };
}

export interface SilenceInterval {
  startSec: number;
  endSec: number;
  durationSec: number;
}

export interface SilenceTrimResult {
  trimmed: boolean;
  reason?: string;
  originalDurationSec: number;
  newDurationSec: number;
  removedSec: number;
  silenceCount: number;
  keepSegments: Array<{ startSec: number; endSec: number }>;
}

/**
 * Detects silent dead-air intervals in an audio/video file in a single FFmpeg pass
 * (inspired by kajisho5/ffmpeg-skill `silence.py`, zero ffprobe dependency).
 */
export async function detectAudioSilences(
  inputPath: string,
  options?: { noiseDb?: number; minSilenceSec?: number },
): Promise<{ totalDurationSec: number; hasAudio: boolean; silences: SilenceInterval[] }> {
  if (!fs.existsSync(inputPath)) {
    throw new Error(`音视频素材不存在: ${inputPath}`);
  }
  const ffmpeg = await resolveFfmpegBin();
  const noiseDb = Math.min(-10, Math.max(-70, options?.noiseDb ?? -35));
  const minSilenceSec = Math.min(5, Math.max(0.15, options?.minSilenceSec ?? 0.45));

  let log = "";
  try {
    const { stderr } = await execFileAsync(
      ffmpeg,
      [
        "-hide_banner",
        "-i",
        inputPath,
        "-af",
        `silencedetect=noise=${noiseDb}dB:d=${minSilenceSec}`,
        "-f",
        "null",
        "-",
      ],
      { maxBuffer: 16 * 1024 * 1024, timeout: 45_000 },
    );
    log = String(stderr ?? "");
  } catch (err) {
    const errStderr = String((err as { stderr?: string }).stderr ?? "");
    if (
      /does not contain any stream|matches no streams|Stream map/i.test(errStderr) ||
      !/Stream\s+#\d+:\d+.*Audio:/i.test(errStderr)
    ) {
      return { totalDurationSec: 0, hasAudio: false, silences: [] };
    }
    throw err;
  }

  const hasAudio = /Stream\s+#\d+:\d+.*Audio:/i.test(log);
  let totalDurationSec = 0;
  const durMatch = /Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(log);
  if (durMatch) {
    totalDurationSec =
      Number(durMatch[1]) * 3600 + Number(durMatch[2]) * 60 + Number(durMatch[3]);
  }
  if (!hasAudio) {
    return {
      totalDurationSec: Number(totalDurationSec.toFixed(3)),
      hasAudio: false,
      silences: [],
    };
  }

  const silences: SilenceInterval[] = [];
  let pendingStart: number | null = null;
  for (const line of log.split(/\r?\n/)) {
    const startM = /silence_start:\s*([0-9.]+)/.exec(line);
    if (startM) {
      pendingStart = Number(startM[1]);
      continue;
    }
    const endM = /silence_end:\s*([0-9.]+)\s*\|\s*silence_duration:\s*([0-9.]+)/.exec(line);
    if (endM) {
      const endSec = Number(endM[1]);
      const dur = Number(endM[2]);
      const startSec = pendingStart !== null ? pendingStart : Math.max(0, endSec - dur);
      silences.push({
        startSec: Number(startSec.toFixed(3)),
        endSec: Number(endSec.toFixed(3)),
        durationSec: Number(Math.max(0, endSec - startSec).toFixed(3)),
      });
      pendingStart = null;
    }
  }
  if (pendingStart !== null && totalDurationSec > pendingStart) {
    silences.push({
      startSec: Number(pendingStart.toFixed(3)),
      endSec: Number(totalDurationSec.toFixed(3)),
      durationSec: Number((totalDurationSec - pendingStart).toFixed(3)),
    });
  }

  return {
    totalDurationSec: Number(totalDurationSec.toFixed(3)),
    hasAudio: true,
    silences,
  };
}

/**
 * Removes dead-air pauses from an audio or talking-head video asset while preserving
 * natural speech breathing margins (default 0.18s padding, inspired by kajisho5/ffmpeg-skill).
 */
export async function trimAssetSilences(params: {
  inputPath: string;
  outputPath: string;
  isVideo: boolean;
  noiseDb?: number;
  minSilenceSec?: number;
  marginSec?: number;
}): Promise<SilenceTrimResult> {
  const marginSec = Math.min(0.6, Math.max(0.04, params.marginSec ?? 0.18));
  const { totalDurationSec, hasAudio, silences } = await detectAudioSilences(params.inputPath, {
    noiseDb: params.noiseDb,
    minSilenceSec: params.minSilenceSec,
  });

  if (!hasAudio) {
    return {
      trimmed: false,
      reason: "该素材不含音频轨，无需去气口",
      originalDurationSec: totalDurationSec,
      newDurationSec: totalDurationSec,
      removedSec: 0,
      silenceCount: 0,
      keepSegments: totalDurationSec > 0 ? [{ startSec: 0, endSec: totalDurationSec }] : [],
    };
  }

  if (totalDurationSec <= 0.3 || silences.length === 0) {
    return {
      trimmed: false,
      reason: "未检测到明显的长静音气口，素材节奏已经很紧凑",
      originalDurationSec: totalDurationSec,
      newDurationSec: totalDurationSec,
      removedSec: 0,
      silenceCount: 0,
      keepSegments: totalDurationSec > 0 ? [{ startSec: 0, endSec: totalDurationSec }] : [],
    };
  }

  // Invert silence intervals to speech intervals
  const rawSpeech: Array<{ startSec: number; endSec: number }> = [];
  let cursor = 0;
  for (const s of silences) {
    if (s.startSec > cursor + 0.03) {
      rawSpeech.push({ startSec: cursor, endSec: s.startSec });
    }
    cursor = Math.max(cursor, s.endSec);
  }
  if (totalDurationSec > cursor + 0.03) {
    rawSpeech.push({ startSec: cursor, endSec: totalDurationSec });
  }

  if (rawSpeech.length === 0) {
    return {
      trimmed: false,
      reason: "整段素材音量均低于静音阈值，请调低 noiseDb（例如 -45）后重试",
      originalDurationSec: totalDurationSec,
      newDurationSec: totalDurationSec,
      removedSec: 0,
      silenceCount: silences.length,
      keepSegments: [],
    };
  }

  // Expand each speech segment by natural breath margin and merge overlaps
  const padded = rawSpeech.map((seg) => ({
    startSec: Math.max(0, Number((seg.startSec - marginSec).toFixed(3))),
    endSec: Math.min(totalDurationSec, Number((seg.endSec + marginSec).toFixed(3))),
  }));

  const merged: Array<{ startSec: number; endSec: number }> = [];
  for (const seg of padded) {
    if (merged.length === 0) {
      merged.push({ ...seg });
      continue;
    }
    const prev = merged[merged.length - 1];
    if (seg.startSec <= prev.endSec + 0.05) {
      prev.endSec = Math.max(prev.endSec, seg.endSec);
    } else {
      merged.push({ ...seg });
    }
  }

  // Cap max segments at 75 by merging smallest gaps if very long recording
  while (merged.length > 75) {
    let minGapIdx = 0;
    let minGap = Infinity;
    for (let i = 0; i < merged.length - 1; i++) {
      const gap = merged[i + 1].startSec - merged[i].endSec;
      if (gap < minGap) {
        minGap = gap;
        minGapIdx = i;
      }
    }
    merged[minGapIdx].endSec = merged[minGapIdx + 1].endSec;
    merged.splice(minGapIdx + 1, 1);
  }

  const newDurationSec = Number(
    merged.reduce((acc, s) => acc + Math.max(0, s.endSec - s.startSec), 0).toFixed(3),
  );
  const removedSec = Number(Math.max(0, totalDurationSec - newDurationSec).toFixed(3));

  if (removedSec < 0.25) {
    return {
      trimmed: false,
      reason: "保留自然呼吸边距后可裁剪静音不足 0.25 秒，无需重复裁剪",
      originalDurationSec: totalDurationSec,
      newDurationSec: totalDurationSec,
      removedSec: 0,
      silenceCount: silences.length,
      keepSegments: merged,
    };
  }

  const ffmpeg = await resolveFfmpegBin();
  fs.mkdirSync(path.dirname(params.outputPath), { recursive: true });

  const filterParts: string[] = [];
  const concatInputs: string[] = [];

  if (params.isVideo) {
    merged.forEach((seg, idx) => {
      filterParts.push(
        `[0:v]trim=start=${seg.startSec.toFixed(3)}:end=${seg.endSec.toFixed(3)},setpts=PTS-STARTPTS[v${idx}]`,
      );
      filterParts.push(
        `[0:a]atrim=start=${seg.startSec.toFixed(3)}:end=${seg.endSec.toFixed(3)},asetpts=PTS-STARTPTS[a${idx}]`,
      );
      concatInputs.push(`[v${idx}][a${idx}]`);
    });
    filterParts.push(
      `${concatInputs.join("")}concat=n=${merged.length}:v=1:a=1[vout][aout]`,
    );
    await execFileAsync(
      ffmpeg,
      [
        "-y",
        "-i",
        params.inputPath,
        "-filter_complex",
        filterParts.join(";"),
        "-map",
        "[vout]",
        "-map",
        "[aout]",
        "-c:v",
        "libx264",
        "-preset",
        "veryfast",
        "-crf",
        "20",
        "-pix_fmt",
        "yuv420p",
        "-c:a",
        "aac",
        "-b:a",
        "192k",
        "-movflags",
        "+faststart",
        params.outputPath,
      ],
      { timeout: 120_000, maxBuffer: 16 * 1024 * 1024 },
    );
  } else {
    merged.forEach((seg, idx) => {
      filterParts.push(
        `[0:a]atrim=start=${seg.startSec.toFixed(3)}:end=${seg.endSec.toFixed(3)},asetpts=PTS-STARTPTS[a${idx}]`,
      );
      concatInputs.push(`[a${idx}]`);
    });
    filterParts.push(`${concatInputs.join("")}concat=n=${merged.length}:v=0:a=1[aout]`);
    const ext = path.extname(params.outputPath).toLowerCase();
    const audioCodecArgs =
      ext === ".wav" ? ["-c:a", "pcm_s16le"] : ["-c:a", "libmp3lame", "-b:a", "192k"];
    await execFileAsync(
      ffmpeg,
      [
        "-y",
        "-i",
        params.inputPath,
        "-filter_complex",
        filterParts.join(";"),
        "-map",
        "[aout]",
        ...audioCodecArgs,
        params.outputPath,
      ],
      { timeout: 60_000, maxBuffer: 16 * 1024 * 1024 },
    );
  }

  return {
    trimmed: true,
    originalDurationSec: totalDurationSec,
    newDurationSec,
    removedSec,
    silenceCount: silences.length,
    keepSegments: merged,
  };
}
