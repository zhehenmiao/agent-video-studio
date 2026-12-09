import React from "react";
import {
  AbsoluteFill,
  Img,
  OffthreadVideo,
  interpolate,
  spring,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";
import {
  asBoolean,
  asNumber,
  asString,
  CardRenderContext,
  EASE_IN_OUT,
  EASE_OUT,
  resolveAssetUrl,
} from "../utils.js";

/** 1. 网页长图滚动巡游 */
export const WebpageScrollTourCard: React.FC<CardRenderContext> = ({
  clip,
  project,
  theme,
  assetBaseUrl,
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const title = asString(clip.props.title, "全页长图滚动巡游");
  const url = asString(clip.props.url, "https://example.com/docs");
  const startPct = asNumber(clip.props.startScrollPct, 0);
  const endPct = asNumber(clip.props.endScrollPct, 68);
  const pauseMiddle = asBoolean(clip.props.pauseMiddle, true);
  const accentColor = asString(clip.props.accentColor, theme.accentColor);
  const resolved = resolveAssetUrl(project, clip.props.assetId, assetBaseUrl);

  const d = Math.max(30, clip.durationInFrames);
  const midPct = (startPct + endPct) / 2;
  const scrollPct = pauseMiddle
    ? interpolate(frame, [10, d * 0.42, d * 0.62, d - 12], [startPct, midPct, midPct, endPct], {
        extrapolateLeft: "clamp",
        extrapolateRight: "clamp",
        easing: EASE_IN_OUT,
      })
    : interpolate(frame, [10, d - 12], [startPct, endPct], {
        extrapolateLeft: "clamp",
        extrapolateRight: "clamp",
        easing: EASE_IN_OUT,
      });

  const enterP = spring({ frame, fps, config: { damping: 16, stiffness: 140 } });

  return (
    <AbsoluteFill style={{ justifyContent: "center", alignItems: "center", padding: "54px 100px 96px", gap: 20 }}>
      {title && (
        <div
          style={{
            padding: "8px 22px",
            borderRadius: 999,
            backgroundColor: `${accentColor}24`,
            border: `1px solid ${accentColor}66`,
            color: theme.textColor,
            fontFamily: theme.fontHeading,
            fontSize: 26,
            fontWeight: 700,
            opacity: enterP,
            transform: `translateY(${(1 - enterP) * 16}px)`,
          }}
        >
          {title}
        </div>
      )}

      <div
        style={{
          width: 1520,
          height: 780,
          borderRadius: 22,
          overflow: "hidden",
          border: `1px solid ${accentColor}55`,
          backgroundColor: "#0b0f19",
          boxShadow: `0 36px 100px rgba(0,0,0,0.62), 0 0 80px ${accentColor}22`,
          display: "flex",
          flexDirection: "column",
          opacity: enterP,
          transform: `scale(${0.96 + 0.04 * enterP})`,
        }}
      >
        <div
          style={{
            height: 44,
            padding: "0 18px",
            display: "flex",
            alignItems: "center",
            gap: 12,
            backgroundColor: "#111624",
            borderBottom: "1px solid rgba(255,255,255,0.08)",
          }}
        >
          <div style={{ display: "flex", gap: 7 }}>
            <span style={{ width: 11, height: 11, borderRadius: "50%", backgroundColor: "#ef4444" }} />
            <span style={{ width: 11, height: 11, borderRadius: "50%", backgroundColor: "#f59e0b" }} />
            <span style={{ width: 11, height: 11, borderRadius: "50%", backgroundColor: "#10b981" }} />
          </div>
          <div
            style={{
              flex: 1,
              maxWidth: 640,
              margin: "0 auto",
              padding: "4px 14px",
              borderRadius: 7,
              backgroundColor: "rgba(255,255,255,0.06)",
              color: "#94a3b8",
              fontFamily: theme.fontMono,
              fontSize: 15,
              textAlign: "center",
            }}
          >
            {url}
          </div>
          <div style={{ fontFamily: theme.fontMono, fontSize: 13, color: accentColor }}>
            {Math.round(scrollPct)}%
          </div>
        </div>

        <div style={{ flex: 1, position: "relative", overflow: "hidden" }}>
          {resolved ? (
            <Img
              src={resolved.url}
              style={{
                width: "100%",
                height: "auto",
                transform: `translateY(-${scrollPct}%)`,
              }}
            />
          ) : (
            <div
              style={{
                padding: 48,
                display: "flex",
                flexDirection: "column",
                gap: 28,
                transform: `translateY(-${scrollPct * 11}px)`,
              }}
            >
              {[1, 2, 3, 4, 5].map((sec) => (
                <div
                  key={sec}
                  style={{
                    padding: 36,
                    borderRadius: 18,
                    backgroundColor: "rgba(255,255,255,0.04)",
                    border: "1px solid rgba(255,255,255,0.08)",
                  }}
                >
                  <div style={{ fontSize: 16, fontFamily: theme.fontMono, color: accentColor }}>
                    SECTION 0{sec}
                  </div>
                  <div style={{ fontSize: 34, fontWeight: 700, color: theme.textColor, marginTop: 8 }}>
                    请上传或通过 Playwright 采集 2× 网页长图
                  </div>
                  <div style={{ fontSize: 22, color: theme.mutedTextColor, marginTop: 10 }}>
                    绑定图片素材后，镜头会自动以电影感缓速曲线匀速巡游整个长页面。
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </AbsoluteFill>
  );
};

/** 2. 荧光笔高亮 / 手绘圈注 */
export const HighlighterAnnotationCard: React.FC<CardRenderContext> = ({ clip, theme }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const kicker = asString(clip.props.kicker, "重点标注");
  const sentence = asString(
    clip.props.sentence,
    "真正让视频有电影感的不是炫技特效，而是信息落定后的呼吸节奏。",
  );
  const targetPhrase = asString(clip.props.targetPhrase, "信息落定后的呼吸节奏");
  const styleMode = asString(clip.props.styleMode, "highlighter");
  const accentColor = asString(clip.props.accentColor, "#facc15");

  const cardP = spring({ frame, fps, config: { damping: 16, stiffness: 145 } });
  const sweepP = interpolate(frame, [16, 40], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: EASE_OUT,
  });

  const idx = targetPhrase ? sentence.indexOf(targetPhrase) : -1;
  const before = idx >= 0 ? sentence.slice(0, idx) : sentence;
  const match = idx >= 0 ? sentence.slice(idx, idx + targetPhrase.length) : "";
  const after = idx >= 0 ? sentence.slice(idx + targetPhrase.length) : "";

  return (
    <AbsoluteFill style={{ justifyContent: "center", alignItems: "center", padding: "0 150px" }}>
      <div
        style={{
          width: "100%",
          maxWidth: 1440,
          padding: "64px 76px",
          borderRadius: 28,
          backgroundColor: "rgba(15, 20, 32, 0.88)",
          border: "1px solid rgba(255,255,255,0.1)",
          boxShadow: "0 36px 100px rgba(0,0,0,0.55)",
          opacity: cardP,
          transform: `translateY(${(1 - cardP) * 28}px)`,
        }}
      >
        <div
          style={{
            display: "inline-block",
            padding: "6px 16px",
            borderRadius: 999,
            backgroundColor: `${accentColor}22`,
            color: accentColor,
            fontFamily: theme.fontMono,
            fontSize: 20,
            fontWeight: 700,
            marginBottom: 28,
          }}
        >
          {kicker}
        </div>
        <div
          style={{
            color: theme.textColor,
            fontFamily: theme.fontHeading,
            fontSize: 58,
            fontWeight: 700,
            lineHeight: 1.48,
            letterSpacing: "-0.015em",
          }}
        >
          {before}
          {match && (
            <span style={{ position: "relative", display: "inline-block", padding: "0 8px" }}>
              {styleMode === "highlighter" && (
                <span
                  style={{
                    position: "absolute",
                    left: 0,
                    bottom: 6,
                    height: "46%",
                    width: `${sweepP * 100}%`,
                    backgroundColor: `${accentColor}66`,
                    borderRadius: 8,
                    zIndex: 0,
                  }}
                />
              )}
              <span style={{ position: "relative", zIndex: 1 }}>{match}</span>
              {styleMode === "underline" && (
                <svg
                  viewBox="0 0 300 24"
                  preserveAspectRatio="none"
                  style={{
                    position: "absolute",
                    left: 0,
                    bottom: -10,
                    width: "100%",
                    height: 18,
                    overflow: "visible",
                  }}
                >
                  <path
                    d="M 4 14 Q 75 4 150 13 T 296 11"
                    fill="none"
                    stroke={accentColor}
                    strokeWidth={7}
                    strokeLinecap="round"
                    strokeDasharray={340}
                    strokeDashoffset={340 * (1 - sweepP)}
                  />
                </svg>
              )}
              {styleMode === "circle" && (
                <svg
                  viewBox="0 0 320 96"
                  preserveAspectRatio="none"
                  style={{
                    position: "absolute",
                    inset: "-12px -18px",
                    width: "calc(100% + 36px)",
                    height: "calc(100% + 24px)",
                    overflow: "visible",
                    pointerEvents: "none",
                  }}
                >
                  <ellipse
                    cx="160"
                    cy="48"
                    rx="150"
                    ry="40"
                    fill="none"
                    stroke={accentColor}
                    strokeWidth={6}
                    strokeLinecap="round"
                    strokeDasharray={680}
                    strokeDashoffset={680 * (1 - sweepP)}
                  />
                </svg>
              )}
            </span>
          )}
          {after}
        </div>
      </div>
    </AbsoluteFill>
  );
};

/** 3. 3D 立体滚动卡片墙 */
export const CardWall3dCard: React.FC<CardRenderContext> = ({ clip, theme }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const heading = asString(clip.props.heading, "开放生态 · 全协议兼容");
  const accentColor = asString(clip.props.accentColor, theme.accentColor);
  const speed = asNumber(clip.props.speed, 1);
  const cards = Array.isArray(clip.props.cards)
    ? (clip.props.cards as Array<{ tag: string; title: string; desc: string }>)
    : [];
  const repeated = [...cards, ...cards, ...cards];
  const enterP = spring({ frame, fps, config: { damping: 16, stiffness: 140 } });

  return (
    <AbsoluteFill style={{ overflow: "hidden", perspective: 1500 }}>
      <div
        style={{
          position: "absolute",
          inset: -140,
          display: "grid",
          gridTemplateColumns: "repeat(3, 1fr)",
          gap: 28,
          transform: "rotateX(16deg) rotateY(-14deg) rotateZ(-4deg) scale(1.04)",
          opacity: 0.72 * enterP,
        }}
      >
        {[0, 1, 2].map((col) => {
          const dir = col % 2 === 0 ? -1 : 1;
          const shift = ((frame * 2.2 * speed) % 620) * dir;
          return (
            <div
              key={col}
              style={{
                display: "flex",
                flexDirection: "column",
                gap: 24,
                transform: `translateY(${shift - (dir > 0 ? 500 : 0)}px)`,
              }}
            >
              {repeated.map((c, i) => (
                <div
                  key={`${col}-${i}`}
                  style={{
                    padding: "28px 32px",
                    borderRadius: 20,
                    backgroundColor: "rgba(15, 20, 34, 0.9)",
                    border: `1px solid ${i % 3 === col ? `${accentColor}66` : "rgba(255,255,255,0.09)"}`,
                    boxShadow: "0 20px 50px rgba(0,0,0,0.45)",
                  }}
                >
                  <span
                    style={{
                      display: "inline-block",
                      padding: "4px 12px",
                      borderRadius: 6,
                      backgroundColor: `${accentColor}26`,
                      color: accentColor,
                      fontFamily: theme.fontMono,
                      fontSize: 15,
                      fontWeight: 700,
                    }}
                  >
                    {c.tag}
                  </span>
                  <div style={{ marginTop: 12, fontSize: 30, fontWeight: 700, color: theme.textColor }}>
                    {c.title}
                  </div>
                  <div style={{ marginTop: 6, fontSize: 20, color: theme.mutedTextColor }}>
                    {c.desc}
                  </div>
                </div>
              ))}
            </div>
          );
        })}
      </div>

      {heading && (
        <AbsoluteFill
          style={{
            justifyContent: "center",
            alignItems: "center",
            background: "radial-gradient(circle, rgba(7,9,15,0.72) 0%, transparent 65%)",
          }}
        >
          <div
            style={{
              padding: "28px 54px",
              borderRadius: 24,
              backgroundColor: "rgba(9, 12, 20, 0.86)",
              border: `1px solid ${accentColor}66`,
              boxShadow: `0 28px 90px rgba(0,0,0,0.75)`,
              color: theme.textColor,
              fontFamily: theme.fontHeading,
              fontSize: 64,
              fontWeight: 800,
              opacity: enterP,
              transform: `scale(${0.92 + 0.08 * enterP})`,
            }}
          >
            {heading}
          </div>
        </AbsoluteFill>
      )}
    </AbsoluteFill>
  );
};

/** 4. 代码打字机终端 */
export const CodeTerminalTyperCard: React.FC<CardRenderContext> = ({ clip, theme }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const title = asString(clip.props.title, "bash — agent-video-studio");
  const command = asString(clip.props.command, "docker compose up -d --build && npm run worker");
  const outputLines = Array.isArray(clip.props.outputLines)
    ? (clip.props.outputLines as string[])
    : [];
  const accentColor = asString(clip.props.accentColor, theme.secondaryAccent);

  const enterP = spring({ frame, fps, config: { damping: 16, stiffness: 150 } });
  const typedChars = Math.min(command.length, Math.max(0, Math.floor((frame - 8) * 1.4)));
  const typingDoneFrame = 8 + Math.ceil(command.length / 1.4) + 8;
  const caretOn = Math.floor(frame / 10) % 2 === 0;

  return (
    <AbsoluteFill style={{ justifyContent: "center", alignItems: "center", padding: "0 140px" }}>
      <div
        style={{
          width: 1460,
          borderRadius: 22,
          overflow: "hidden",
          backgroundColor: "#0a0e17",
          border: `1px solid ${accentColor}44`,
          boxShadow: `0 36px 110px rgba(0,0,0,0.68), 0 0 70px ${accentColor}1c`,
          opacity: enterP,
          transform: `translateY(${(1 - enterP) * 32}px)`,
        }}
      >
        <div
          style={{
            height: 52,
            padding: "0 22px",
            display: "flex",
            alignItems: "center",
            gap: 12,
            backgroundColor: "#111726",
            borderBottom: "1px solid rgba(255,255,255,0.08)",
          }}
        >
          <span style={{ width: 13, height: 13, borderRadius: "50%", backgroundColor: "#ef4444" }} />
          <span style={{ width: 13, height: 13, borderRadius: "50%", backgroundColor: "#f59e0b" }} />
          <span style={{ width: 13, height: 13, borderRadius: "50%", backgroundColor: "#10b981" }} />
          <span
            style={{
              marginLeft: 14,
              color: "#94a3b8",
              fontFamily: theme.fontMono,
              fontSize: 19,
            }}
          >
            {title}
          </span>
        </div>

        <div
          style={{
            padding: "42px 48px 52px",
            fontFamily: theme.fontMono,
            fontSize: 30,
            lineHeight: 1.7,
            display: "flex",
            flexDirection: "column",
            gap: 18,
          }}
        >
          <div style={{ color: "#f8fafc" }}>
            <span style={{ color: accentColor, fontWeight: 700 }}>$ </span>
            {command.slice(0, typedChars)}
            <span
              style={{
                display: "inline-block",
                width: 15,
                height: 32,
                verticalAlign: "-5px",
                marginLeft: 4,
                backgroundColor: caretOn ? accentColor : "transparent",
              }}
            />
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            {outputLines.map((line, i) => {
              const showAt = typingDoneFrame + i * 12;
              const p = interpolate(frame, [showAt, showAt + 8], [0, 1], {
                extrapolateLeft: "clamp",
                extrapolateRight: "clamp",
                easing: EASE_OUT,
              });
              const isSuccess = line.trim().startsWith("✓") || line.toLowerCase().includes("ok");
              return (
                <div
                  key={i}
                  style={{
                    opacity: p,
                    transform: `translateX(${(1 - p) * 18}px)`,
                    color: isSuccess ? "#34d399" : "#cbd5e1",
                  }}
                >
                  {line}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </AbsoluteFill>
  );
};

/** 5. 发展轴 / 里程碑时间线 */
export const TimelineMilestoneCard: React.FC<CardRenderContext> = ({ clip, theme }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const heading = asString(clip.props.heading, "四步完成 AI 自动化成片");
  const accentColor = asString(clip.props.accentColor, theme.accentColor);
  const steps = Array.isArray(clip.props.steps)
    ? (clip.props.steps as Array<{ step: string; title: string; desc: string }>).slice(0, 5)
    : [];

  const headP = spring({ frame, fps, config: { damping: 16, stiffness: 150 } });
  const lineP = interpolate(frame, [10, 52], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: EASE_OUT,
  });

  return (
    <AbsoluteFill style={{ justifyContent: "center", alignItems: "center", padding: "60px 110px 110px", gap: 64 }}>
      <div
        style={{
          color: theme.textColor,
          fontFamily: theme.fontHeading,
          fontSize: 60,
          fontWeight: 800,
          opacity: headP,
          transform: `translateY(${(1 - headP) * 20}px)`,
        }}
      >
        {heading}
      </div>

      <div style={{ width: "100%", maxWidth: 1600, position: "relative" }}>
        <div
          style={{
            position: "absolute",
            top: 34,
            left: 48,
            right: 48,
            height: 5,
            backgroundColor: "rgba(255,255,255,0.1)",
            borderRadius: 99,
          }}
        >
          <div
            style={{
              width: `${lineP * 100}%`,
              height: "100%",
              borderRadius: 99,
              background: `linear-gradient(90deg, ${accentColor}, ${theme.secondaryAccent})`,
              boxShadow: `0 0 20px ${accentColor}`,
            }}
          />
        </div>

        <div
          style={{
            display: "grid",
            gridTemplateColumns: `repeat(${Math.max(1, steps.length)}, 1fr)`,
            gap: 28,
            position: "relative",
            zIndex: 1,
          }}
        >
          {steps.map((s, idx) => {
            const p = spring({
              frame: Math.max(0, frame - 10 - idx * 9),
              fps,
              config: { damping: 15, stiffness: 155 },
            });
            return (
              <div
                key={idx}
                style={{
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "center",
                  textAlign: "center",
                  gap: 20,
                  opacity: p,
                  transform: `translateY(${(1 - p) * 28}px)`,
                }}
              >
                <div
                  style={{
                    width: 72,
                    height: 72,
                    borderRadius: "50%",
                    backgroundColor: "#0c111e",
                    border: `3px solid ${accentColor}`,
                    boxShadow: `0 0 28px ${accentColor}66`,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    fontFamily: theme.fontMono,
                    fontSize: 26,
                    fontWeight: 800,
                    color: theme.textColor,
                  }}
                >
                  {s.step}
                </div>
                <div
                  style={{
                    padding: "24px 22px",
                    borderRadius: 18,
                    backgroundColor: "rgba(15, 20, 32, 0.84)",
                    border: "1px solid rgba(255,255,255,0.09)",
                    width: "100%",
                  }}
                >
                  <div style={{ fontSize: 30, fontWeight: 700, color: theme.textColor }}>
                    {s.title}
                  </div>
                  <div style={{ fontSize: 21, color: theme.mutedTextColor, marginTop: 10, lineHeight: 1.45 }}>
                    {s.desc}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </AbsoluteFill>
  );
};

/** 6. 环形占比 / 进度图 */
export const DonutMetricRingCard: React.FC<CardRenderContext> = ({ clip, theme }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const title = asString(clip.props.title, "4K 自动化制作时间占比");
  const pct = Math.max(0, Math.min(100, asNumber(clip.props.percentage, 86)));
  const centerLabel = asString(clip.props.centerLabel, "时间节省");
  const accentColor = asString(clip.props.accentColor, theme.secondaryAccent);
  const details = Array.isArray(clip.props.details)
    ? (clip.props.details as Array<{ label: string; value: string }>)
    : [];

  const ringP = interpolate(frame, [6, 44], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: EASE_OUT,
  });
  const cardP = spring({ frame, fps, config: { damping: 16, stiffness: 140 } });

  const radius = 160;
  const circ = 2 * Math.PI * radius;
  const offset = circ * (1 - (pct / 100) * ringP);

  return (
    <AbsoluteFill style={{ justifyContent: "center", alignItems: "center", padding: "60px 140px 100px" }}>
      <div
        style={{
          width: "100%",
          maxWidth: 1460,
          padding: "56px 72px",
          borderRadius: 28,
          backgroundColor: "rgba(13, 18, 30, 0.86)",
          border: "1px solid rgba(255,255,255,0.1)",
          boxShadow: "0 32px 100px rgba(0,0,0,0.58)",
          display: "flex",
          alignItems: "center",
          gap: 80,
          opacity: cardP,
          transform: `translateY(${(1 - cardP) * 28}px)`,
        }}
      >
        <div style={{ position: "relative", width: 380, height: 380, flexShrink: 0 }}>
          <svg width="380" height="380" viewBox="0 0 380 380">
            <circle cx="190" cy="190" r={radius} fill="none" stroke="rgba(255,255,255,0.08)" strokeWidth="28" />
            <circle
              cx="190"
              cy="190"
              r={radius}
              fill="none"
              stroke={accentColor}
              strokeWidth="28"
              strokeLinecap="round"
              strokeDasharray={circ}
              strokeDashoffset={offset}
              transform="rotate(-90 190 190)"
            />
          </svg>
          <div
            style={{
              position: "absolute",
              inset: 0,
              display: "flex",
              flexDirection: "column",
              justifyContent: "center",
              alignItems: "center",
            }}
          >
            <div
              style={{
                fontSize: 88,
                fontWeight: 900,
                color: theme.textColor,
                fontVariantNumeric: "tabular-nums",
                lineHeight: 1,
              }}
            >
              {Math.round(pct * ringP)}%
            </div>
            <div style={{ marginTop: 10, fontSize: 24, color: theme.mutedTextColor }}>
              {centerLabel}
            </div>
          </div>
        </div>

        <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: 26 }}>
          <div style={{ fontSize: 50, fontWeight: 800, color: theme.textColor, lineHeight: 1.2 }}>
            {title}
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
            {details.map((d, i) => (
              <div
                key={i}
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  padding: "18px 24px",
                  borderRadius: 14,
                  backgroundColor: "rgba(255,255,255,0.04)",
                  border: `1px solid ${i === 0 ? `${accentColor}55` : "rgba(255,255,255,0.08)"}`,
                }}
              >
                <span style={{ fontSize: 26, color: theme.textColor }}>{d.label}</span>
                <span style={{ fontSize: 28, fontWeight: 800, fontFamily: theme.fontMono, color: accentColor }}>
                  {d.value}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </AbsoluteFill>
  );
};

/** 7. 双画面 60/40 分屏讲解 */
export const SplitScreenDualCard: React.FC<CardRenderContext> = ({
  clip,
  project,
  theme,
  assetBaseUrl,
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const tag = asString(clip.props.tag, "核心拆解");
  const title = asString(clip.props.title, "为什么选择混合编排架构");
  const bullets = Array.isArray(clip.props.bullets) ? (clip.props.bullets as string[]) : [];
  const accentColor = asString(clip.props.accentColor, theme.accentColor);
  const resolved = resolveAssetUrl(project, clip.props.assetId, assetBaseUrl);

  const leftP = spring({ frame, fps, config: { damping: 16, stiffness: 140 } });
  const rightP = spring({ frame: Math.max(0, frame - 6), fps, config: { damping: 16, stiffness: 140 } });

  return (
    <AbsoluteFill style={{ padding: "76px 96px 110px", display: "flex", flexDirection: "row", gap: 44 }}>
      <div
        style={{
          flex: 6,
          borderRadius: 24,
          overflow: "hidden",
          border: `1px solid ${accentColor}55`,
          backgroundColor: "#0c111d",
          boxShadow: "0 30px 90px rgba(0,0,0,0.55)",
          opacity: leftP,
          transform: `translateX(${(1 - leftP) * -40}px)`,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        {resolved ? (
          resolved.asset.kind === "video" ? (
            <OffthreadVideo src={resolved.url} style={{ width: "100%", height: "100%", objectFit: "cover" }} />
          ) : (
            <Img src={resolved.url} style={{ width: "100%", height: "100%", objectFit: "cover" }} />
          )
        ) : (
          <div style={{ textAlign: "center", padding: 48, color: theme.mutedTextColor, fontSize: 28 }}>
            左侧 60% 媒体展示区
            <div style={{ fontSize: 20, marginTop: 12, opacity: 0.7 }}>支持绑定截图或实拍视频素材</div>
          </div>
        )}
      </div>

      <div
        style={{
          flex: 4,
          display: "flex",
          flexDirection: "column",
          justifyContent: "center",
          gap: 26,
          opacity: rightP,
          transform: `translateX(${(1 - rightP) * 40}px)`,
        }}
      >
        <span
          style={{
            alignSelf: "flex-start",
            padding: "8px 18px",
            borderRadius: 999,
            backgroundColor: `${accentColor}26`,
            color: accentColor,
            fontFamily: theme.fontMono,
            fontSize: 20,
            fontWeight: 700,
          }}
        >
          {tag}
        </span>
        <div style={{ fontSize: 48, fontWeight: 800, color: theme.textColor, lineHeight: 1.22 }}>
          {title}
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
          {bullets.map((b, i) => {
            const bp = spring({ frame: Math.max(0, frame - 14 - i * 7), fps, config: { damping: 16, stiffness: 150 } });
            return (
              <div
                key={i}
                style={{
                  display: "flex",
                  alignItems: "flex-start",
                  gap: 16,
                  padding: "18px 22px",
                  borderRadius: 16,
                  backgroundColor: "rgba(15, 20, 32, 0.8)",
                  border: "1px solid rgba(255,255,255,0.09)",
                  fontSize: 25,
                  color: theme.textColor,
                  lineHeight: 1.45,
                  opacity: bp,
                  transform: `translateY(${(1 - bp) * 20}px)`,
                }}
              >
                <span style={{ color: accentColor, fontFamily: theme.fontMono, fontWeight: 800 }}>
                  0{i + 1}
                </span>
                <span>{b}</span>
              </div>
            );
          })}
        </div>
      </div>
    </AbsoluteFill>
  );
};

/** 8. AI 对话气泡弹出 */
export const ChatBubbleDialogCard: React.FC<CardRenderContext> = ({ clip, theme }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const header = asString(clip.props.header, "Agent 导演对话演示");
  const accentColor = asString(clip.props.accentColor, theme.accentColor);
  const messages = Array.isArray(clip.props.messages)
    ? (clip.props.messages as Array<{ role: "user" | "assistant"; text: string }>)
    : [];

  const frameP = spring({ frame, fps, config: { damping: 16, stiffness: 150 } });

  return (
    <AbsoluteFill style={{ justifyContent: "center", alignItems: "center", padding: "56px 180px 100px" }}>
      <div
        style={{
          width: "100%",
          maxWidth: 1280,
          borderRadius: 26,
          overflow: "hidden",
          backgroundColor: "rgba(12, 16, 28, 0.9)",
          border: "1px solid rgba(255,255,255,0.12)",
          boxShadow: "0 36px 100px rgba(0,0,0,0.6)",
          opacity: frameP,
        }}
      >
        <div
          style={{
            padding: "20px 32px",
            backgroundColor: "rgba(255,255,255,0.04)",
            borderBottom: "1px solid rgba(255,255,255,0.08)",
            fontSize: 24,
            fontWeight: 700,
            color: theme.textColor,
          }}
        >
          {header}
        </div>
        <div style={{ padding: "36px 40px", display: "flex", flexDirection: "column", gap: 22 }}>
          {messages.slice(0, 6).map((m, i) => {
            const p = spring({
              frame: Math.max(0, frame - 8 - i * 18),
              fps,
              config: { damping: 14, stiffness: 160 },
            });
            const isUser = m.role === "user";
            return (
              <div
                key={i}
                style={{
                  alignSelf: isUser ? "flex-end" : "flex-start",
                  maxWidth: "78%",
                  padding: "20px 28px",
                  borderRadius: isUser ? "22px 22px 6px 22px" : "22px 22px 22px 6px",
                  backgroundColor: isUser ? accentColor : "rgba(255,255,255,0.08)",
                  color: "#ffffff",
                  fontSize: 28,
                  lineHeight: 1.45,
                  opacity: p,
                  transform: `translateY(${(1 - p) * 24}px) scale(${0.92 + 0.08 * p})`,
                }}
              >
                {m.text}
              </div>
            );
          })}
        </div>
      </div>
    </AbsoluteFill>
  );
};

/** 9. 律动音频频谱条 */
export const AudioSpectrumBarsCard: React.FC<CardRenderContext> = ({ clip, theme }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const label = asString(clip.props.label, "正在播报 · 声浪可视化");
  const barCount = Math.max(12, Math.min(64, Math.round(asNumber(clip.props.barCount, 36))));
  const position = asString(clip.props.position, "bottom");
  const accentColor = asString(clip.props.accentColor, theme.secondaryAccent);
  const intensity = asNumber(clip.props.intensity, 1);

  const t = frame / fps;
  const isCenter = position === "center";

  return (
    <AbsoluteFill
      style={{
        justifyContent: isCenter ? "center" : "flex-end",
        alignItems: "center",
        paddingBottom: isCenter ? 0 : 126,
        pointerEvents: "none",
      }}
    >
      <div
        style={{
          padding: isCenter ? "44px 64px" : "18px 34px",
          borderRadius: 22,
          backgroundColor: "rgba(9, 12, 20, 0.78)",
          border: `1px solid ${accentColor}44`,
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          gap: 16,
        }}
      >
        {label && (
          <div style={{ fontSize: isCenter ? 24 : 18, fontFamily: theme.fontMono, color: accentColor }}>
            {label}
          </div>
        )}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: isCenter ? 10 : 7,
            height: isCenter ? 190 : 76,
          }}
        >
          {Array.from({ length: barCount }, (_, i) => {
            const wave =
              0.35 +
              0.35 * Math.sin(t * 7.5 + i * 0.55) +
              0.3 * Math.cos(t * 11.2 - i * 0.85);
            const hPct = Math.max(12, Math.min(100, Math.abs(wave) * 100 * intensity));
            return (
              <div
                key={i}
                style={{
                  width: isCenter ? 14 : 9,
                  height: `${hPct}%`,
                  borderRadius: 99,
                  background: `linear-gradient(180deg, ${accentColor}, ${theme.accentColor})`,
                }}
              />
            );
          })}
        </div>
      </div>
    </AbsoluteFill>
  );
};

/** 10. 电影感片尾关注引导卡 */
export const OutroCtaCard: React.FC<CardRenderContext> = ({ clip, theme }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const brandMark = asString(clip.props.brandMark, "AV");
  const headline = asString(clip.props.headline, "立即体验 Agent 视频制作台");
  const ctaText = asString(clip.props.ctaText, "点赞 · 关注 · 获取开源地址");
  const handle = asString(clip.props.handle, "github.com/zhehenmiao/agent-video-studio");
  const accentColor = asString(clip.props.accentColor, theme.accentColor);

  const logoP = spring({ frame, fps, config: { damping: 14, stiffness: 150 } });
  const textP = spring({ frame: Math.max(0, frame - 8), fps, config: { damping: 16, stiffness: 140 } });
  const ctaP = spring({ frame: Math.max(0, frame - 16), fps, config: { damping: 14, stiffness: 155 } });
  const pulse = 1 + Math.sin((frame / fps) * 3.5) * 0.04;

  return (
    <AbsoluteFill style={{ justifyContent: "center", alignItems: "center", padding: "0 140px" }}>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 30, textAlign: "center" }}>
        <div
          style={{
            width: 128,
            height: 128,
            borderRadius: 34,
            background: `linear-gradient(135deg, ${accentColor}, ${theme.secondaryAccent})`,
            boxShadow: `0 24px 80px ${accentColor}66`,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            color: "#ffffff",
            fontFamily: theme.fontHeading,
            fontSize: 54,
            fontWeight: 900,
            opacity: logoP,
            transform: `scale(${logoP * pulse})`,
          }}
        >
          {brandMark}
        </div>

        <div
          style={{
            color: theme.textColor,
            fontFamily: theme.fontHeading,
            fontSize: 78,
            fontWeight: 800,
            letterSpacing: "-0.03em",
            opacity: textP,
            transform: `translateY(${(1 - textP) * 26}px)`,
          }}
        >
          {headline}
        </div>

        <div
          style={{
            padding: "18px 46px",
            borderRadius: 999,
            background: `linear-gradient(90deg, ${accentColor}, ${theme.secondaryAccent})`,
            color: "#ffffff",
            fontFamily: theme.fontHeading,
            fontSize: 32,
            fontWeight: 800,
            boxShadow: `0 18px 50px ${accentColor}55`,
            opacity: ctaP,
            transform: `scale(${0.9 + 0.1 * ctaP})`,
          }}
        >
          {ctaText}
        </div>

        {handle && (
          <div
            style={{
              marginTop: 6,
              color: theme.mutedTextColor,
              fontFamily: theme.fontMono,
              fontSize: 26,
              opacity: ctaP,
            }}
          >
            {handle}
          </div>
        )}
      </div>
    </AbsoluteFill>
  );
};
