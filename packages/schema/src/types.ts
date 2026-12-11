import { z } from "zod";

export const ThemeTokensSchema = z.object({
  mode: z.enum(["dark", "light"]).default("dark"),
  bgColor: z.string().default("#090b10"),
  surfaceColor: z.string().default("#131722"),
  textColor: z.string().default("#f4f6fb"),
  mutedTextColor: z.string().default("#94a3b8"),
  accentColor: z.string().default("#6366f1"),
  secondaryAccent: z.string().default("#22d3ee"),
  fontHeading: z
    .string()
    .default("Inter, 'PingFang SC', 'Microsoft YaHei', system-ui, sans-serif"),
  fontBody: z
    .string()
    .default("Inter, 'PingFang SC', 'Microsoft YaHei', system-ui, sans-serif"),
  fontMono: z.string().default("'JetBrains Mono', ui-monospace, monospace"),
  borderRadius: z.number().min(0).max(48).default(18),
});

export type ThemeTokens = z.infer<typeof ThemeTokensSchema>;

export const MediaAssetSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  kind: z.enum(["video", "image", "audio", "model"]),
  url: z.string().min(1),
  localPath: z.string().optional(),
  mimeType: z.string().default("application/octet-stream"),
  sizeBytes: z.number().nonnegative().default(0),
  durationSec: z.number().nonnegative().optional(),
  width: z.number().int().positive().optional(),
  height: z.number().int().positive().optional(),
  createdAt: z.string(),
});

export type MediaAsset = z.infer<typeof MediaAssetSchema>;

export const WordCaptionSchema = z.object({
  text: z.string(),
  startMs: z.number().nonnegative(),
  endMs: z.number().nonnegative(),
  highlight: z.boolean().optional(),
});

export type WordCaption = z.infer<typeof WordCaptionSchema>;

export const TimelineMarkerSchema = z.object({
  id: z.string().min(1),
  frame: z.number().int().nonnegative(),
  label: z.string(),
  kind: z.enum(["beat", "chapter", "cue"]).default("cue"),
  color: z.string().optional(),
});

export type TimelineMarker = z.infer<typeof TimelineMarkerSchema>;

export const TransitionSpecSchema = z.object({
  type: z
    .enum(["none", "fade", "slide-up", "slide-left", "zoom", "wipe"])
    .default("fade"),
  durationInFrames: z.number().int().min(0).max(90).default(12),
});

export type TransitionSpec = z.infer<typeof TransitionSpecSchema>;

export const ClipKindSchema = z.enum([
  "motion-card",
  "video",
  "image",
  "audio",
  "subtitle-block",
]);

export type ClipKind = z.infer<typeof ClipKindSchema>;

export const ClipSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  locked: z.boolean().default(false),
  fromFrame: z.number().int().min(0),
  durationInFrames: z.number().int().min(1),
  kind: ClipKindSchema,
  cardId: z.string().optional(),
  assetId: z.string().optional(),
  props: z.record(z.unknown()).default({}),
  trimStartFrame: z.number().int().min(0).default(0),
  volume: z.number().min(0).max(2).default(1),
  fadeInFrames: z.number().int().min(0).max(180).default(0),
  fadeOutFrames: z.number().int().min(0).max(180).default(0),
  opacity: z.number().min(0).max(1).default(1),
  transitionIn: TransitionSpecSchema.optional(),
  transitionOut: TransitionSpecSchema.optional(),
});

export type Clip = z.infer<typeof ClipSchema>;

export const TrackTypeSchema = z.enum([
  "backdrop",
  "video",
  "motion",
  "subtitle",
  "audio",
]);

export type TrackType = z.infer<typeof TrackTypeSchema>;

export const TrackSchema = z.object({
  id: z.string().min(1),
  type: TrackTypeSchema,
  name: z.string().min(1),
  locked: z.boolean().default(false),
  muted: z.boolean().default(false),
  hidden: z.boolean().default(false),
  clips: z.array(ClipSchema).default([]),
});

export type Track = z.infer<typeof TrackSchema>;

export const ProjectMetaSchema = z.object({
  width: z.number().int().min(320).max(4096).default(1920),
  height: z.number().int().min(320).max(4096).default(1080),
  fps: z.number().int().min(15).max(60).default(30),
  durationInFrames: z.number().int().min(30).max(108000).default(450),
  theme: ThemeTokensSchema.default({}),
});

export type ProjectMeta = z.infer<typeof ProjectMetaSchema>;

export const WorkflowIdSchema = z.enum([
  "product-promo",
  "talking-head",
  "data-story",
  "ai-drama",
  "short-viral",
  "video-recap",
  "freeform",
]);
export type WorkflowId = z.infer<typeof WorkflowIdSchema>;

export const WorkflowStepStatusSchema = z.enum([
  "pending",
  "in_progress",
  "done",
  "skipped",
]);
export type WorkflowStepStatus = z.infer<typeof WorkflowStepStatusSchema>;

export const WorkflowStateSchema = z.object({
  workflowId: WorkflowIdSchema.default("freeform"),
  brief: z.string().default(""),
  steps: z.record(WorkflowStepStatusSchema).default({}),
});
export type WorkflowState = z.infer<typeof WorkflowStateSchema>;

export const HyperframesLintReportSchema = z.object({
  ok: z.boolean(),
  errors: z.array(z.string()).default([]),
  warnings: z.array(z.string()).default([]),
  checkedAt: z.string(),
});
export type HyperframesLintReport = z.infer<typeof HyperframesLintReportSchema>;

