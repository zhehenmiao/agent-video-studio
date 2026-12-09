import React from "react";
import { AbsoluteFill, Img, interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import { CardRenderContext, resolveAssetUrl } from "../utils.js";

/**
 * 26. line-trend-chart — Animated SVG spline/polyline with gradient area fill & glowing peak badge
 */
export const LineTrendChartCard: React.FC<CardRenderContext> = ({ clip, theme }) => {
  const props = clip.props ?? {};
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const title = String(props.title ?? "月度增长趋势曲线");
  const subtitle = String(props.subtitle ?? "");
  const unit = String(props.unit ?? "");
  const accent = String(props.accentColor ?? theme.accentColor);
  const highlightIndex = Number(props.highlightIndex ?? 5);
  const rawPoints = Array.isArray(props.points)
    ? (props.points as Array<{ label?: string; value?: number }>)
    : [
        { label: "1月", value: 24 },
        { label: "2月", value: 38 },
        { label: "3月", value: 52 },
        { label: "4月", value: 79 },
        { label: "5月", value: 118 },
        { label: "6月", value: 186 },
      ];
  const points = rawPoints.map((p, i) => ({
    label: String(p.label ?? `P${i + 1}`),
    value: Number(p.value ?? 0),
  }));

  const enter = spring({ frame, fps, config: { damping: 16, stiffness: 120 } });
  const drawProg = interpolate(frame, [10, 62], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

  const W = 1280;
  const H = 460;
  const padL = 80;
  const padR = 70;
  const padT = 56;
  const padB = 64;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const maxVal = Math.max(1, ...points.map((p) => p.value)) * 1.15;

  const coords = points.map((p, i) => {
    const x = padL + (points.length <= 1 ? plotW / 2 : (i / (points.length - 1)) * plotW);
    const y = padT + plotH - (p.value / maxVal) * plotH;
    return { ...p, x, y };
  });

  const linePath = coords
    .map((c, i) => `${i === 0 ? "M" : "L"} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`)
    .join(" ");
  const areaPath =
    coords.length > 0
      ? `${linePath} L ${coords[coords.length - 1].x.toFixed(1)} ${(padT + plotH).toFixed(1)} L ${coords[0].x.toFixed(1)} ${(padT + plotH).toFixed(1)} Z`
      : "";

  const approxLen = 2200;

  return (
    <AbsoluteFill
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: 96,
        fontFamily: theme.fontBody,
      }}
    >
      <div
        style={{
          width: "100%",
          maxWidth: 1500,
          borderRadius: theme.borderRadius + 8,
          background: "rgba(12, 18, 30, 0.84)",
          border: `1px solid ${accent}40`,
          boxShadow: "0 32px 100px rgba(0,0,0,0.58)",
          padding: "52px 64px",
          transform: `translateY(${(1 - enter) * 32}px)`,
          opacity: enter,
        }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end", marginBottom: 28 }}>
          <div>
            <div style={{ fontSize: 44, fontWeight: 800, color: theme.textColor, letterSpacing: -0.5 }}>
              {title}
            </div>
            {subtitle && (
              <div style={{ fontSize: 22, color: theme.mutedTextColor, marginTop: 8 }}>{subtitle}</div>
            )}
          </div>
          {coords[highlightIndex] && (
            <div
              style={{
                padding: "10px 22px",
                borderRadius: 999,
                background: `${accent}22`,
                border: `1px solid ${accent}66`,
                color: accent,
                fontSize: 24,
                fontWeight: 700,
                fontFamily: theme.fontMono,
                opacity: interpolate(frame, [48, 66], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" }),
              }}
            >
              峰值 {coords[highlightIndex].value}{unit}
            </div>
          )}
        </div>

        <svg width="100%" viewBox={`0 0 ${W} ${H}`} style={{ overflow: "visible" }}>
          <defs>
            <linearGradient id="lineAreaGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={accent} stopOpacity={0.38} />
              <stop offset="100%" stopColor={accent} stopOpacity={0.0} />
            </linearGradient>
            <clipPath id="lineRevealClip">
              <rect x={0} y={0} width={padL + plotW * drawProg + 40} height={H} />
            </clipPath>
          </defs>

          {/* Horizontal grid lines */}
          {[0, 0.25, 0.5, 0.75, 1].map((t, idx) => {
            const gy = padT + plotH * (1 - t);
            const gv = Math.round(maxVal * t);
            return (
              <g key={idx}>
                <line
                  x1={padL}
                  y1={gy}
                  x2={W - padR}
                  y2={gy}
                  stroke="rgba(148,163,184,0.15)"
                  strokeDasharray="6 8"
                />
                <text
                  x={padL - 16}
                  y={gy + 6}
                  textAnchor="end"
                  fill="rgba(148,163,184,0.65)"
                  fontSize={18}
                  fontFamily={theme.fontMono}
                >
                  {gv}
                </text>
              </g>
            );
          })}

          {/* Area fill */}
          {areaPath && (
            <path d={areaPath} fill="url(#lineAreaGrad)" clipPath="url(#lineRevealClip)" />
          )}

          {/* Crisp main polyline */}
          {linePath && (
            <path
              d={linePath}
              fill="none"
              stroke={accent}
              strokeWidth={6}
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeDasharray={approxLen}
              strokeDashoffset={approxLen * (1 - drawProg)}
              style={{ filter: `drop-shadow(0 0 14px ${accent}99)` }}
            />
          )}

          {/* Data dots + labels */}
          {coords.map((c, idx) => {
            const ptFrame = 12 + idx * 8;
            const pop = spring({ frame: Math.max(0, frame - ptFrame), fps, config: { damping: 12, stiffness: 200 } });
            const isHi = idx === highlightIndex;
            return (
              <g key={idx}>
                <text
                  x={c.x}
                  y={padT + plotH + 38}
                  textAnchor="middle"
                  fill={isHi ? theme.textColor : "rgba(148,163,184,0.8)"}
                  fontSize={20}
                  fontWeight={isHi ? 700 : 500}
                >
                  {c.label}
                </text>
                <circle
                  cx={c.x}
                  cy={c.y}
                  r={(isHi ? 12 : 8) * pop}
                  fill={isHi ? "#fff" : "#0b1220"}
                  stroke={accent}
                  strokeWidth={isHi ? 5 : 4}
                />
                <text
                  x={c.x}
                  y={c.y - 22}
                  textAnchor="middle"
                  fill={isHi ? accent : theme.textColor}
                  fontSize={isHi ? 24 : 19}
                  fontWeight={700}
                  fontFamily={theme.fontMono}
                  opacity={pop}
                >
                  {c.value}{unit}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
    </AbsoluteFill>
  );
};

/**
 * 27. formula-step-board — 3Blue1Brown-inspired progressive derivation / architecture board
 */
export const FormulaStepBoardCard: React.FC<CardRenderContext> = ({ clip, theme }) => {
  const props = clip.props ?? {};
  const frame = useCurrentFrame();
  const { fps, durationInFrames } = useVideoConfig();

  const eyebrow = String(props.eyebrow ?? "CORE MECHANISM · 核心推导");
  const title = String(props.title ?? "核心算法推导步骤");
  const accent = String(props.accentColor ?? "#38bdf8");
  const conclusion = String(props.conclusion ?? "");
  const rawSteps = Array.isArray(props.steps)
    ? (props.steps as Array<{ label?: string; expression?: string; note?: string }>)
    : [];
  const steps = rawSteps.length
    ? rawSteps
    : [
        { label: "STEP 01", expression: "Q = X·W_Q, K = X·W_K, V = X·W_V", note: "线性投影构建查询、键、值" },
        { label: "STEP 02", expression: "Scores = (Q · Kᵀ) / √d_k", note: "两两计算相似度得到 N×N 矩阵" },
      ];

  const headerEnter = spring({ frame, fps, config: { damping: 16, stiffness: 130 } });
  const stepWindow = Math.max(22, Math.floor((durationInFrames - 36) / Math.max(1, steps.length + 1)));

  return (
    <AbsoluteFill
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: "74px 110px",
        fontFamily: theme.fontBody,
      }}
    >
      <div
        style={{
          width: "100%",
          maxWidth: 1520,
          borderRadius: 28,
          background: "rgba(9, 14, 24, 0.88)",
          border: `1px solid ${accent}40`,
          boxShadow: "0 36px 110px rgba(0,0,0,0.62)",
          padding: "50px 64px",
          backgroundImage:
            "linear-gradient(rgba(148,163,184,0.06) 1px, transparent 1px), linear-gradient(90deg, rgba(148,163,184,0.06) 1px, transparent 1px)",
          backgroundSize: "40px 40px",
        }}
      >
        <div style={{ opacity: headerEnter, transform: `translateY(${(1 - headerEnter) * 20}px)`, marginBottom: 34 }}>
          <div
            style={{
              fontSize: 18,
              fontWeight: 700,
              letterSpacing: 3,
              color: accent,
              fontFamily: theme.fontMono,
              marginBottom: 10,
            }}
          >
            {eyebrow}
          </div>
          <div style={{ fontSize: 46, fontWeight: 800, color: theme.textColor, lineHeight: 1.2 }}>
            {title}
          </div>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 22 }}>
          {steps.map((st, idx) => {
            const appearAt = 12 + idx * stepWindow;
            const p = spring({
              frame: Math.max(0, frame - appearAt),
              fps,
              config: { damping: 15, stiffness: 150 },
            });
            const isActive = frame >= appearAt && frame < appearAt + stepWindow + 10;
            return (
              <div
                key={idx}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 28,
                  padding: "24px 32px",
                  borderRadius: 18,
                  background: isActive ? `${accent}18` : "rgba(15, 23, 42, 0.72)",
                  border: `1.5px solid ${isActive ? accent : "rgba(148,163,184,0.18)"}`,
                  boxShadow: isActive ? `0 0 36px ${accent}25` : "none",
                  opacity: interpolate(p, [0, 1], [0, isActive ? 1 : 0.85]),
                  transform: `translateX(${(1 - p) * -28}px)`,
                }}
              >
                <div
                  style={{
                    padding: "8px 16px",
                    borderRadius: 10,
                    background: isActive ? accent : "rgba(255,255,255,0.08)",
                    color: isActive ? "#041018" : theme.mutedTextColor,
                    fontFamily: theme.fontMono,
                    fontWeight: 800,
                    fontSize: 18,
                    flexShrink: 0,
                  }}
                >
                  {st.label ?? `STEP 0${idx + 1}`}
                </div>
                <div style={{ flex: 1 }}>
                  <div
                    style={{
                      fontFamily: theme.fontMono,
                      fontSize: 32,
                      fontWeight: 700,
                      color: isActive ? "#ffffff" : "#e2e8f0",
                      letterSpacing: 0.4,
                    }}
                  >
                    {st.expression}
                  </div>
                  {st.note && (
                    <div style={{ fontSize: 21, color: theme.mutedTextColor, marginTop: 6 }}>
                      {st.note}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {conclusion && (
          <div
            style={{
              marginTop: 30,
              padding: "20px 28px",
              borderRadius: 16,
              background: `linear-gradient(90deg, ${accent}26, rgba(16,185,129,0.18))`,
              border: `1px solid ${accent}66`,
              color: "#ffffff",
              fontSize: 26,
              fontWeight: 700,
              opacity: spring({
                frame: Math.max(0, frame - (14 + steps.length * stepWindow)),
                fps,
                config: { damping: 16, stiffness: 140 },
              }),
            }}
          >
            ✦ 结论：{conclusion}
          </div>
        )}
      </div>
    </AbsoluteFill>
  );
};

/**
 * 28. cinematic-letterbox-scene — 2.39:1 anamorphic widescreen film frame for AI Short Drama
 */
export const CinematicLetterboxSceneCard: React.FC<CardRenderContext> = ({
  clip,
  project,
  theme,
  assetBaseUrl,
}) => {
  const props = clip.props ?? {};
  const frame = useCurrentFrame();
  const { durationInFrames, fps } = useVideoConfig();

  const resolved = resolveAssetUrl(project, props.imageAssetId, assetBaseUrl);
  const imgUrl = resolved?.url || String(props.imageUrl ?? "");
  const sceneTag = String(props.sceneTag ?? "SCENE 01 · NIGHT");
  const captionCn = String(props.captionCn ?? "");
  const captionEn = String(props.captionEn ?? "");
  const motion = String(props.cameraMotion ?? "push-in");
  const barPct = Math.max(6, Math.min(18, Number(props.letterboxHeightPct ?? 11)));
  const accent = String(props.accentColor ?? "#f59e0b");

  const prog = interpolate(frame, [0, Math.max(1, durationInFrames)], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  const scale =
    motion === "pull-out"
      ? interpolate(prog, [0, 1], [1.14, 1.02])
      : motion === "pan-right"
        ? 1.12
        : interpolate(prog, [0, 1], [1.02, 1.15]);
  const translateX = motion === "pan-right" ? interpolate(prog, [0, 1], [-3.5, 3.5]) : 0;

  const subOpacity = spring({ frame: Math.max(0, frame - 10), fps, config: { damping: 18 } });

  return (
    <AbsoluteFill style={{ backgroundColor: "#040406", overflow: "hidden", fontFamily: theme.fontBody }}>
      {/* Moving visual layer */}
      <AbsoluteFill
        style={{
          transform: `scale(${scale}) translateX(${translateX}%)`,
          transformOrigin: "center center",
        }}
      >
        {imgUrl ? (
          <Img src={imgUrl} style={{ width: "100%", height: "100%", objectFit: "cover" }} />
        ) : (
          <div
            style={{
              width: "100%",
              height: "100%",
              background: `radial-gradient(circle at 35% 45%, ${accent}44 0%, transparent 55%), radial-gradient(circle at 75% 60%, #1e1b4b 0%, #050508 75%)`,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              flexDirection: "column",
              gap: 16,
            }}
          >
            <div
              style={{
                padding: "12px 26px",
                borderRadius: 999,
                border: `1px solid ${accent}66`,
                background: "rgba(0,0,0,0.45)",
                color: accent,
                fontFamily: theme.fontMono,
                fontSize: 22,
                letterSpacing: 3,
              }}
            >
              2.39:1 CINEMA FRAME · 绑定 AI 生图关键帧即可替换画面
            </div>
          </div>
        )}
      </AbsoluteFill>

      {/* Subtle vignette */}
      <AbsoluteFill
        style={{
          background:
            "radial-gradient(ellipse at center, transparent 48%, rgba(0,0,0,0.68) 100%)",
          pointerEvents: "none",
        }}
      />

      {/* Top & bottom anamorphic letterbox bars */}
      <div
        style={{
          position: "absolute",
          top: 0,
          left: 0,
          right: 0,
          height: `${barPct}%`,
          backgroundColor: "#000000",
          display: "flex",
          alignItems: "center",
          padding: "0 64px",
        }}
      >
        <span
          style={{
            color: "rgba(255,255,255,0.45)",
            fontFamily: theme.fontMono,
            fontSize: 18,
            letterSpacing: 3,
          }}
        >
          {sceneTag}
        </span>
      </div>
      <div
        style={{
          position: "absolute",
          bottom: 0,
          left: 0,
          right: 0,
          height: `${barPct}%`,
          backgroundColor: "#000000",
        }}
      />

      {/* Bilingual cinematic subtitles */}
      {(captionCn || captionEn) && (
        <div
          style={{
            position: "absolute",
            left: 96,
            right: 96,
            bottom: `${barPct + 3.2}%`,
            textAlign: "center",
            opacity: subOpacity,
            textShadow: "0 4px 20px rgba(0,0,0,0.95)",
          }}
        >
          {captionCn && (
            <div style={{ fontSize: 42, fontWeight: 700, color: "#fefce8", letterSpacing: 1 }}>
              {captionCn}
            </div>
          )}
          {captionEn && (
            <div
              style={{
                fontSize: 22,
                color: "rgba(254, 243, 199, 0.78)",
                marginTop: 8,
                fontStyle: "italic",
              }}
            >
              {captionEn}
            </div>
          )}
        </div>
      )}
    </AbsoluteFill>
  );
};

/**
 * 29. storyboard-shot-frame — AI Short Drama / Motion Comic shot card with dialogue typewriter
 */
export const StoryboardShotFrameCard: React.FC<CardRenderContext> = ({
  clip,
  project,
  theme,
  assetBaseUrl,
}) => {
  const props = clip.props ?? {};
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const shotCode = String(props.shotCode ?? "SHOT 01 · 中景");
  const cameraPrompt = String(props.cameraPrompt ?? "");
  const speaker = String(props.speaker ?? "角色");
  const dialogue = String(props.dialogue ?? "");
  const moodColor = String(props.moodColor ?? "#f59e0b");
  const resolved = resolveAssetUrl(project, props.imageAssetId, assetBaseUrl);
  const imgUrl = resolved?.url || String(props.imageUrl ?? "");

  const enter = spring({ frame, fps, config: { damping: 16, stiffness: 130 } });
  const visibleChars = Math.min(
    dialogue.length,
    Math.floor(interpolate(frame, [10, Math.max(24, 10 + dialogue.length * 1.4)], [0, dialogue.length], {
      extrapolateLeft: "clamp",
      extrapolateRight: "clamp",
    })),
  );

  return (
    <AbsoluteFill
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: "70px 100px",
        fontFamily: theme.fontBody,
      }}
    >
      <div
        style={{
          width: "100%",
          maxWidth: 1560,
          height: "100%",
          borderRadius: 28,
          overflow: "hidden",
          border: `2px solid ${moodColor}66`,
          background: "#0b0910",
          boxShadow: `0 32px 110px rgba(0,0,0,0.7), 0 0 60px ${moodColor}22`,
          position: "relative",
          transform: `scale(${interpolate(enter, [0, 1], [0.96, 1])})`,
          opacity: enter,
        }}
      >
        {/* Main visual frame */}
        {imgUrl ? (
          <Img
            src={imgUrl}
            style={{
              width: "100%",
              height: "100%",
              objectFit: "cover",
              transform: `scale(${interpolate(frame, [0, 120], [1.0, 1.08], { extrapolateRight: "clamp" })})`,
            }}
          />
        ) : (
          <div
            style={{
              width: "100%",
              height: "100%",
              background: `radial-gradient(circle at 30% 35%, ${moodColor}33 0%, transparent 55%), linear-gradient(135deg, #171324 0%, #09080f 100%)`,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              color: "rgba(255,255,255,0.45)",
              fontSize: 26,
              fontFamily: theme.fontMono,
            }}
          >
            [ 分镜关键帧占位 · 在右侧属性栏绑定 AI 生图素材 ]
          </div>
        )}

        {/* Top shot metadata bar */}
        <div
          style={{
            position: "absolute",
            top: 28,
            left: 32,
            right: 32,
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: 16,
          }}
        >
          <span
            style={{
              padding: "10px 22px",
              borderRadius: 999,
              background: "rgba(0,0,0,0.72)",
              border: `1px solid ${moodColor}`,
              color: moodColor,
              fontFamily: theme.fontMono,
              fontSize: 20,
              fontWeight: 700,
              letterSpacing: 1.5,
            }}
          >
            {shotCode}
          </span>
          {cameraPrompt && (
            <span
              style={{
                padding: "8px 18px",
                borderRadius: 10,
                background: "rgba(0,0,0,0.62)",
                color: "rgba(255,255,255,0.72)",
                fontFamily: theme.fontMono,
                fontSize: 17,
                maxWidth: 760,
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
              }}
            >
              CAM: {cameraPrompt}
            </span>
          )}
        </div>

        {/* Bottom dialogue panel */}
        <div
          style={{
            position: "absolute",
            left: 36,
            right: 36,
            bottom: 32,
            borderRadius: 22,
            background: "rgba(9, 10, 16, 0.86)",
            border: `1px solid ${moodColor}55`,
            backdropFilter: "blur(14px)",
            padding: "26px 36px",
          }}
        >
          <div
            style={{
              display: "inline-block",
              padding: "5px 16px",
              borderRadius: 8,
              background: moodColor,
              color: "#0b0910",
              fontWeight: 800,
              fontSize: 20,
              marginBottom: 14,
            }}
          >
            {speaker}
          </div>
          <div
            style={{
              fontSize: 34,
              fontWeight: 700,
              color: "#ffffff",
              lineHeight: 1.4,
              minHeight: 50,
            }}
          >
            “{dialogue.slice(0, visibleChars)}”
          </div>
        </div>
      </div>
    </AbsoluteFill>
  );
};
