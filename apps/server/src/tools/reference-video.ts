import fs from "node:fs";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { config } from "../config.js";
import { extractAudioBeats, resolveFfmpegBin } from "./ffmpeg-audio.js";

const execFileAsync = promisify(execFile);

export interface ReferenceShotSegment {
  index: number;
  startSec: number;
  endSec: number;
  durationSec: number;
  midSec: number;
}

export interface ReferenceVideoAnalysis {
  durationSec: number;
  width: number;
  height: number;
  fps: number;
  hasAudio: boolean;
  shotCount: number;
  shots: ReferenceShotSegment[];
  estimatedBpm: number;
  beats: number[];
  contactSheetPath: string;
  contactSheetUrl: string;
  blueprintMarkdown: string;
}

async function probeVideoMeta(ffmpeg: string, videoPath: string): Promise<{
  durationSec: number;
  width: number;
  height: number;
  fps: number;
  hasAudio: boolean;
}> {
  let stderr = "";
  try {
    await execFileAsync(ffmpeg, ["-i", videoPath], { timeout: 15_000 });
  } catch (err) {
    stderr = String((err as { stderr?: string }).stderr || "");
  }

  let durationSec = 10;
  const durMatch = stderr.match(/Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/);
  if (durMatch) {
    durationSec =
      Number(durMatch[1]) * 3600 + Number(durMatch[2]) * 60 + Number(durMatch[3]);
  }

  let width = 1920;
  let height = 1080;
  const dimMatch = stderr.match(/Video:.*?(\d{3,4})x(\d{3,4})/);
  if (dimMatch) {
    width = Number(dimMatch[1]);
    height = Number(dimMatch[2]);
  }

  let fps = 30;
  const fpsMatch = stderr.match(/(\d+(?:\.\d+)?)\s*fps/);
  if (fpsMatch) {
    fps = Math.max(12, Math.min(60, Math.round(Number(fpsMatch[1]))));
  }

  const hasAudio = /Stream\s+#\d+:\d+.*Audio:/i.test(stderr);
  return {
    durationSec: Number(Math.max(0.5, durationSec).toFixed(2)),
    width,
    height,
    fps,
    hasAudio,
  };
}

/**
 * Hypit-inspired Reference Video Reverse Analyzer (Zero Python/OpenCV — pure FFmpeg).
 * 1. Probes video resolution, fps, duration & audio presence
 * 2. Detects scene cuts via FFmpeg scene score (`gt(scene,0.28)`), falling back to uniform cadence
 * 3. Extracts 1 crisp keyframe per shot & stitches a numbered Reference Shot Sheet PNG (up to 12 shots)
 * 4. Extracts audio beats & BPM so AI can replicate exact cut timing & rhythm
 */
