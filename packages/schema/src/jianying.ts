import type { Clip, MediaAsset, TimelineProject, Track } from "./types.js";

export interface JianyingBuildOptions {
  /** Draft folder name displayed in JianYing Pro */
  draftName?: string;
  /** Map from assetId -> target path string written inside draft_content.json */
  assetPathResolver: (asset: MediaAsset, bundledFilename: string) => string;
  /** Optional rendered master MP4 path (if already rendered, added as top visual reference track) */
  renderedVideo?: { path: string; filename: string; durationUs?: number } | null;
}

export interface JianyingDraftBundle {
  draftId: string;
  draftName: string;
  draftContent: Record<string, unknown>;
  draftMetaInfo: Record<string, unknown>;
  readmeText: string;
  bundledAssets: Array<{ asset: MediaAsset; bundledFilename: string }>;
  stats: {
    videoSegments: number;
    audioSegments: number;
    textSegments: number;
    durationUs: number;
  };
}

function makeUuid(seed: string): string {
  // Deterministic 36-char uppercase UUID v4-shaped identifier (no Node crypto needed in schema package)
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < seed.length; i++) {
    const ch = seed.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ (ch + i), 0x85ebca6b) >>> 0;
  }
  const hex = (n: number, len = 8) => (n >>> 0).toString(16).padStart(len, "0").toUpperCase();
  const h3 = Math.imul(h1 ^ 0xdeadbeef, 0x27d4eb2d) >>> 0;
  const h4 = Math.imul(h2 ^ 0xcafebabe, 0x165667b1) >>> 0;
  const raw = `${hex(h1)}${hex(h2)}${hex(h3)}${hex(h4)}`;
  return `${raw.slice(0, 8)}-${raw.slice(8, 12)}-4${raw.slice(13, 16)}-8${raw.slice(17, 20)}-${raw.slice(20, 32)}`;
}

function framesToUs(frames: number, fps: number): number {
  return Math.max(0, Math.round((frames / Math.max(1, fps)) * 1_000_000));
}

