import { z } from "zod";
import {
  Actor,
  AudioTrackItemSchema,
  CaptionStylePreset,
  CaptionStylePresetSchema,
  ClipSchema,
  CompositionVariable,
  CompositionVariableSchema,
  HyperframesLintReportSchema,
  MediaAssetSchema,
  ProjectMetaSchema,
  ThemeSkinPreset,
  ThemeSkinPresetSchema,
  TimelineMarkerSchema,
  TimelineProject,
  TrackSchema,
  WordCaptionSchema,
  WorkflowId,
  WorkflowIdSchema,
  WorkflowStepStatus,
  WorkflowStepStatusSchema,
} from "./types.js";
import { getCardDefinition } from "./cards.js";
import { createInitialWorkflowState, getWorkflowDefinition } from "./workflows.js";

export class TimelineCommandError extends Error {
  readonly code:
    | "TRACK_LOCKED"
    | "CLIP_LOCKED"
    | "TRACK_NOT_FOUND"
    | "CLIP_NOT_FOUND"
    | "INVALID_CARD"
    | "VALIDATION_ERROR";

  constructor(
    code: TimelineCommandError["code"],
    message: string,
  ) {
    super(message);
    this.name = "TimelineCommandError";
    this.code = code;
  }
}

export const TimelineOperationSchema: z.ZodType<
  TimelineOperation,
  z.ZodTypeDef,
  unknown
> = z.lazy(() =>
  z.discriminatedUnion("type", [
    z.object({
      type: z.literal("project.updateMeta"),
      name: z.string().min(1).optional(),
      description: z.string().optional(),
      meta: ProjectMetaSchema.deepPartial().optional(),
    }),
    z.object({
      type: z.literal("track.upsert"),
      track: TrackSchema.partial({ clips: true, locked: true, muted: true, hidden: true }),
      index: z.number().int().min(0).optional(),
    }),
    z.object({
      type: z.literal("track.update"),
      trackId: z.string().min(1),
      patch: z.object({
        name: z.string().min(1).optional(),
        muted: z.boolean().optional(),
        hidden: z.boolean().optional(),
        locked: z.boolean().optional(),
      }),
    }),
    z.object({
      type: z.literal("track.delete"),
      trackId: z.string().min(1),
    }),
    z.object({
      type: z.literal("clip.add"),
      trackId: z.string().min(1),
      clip: ClipSchema.partial({
        id: true,
        locked: true,
        props: true,
        trimStartFrame: true,
        volume: true,
        opacity: true,
      }),
    }),
    z.object({
      type: z.literal("clip.update"),
      clipId: z.string().min(1),
      targetTrackId: z.string().min(1).optional(),
      patch: ClipSchema.partial().omit({ id: true }),
    }),
    z.object({
      type: z.literal("clip.delete"),
      clipId: z.string().min(1),
    }),
    z.object({
      type: z.literal("clip.split"),
      clipId: z.string().min(1),
      atFrame: z.number().int().min(1),
    }),
    z.object({
      type: z.literal("clip.duplicate"),
      clipId: z.string().min(1),
    }),
    z.object({
      type: z.literal("asset.upsert"),
      asset: MediaAssetSchema,
    }),
    z.object({
      type: z.literal("asset.delete"),
      assetId: z.string().min(1),
    }),
    z.object({
      type: z.literal("captions.set"),
      captions: z.array(WordCaptionSchema),
    }),
    z.object({
      type: z.literal("markers.set"),
      markers: z.array(TimelineMarkerSchema),
    }),
    z.object({
      type: z.literal("workflow.update"),
      workflowId: WorkflowIdSchema.optional(),
      brief: z.string().optional(),
      stepStatus: z.record(WorkflowStepStatusSchema).optional(),
    }),
    z.object({
      type: z.literal("composition.set"),
      compositionId: z.string().optional(),
      html: z.string().optional(),
      css: z.string().optional(),
      script: z.string().optional(),
      variables: z.array(CompositionVariableSchema).optional(),
      themePreset: ThemeSkinPresetSchema.optional(),
      captionStyle: CaptionStylePresetSchema.optional(),
      lastLint: HyperframesLintReportSchema.optional(),
    }),
    z.object({
      type: z.literal("composition.patchVars"),
      values: z.record(z.string()),
    }),
    z.object({
      type: z.literal("composition.setStyle"),
      themePreset: ThemeSkinPresetSchema.optional(),
      captionStyle: CaptionStylePresetSchema.optional(),
    }),
    z.object({
      type: z.literal("audio.upsert"),
      track: AudioTrackItemSchema.partial({
        id: true,
        kind: true,
        startSec: true,
        trimStartSec: true,
        volume: true,
        fadeInSec: true,
        fadeOutSec: true,
        muted: true,
      }),
    }),
    z.object({
      type: z.literal("audio.delete"),
      audioTrackId: z.string().min(1),
    }),
    z.object({
      type: z.literal("audio.batch"),
      tracks: z.array(
        AudioTrackItemSchema.partial({
          id: true,
          kind: true,
          startSec: true,
          trimStartSec: true,
          volume: true,
          fadeInSec: true,
          fadeOutSec: true,
          muted: true,
        }),
      ),
      replaceMode: z.enum(["merge", "replace"]).default("merge"),
    }),
    z.object({
      type: z.literal("beats.set"),
      beats: z.array(z.number().nonnegative()),
    }),
    z.object({
      type: z.literal("batch"),
      operations: z.array(TimelineOperationSchema).min(1).max(100),
    }),
  ]),
);

