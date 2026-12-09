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

  // Pin & comment state
  const [pinMode, setPinMode] = useState(false);
  const [pinCoords, setPinCoords] = useState<{ x: number; y: number } | null>(null);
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
    sendSeek(currentFrame / fps);
    if (!isPlaying) syncAudio(currentFrame / fps, false);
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
      const res = await studioApi.postPublicComment(token, {
        authorName: name,
        timeSec: Number((currentFrame / fps).toFixed(2)),
        ...(pinCoords ? { xPercent: pinCoords.x, yPercent: pinCoords.y } : {}),
        content: commentText.trim(),
      });
      setComments((prev) => [res.comment, ...prev]);
      setCommentText("");
      setPinCoords(null);
      setPinMode(false);
    } catch (err) {
      alert(err instanceof Error ? err.message : "提交失败");
    } finally {
      setSubmitting(false);
    }
  };

  if (error) {
    return (
      <div className="h-screen w-screen bg-[#070910] text-slate-100 flex flex-col items-center justify-center p-6 text-center space-y-3">
        <Film className="w-10 h-10 text-rose-400" />
        <div className="text-lg font-bold">无法打开审片分享链接</div>
        <div className="text-sm text-slate-400">{error}</div>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="h-screen w-screen bg-[#070910] text-slate-200 flex items-center justify-center gap-2 text-sm">
        <Loader2 className="w-4 h-4 animate-spin text-indigo-400" />
        正在加载审片视频...
      </div>
    );
  }

  const latestMp4 = data.completedRenders[0];

  return (
    <div className="h-screen w-screen bg-[#070910] text-slate-100 flex flex-col overflow-hidden">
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
      <header className="h-12 shrink-0 px-4 border-b border-white/10 bg-[#0d111b] flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-7 h-7 rounded-lg bg-gradient-to-br from-indigo-500 to-cyan-400 flex items-center justify-center font-black text-xs">
            HF
          </div>
          <div className="font-bold text-sm truncate">{data.share.title}</div>
          <span className="px-2 py-0.5 rounded bg-indigo-500/15 text-indigo-300 border border-indigo-500/30 text-[10px] font-mono">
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
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/40 text-emerald-200 text-xs font-semibold"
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
          <div className="flex-1 flex items-center justify-center p-5 overflow-hidden">
            <div
              className="relative rounded-2xl overflow-hidden shadow-[0_24px_80px_rgba(0,0,0,0.7)] border border-white/10 bg-black"
              style={{
                aspectRatio: `${data.project.meta.width} / ${data.project.meta.height}`,
                maxHeight: "100%",
                maxWidth: "100%",
                width: data.project.meta.width >= data.project.meta.height ? "min(100%, 960px)" : "auto",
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
                  onClick={(e) => {
                    const rect = e.currentTarget.getBoundingClientRect();
                    const x = Number((((e.clientX - rect.left) / rect.width) * 100).toFixed(1));
                    const y = Number((((e.clientY - rect.top) / rect.height) * 100).toFixed(1));
                    setIsPlaying(false);
                    setPinCoords({ x, y });
                  }}
                  className="absolute inset-0 z-20 cursor-crosshair bg-cyan-500/8 border-2 border-cyan-400/70"
                >
                  <div className="absolute top-3 left-1/2 -translate-x-1/2 px-3 py-1 rounded-full bg-slate-950/90 border border-cyan-400/50 text-cyan-200 text-xs">
                    点击画面任意位置标记需要修改的地方
                  </div>
                </div>
              )}

              {pinCoords && (
                <div
                  style={{ left: `${pinCoords.x}%`, top: `${pinCoords.y}%` }}
                  className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 z-30 w-6 h-6 rounded-full border-2 border-cyan-300 bg-cyan-400/35 shadow-[0_0_20px_rgba(34,211,238,0.8)]"
                />
              )}
            </div>
          </div>

          {/* Transport */}
          <div className="shrink-0 px-5 py-3 border-t border-white/10 bg-[#0d111b] space-y-2">
            <input
              type="range"
              min={0}
              max={Math.max(0, totalFrames - 1)}
              value={currentFrame}
              onChange={(e) => {
                setIsPlaying(false);
                setCurrentFrame(Number(e.target.value));
              }}
              className="w-full accent-indigo-500 cursor-pointer h-1.5"
            />
            <div className="flex items-center justify-between text-xs">
              <span className="font-mono opacity-80">
                {formatClock(currentFrame / fps)} / {formatClock(totalSec)}
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  onClick={() => {
                    setIsPlaying(false);
                    setCurrentFrame(0);
                  }}
                  className="p-1.5 rounded hover:bg-white/10 cursor-pointer"
                >
                  <SkipBack className="w-3.5 h-3.5" />
                </button>
                <button
                  onClick={() => {
                    setIsPlaying(false);
                    setCurrentFrame(Math.max(0, currentFrame - 1));
                  }}
                  className="p-1.5 rounded hover:bg-white/10 cursor-pointer"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <button
                  onClick={() => setIsPlaying((p) => !p)}
                  className="w-9 h-9 rounded-full bg-indigo-500 hover:bg-indigo-400 text-white flex items-center justify-center cursor-pointer"
                >
                  {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 ml-0.5" />}
                </button>
                <button
                  onClick={() => {
                    setIsPlaying(false);
                    setCurrentFrame(Math.min(totalFrames - 1, currentFrame + 1));
                  }}
                  className="p-1.5 rounded hover:bg-white/10 cursor-pointer"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
              <button
                onClick={() => setMuted((m) => !m)}
                className="p-1.5 rounded hover:bg-white/10 cursor-pointer"
              >
                {muted ? <VolumeX className="w-4 h-4 text-rose-400" /> : <Volume2 className="w-4 h-4" />}
              </button>
            </div>
          </div>
        </main>

        {/* Timestamped Client Comments Sidebar */}
        {data.share.allowComments && (
          <aside className="w-84 shrink-0 border-l border-white/10 bg-[#0d111b] flex flex-col">
            <div className="px-4 py-3 border-b border-white/10 font-bold text-xs flex items-center justify-between">
              <span className="flex items-center gap-1.5">
                <MessageSquarePlus className="w-4 h-4 text-cyan-400" />
                审片修改意见 ({comments.length})
              </span>
              <button
                onClick={() => {
                  setIsPlaying(false);
                  setPinMode((v) => !v);
                }}
                className={`inline-flex items-center gap-1 px-2 py-1 rounded border text-[10px] cursor-pointer ${
                  pinMode
                    ? "border-cyan-400 bg-cyan-500/20 text-cyan-200"
                    : "border-white/15 opacity-75 hover:opacity-100"
                }`}
              >
                <Crosshair className="w-3 h-3" />
                {pinMode ? "退出圈点" : "画面圈点"}
              </button>
            </div>

            <div className="p-3 border-b border-white/10 space-y-2 text-xs">
              <div className="flex items-center justify-between text-[11px] text-cyan-300 font-mono">
                <span>锚定时间：{formatClock(currentFrame / fps)}</span>
                {pinCoords && <span>坐标 ({pinCoords.x}%, {pinCoords.y}%)</span>}
              </div>
              <input
                type="text"
                value={authorName}
                onChange={(e) => setAuthorName(e.target.value)}
                placeholder="你的称呼（选填，如：甲方/运营）"
                className="w-full rounded-lg px-2.5 py-1.5 bg-[#070910] border border-white/10 text-xs"
              />
              <textarea
                rows={2}
                value={commentText}
                onChange={(e) => setCommentText(e.target.value)}
                placeholder="写下这一秒的修改建议，提交后导演台会实时收到..."
                className="w-full rounded-lg px-2.5 py-1.5 bg-[#070910] border border-white/10 text-xs resize-none"
              />
              <button
                disabled={submitting || !commentText.trim()}
                onClick={() => void handleSubmitComment()}
                className="w-full py-2 rounded-lg bg-indigo-500 hover:bg-indigo-400 text-white font-semibold text-xs flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-45"
              >
                {submitting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                提交带时间戳意见
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-3 space-y-2 text-xs">
              {comments.length === 0 ? (
                <div className="py-8 text-center opacity-50 text-[11px]">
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
                    className="w-full text-left p-2.5 rounded-xl bg-white/[0.03] hover:bg-white/[0.06] border border-white/10 space-y-1 cursor-pointer"
                  >
                    <div className="flex items-center justify-between text-[10px]">
                      <span className="font-semibold text-slate-200">{c.authorName}</span>
                      <span className="font-mono text-cyan-300">
                        {formatClock(c.timeSec)}
                        {c.xPercent !== null && c.yPercent !== null ? ` · (${c.xPercent}%, ${c.yPercent}%)` : ""}
                      </span>
                    </div>
                    <div className="text-[11px] opacity-85 leading-snug">{c.content}</div>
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
