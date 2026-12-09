import React, { useRef, useState } from "react";
import {
  Eye,
  EyeOff,
  Lock,
  Plus,
  Unlock,
  Volume2,
  VolumeX,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import {
  CARD_MAP,
  type Clip,
  type TimelineOperation,
  type TimelineProject,
  type Track,
  type TrackType,
} from "@studio/schema";

interface TimelinePanelProps {
  project: TimelineProject;
  currentFrame: number;
  selectedClipId: string | null;
  onSeek: (frame: number) => void;
  onSelectClip: (clipId: string | null) => void;
  onApplyOp: (op: TimelineOperation, toolName?: string) => void;
}

const TRACK_COLORS: Record<TrackType, string> = {
  backdrop: "#475569",
  video: "#0284c7",
  motion: "#6366f1",
  subtitle: "#a855f7",
  audio: "#10b981",
};

interface DragState {
  clipId: string;
  mode: "move" | "trim-left" | "trim-right";
  startX: number;
  origFrom: number;
  origDuration: number;
  currentFrom: number;
  currentDuration: number;
}

export const TimelinePanel: React.FC<TimelinePanelProps> = ({
  project,
  currentFrame,
  selectedClipId,
  onSeek,
  onSelectClip,
  onApplyOp,
}) => {
  const [pxPerFrame, setPxPerFrame] = useState(2.4);
  const [drag, setDrag] = useState<DragState | null>(null);
  const rulerRef = useRef<HTMLDivElement>(null);

  const totalFrames = Math.max(project.meta.durationInFrames, 300);
  const timelineWidth = Math.max(820, Math.round(totalFrames * pxPerFrame + 120));
  const fps = project.meta.fps;

  const frameFromClientX = (clientX: number) => {
    const rect = rulerRef.current?.getBoundingClientRect();
    if (!rect) return 0;
    const x = Math.max(0, clientX - rect.left);
    return Math.min(totalFrames - 1, Math.round(x / pxPerFrame));
  };

  const handleRulerPointerDown = (e: React.PointerEvent) => {
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    onSeek(frameFromClientX(e.clientX));
  };

  const handleRulerPointerMove = (e: React.PointerEvent) => {
    if (e.buttons !== 1) return;
    onSeek(frameFromClientX(e.clientX));
  };

  const startClipDrag = (
    e: React.PointerEvent,
    clip: Clip,
    mode: DragState["mode"],
  ) => {
    e.stopPropagation();
    onSelectClip(clip.id);
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    setDrag({
      clipId: clip.id,
      mode,
      startX: e.clientX,
      origFrom: clip.fromFrame,
      origDuration: clip.durationInFrames,
      currentFrom: clip.fromFrame,
      currentDuration: clip.durationInFrames,
    });
  };

  const moveClipDrag = (e: React.PointerEvent) => {
    if (!drag) return;
    const deltaFrames = Math.round((e.clientX - drag.startX) / pxPerFrame);
    if (drag.mode === "move") {
      setDrag({
        ...drag,
        currentFrom: Math.max(0, drag.origFrom + deltaFrames),
      });
    } else if (drag.mode === "trim-right") {
      setDrag({
        ...drag,
        currentDuration: Math.max(10, drag.origDuration + deltaFrames),
      });
    } else if (drag.mode === "trim-left") {
      const clampedDelta = Math.min(drag.origDuration - 10, Math.max(-drag.origFrom, deltaFrames));
      setDrag({
        ...drag,
        currentFrom: drag.origFrom + clampedDelta,
        currentDuration: drag.origDuration - clampedDelta,
      });
    }
  };

  const endClipDrag = () => {
    if (!drag) return;
    const changed =
      drag.currentFrom !== drag.origFrom || drag.currentDuration !== drag.origDuration;
    const finished = drag;
    setDrag(null);
    if (changed) {
      onApplyOp(
        {
          type: "clip.update",
          clipId: finished.clipId,
          patch: {
            fromFrame: finished.currentFrom,
            durationInFrames: finished.currentDuration,
          },
        },
        "timeline_drag",
      );
    }
  };

  const addTrack = () => {
    const id = `track-${Date.now().toString(36)}`;
    onApplyOp(
      {
        type: "track.upsert",
        track: {
          id,
          type: "motion",
          name: `图层 ${project.tracks.length + 1}`,
        },
      },
      "track_add",
    );
  };

  const toggleTrackProp = (track: Track, key: "locked" | "hidden" | "muted") => {
    onApplyOp(
      {
        type: "track.update",
        trackId: track.id,
        patch: { [key]: !track[key] },
      },
      `track_toggle_${key}`,
    );
  };

  // Compute ruler second ticks
  const secStep = pxPerFrame * fps < 46 ? 2 : 1;
  const totalSecs = Math.ceil(totalFrames / fps);
  const ticks: number[] = [];
  for (let s = 0; s <= totalSecs; s += secStep) ticks.push(s);

  return (
    <div
      className="flex flex-col border-t select-none"
      style={{
        height: 268,
        backgroundColor: "var(--studio-panel)",
        borderColor: "var(--studio-border)",
      }}
    >
      {/* Timeline toolbar */}
      <div
        className="flex items-center justify-between px-3 py-1.5 border-b text-xs"
        style={{ borderColor: "var(--studio-border)" }}
      >
        <div className="flex items-center gap-2">
          <span className="font-semibold tracking-wide text-[11px] opacity-80">
            多轨时间轴
          </span>
          <span className="font-mono text-[11px] opacity-55 tabular-nums">
            {project.tracks.length} 条轨道 · {totalFrames} 帧（{(totalFrames / fps).toFixed(1)} 秒）
          </span>
          <button
            onClick={addTrack}
            className="ml-2 inline-flex items-center gap-1 px-2 py-0.5 rounded bg-indigo-500/15 text-indigo-400 hover:bg-indigo-500/25 transition cursor-pointer"
          >
            <Plus className="w-3 h-3" /> 新增轨道
          </button>
        </div>

        <div className="flex items-center gap-2">
          <ZoomOut className="w-3.5 h-3.5 opacity-60" />
          <input
            type="range"
            min={1}
            max={7}
            step={0.2}
            value={pxPerFrame}
            onChange={(e) => setPxPerFrame(Number(e.target.value))}
            className="w-24 accent-indigo-500 cursor-pointer"
          />
          <ZoomIn className="w-3.5 h-3.5 opacity-60" />
        </div>
      </div>

      {/* Scrollable multi-track grid */}
      <div className="flex-1 flex overflow-hidden">
        {/* Left sticky track headers */}
        <div
          className="w-52 shrink-0 border-r overflow-y-auto"
          style={{ borderColor: "var(--studio-border)" }}
        >
          <div
            className="h-7 px-3 flex items-center text-[10px] font-medium tracking-wider opacity-55 border-b"
            style={{ borderColor: "var(--studio-border)" }}
          >
            轨道与防覆盖锁
          </div>
          {project.tracks.map((track) => (
            <div
              key={track.id}
              className="h-10 px-2.5 flex items-center justify-between border-b text-xs"
              style={{ borderColor: "var(--studio-border)" }}
            >
              <div className="flex items-center gap-2 min-w-0">
                <span
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{ backgroundColor: TRACK_COLORS[track.type] }}
                />
                <span className="truncate font-medium" title={track.name}>
                  {track.name}
                </span>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  onClick={() => toggleTrackProp(track, "locked")}
                  title={
                    track.locked
                      ? "已锁定（禁止外部 Agent 修改）"
                      : "锁定轨道，防止 Agent 误覆盖"
                  }
                  className={`p-1 rounded transition cursor-pointer ${
                    track.locked
                      ? "bg-amber-500/20 text-amber-400"
                      : "opacity-45 hover:opacity-100"
                  }`}
                >
                  {track.locked ? <Lock className="w-3 h-3" /> : <Unlock className="w-3 h-3" />}
                </button>
                <button
                  onClick={() => toggleTrackProp(track, "hidden")}
                  title={track.hidden ? "显示此轨道" : "隐藏此轨道"}
                  className={`p-1 rounded transition cursor-pointer ${
                    track.hidden ? "text-rose-400" : "opacity-45 hover:opacity-100"
                  }`}
                >
                  {track.hidden ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
                </button>
                {track.type === "audio" || track.type === "video" ? (
                  <button
                    onClick={() => toggleTrackProp(track, "muted")}
                    title={track.muted ? "取消静音" : "静音此轨道"}
                    className={`p-1 rounded transition cursor-pointer ${
                      track.muted ? "text-rose-400" : "opacity-45 hover:opacity-100"
                    }`}
                  >
                    {track.muted ? (
                      <VolumeX className="w-3 h-3" />
                    ) : (
                      <Volume2 className="w-3 h-3" />
                    )}
                  </button>
                ) : null}
              </div>
            </div>
          ))}
        </div>

        {/* Right scrollable lanes */}
        <div
          className="flex-1 overflow-auto relative"
          onClick={() => onSelectClip(null)}
        >
          <div style={{ width: timelineWidth, position: "relative" }}>
            {/* Ruler */}
            <div
              ref={rulerRef}
              onPointerDown={handleRulerPointerDown}
              onPointerMove={handleRulerPointerMove}
              className="h-7 border-b relative cursor-ew-resize sticky top-0 z-20"
              style={{
                backgroundColor: "var(--studio-panel-2)",
                borderColor: "var(--studio-border)",
              }}
            >
              {ticks.map((sec) => (
                <div
                  key={sec}
                  style={{ left: sec * fps * pxPerFrame }}
                  className="absolute top-0 bottom-0 border-l border-white/10 pl-1 text-[10px] font-mono opacity-55 flex items-center tabular-nums"
                >
                  {sec}秒
                </div>
              ))}
              {project.markers.map((m) => (
                <div
                  key={m.id}
                  style={{ left: m.frame * pxPerFrame }}
                  title={`${m.label}（第 ${m.frame} 帧）`}
                  className="absolute bottom-0 px-1 py-0.5 text-[9px] font-mono rounded-t bg-cyan-500/25 text-cyan-300 border-l border-cyan-400 pointer-events-none"
                >
                  {m.label}
                </div>
              ))}
            </div>

            {/* Track lanes */}
            {project.tracks.map((track) => (
              <div
                key={track.id}
                className="h-10 border-b relative"
                style={{
                  borderColor: "var(--studio-border)",
                  opacity: track.hidden ? 0.35 : 1,
                  backgroundColor: track.locked ? "rgba(245, 158, 11, 0.04)" : "transparent",
                }}
              >
                {track.clips.map((clip) => {
                  const isDragging = drag?.clipId === clip.id;
                  const from = isDragging ? drag.currentFrom : clip.fromFrame;
                  const dur = isDragging ? drag.currentDuration : clip.durationInFrames;
                  const left = from * pxPerFrame;
                  const width = Math.max(24, dur * pxPerFrame);
                  const selected = selectedClipId === clip.id;
                  const color = TRACK_COLORS[track.type];

                  return (
                    <div
                      key={clip.id}
                      onClick={(e) => {
                        e.stopPropagation();
                        onSelectClip(clip.id);
                      }}
                      onPointerDown={(e) => startClipDrag(e, clip, "move")}
                      onPointerMove={moveClipDrag}
                      onPointerUp={endClipDrag}
                      style={{
                        left,
                        width,
                        backgroundColor: selected ? `${color}48` : `${color}2b`,
                        borderColor: selected ? "#22d3ee" : `${color}88`,
                      }}
                      className="absolute top-1.5 bottom-1.5 rounded-md border flex items-center px-2 cursor-grab active:cursor-grabbing group overflow-hidden"
                    >
                      {/* Left trim handle */}
                      <div
                        onPointerDown={(e) => startClipDrag(e, clip, "trim-left")}
                        className="absolute left-0 top-0 bottom-0 w-1.5 cursor-col-resize hover:bg-cyan-400/70"
                      />

                      <div className="flex items-center gap-1.5 min-w-0 text-[11px] font-medium truncate">
                        {clip.locked && <Lock className="w-2.5 h-2.5 text-amber-400 shrink-0" />}
                        <span className="truncate">{clip.name}</span>
                        {clip.cardId &&
                          CARD_MAP[clip.cardId]?.name &&
                          CARD_MAP[clip.cardId].name !== clip.name && (
                            <span className="opacity-55 text-[10px] shrink-0">
                              · {CARD_MAP[clip.cardId].name}
                            </span>
                          )}
                      </div>

                      {/* Right trim handle */}
                      <div
                        onPointerDown={(e) => startClipDrag(e, clip, "trim-right")}
                        className="absolute right-0 top-0 bottom-0 w-1.5 cursor-col-resize hover:bg-cyan-400/70"
                      />
                    </div>
                  );
                })}
              </div>
            ))}

            {/* Playhead line */}
            <div
              style={{ left: currentFrame * pxPerFrame }}
              className="absolute top-0 bottom-0 w-px bg-cyan-400 pointer-events-none z-30 shadow-[0_0_8px_#22d3ee]"
            >
              <div className="w-2.5 h-2.5 -ml-[4.5px] bg-cyan-400 rounded-b-sm" />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