export type TimelineOperation =
  | {
      type: "project.updateMeta";
      name?: string;
      description?: string;
      meta?: {
        width?: number;
        height?: number;
        fps?: number;
        durationInFrames?: number;
        theme?: Partial<TimelineProject["meta"]["theme"]>;
      };
    }
  | {
      type: "track.upsert";
      track: {
        id: string;
        type: TimelineProject["tracks"][number]["type"];
        name: string;
        locked?: boolean;
        muted?: boolean;
        hidden?: boolean;
        clips?: TimelineProject["tracks"][number]["clips"];
      };
      index?: number;
    }
  | {
      type: "track.update";
      trackId: string;
      patch: {
        name?: string;
        muted?: boolean;
        hidden?: boolean;
        locked?: boolean;
      };
    }
  | {
      type: "track.delete";
      trackId: string;
    }
  | {
      type: "clip.add";
      trackId: string;
      clip: Omit<
        Partial<TimelineProject["tracks"][number]["clips"][number]>,
        "name" | "fromFrame" | "durationInFrames" | "kind"
      > & {
        name: string;
        fromFrame: number;
        durationInFrames: number;
        kind: TimelineProject["tracks"][number]["clips"][number]["kind"];
      };
    }
  | {
      type: "clip.update";
      clipId: string;
      targetTrackId?: string;
      patch: Partial<Omit<TimelineProject["tracks"][number]["clips"][number], "id">>;
    }
  | {
      type: "clip.delete";
      clipId: string;
    }
  | {
      type: "clip.split";
      clipId: string;
      atFrame: number;
    }
  | {
      type: "clip.duplicate";
      clipId: string;
    }
  | {
      type: "asset.upsert";
      asset: TimelineProject["assets"][string];
    }
  | {
      type: "asset.delete";
      assetId: string;
    }
  | {
      type: "captions.set";
      captions: TimelineProject["captions"];
    }
  | {
      type: "markers.set";
      markers: TimelineProject["markers"];
    }
  | {
      type: "workflow.update";
      workflowId?: WorkflowId;
      brief?: string;
      stepStatus?: Record<string, WorkflowStepStatus>;
    }
  | {
      type: "composition.set";
      compositionId?: string;
      html?: string;
      css?: string;
      script?: string;
      variables?: CompositionVariable[];
      themePreset?: ThemeSkinPreset;
      captionStyle?: CaptionStylePreset;
      lastLint?: TimelineProject["composition"] extends infer C
        ? C extends { lastLint?: infer L }
          ? L
          : never
        : never;
    }
  | {
      type: "composition.patchVars";
      values: Record<string, string>;
    }
  | {
      type: "composition.setStyle";
      themePreset?: ThemeSkinPreset;
      captionStyle?: CaptionStylePreset;
    }
  | {
      type: "audio.upsert";
      track: {
        id?: string;
        name: string;
        kind?: "voice" | "bgm" | "sfx";
        assetId: string;
        startSec?: number;
        durationSec?: number;
        trimStartSec?: number;
        volume?: number;
        fadeInSec?: number;
        fadeOutSec?: number;
        muted?: boolean;
      };
    }
  | {
      type: "audio.delete";
      audioTrackId: string;
    }
  | {
      type: "audio.batch";
      tracks: Array<{
        id?: string;
        name: string;
        kind?: "voice" | "bgm" | "sfx";
        assetId: string;
        startSec?: number;
        durationSec?: number;
        trimStartSec?: number;
        volume?: number;
        fadeInSec?: number;
        fadeOutSec?: number;
        muted?: boolean;
      }>;
      replaceMode?: "merge" | "replace";
    }
  | {
      type: "beats.set";
      beats: number[];
    }
  | {
      type: "batch";
      operations: TimelineOperation[];
    };