export async function analyzeReferenceVideo(
  videoPath: string,
  tag = "ref",
): Promise<ReferenceVideoAnalysis> {
  if (!fs.existsSync(videoPath)) {
    throw new Error(`参考视频文件不存在: ${videoPath}`);
  }
  const ffmpeg = await resolveFfmpegBin();
  const meta = await probeVideoMeta(ffmpeg, videoPath);

  // 1. Detect scene cut timestamps via FFmpeg showinfo filter
  const cutTimes: number[] = [0];
  try {
    const res = await execFileAsync(
      ffmpeg,
      [
        "-i",
        videoPath,
        "-vf",
        "select='gt(scene,0.28)',showinfo",
        "-an",
        "-f",
        "null",
        "-",
      ],
      { timeout: 45_000, maxBuffer: 8 * 1024 * 1024 },
    );
    const log = String(res.stderr || "");
    const regex = /pts_time:(\d+(?:\.\d+)?)/g;
    let m: RegExpExecArray | null;
    while ((m = regex.exec(log)) !== null) {
      const t = Number(m[1]);
      const last = cutTimes[cutTimes.length - 1];
      if (t - last >= 0.45 && t < meta.durationSec - 0.25) {
        cutTimes.push(Number(t.toFixed(2)));
      }
    }
  } catch (err) {
    // ffmpeg -f null sometimes prints showinfo to stderr even on non-zero; parse if present
    const log = String((err as { stderr?: string }).stderr || "");
    const regex = /pts_time:(\d+(?:\.\d+)?)/g;
    let m: RegExpExecArray | null;
    while ((m = regex.exec(log)) !== null) {
      const t = Number(m[1]);
      const last = cutTimes[cutTimes.length - 1];
      if (t - last >= 0.45 && t < meta.durationSec - 0.25) {
        cutTimes.push(Number(t.toFixed(2)));
      }
    }
  }

  // Ensure sensible shot count (between 4 and 12 shots for clear AI visual reverse)
  let boundaries = [...cutTimes];
  if (boundaries.length < 4) {
    const targetCount = Math.max(4, Math.min(8, Math.ceil(meta.durationSec / 2.5)));
    boundaries = Array.from({ length: targetCount }, (_, i) =>
      Number(((i / targetCount) * meta.durationSec).toFixed(2)),
    );
  } else if (boundaries.length > 12) {
    // Evenly subsample to 12 most representative cuts
    const step = boundaries.length / 12;
    boundaries = Array.from({ length: 12 }, (_, i) => boundaries[Math.floor(i * step)]);
  }

  const shots: ReferenceShotSegment[] = boundaries.map((startSec, idx) => {
    const endSec = idx + 1 < boundaries.length ? boundaries[idx + 1] : meta.durationSec;
    const durationSec = Number(Math.max(0.2, endSec - startSec).toFixed(2));
    const midSec = Number((startSec + durationSec * 0.45).toFixed(2));
    return { index: idx + 1, startSec, endSec: Number(endSec.toFixed(2)), durationSec, midSec };
  });

  // 2. Extract 1 keyframe per shot & stitch into a 4xN Reference Contact Sheet PNG
  const jobId = `ref_${tag.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 12)}_${Date.now().toString(36)}`;
  const tmpDir = path.join(config.qaDir, `_tmp_${jobId}`);
  fs.mkdirSync(tmpDir, { recursive: true });

  const tilePaths: string[] = [];
  try {
    for (const s of shots) {
      const tilePath = path.join(tmpDir, `shot_${String(s.index).padStart(2, "0")}.png`);
      await execFileAsync(
        ffmpeg,
        [
          "-y",
          "-ss",
          String(Math.max(0, Math.min(meta.durationSec - 0.05, s.midSec))),
          "-i",
          videoPath,
          "-frames:v",
          "1",
          "-vf",
          "scale=420:-2",
          tilePath,
        ],
        { timeout: 20_000 },
      );
      if (fs.existsSync(tilePath)) {
        tilePaths.push(tilePath);
      }
    }

    const sheetFilename = `${jobId}_sheet.png`;
    const contactSheetPath = path.join(config.qaDir, sheetFilename);
    const cols = Math.min(4, Math.max(1, tilePaths.length));
    const rows = Math.ceil(tilePaths.length / cols);

    if (tilePaths.length === 1) {
      fs.copyFileSync(tilePaths[0], contactSheetPath);
    } else if (tilePaths.length > 1) {
      const inputs = tilePaths.flatMap((t) => ["-i", t]);
      const filter =
        tilePaths.map((_, i) => `[${i}:v]scale=420:-2[v${i}]`).join(";") +
        `;${tilePaths.map((_, i) => `[v${i}]`).join("")}concat=n=${tilePaths.length}:v=1:a=0,tile=${cols}x${rows}:padding=6:color=0x090b10[out]`;
      await execFileAsync(
        ffmpeg,
        ["-y", ...inputs, "-filter_complex", filter, "-map", "[out]", "-frames:v", "1", contactSheetPath],
        { timeout: 30_000 },
      );
    }

    // 3. Extract reference audio beats & BPM (if video has audio)
    let beats: number[] = [];
    let estimatedBpm = 0;
    if (meta.hasAudio) {
      try {
        const beatRes = await extractAudioBeats(videoPath, { minIntervalSec: 0.35, maxBeats: 80 });
        beats = beatRes.beats;
        estimatedBpm = beatRes.estimatedBpm;
      } catch {
        // Non-fatal if audio track is silent/unusual
      }
    }

    const shotsTable = shots
      .map(
        (s) =>
          `| 镜 ${s.index} | ${s.startSec.toFixed(2)}s – ${s.endSec.toFixed(2)}s | ${s.durationSec.toFixed(2)}s |`,
      )
      .join("\n");

    const blueprintMarkdown = [
      `### 参考视频自动拆镜蓝图（Hypit Reverse Blueprint）`,
      `- **画幅与时长**：${meta.width}×${meta.height} @ ${meta.fps}fps，总长 **${meta.durationSec} 秒**`,
      `- **检测到镜头数**：**${shots.length} 幕**${estimatedBpm > 0 ? ` · 音频节奏约 **${estimatedBpm} BPM**（${beats.length} 个鼓点）` : ""}`,
      ``,
      `| 镜头 | 时间段 | 时长 |`,
      `| :--- | :--- | :--- |`,
      shotsTable,
      ``,
      `> 请结合分镜拼图逐幕分析景别、构图、字号层级与配色，并用 \`composition_set\` 复刻为带 \`variables\`（\`{{varKey}}\` 变量槽）的可复用 HyperFrames 模板！`,
    ].join("\n");

    return {
      durationSec: meta.durationSec,
      width: meta.width,
      height: meta.height,
      fps: meta.fps,
      hasAudio: meta.hasAudio,
      shotCount: shots.length,
      shots,
      estimatedBpm,
      beats,
      contactSheetPath,
      contactSheetUrl: `/media/qa/${sheetFilename}`,
      blueprintMarkdown,
    };
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}
