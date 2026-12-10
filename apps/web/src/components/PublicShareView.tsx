import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Crosshair,
  Download,
  Film,
  Loader2,
  MessageSquarePlus,
  Pause,
  Play,
  Send,
  SkipBack,
  Volume2,
  VolumeX,
} from "lucide-react";
import { studioApi, type PublicSharePayload, type ReviewCommentItem } from "../api";

function formatClock(sec: number): string {
  const s = Math.max(0, sec);
  const m = Math.floor(s / 60);
  const rem = Math.floor(s % 60);
  const cs = Math.floor((s - Math.floor(s)) * 100);
  return `${String(m).padStart(2, "0")}:${String(rem).padStart(2, "0")}.${String(cs).padStart(2, "0")}`;
}

export const PublicShareView: React.FC<{ token: string }> = ({ token }) => {
  const [data, setData] = useState<PublicSharePayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [currentFrame, setCurrentFrame] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [muted, setMuted] = useState(false);

  const [pinMode, setPinMode] = useState(false);
  const [dragBox, setDragBox] = useState<{
    startX: number;
    startY: number;
    curX: number;
    curY: number;
  } | null>(null);
  const [pinCoords, setPinCoords] = useState<{
    kind: "point" | "box";
    x: number;
    y: number;
    x1?: number;
    y1?: number;
    x2?: number;
    y2?: number;
  } | null>(null);
  const [authorName, setAuthorName] = useState(() => localStorage.getItem("avs_reviewer_name") || "");
  const [commentText, setCommentText] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [comments, setComments] = useState<ReviewCommentItem[]>([]);

  const iframeRef = useRef<HTMLIFrameElement>(null);
  const frameRef = useRef(0);
  frameRef.current = currentFrame;
  const audioRefs = useRef<Map<string, HTMLAudioElement>>(new Map());

  useEffect(() => {
    void studioApi
      .getPublicShare(token)
      .then((res) => {
        setData(res);
        setComments(res.comments);
      })
      .catch((err) => setError(err instanceof Error ? err.message : "加载分享失败"));
  }, [token]);

  const fps = Math.max(1, data?.project.meta.fps || 30);
  const totalFrames = Math.max(1, data?.project.meta.durationInFrames || 450);
  const totalSec = totalFrames / fps;

  const sendSeek = useCallback(
    (timeSec: number) => {
      const clamped = Math.max(0, Math.min(totalSec, timeSec));
      iframeRef.current?.contentWindow?.postMessage({ type: "hf:seek", timeSec: clamped }, "*");
    },
    [totalSec],
  );

  const syncAudio = useCallback(
    (timeSec: number, playing: boolean) => {
      for (const t of data?.project.audioPreviewTracks ?? []) {
        const el = audioRefs.current.get(t.id);
        if (!el) continue;
        const dur = t.durationSec ?? totalSec;
        const inRange = timeSec >= t.startSec && timeSec < t.startSec + dur;
        const offset = Math.max(0, t.trimStartSec + (timeSec - t.startSec));
        el.muted = muted;
        el.volume = Math.max(0, Math.min(1, t.volume));
        if (!inRange || !playing) {
          if (!el.paused) el.pause();
          if (inRange && Math.abs(el.currentTime - offset) > 0.15) {
            try {
              el.currentTime = offset;
            } catch {}
          }
        } else {
          if (Math.abs(el.currentTime - offset) > 0.25) {
            try {
              el.currentTime = offset;
            } catch {}
          }
          if (el.paused) void el.play().catch(() => undefined);
        }
      }
    },
    [data?.project.audioPreviewTracks, muted, totalSec],
  );

  useEffect(() => {
    const onMsg = (evt: MessageEvent) => {
      if (evt.data?.type === "hf:ready") {
        sendSeek(frameRef.current / fps);
      }
    };
    window.addEventListener("message", onMsg);
    return () => window.removeEventListener("message", onMsg);
  }, [fps, sendSeek]);

  useEffect(() => {
    if (!isPlaying) {
      sendSeek(currentFrame / fps);
      syncAudio(currentFrame / fps, false);
    }
  }, [currentFrame, fps, isPlaying, sendSeek, syncAudio]);

  useEffect(() => {
    if (!isPlaying) {
      syncAudio(frameRef.current / fps, false);
      return;
    }
    let rafId = 0;
    let startWall = performance.now();
    let startSec = frameRef.current / fps;
    if (startSec >= totalSec - 0.04) startSec = 0;

    const tick = (now: number) => {
      let nextSec = startSec + (now - startWall) / 1000;
      if (nextSec >= totalSec) {
        startWall = now;
        startSec = 0;
        nextSec = 0;
      }
      const nextFrame = Math.min(totalFrames - 1, Math.floor(nextSec * fps));
      sendSeek(nextSec);
      syncAudio(nextSec, true);
      if (nextFrame !== frameRef.current) {
        frameRef.current = nextFrame;
        setCurrentFrame(nextFrame);
      }
      rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);
    return () => {
      window.cancelAnimationFrame(rafId);
      syncAudio(frameRef.current / fps, false);
    };
  }, [fps, isPlaying, sendSeek, syncAudio, totalFrames, totalSec]);

  const handleSubmitComment = async () => {
    if (!commentText.trim() || !data?.share.allowComments) return;
    setSubmitting(true);
    try {
      const name = authorName.trim() || "客户审片";
      if (authorName.trim()) localStorage.setItem("avs_reviewer_name", authorName.trim());
      const boxPrefix =
        pinCoords?.kind === "box" &&
        pinCoords.x1 !== undefined &&
        pinCoords.y1 !== undefined &&
        pinCoords.x2 !== undefined &&
        pinCoords.y2 !== undefined
          ? `[框选区域 X=${pinCoords.x1}%~${pinCoords.x2}%, Y=${pinCoords.y1}%~${pinCoords.y2}%] `
          : "";
      const res = await studioApi.postPublicComment(token, {
        authorName: name,
        timeSec: Number((currentFrame / fps).toFixed(2)),
        ...(pinCoords ? { xPercent: pinCoords.x, yPercent: pinCoords.y } : {}),
        content: `${boxPrefix}${commentText.trim()}`,
      });
      setComments((prev) => [res.comment, ...prev]);
      setCommentText("");
      setPinCoords(null);
      setDragBox(null);
      setPinMode(false);
    } catch (err) {
      alert(err instanceof Error ? err.message : "提交失败");
    } finally {
      setSubmitting(false);
    }
  };

  if (error) {
    return (
      <div className="h-screen w-screen ba-stage-bg text-[var(--ba-text)] flex flex-col items-center justify-center p-6 text-center">
        <div className="bg-[var(--ba-panel)] border border-[var(--ba-border)] rounded-2xl p-6 space-y-3 ba-shadow-md max-w-md">
          <Film className="w-10 h-10 text-[var(--ba-pink-text)] mx-auto" />
          <div className="text-lg font-bold">无法打开审片分享链接</div>
          <div className="text-[0.9375rem] text-[var(--ba-muted)]">{error}</div>
        </div>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="h-screen w-screen ba-stage-bg text-[var(--ba-text)] flex items-center justify-center gap-2 text-[0.9375rem] font-medium">
        <Loader2 className="w-4 h-4 animate-spin text-[var(--ba-blue-text)]" />
        正在加载审片视频...
      </div>
    );
  }

  const latestMp4 = data.completedRenders[0];

  return (
    <div className="h-screen w-screen bg-[var(--ba-soft)] text-[var(--ba-text)] flex flex-col overflow-hidden">
      <div className="hidden" aria-hidden="true">
        {data.project.audioPreviewTracks.map((t) => (
          <audio
            key={t.id}
            src={t.url}
            preload="auto"
            ref={(el) => {
              if (el) audioRefs.current.set(t.id, el);
              else audioRefs.current.delete(t.id);
            }}
          />
        ))}
      </div>

      {/* Header */}
      <header className="h-13 shrink-0 px-4 border-b border-[var(--ba-border)] bg-[var(--ba-panel)] flex items-center justify-between gap-3 ba-shadow-sm">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-7 h-7 rounded-lg bg-gradient-to-br from-[var(--ba-primary)] to-[var(--ba-accent)] text-white flex items-center justify-center font-black text-sm shadow-xs">
            HF
          </div>
          <div className="font-bold text-[0.9375rem] truncate text-[var(--ba-text)]">{data.share.title}</div>
          <span className="px-2 py-0.5 rounded-full bg-[var(--ba-soft)] text-[var(--ba-blue-text)] border border-[var(--ba-border)] text-xs font-mono font-semibold">
            只读审片 · v{data.project.version}
          </span>
        </div>

        <div className="flex items-center gap-2">
          {latestMp4 && (
            <a
              href={latestMp4.outputUrl}
              download
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-[var(--ba-primary)] hover:bg-[var(--ba-primary-hover)] text-white text-sm font-bold shadow-xs"
            >
              <Download className="w-3.5 h-3.5" />
              下载成片 MP4
            </a>
          )}
        </div>
      </header>

      {/* Body */}
      <div className="flex-1 flex overflow-hidden">
        {/* Video Stage */}
        <main className="flex-1 flex flex-col overflow-hidden">
          <div className="flex-1 flex items-center justify-center p-5 overflow-hidden ba-stage-bg">
            <div
              className="relative rounded-2xl overflow-hidden ba-shadow-stage bg-[#0F1B33]"
              style={{
                aspectRatio: `${data.project.meta.width} / ${data.project.meta.height}`,
                maxHeight: "100%",
                maxWidth: "100%",
                width:
                  data.project.meta.width >= data.project.meta.height ? "min(100%, 960px)" : "auto",
                height: data.project.meta.width < data.project.meta.height ? "100%" : "auto",
              }}
            >
              <iframe
                ref={iframeRef}
                title="审片播放"
                src={`/api/public/share/${encodeURIComponent(token)}/preview.html?v=${data.project.version}`}
                sandbox="allow-scripts allow-same-origin"
                className="w-full h-full border-0 block"
              />

              {pinMode && (
                <div
                  onPointerDown={(e) => {
                    if (e.button !== 0) return;
                    const rect = e.currentTarget.getBoundingClientRect();
                    const x = Number(
                      Math.max(0, Math.min(100, ((e.clientX - rect.left) / rect.width) * 100)).toFixed(
                        1,
                      ),
                    );
                    const y = Number(
                      Math.max(0, Math.min(100, ((e.clientY - rect.top) / rect.height) * 100)).toFixed(
                        1,
                      ),
                    );
                    e.currentTarget.setPointerCapture(e.pointerId);
                    setIsPlaying(false);
                    setPinCoords(null);
                    setDragBox({ startX: x, startY: y, curX: x, curY: y });
                  }}
                  onPointerMove={(e) => {
                    if (!dragBox) return;
                    const rect = e.currentTarget.getBoundingClientRect();
                    const x = Number(
                      Math.max(0, Math.min(100, ((e.clientX - rect.left) / rect.width) * 100)).toFixed(
                        1,
                      ),
                    );
                    const y = Number(
                      Math.max(0, Math.min(100, ((e.clientY - rect.top) / rect.height) * 100)).toFixed(
                        1,
                      ),
                    );
                    setDragBox((prev) => (prev ? { ...prev, curX: x, curY: y } : null));
                  }}
                  onPointerUp={(e) => {
                    if (!dragBox) return;
                    try {
                      e.currentTarget.releasePointerCapture(e.pointerId);
                    } catch {}
                    const dx = Math.abs(dragBox.curX - dragBox.startX);
                    const dy = Math.abs(dragBox.curY - dragBox.startY);
                    if (dx < 1.5 && dy < 1.5) {
                      setPinCoords({ kind: "point", x: dragBox.startX, y: dragBox.startY });
                    } else {
                      const x1 = Number(Math.min(dragBox.startX, dragBox.curX).toFixed(1));
                      const x2 = Number(Math.max(dragBox.startX, dragBox.curX).toFixed(1));
                      const y1 = Number(Math.min(dragBox.startY, dragBox.curY).toFixed(1));
                      const y2 = Number(Math.max(dragBox.startY, dragBox.curY).toFixed(1));
                      setPinCoords({
                        kind: "box",
                        x: Number(((x1 + x2) / 2).toFixed(1)),
                        y: Number(((y1 + y2) / 2).toFixed(1)),
                        x1,
                        y1,
                        x2,
                        y2,
                      });
                    }
                    setDragBox(null);
                  }}
                  className="absolute inset-0 z-20 cursor-crosshair bg-[var(--ba-primary)]/10 border-2 border-[var(--ba-border-strong)] select-none touch-none"
                >
                  <div className="absolute top-3 left-1/2 -translate-x-1/2 px-3.5 py-1 rounded-full bg-[var(--ba-elevated)]/95 border border-[var(--ba-border)] text-[var(--ba-text)] text-sm font-semibold ba-shadow-md pointer-events-none whitespace-nowrap">
                    单击标点 或 拖拽框选需要修改的区域，再在右侧填写意见
                  </div>
                  {dragBox && (
                    <div
                      style={{
                        left: `${Math.min(dragBox.startX, dragBox.curX)}%`,
                        top: `${Math.min(dragBox.startY, dragBox.curY)}%`,
                        width: `${Math.abs(dragBox.curX - dragBox.startX)}%`,
                        height: `${Math.abs(dragBox.curY - dragBox.startY)}%`,
                      }}
                      className="pointer-events-none absolute border-2 border-dashed border-[var(--ba-primary)] bg-[var(--ba-primary)]/20 rounded-md"
                    />
                  )}
                </div>
              )}

              {pinCoords &&
                (pinCoords.kind === "box" &&
                pinCoords.x1 !== undefined &&
                pinCoords.y1 !== undefined &&
                pinCoords.x2 !== undefined &&
                pinCoords.y2 !== undefined ? (
                  <div
                    style={{
                      left: `${pinCoords.x1}%`,
                      top: `${pinCoords.y1}%`,
                      width: `${pinCoords.x2 - pinCoords.x1}%`,
                      height: `${pinCoords.y2 - pinCoords.y1}%`,
                    }}
                    className="pointer-events-none absolute z-30 border-2 border-[var(--ba-primary)] bg-[var(--ba-primary)]/18 rounded-lg shadow-[0_0_0_2px_rgba(255,255,255,0.85)]"
                  />
                ) : (
                  <div
                    style={{ left: `${pinCoords.x}%`, top: `${pinCoords.y}%` }}
                    className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 z-30 w-6 h-6 rounded-full border-2 border-white bg-[var(--ba-primary)]/60 shadow-[0_0_20px_rgba(18,138,250,0.85)]"
                  />
                ))}
            </div>
          </div>

          {/* Transport */}
          <div className="shrink-0 px-5 py-3 border-t border-[var(--ba-border)] bg-[var(--ba-panel)] space-y-2">
            <input
              type="range"
              min={0}
              max={Math.max(0, totalFrames - 1)}
              value={currentFrame}
              onChange={(e) => {
                setIsPlaying(false);
                setCurrentFrame(Number(e.target.value));
              }}
              className="w-full accent-[#128AFA] cursor-pointer h-1.5"
            />
            <div className="flex items-center justify-between text-sm">
              <span className="font-mono font-semibold text-[var(--ba-text)]">
                {formatClock(currentFrame / fps)}{" "}
                <span className="text-[var(--ba-muted)] font-normal">/ {formatClock(totalSec)}</span>
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  onClick={() => {
                    setIsPlaying(false);
                    setCurrentFrame(0);
                  }}
                  className="p-1.5 rounded-lg hover:bg-[var(--ba-soft)] text-[var(--ba-text)] cursor-pointer"
                >
                  <SkipBack className="w-3.5 h-3.5" />
                </button>
                <button
                  onClick={() => {
                    setIsPlaying(false);
                    setCurrentFrame(Math.max(0, currentFrame - 1));
                  }}
                  className="p-1.5 rounded-lg hover:bg-[var(--ba-soft)] text-[var(--ba-text)] cursor-pointer"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <button
                  onClick={() => setIsPlaying((p) => !p)}
                  className="w-9 h-9 rounded-full bg-[var(--ba-primary)] hover:bg-[var(--ba-primary-hover)] text-white flex items-center justify-center shadow-sm cursor-pointer"
                >
                  {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 ml-0.5" />}
                </button>
                <button
                  onClick={() => {
                    setIsPlaying(false);
                    setCurrentFrame(Math.min(totalFrames - 1, currentFrame + 1));
                  }}
                  className="p-1.5 rounded-lg hover:bg-[var(--ba-soft)] text-[var(--ba-text)] cursor-pointer"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
              <button
                onClick={() => setMuted((m) => !m)}
                className="p-1.5 rounded-lg hover:bg-[var(--ba-soft)] text-[var(--ba-muted)] hover:text-[var(--ba-blue-text)] cursor-pointer"
              >
                {muted ? (
                  <VolumeX className="w-4 h-4 text-[var(--ba-pink-text)]" />
                ) : (
                  <Volume2 className="w-4 h-4" />
                )}
              </button>
            </div>
          </div>
        </main>

        {/* Timestamped Client Comments Sidebar (MomoTalk Peach-Pink Accent) */}
        {data.share.allowComments && (
          <aside className="w-84 shrink-0 border-l border-[var(--ba-border)] bg-[var(--ba-panel)] flex flex-col">
            <div className="px-4 py-3 border-b border-[var(--ba-pink-border)] bg-[var(--ba-pink-bg)] font-bold text-sm flex items-center justify-between">
              <span className="flex items-center gap-1.5 text-[var(--ba-text)]">
                <MessageSquarePlus className="w-4 h-4 text-[var(--ba-pink-text)]" />
                审片修改意见 ({comments.length})
              </span>
              <button
                onClick={() => {
                  setIsPlaying(false);
                  setPinMode((v) => !v);
                }}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full border text-xs font-bold cursor-pointer transition ${
                  pinMode
                    ? "border-[var(--ba-primary)] bg-[var(--ba-primary)] text-white"
                    : "border-[var(--ba-border)] bg-[var(--ba-panel)] text-[var(--ba-text)] hover:bg-[var(--ba-soft)]"
                }`}
              >
                <Crosshair className="w-3 h-3" />
                {pinMode ? "退出圈点" : "画面圈点"}
              </button>
            </div>

            <div className="p-3 border-b border-[var(--ba-border)] bg-[var(--ba-panel)] space-y-2 text-sm">
              <div className="flex items-center justify-between text-[0.8125rem] text-[var(--ba-blue-text)] font-mono font-semibold">
                <span>锚定时间：{formatClock(currentFrame / fps)}</span>
                {pinCoords && (
                  <span>
                    {pinCoords.kind === "box" &&
                    pinCoords.x1 !== undefined &&
                    pinCoords.y1 !== undefined &&
                    pinCoords.x2 !== undefined &&
                    pinCoords.y2 !== undefined
                      ? `框选 (${pinCoords.x1}%~${pinCoords.x2}%, ${pinCoords.y1}%~${pinCoords.y2}%)`
                      : `坐标 (${pinCoords.x}%, ${pinCoords.y}%)`}
                  </span>
                )}
              </div>
              <input
                type="text"
                value={authorName}
                onChange={(e) => setAuthorName(e.target.value)}
                placeholder="你的称呼（选填，如：甲方/运营）"
                className="w-full rounded-xl px-2.5 py-1.5 bg-[var(--ba-panel-2)] border border-[var(--ba-border)] text-sm text-[var(--ba-text)]"
              />
              <textarea
                rows={2}
                value={commentText}
                onChange={(e) => setCommentText(e.target.value)}
                placeholder="写下这一秒的修改建议，提交后导演台会实时收到..."
                className="w-full rounded-xl px-2.5 py-1.5 bg-[var(--ba-panel-2)] border border-[var(--ba-border)] text-sm text-[var(--ba-text)] resize-none"
              />
              <button
                disabled={submitting || !commentText.trim()}
                onClick={() => void handleSubmitComment()}
                className="w-full py-2 rounded-xl bg-[var(--ba-primary)] hover:bg-[var(--ba-primary-hover)] text-white font-bold text-sm flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-45 shadow-xs"
              >
                {submitting ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Send className="w-3.5 h-3.5" />
                )}
                提交带时间戳意见
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-3 space-y-2 text-sm bg-[var(--ba-panel-2)]">
              {comments.length === 0 ? (
                <div className="py-8 text-center text-[var(--ba-muted)] text-[0.8125rem]">
                  暂无意见，暂停到任意画面即可留下精准修改建议
                </div>
              ) : (
                comments.map((c) => (
                  <button
                    key={c.id}
                    onClick={() => {
                      setIsPlaying(false);
                      setCurrentFrame(Math.min(totalFrames - 1, Math.round(c.timeSec * fps)));
                    }}
                    className="w-full text-left p-2.5 rounded-xl bg-[var(--ba-panel)] hover:bg-[var(--ba-soft)]/80 border border-[var(--ba-border)] ba-shadow-sm space-y-1 cursor-pointer transition"
                  >
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-bold text-[var(--ba-text)]">{c.authorName}</span>
                      <span className="font-mono text-[var(--ba-blue-text)] font-semibold">
                        {formatClock(c.timeSec)}
                        {c.xPercent !== null && c.yPercent !== null
                          ? ` · (${c.xPercent}%, ${c.yPercent}%)`
                          : ""}
                      </span>
                    </div>
                    <div className="text-[0.8125rem] text-[var(--ba-text)] leading-snug">{c.content}</div>
                  </button>
                ))
              )}
            </div>
          </aside>
        )}
      </div>
    </div>
  );
};