function cloneProject(project: TimelineProject): TimelineProject {
  return structuredClone(project);
}

function makeClipId(prefix = "clip"): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

function assertNotLockedForAgent(
  actor: Actor,
  locked: boolean,
  code: "TRACK_LOCKED" | "CLIP_LOCKED",
  label: string,
) {
  if (actor === "agent" && locked) {
    throw new TimelineCommandError(
      code,
      `${label} is locked by human editor and cannot be modified by an agent.`,
    );
  }
}

function findClipLocation(project: TimelineProject, clipId: string) {
  for (let tIdx = 0; tIdx < project.tracks.length; tIdx++) {
    const track = project.tracks[tIdx];
    const cIdx = track.clips.findIndex((c) => c.id === clipId);
    if (cIdx !== -1) {
      return { track, trackIndex: tIdx, clip: track.clips[cIdx], clipIndex: cIdx };
    }
  }
  return null;
}

function applySingle(
  draft: TimelineProject,
  op: TimelineOperation,
  actor: Actor,
): string {
  switch (op.type) {
    case "project.updateMeta": {
      if (op.name !== undefined) draft.name = op.name;
      if (op.description !== undefined) draft.description = op.description;
      if (op.meta) {
        draft.meta = {
          ...draft.meta,
          ...op.meta,
          theme: {
            ...draft.meta.theme,
            ...(op.meta.theme ?? {}),
          },
        };
      }
      return `更新工程设置（${draft.name}）`;
    }

    case "track.upsert": {
      const existingIdx = draft.tracks.findIndex((t) => t.id === op.track.id);
      if (existingIdx !== -1) {
        const existing = draft.tracks[existingIdx];
        assertNotLockedForAgent(actor, existing.locked, "TRACK_LOCKED", `Track "${existing.name}"`);
        draft.tracks[existingIdx] = {
          ...existing,
          ...op.track,
          clips: op.track.clips ?? existing.clips,
        };
        return `更新轨道「${op.track.name}」`;
      }
      const nextTrack = TrackSchema.parse({
        locked: false,
        muted: false,
        hidden: false,
        clips: [],
        ...op.track,
      });
      if (op.index !== undefined && op.index <= draft.tracks.length) {
        draft.tracks.splice(op.index, 0, nextTrack);
      } else {
        draft.tracks.push(nextTrack);
      }
      return `新增轨道「${nextTrack.name}」`;
    }

    case "track.update": {
      const track = draft.tracks.find((t) => t.id === op.trackId);
      if (!track) {
        throw new TimelineCommandError("TRACK_NOT_FOUND", `Track "${op.trackId}" not found.`);
      }
      if (actor === "agent" && op.patch.locked !== undefined) {
        throw new TimelineCommandError(
          "TRACK_LOCKED",
          "Agents cannot change human lock status on a track.",
        );
      }
      assertNotLockedForAgent(actor, track.locked, "TRACK_LOCKED", `Track "${track.name}"`);
      Object.assign(track, op.patch);
      return `更新轨道「${track.name}」`;
    }

    case "track.delete": {
      const idx = draft.tracks.findIndex((t) => t.id === op.trackId);
      if (idx === -1) {
        throw new TimelineCommandError("TRACK_NOT_FOUND", `Track "${op.trackId}" not found.`);
      }
      const track = draft.tracks[idx];
      assertNotLockedForAgent(actor, track.locked, "TRACK_LOCKED", `Track "${track.name}"`);
      if (actor === "agent" && track.clips.some((c) => c.locked)) {
        throw new TimelineCommandError(
          "CLIP_LOCKED",
          `Track "${track.name}" contains locked clips and cannot be deleted by an agent.`,
        );
      }
      draft.tracks.splice(idx, 1);
      return `删除轨道「${track.name}」`;
    }

    case "clip.add": {
      const track = draft.tracks.find((t) => t.id === op.trackId);
      if (!track) {
        throw new TimelineCommandError("TRACK_NOT_FOUND", `Track "${op.trackId}" not found.`);
      }
      assertNotLockedForAgent(actor, track.locked, "TRACK_LOCKED", `Track "${track.name}"`);

      let mergedProps = op.clip.props ?? {};
      if (op.clip.kind === "motion-card") {
        if (!op.clip.cardId) {
          throw new TimelineCommandError("INVALID_CARD", "motion-card clip requires cardId.");
        }
        const def = getCardDefinition(op.clip.cardId);
        if (!def) {
          throw new TimelineCommandError("INVALID_CARD", `Unknown motion card "${op.clip.cardId}".`);
        }
        mergedProps = { ...def.defaultProps, ...mergedProps };
      }

      const nextClip = ClipSchema.parse({
        id: op.clip.id ?? makeClipId(),
        locked: false,
        trimStartFrame: 0,
        volume: 1,
        opacity: 1,
        ...op.clip,
        props: mergedProps,
      });
      track.clips.push(nextClip);
      track.clips.sort((a, b) => a.fromFrame - b.fromFrame);
      const endFrame = nextClip.fromFrame + nextClip.durationInFrames;
      if (endFrame > draft.meta.durationInFrames) {
        draft.meta.durationInFrames = endFrame;
      }
      return `向「${track.name}」添加片段「${nextClip.name}」`;
    }

    case "clip.update": {
      const loc = findClipLocation(draft, op.clipId);
      if (!loc) {
        throw new TimelineCommandError("CLIP_NOT_FOUND", `Clip "${op.clipId}" not found.`);
      }
      if (actor === "agent" && op.patch.locked !== undefined) {
        throw new TimelineCommandError(
          "CLIP_LOCKED",
          "Agents cannot change human lock status on a clip.",
        );
      }
      assertNotLockedForAgent(actor, loc.track.locked, "TRACK_LOCKED", `Track "${loc.track.name}"`);
      assertNotLockedForAgent(actor, loc.clip.locked, "CLIP_LOCKED", `Clip "${loc.clip.name}"`);

      const updated = ClipSchema.parse({
        ...loc.clip,
        ...op.patch,
        props:
          op.patch.props !== undefined
            ? { ...loc.clip.props, ...op.patch.props }
            : loc.clip.props,
      });

      if (op.targetTrackId && op.targetTrackId !== loc.track.id) {
        const targetTrack = draft.tracks.find((t) => t.id === op.targetTrackId);
        if (!targetTrack) {
          throw new TimelineCommandError(
            "TRACK_NOT_FOUND",
            `Target track "${op.targetTrackId}" not found.`,
          );
        }
        assertNotLockedForAgent(
          actor,
          targetTrack.locked,
          "TRACK_LOCKED",
          `Target track "${targetTrack.name}"`,
        );
        loc.track.clips.splice(loc.clipIndex, 1);
        targetTrack.clips.push(updated);
        targetTrack.clips.sort((a, b) => a.fromFrame - b.fromFrame);
      } else {
        loc.track.clips[loc.clipIndex] = updated;
        loc.track.clips.sort((a, b) => a.fromFrame - b.fromFrame);
      }

      const endFrame = updated.fromFrame + updated.durationInFrames;
      if (endFrame > draft.meta.durationInFrames) {
        draft.meta.durationInFrames = endFrame;
      }
      return `修改片段「${updated.name}」`;
    }

    case "clip.delete": {
      const loc = findClipLocation(draft, op.clipId);
      if (!loc) {
        throw new TimelineCommandError("CLIP_NOT_FOUND", `Clip "${op.clipId}" not found.`);
      }
      assertNotLockedForAgent(actor, loc.track.locked, "TRACK_LOCKED", `Track "${loc.track.name}"`);
      assertNotLockedForAgent(actor, loc.clip.locked, "CLIP_LOCKED", `Clip "${loc.clip.name}"`);
      loc.track.clips.splice(loc.clipIndex, 1);
      return `删除片段「${loc.clip.name}」`;
    }

    case "clip.split": {
      const loc = findClipLocation(draft, op.clipId);
      if (!loc) {
        throw new TimelineCommandError("CLIP_NOT_FOUND", `Clip "${op.clipId}" not found.`);
      }
      assertNotLockedForAgent(actor, loc.track.locked, "TRACK_LOCKED", `Track "${loc.track.name}"`);
      assertNotLockedForAgent(actor, loc.clip.locked, "CLIP_LOCKED", `Clip "${loc.clip.name}"`);
      const splitOffset = op.atFrame - loc.clip.fromFrame;
      if (splitOffset <= 2 || splitOffset >= loc.clip.durationInFrames - 2) {
        throw new TimelineCommandError(
          "VALIDATION_ERROR",
          "播放头必须位于片段内部（距首尾至少 3 帧）才能切割。",
        );
      }
      const leftClip = {
        ...structuredClone(loc.clip),
        durationInFrames: splitOffset,
      };
      const rightClip = {
        ...structuredClone(loc.clip),
        id: makeClipId(),
        name: `${loc.clip.name} (2)`,
        fromFrame: op.atFrame,
        durationInFrames: loc.clip.durationInFrames - splitOffset,
        trimStartFrame: (loc.clip.trimStartFrame ?? 0) + splitOffset,
      };
      loc.track.clips.splice(loc.clipIndex, 1, leftClip, rightClip);
      loc.track.clips.sort((a, b) => a.fromFrame - b.fromFrame);
      return `在第 ${op.atFrame} 帧切割片段「${loc.clip.name}」`;
    }

    case "clip.duplicate": {
      const loc = findClipLocation(draft, op.clipId);
      if (!loc) {
        throw new TimelineCommandError("CLIP_NOT_FOUND", `Clip "${op.clipId}" not found.`);
      }
      assertNotLockedForAgent(actor, loc.track.locked, "TRACK_LOCKED", `Track "${loc.track.name}"`);
      const copy = {
        ...structuredClone(loc.clip),
        id: makeClipId(),
        name: `${loc.clip.name} 副本`,
        locked: false,
        fromFrame: loc.clip.fromFrame + loc.clip.durationInFrames,
      };
      loc.track.clips.push(copy);
      loc.track.clips.sort((a, b) => a.fromFrame - b.fromFrame);
      const endFrame = copy.fromFrame + copy.durationInFrames;
      if (endFrame > draft.meta.durationInFrames) {
        draft.meta.durationInFrames = endFrame;
      }
      return `复制片段「${loc.clip.name}」`;
    }

    case "asset.upsert": {
      draft.assets[op.asset.id] = MediaAssetSchema.parse(op.asset);
      return `导入素材「${op.asset.name}」`;
    }

    case "asset.delete": {
      delete draft.assets[op.assetId];
      if (Array.isArray(draft.audioTracks)) {
        draft.audioTracks = draft.audioTracks.filter((t) => t.assetId !== op.assetId);
      }
      return `移除素材「${op.assetId}」`;
    }

    case "captions.set": {
      draft.captions = op.captions.map((c) => WordCaptionSchema.parse(c));
      return `更新 ${draft.captions.length} 条字级字幕`;
    }

    case "markers.set": {
      draft.markers = op.markers.map((m) => TimelineMarkerSchema.parse(m));
      return `更新 ${draft.markers.length} 个时间轴标记`;
    }

    case "workflow.update": {
      const nextWfId = op.workflowId ?? draft.workflow?.workflowId ?? "freeform";
      const base =
        !draft.workflow || (op.workflowId && op.workflowId !== draft.workflow.workflowId)
          ? createInitialWorkflowState(nextWfId, op.brief ?? draft.workflow?.brief ?? "")
          : {
              workflowId: draft.workflow.workflowId,
              brief: draft.workflow.brief ?? "",
              steps: { ...(draft.workflow.steps ?? {}) },
            };
      if (op.brief !== undefined) base.brief = op.brief;
      if (op.stepStatus) {
        for (const [k, v] of Object.entries(op.stepStatus)) {
          base.steps[k] = v;
        }
      }
      draft.workflow = base;
      const wfDef = getWorkflowDefinition(base.workflowId);
      if (op.stepStatus && Object.keys(op.stepStatus).length > 0) {
        const updatedKeys = Object.keys(op.stepStatus).join(", ");
        return `更新工作流「${wfDef.shortName}」步骤状态 (${updatedKeys})`;
      }
      return `切换工作流为「${wfDef.shortName}」`;
    }

    case "composition.set": {
      const prev = draft.composition ?? {
        compositionId: "main",
        html: "",
        css: "",
        script: "",
        variables: [],
        themePreset: "default" as const,
        captionStyle: "glass-pill" as const,
      };
      draft.composition = {
        compositionId: op.compositionId ?? prev.compositionId ?? "main",
        html: op.html !== undefined ? op.html : prev.html,
        css: op.css !== undefined ? op.css : prev.css,
        script: op.script !== undefined ? op.script : prev.script,
        variables: op.variables !== undefined ? op.variables : (prev.variables ?? []),
        themePreset: op.themePreset ?? prev.themePreset ?? "default",
        captionStyle: op.captionStyle ?? prev.captionStyle ?? "glass-pill",
        lastLint: op.lastLint !== undefined ? op.lastLint : prev.lastLint,
      };
      return "更新 HyperFrames 画面代码 (HTML / CSS / GSAP)";
    }

    case "composition.patchVars": {
      const prev = draft.composition ?? {
        compositionId: "main",
        html: "",
        css: "",
        script: "",
        variables: [],
        themePreset: "default" as const,
        captionStyle: "glass-pill" as const,
      };
      const existingVars = prev.variables ?? [];
      const nextVars = existingVars.map((v) =>
        op.values[v.key] !== undefined ? { ...v, value: op.values[v.key] } : v,
      );
      for (const [k, val] of Object.entries(op.values)) {
        if (!nextVars.some((v) => v.key === k)) {
          nextVars.push({ key: k, label: k, type: "text", value: val });
        }
      }
      draft.composition = { ...prev, variables: nextVars };
      return `更新模板变量（${Object.keys(op.values).join(" / ")}）`;
    }

    case "composition.setStyle": {
      const prev = draft.composition ?? {
        compositionId: "main",
        html: "",
        css: "",
        script: "",
        variables: [],
        themePreset: "default" as const,
        captionStyle: "glass-pill" as const,
      };
      draft.composition = {
        ...prev,
        themePreset: op.themePreset ?? prev.themePreset ?? "default",
        captionStyle: op.captionStyle ?? prev.captionStyle ?? "glass-pill",
      };
      return `切换画面风格 / 字幕样式`;
    }

    case "audio.upsert": {
      const id = op.track.id || `aud_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
      const parsed = AudioTrackItemSchema.parse({
        ...op.track,
        id,
      });
      const idx = draft.audioTracks.findIndex((a) => a.id === id);
      if (idx >= 0) {
        draft.audioTracks[idx] = parsed;
      } else {
        draft.audioTracks.push(parsed);
      }
      draft.audioTracks.sort((a, b) => a.startSec - b.startSec);
      return `更新 FFmpeg 音轨「${parsed.name}」`;
    }

    case "audio.delete": {
      const before = draft.audioTracks.length;
      draft.audioTracks = draft.audioTracks.filter((a) => a.id !== op.audioTrackId);
      return before !== draft.audioTracks.length
        ? `移除 FFmpeg 音轨「${op.audioTrackId}」`
        : "未找到目标音轨";
    }

    case "audio.batch": {
      const mode = op.replaceMode ?? "merge";
      const parsedTracks = op.tracks.map((tr, idx) => {
        const id =
          tr.id ||
          `aud_${Date.now().toString(36)}_${idx}_${Math.random().toString(36).slice(2, 5)}`;
        return AudioTrackItemSchema.parse({
          ...tr,
          id,
        });
      });
      if (mode === "replace") {
        draft.audioTracks = parsedTracks;
      } else {
        for (const parsed of parsedTracks) {
          const idx = draft.audioTracks.findIndex((a) => a.id === parsed.id);
          if (idx >= 0) {
            draft.audioTracks[idx] = parsed;
          } else {
            draft.audioTracks.push(parsed);
          }
        }
      }
      draft.audioTracks.sort((a, b) => a.startSec - b.startSec);
      return `批量${mode === "replace" ? "替换" : "更新"} ${parsedTracks.length} 条 FFmpeg 音轨（共 ${draft.audioTracks.length} 条）`;
    }

    case "beats.set": {
      draft.beats = op.beats.map((b) => Number(b.toFixed(3))).sort((a, b) => a - b);
      return `更新 ${draft.beats.length} 个 FFmpeg 音乐鼓点锚点`;
    }

    case "batch": {
      const summaries: string[] = [];
      for (const subOp of op.operations) {
        summaries.push(applySingle(draft, subOp, actor));
      }
      return `批量操作（${summaries.length} 项）：${summaries.slice(0, 3).join("；")}${summaries.length > 3 ? "…" : ""}`;
    }
  }
}

export function applyTimelineOperation(
  project: TimelineProject,
  op: TimelineOperation,
  actor: Actor,
): { project: TimelineProject; summary: string } {
  const draft = cloneProject(project);
  const summary = applySingle(draft, op, actor);
  draft.version = project.version + 1;
  draft.updatedAt = new Date().toISOString();
  return { project: draft, summary };
}