function sanitizeDraftFilename(name: string): string {
  const cleaned = name.replace(/[<>:"/\\|?*\x00-\x1f]/g, "_").trim();
  return cleaned.slice(0, 96) || "media.bin";
}

function buildTextContentPayload(text: string, fontSize = 8, colorRgb: [number, number, number] = [1, 1, 1]) {
  return JSON.stringify({
    styles: [
      {
        fill: {
          alpha: 1.0,
          content: {
            render_type: "solid",
            solid: { alpha: 1.0, color: colorRgb },
          },
        },
        range: [0, text.length],
        size: fontSize,
        bold: true,
        font: { id: "", path: "" },
      },
    ],
    text,
  });
}

function summarizeMotionCardText(clip: Clip): string {
  const p = clip.props ?? {};
  const candidates = [p.title, p.headline, p.name, p.label, p.quote, p.eyebrow, clip.name];
  for (const val of candidates) {
    if (typeof val === "string" && val.trim()) {
      return val.trim().slice(0, 48);
    }
  }
  return clip.name;
}

/**
 * Pure TypeScript JianYing Pro (剪映专业版 5.9 - 10.8) draft compiler.
 * Zero Python dependency: works identically on Linux Docker servers (Web .zip export)
 * and Windows PC Render Workers (direct write into JianYing Drafts folder).
 */
export function buildJianyingDraft(
  project: TimelineProject,
  options: JianyingBuildOptions,
): JianyingDraftBundle {
  const nowSec = Math.floor(Date.now() / 1000);
  const nowUs = Date.now() * 1000;
  const draftId = makeUuid(`draft:${project.id}:${project.version}`);
  const draftName =
    (options.draftName || `${project.name}_剪映草稿`)
      .replace(/[<>:"/\\|?*\x00-\x1f]/g, "_")
      .trim()
      .slice(0, 64) || `StudioDraft_${project.id}`;

  const fps = project.meta.fps || 30;
  const durationUs = framesToUs(project.meta.durationInFrames, fps);

  // Deduplicate bundled asset filenames cleanly
  const usedFilenames = new Set<string>();
  const bundledAssets: Array<{ asset: MediaAsset; bundledFilename: string }> = [];
  const assetInfoMap = new Map<string, { asset: MediaAsset; filename: string; resolvedPath: string }>();

  for (const asset of Object.values(project.assets)) {
    let fname = sanitizeDraftFilename(asset.name);
    if (!/\.[a-z0-9]{2,5}$/i.test(fname)) {
      const ext =
        asset.kind === "audio" ? ".mp3" : asset.kind === "video" ? ".mp4" : ".png";
      fname = `${fname}${ext}`;
    }
    const lowerKey = fname.toLowerCase();
    if (usedFilenames.has(lowerKey)) {
      const dot = fname.lastIndexOf(".");
      const stem = dot > 0 ? fname.slice(0, dot) : fname;
      const ext = dot > 0 ? fname.slice(dot) : "";
      let idx = 2;
      while (usedFilenames.has(`${stem}_${idx}${ext}`.toLowerCase())) idx++;
      fname = `${stem}_${idx}${ext}`;
    }
    usedFilenames.add(fname.toLowerCase());
    const resolvedPath = options.assetPathResolver(asset, fname);
    bundledAssets.push({ asset, bundledFilename: fname });
    assetInfoMap.set(asset.id, { asset, filename: fname, resolvedPath });
  }

  const videoMaterials: Array<Record<string, unknown>> = [];
  const audioMaterials: Array<Record<string, unknown>> = [];
  const textMaterials: Array<Record<string, unknown>> = [];
  const speedMaterials: Array<Record<string, unknown>> = [];
  const channelMaterials: Array<Record<string, unknown>> = [];
  const tracks: Array<Record<string, unknown>> = [];

  let videoSegmentsCount = 0;
  let audioSegmentsCount = 0;
  let textSegmentsCount = 0;

  const makeSpeedAndChannel = (segKey: string) => {
    const speedId = makeUuid(`speed:${segKey}`);
    const chId = makeUuid(`chan:${segKey}`);
    speedMaterials.push({ curve_speed: null, id: speedId, mode: 0, speed: 1.0, type: "speed" });
    channelMaterials.push({ audio_channel_mapping: 0, id: chId, is_config_open: false, type: "none" });
    return [speedId, chId];
  };

  // Optional rendered master MP4 video track (if provided)
  if (options.renderedVideo) {
    const matId = makeUuid(`rendered_master:${project.id}`);
    const segId = makeUuid(`rendered_seg:${project.id}`);
    const dur = options.renderedVideo.durationUs ?? durationUs;
    videoMaterials.push({
      id: matId,
      type: "video",
      material_name: options.renderedVideo.filename,
      path: options.renderedVideo.path,
      width: project.meta.width,
      height: project.meta.height,
      duration: dur,
      has_audio: true,
      category_name: "local",
    });
    const extraRefs = makeSpeedAndChannel(`rendered:${segId}`);
    tracks.push({
      id: makeUuid("track:rendered_master"),
      type: "video",
      attribute: 0,
      flag: 0,
      segments: [
        {
          id: segId,
          material_id: matId,
          extra_material_refs: extraRefs,
          source_timerange: { start: 0, duration: dur },
          target_timerange: { start: 0, duration: dur },
          volume: 1.0,
          speed: 1.0,
          clip: {
            alpha: 1.0,
            flip: { horizontal: false, vertical: false },
            rotation: 0.0,
            scale: { x: 1.0, y: 1.0 },
            transform: { x: 0.0, y: 0.0 },
          },
          visible: true,
          enable_adjust: true,
        },
      ],
    });
    videoSegmentsCount++;
  }

  // Convert project tracks into JianYing tracks
  const appendTrack = (track: Track) => {
    if (track.hidden || track.clips.length === 0) return;

    // 1. Video / Image clips track
    const mediaClips = track.clips.filter(
      (c) => (c.kind === "video" || c.kind === "image") && c.assetId && assetInfoMap.has(c.assetId),
    );
    if (mediaClips.length > 0) {
      const segments: Array<Record<string, unknown>> = [];
      for (const clip of mediaClips) {
        const info = assetInfoMap.get(clip.assetId!)!;
        const matId = makeUuid(`vmat:${clip.id}`);
        const segId = makeUuid(`vseg:${clip.id}`);
        const startUs = framesToUs(clip.fromFrame, fps);
        const segDurUs = Math.max(33_333, framesToUs(clip.durationInFrames, fps));
        const trimStartUs = framesToUs(clip.trimStartFrame ?? 0, fps);
        const isPhoto = clip.kind === "image";
        const matDurUs = isPhoto
          ? Math.max(segDurUs, 10_800_000_000)
          : Math.max(segDurUs + trimStartUs, Math.round((info.asset.durationSec ?? 0) * 1_000_000));

        videoMaterials.push({
          id: matId,
          type: isPhoto ? "photo" : "video",
          material_name: info.filename,
          path: info.resolvedPath,
          width: info.asset.width ?? project.meta.width,
          height: info.asset.height ?? project.meta.height,
          duration: matDurUs,
          has_audio: !isPhoto,
          category_name: "local",
        });

        const extraRefs = makeSpeedAndChannel(clip.id);
        segments.push({
          id: segId,
          material_id: matId,
          extra_material_refs: extraRefs,
          source_timerange: { start: isPhoto ? 0 : trimStartUs, duration: segDurUs },
          target_timerange: { start: startUs, duration: segDurUs },
          volume: isPhoto ? 0.0 : Number(clip.volume ?? 1),
          speed: 1.0,
          clip: {
            alpha: Number(clip.opacity ?? 1),
            flip: { horizontal: false, vertical: false },
            rotation: 0.0,
            scale: { x: 1.0, y: 1.0 },
            transform: { x: 0.0, y: 0.0 },
          },
          visible: true,
          enable_adjust: true,
        });
        videoSegmentsCount++;
      }
      tracks.push({
        id: makeUuid(`track:v:${track.id}`),
        type: "video",
        attribute: track.locked ? 1 : 0,
        flag: 0,
        segments,
      });
    }

    // 2. Audio clips track
    const audioClips = track.clips.filter(
      (c) => c.kind === "audio" && c.assetId && assetInfoMap.has(c.assetId),
    );
    if (audioClips.length > 0 && !track.muted) {
      const segments: Array<Record<string, unknown>> = [];
      for (const clip of audioClips) {
        const info = assetInfoMap.get(clip.assetId!)!;
        const matId = makeUuid(`amat:${clip.id}`);
        const segId = makeUuid(`aseg:${clip.id}`);
        const startUs = framesToUs(clip.fromFrame, fps);
        const segDurUs = Math.max(33_333, framesToUs(clip.durationInFrames, fps));
        const trimStartUs = framesToUs(clip.trimStartFrame ?? 0, fps);
        const matDurUs = Math.max(
          segDurUs + trimStartUs,
          Math.round((info.asset.durationSec ?? 0) * 1_000_000),
        );

        audioMaterials.push({
          id: matId,
          type: "extract_music",
          name: info.filename,
          path: info.resolvedPath,
          duration: matDurUs,
          category_name: "local",
        });

        const extraRefs = makeSpeedAndChannel(clip.id);
        segments.push({
          id: segId,
          material_id: matId,
          extra_material_refs: extraRefs,
          source_timerange: { start: trimStartUs, duration: segDurUs },
          target_timerange: { start: startUs, duration: segDurUs },
          volume: Number(clip.volume ?? 1),
          speed: 1.0,
          visible: true,
        });
        audioSegmentsCount++;
      }
      tracks.push({
        id: makeUuid(`track:a:${track.id}`),
        type: "audio",
        attribute: track.locked ? 1 : 0,
        flag: 0,
        segments,
      });
    }

    // 3. Motion cards -> editable title/cue text placeholders in JianYing so timing & copy transfer cleanly
    const motionClips = track.clips.filter(
      (c) =>
        c.kind === "motion-card" &&
        c.cardId !== "ambient-backdrop" &&
        c.cardId !== "word-sync-subtitles",
    );
    if (motionClips.length > 0) {
      const segments: Array<Record<string, unknown>> = [];
      for (const clip of motionClips) {
        const matId = makeUuid(`tmat:${clip.id}`);
        const segId = makeUuid(`tseg:${clip.id}`);
        const startUs = framesToUs(clip.fromFrame, fps);
        const segDurUs = Math.max(33_333, framesToUs(clip.durationInFrames, fps));
        const label = summarizeMotionCardText(clip);

        textMaterials.push({
          id: matId,
          type: "text",
          content: buildTextContentPayload(label, 9, [0.96, 0.97, 1.0]),
          alignment: 1,
          font_size: 9.0,
          line_spacing: 0.02,
          letter_spacing: 0.0,
          global_alpha: 1.0,
        });

        segments.push({
          id: segId,
          material_id: matId,
          extra_material_refs: [],
          target_timerange: { start: startUs, duration: segDurUs },
          clip: {
            alpha: Number(clip.opacity ?? 1),
            flip: { horizontal: false, vertical: false },
            rotation: 0.0,
            scale: { x: 1.0, y: 1.0 },
            transform: { x: 0.0, y: 0.15 },
          },
          visible: true,
        });
        textSegmentsCount++;
      }
      tracks.push({
        id: makeUuid(`track:t:${track.id}`),
        type: "text",
        attribute: 0,
        flag: 0,
        segments,
      });
    }
  };

  for (const track of project.tracks) {
    appendTrack(track);
  }

  // 3b. Independent FFmpeg Multi-Track Audio (HyperFrames v2.0 project.audioTracks)
  const independentAudio = (project.audioTracks ?? []).filter(
    (a) => !a.muted && a.assetId && assetInfoMap.has(a.assetId),
  );
  if (independentAudio.length > 0) {
    for (const item of independentAudio) {
      const info = assetInfoMap.get(item.assetId)!;
      const matId = makeUuid(`hfaudio_mat:${item.id}`);
      const segId = makeUuid(`hfaudio_seg:${item.id}`);
      const startUs = Math.max(0, Math.round(item.startSec * 1_000_000));
      const trimStartUs = Math.max(0, Math.round((item.trimStartSec ?? 0) * 1_000_000));
      const rawDurSec = item.durationSec ?? info.asset.durationSec ?? 5;
      const segDurUs = Math.max(100_000, Math.round(rawDurSec * 1_000_000));
      const matDurUs = Math.max(segDurUs + trimStartUs, Math.round((info.asset.durationSec ?? rawDurSec) * 1_000_000));

      audioMaterials.push({
        id: matId,
        type: "extract_music",
        name: info.filename,
        path: info.resolvedPath,
        duration: matDurUs,
        category_name: "local",
      });
      const extraRefs = makeSpeedAndChannel(`hf:${item.id}`);
      tracks.push({
        id: makeUuid(`track:hfaudio:${item.id}`),
        type: "audio",
        attribute: 0,
        flag: 0,
        segments: [
          {
            id: segId,
            material_id: matId,
            extra_material_refs: extraRefs,
            source_timerange: { start: trimStartUs, duration: segDurUs },
            target_timerange: { start: startUs, duration: segDurUs },
            volume: Number(item.volume ?? 1),
            speed: 1.0,
            visible: true,
          },
        ],
      });
      audioSegmentsCount++;
    }
  }

  // 4. Synchronized Captions Track (grouped into readable 1.8s / ~14-char subtitle lines for JianYing!)
  if (project.captions.length > 0) {
    const grouped: Array<{ text: string; startMs: number; endMs: number }> = [];
    let cur: { text: string; startMs: number; endMs: number } | null = null;

    for (const w of project.captions) {
      const gap = cur ? w.startMs - cur.endMs : 0;
      const nextLen = (cur?.text.length ?? 0) + w.text.length;
      if (!cur || gap > 450 || nextLen > 14 || w.endMs - cur.startMs > 2600) {
        if (cur) grouped.push(cur);
        cur = { text: w.text, startMs: w.startMs, endMs: Math.max(w.endMs, w.startMs + 120) };
      } else {
        const needsSpace = /[A-Za-z0-9]$/.test(cur.text) && /^[A-Za-z0-9]/.test(w.text);
        cur.text = `${cur.text}${needsSpace ? " " : ""}${w.text}`;
        cur.endMs = Math.max(cur.endMs, w.endMs);
      }
    }
    if (cur) grouped.push(cur);

    const captionSegments: Array<Record<string, unknown>> = [];
    grouped.forEach((line, idx) => {
      const matId = makeUuid(`submat:${idx}:${line.startMs}`);
      const segId = makeUuid(`subseg:${idx}:${line.startMs}`);
      const startUs = Math.max(0, Math.round(line.startMs * 1000));
      const durUs = Math.max(120_000, Math.round((line.endMs - line.startMs) * 1000));

      textMaterials.push({
        id: matId,
        type: "subtitle",
        content: buildTextContentPayload(line.text, 7.5, [1.0, 1.0, 1.0]),
        alignment: 1,
        font_size: 7.5,
        global_alpha: 1.0,
      });

      captionSegments.push({
        id: segId,
        material_id: matId,
        extra_material_refs: [],
        target_timerange: { start: startUs, duration: durUs },
        clip: {
          alpha: 1.0,
          flip: { horizontal: false, vertical: false },
          rotation: 0.0,
          scale: { x: 1.0, y: 1.0 },
          transform: { x: 0.0, y: -0.78 },
        },
        visible: true,
      });
      textSegmentsCount++;
    });

    if (captionSegments.length > 0) {
      tracks.push({
        id: makeUuid("track:subtitles"),
        type: "text",
        attribute: 0,
        flag: 0,
        segments: captionSegments,
      });
    }
  }

  const ratioStr =
    project.meta.width === project.meta.height
      ? "1:1"
      : project.meta.width > project.meta.height
        ? "16:9"
        : "9:16";

  const draftContent: Record<string, unknown> = {
    canvas_config: {
      width: project.meta.width,
      height: project.meta.height,
      ratio: ratioStr,
    },
    color_space: 0,
    config: {
      adjust_max_index: 1,
      attachment_info: [],
      combination_max_index: 1,
      export_range: null,
      extract_audio_last_index: 1,
      lyrics_recognition_id: "",
      lyrics_sync: true,
      maintrack_adsorb: true,
      material_save_mode: 0,
      multi_language_current: "zh-hans",
      original_sound_last_index: 1,
      record_audio_last_index: 1,
      sticker_max_index: 1,
      subtitle_recognition_id: "",
      subtitle_sync: true,
      video_mute: false,
      zoom_info_params: null,
    },
    create_time: nowSec,
    duration: durationUs,
    fps: Number(fps),
    id: draftId,
    is_drop_frame_timecode: false,
    keyframe_graph_list: [],
    last_modified_platform: {
      app_id: 3704,
      app_source: "lv",
      app_version: "5.9.0",
      os: "windows",
    },
    materials: {
      ai_translates: [],
      audio_balances: [],
      audio_effects: [],
      audio_fades: [],
      audio_track_indexes: [],
      audios: audioMaterials,
      beats: [],
      canvases: [],
      chromas: [],
      color_curves: [],
      digital_humans: [],
      drafts: [],
      effects: [],
      flowers: [],
      green_screens: [],
      handwrites: [],
      hsl: [],
      images: [],
      log_color_wheels: [],
      loudnesses: [],
      manual_deformations: [],
      masks: [],
      material_animations: [],
      material_colors: [],
      multi_language_refs: [],
      placeholders: [],
      plugin_effects: [],
      primary_color_wheels: [],
      realtime_denoises: [],
      shapes: [],
      smart_crops: [],
      smart_relights: [],
      sound_channel_mappings: channelMaterials,
      speeds: speedMaterials,
      stickers: [],
      tail_leaders: [],
      text_templates: [],
      texts: textMaterials,
      time_marks: [],
      transitions: [],
      video_effects: [],
      video_trackings: [],
      videos: videoMaterials,
      vocal_beautifys: [],
      vocal_separations: [],
    },
    name: draftName,
    new_version: "110.0.0",
    platform: {
      app_id: 3704,
      app_source: "lv",
      app_version: "5.9.0",
      os: "windows",
    },
    relationships: [],
    render_index_track_mode_on: false,
    retouch_cover: null,
    source: "default",
    static_cover_image_path: "",
    tracks,
    update_time: nowSec,
    version: 360000,
  };

  const totalAssetBytes = bundledAssets.reduce((sum, b) => sum + (b.asset.sizeBytes || 0), 0);
  const draftMetaInfo: Record<string, unknown> = {
    cloud_package_completed_time: "",
    draft_cloud_capcut_purchase_info: "",
    draft_cloud_last_action_download: false,
    draft_cloud_materials: [],
    draft_cloud_purchase_info: "",
    draft_cloud_template_id: "",
    draft_cloud_tutorial_info: "",
    draft_cloud_videocut_purchase_info: "",
    draft_cover: "draft_cover.jpg",
    draft_deeplink_url: "",
    draft_enterprise_info: {
      draft_enterprise_extra: "",
      draft_enterprise_id: "",
      draft_enterprise_name: "",
      enterprise_material: [],
    },
    draft_fold_path: "",
    draft_id: draftId,
    draft_is_ai_packaging_used: false,
    draft_is_ai_shorts: false,
    draft_is_ai_translate: false,
    draft_is_article_video_draft: false,
    draft_is_from_deeplink: "false",
    draft_is_invisible: false,
    draft_materials: [],
    draft_materials_copied_info: [],
    draft_name: draftName,
    draft_new_version: "",
    draft_removable_storage_device: "",
    draft_root_path: "",
    draft_segment_extra_info: [],
    draft_timeline_materials_size_: totalAssetBytes,
    draft_type: "",
    tm_draft_cloud_completed: "",
    tm_draft_cloud_modified: 0,
    tm_draft_create: nowUs,
    tm_draft_modified: nowUs,
    tm_draft_removed: 0,
    tm_duration: durationUs,
  };

  const readmeText = [
    `Agent Video Studio — 剪映专业版草稿导入说明`,
    `================================================`,
    `草稿名称：${draftName}`,
    `分辨率：${project.meta.width} × ${project.meta.height} @ ${fps}fps`,
    `包含内容：${videoSegmentsCount} 个视频/图片片段、${audioSegmentsCount} 个音频片段、${textSegmentsCount} 条标题与同步字幕`,
    ``,
    `【Windows 剪映专业版导入步骤】`,
    `1. 完全关闭剪映专业版（确保后台无 JianyingPro.exe）。`,
    `2. 将解压出的整个文件夹复制到剪映草稿目录（默认位置）：`,
    `   %LOCALAPPDATA%\\JianyingPro\\User Data\\Projects\\com.lveditor.draft\\`,
    `   （若你在剪映「全局设置 → 草稿位置」自定义过目录，请复制到你的自定义目录）`,
    `3. 重新打开剪映专业版，即可在草稿列表看到「${draftName}」。`,
    ``,
    `【小贴士】`,
    `- 工程中所有的实拍视频、截图、AI配音、字幕与章节标题占位均已对齐时间轴。`,
    `- 如需在剪映中保留复杂 HyperFrames 3D/GSAP/图表动效，可同时在工作台导出「透明通道 WebM (VP9 Alpha)」或「4K MP4」直接拖入叠加！`,
  ].join("\r\n");

  return {
    draftId,
    draftName,
    draftContent,
    draftMetaInfo,
    readmeText,
    bundledAssets,
    stats: {
      videoSegments: videoSegmentsCount,
      audioSegments: audioSegmentsCount,
      textSegments: textSegmentsCount,
      durationUs,
    },
  };
}