export const CompositionVariableSchema = z.object({
  key: z.string().min(1),
  label: z.string().min(1),
  type: z.enum(["text", "color", "asset"]).default("text"),
  value: z.string().default(""),
  defaultValue: z.string().optional(),
});
export type CompositionVariable = z.infer<typeof CompositionVariableSchema>;

export const CaptionStylePresetSchema = z.enum([
  "glass-pill",
  "karaoke-bold",
  "cinema-bar",
  "minimal-clean",
  "neon-pop",
]);
export type CaptionStylePreset = z.infer<typeof CaptionStylePresetSchema>;

export const ThemeSkinPresetSchema = z.enum([
  "default",
  "blue-archive",
  "midnight-indigo",
  "apple-light",
  "warm-paper",
  "cyber-neon",
  "cinema-gold",
  "finance-navy",
]);
export type ThemeSkinPreset = z.infer<typeof ThemeSkinPresetSchema>;

export const HyperframesCompositionSchema = z.object({
  compositionId: z.string().default("main"),
  html: z.string().default(""),
  css: z.string().default(""),
  script: z.string().default(""),
  variables: z.array(CompositionVariableSchema).default([]),
  themePreset: ThemeSkinPresetSchema.default("default"),
  captionStyle: CaptionStylePresetSchema.default("glass-pill"),
  lastLint: HyperframesLintReportSchema.optional(),
});
export type HyperframesComposition = z.infer<typeof HyperframesCompositionSchema>;

export const AudioTrackItemSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  kind: z.enum(["voice", "bgm", "sfx"]).default("voice"),
  assetId: z.string().min(1),
  startSec: z.number().min(0).default(0),
  durationSec: z.number().positive().optional(),
  trimStartSec: z.number().min(0).default(0),
  volume: z.number().min(0).max(2).default(1),
  fadeInSec: z.number().min(0).max(5).default(0.03),
  fadeOutSec: z.number().min(0).max(5).default(0.03),
  muted: z.boolean().default(false),
});
export type AudioTrackItem = z.infer<typeof AudioTrackItemSchema>;

export const VideoCollectionSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  description: z.string().default(""),
  color: z.string().default("#128AFA"),
  defaultWidth: z.number().int().min(320).max(7680).default(1920),
  defaultHeight: z.number().int().min(320).max(7680).default(1080),
  defaultFps: z.number().int().min(15).max(120).default(30),
  defaultWorkflowId: WorkflowIdSchema.default("freeform"),
  defaultThemePreset: ThemeSkinPresetSchema.default("default"),
  sharedAssets: z.record(MediaAssetSchema).default({}),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type VideoCollection = z.infer<typeof VideoCollectionSchema>;

export const CoverAspectRatioSchema = z.enum(["16:9", "4:3", "3:4", "9:16", "1:1", "custom"]);
export type CoverAspectRatio = z.infer<typeof CoverAspectRatioSchema>;

export const VideoCoverItemSchema = z.object({
  id: z.string().min(1),
  url: z.string().min(1),
  label: z.string().default("封面"),
  aspect: CoverAspectRatioSchema.default("16:9"),
  width: z.number().int().positive().optional(),
  height: z.number().int().positive().optional(),
  isPrimary: z.boolean().default(false),
  createdAt: z.string(),
});
export type VideoCoverItem = z.infer<typeof VideoCoverItemSchema>;

export const TimelineProjectSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  description: z.string().default(""),
  collectionId: z.string().nullable().optional(),
  episodeNumber: z.number().int().min(1).nullable().optional(),
  coverUrl: z.string().nullable().optional(),
  covers: z.array(VideoCoverItemSchema).default([]),
  publishTitle: z.string().default(""),
  publishBody: z.string().default(""),
  version: z.number().int().min(1).default(1),
  createdAt: z.string(),
  updatedAt: z.string(),
  meta: ProjectMetaSchema,
  workflow: WorkflowStateSchema.optional(),
  composition: HyperframesCompositionSchema.optional(),
  audioTracks: z.array(AudioTrackItemSchema).default([]),
  beats: z.array(z.number().nonnegative()).default([]),
  assets: z.record(MediaAssetSchema).default({}),
  tracks: z.array(TrackSchema).default([]),
  captions: z.array(WordCaptionSchema).default([]),
  markers: z.array(TimelineMarkerSchema).default([]),
});

export type TimelineProject = z.infer<typeof TimelineProjectSchema>;

export const ActorSchema = z.enum(["human", "agent", "system"]);
export type Actor = z.infer<typeof ActorSchema>;

export const HistoryEntrySchema = z.object({
  id: z.string(),
  projectId: z.string(),
  version: z.number().int(),
  actor: ActorSchema,
  toolName: z.string(),
  summary: z.string(),
  createdAt: z.string(),
});

export type HistoryEntry = z.infer<typeof HistoryEntrySchema>;

export const RenderJobStatusSchema = z.enum([
  "queued",
  "running",
  "completed",
  "failed",
]);

export type RenderJobStatus = z.infer<typeof RenderJobStatusSchema>;

export const VideoExportCodecSchema = z.enum(["h264", "h265", "vp9-alpha"]);
export type VideoExportCodec = z.infer<typeof VideoExportCodecSchema>;

export const RenderJobSchema = z.object({
  id: z.string(),
  projectId: z.string(),
  kind: z.enum(["mp4", "still", "contact-sheet", "jianying-draft"]),
  status: RenderJobStatusSchema,
  progress: z.number().min(0).max(100),
  outputPath: z.string().nullable(),
  outputUrl: z.string().nullable(),
  error: z.string().nullable(),
  params: z.record(z.unknown()).default({}),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export type RenderJob = z.infer<typeof RenderJobSchema>;
