import React from "react";
import { AbsoluteFill, interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import { asNumber, asString, CardRenderContext, EASE_OUT } from "../utils.js";

export const KpiCounterCard: React.FC<CardRenderContext> = ({ clip, theme }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const label = asString(clip.props.label, "PRODUCTION SPEEDUP");
  const prefix = asString(clip.props.prefix, "");
  const targetVal = asNumber(clip.props.value, 14.8);
  const decimals = Math.max(0, Math.min(3, Math.round(asNumber(clip.props.decimals, 1))));
  const suffix = asString(clip.props.suffix, "x");
  const delta = asString(clip.props.delta, "");
  const footnote = asString(clip.props.footnote, "");
  const accentColor = asString(clip.props.accentColor, theme.secondaryAccent);

  const cardP = spring({ frame, fps, config: { damping: 16, stiffness: 140 } });
  const countP = interpolate(frame, [6, 46], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: EASE_OUT,
  });
  const displayVal = (targetVal * countP).toFixed(decimals);
  const drift = interpolate(frame, [0, clip.durationInFrames], [1, 1.035], {
    extrapolateRight: "clamp",
  });

  return (
    <AbsoluteFill
      style={{
        justifyContent: "center",
        alignItems: "center",
        padding: "0 140px",
        transform: `scale(${drift})`,
      }}
    >
      <div
        style={{
          padding: "68px 104px",
          borderRadius: theme.borderRadius + 12,
          backgroundColor: "rgba(13, 18, 30, 0.84)",
          border: `1px solid ${accentColor}48`,
          boxShadow: `0 36px 110px rgba(0,0,0,0.58), 0 0 90px ${accentColor}20`,
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          gap: 20,
          opacity: cardP,
          transform: `translateY(${(1 - cardP) * 32}px)`,
        }}
      >
        <div
          style={{
            color: theme.mutedTextColor,
            fontFamily: theme.fontMono,
            fontSize: 24,
            fontWeight: 600,
            letterSpacing: "0.22em",
            textTransform: "uppercase",
          }}
        >
          {label}
        </div>

        <div
          style={{
            color: theme.textColor,
            fontFamily: theme.fontHeading,
            fontSize: 168,
            fontWeight: 900,
            lineHeight: 1,
            letterSpacing: "-0.04em",
            fontVariantNumeric: "tabular-nums",
            background: `linear-gradient(135deg, #ffffff 30%, ${accentColor} 100%)`,
            WebkitBackgroundClip: "text",
            WebkitTextFillColor: "transparent",
          }}
        >
          {prefix}
          {displayVal}
          {suffix}
        </div>

        {delta && (
          <div
            style={{
              padding: "10px 24px",
              borderRadius: 999,
              backgroundColor: "rgba(16, 185, 129, 0.16)",
              border: "1px solid rgba(16, 185, 129, 0.4)",
              color: "#34d399",
              fontFamily: theme.fontMono,
              fontSize: 24,
              fontWeight: 700,
            }}
          >
            {delta}
          </div>
        )}

        {footnote && (
          <div
            style={{
              marginTop: 8,
              color: theme.mutedTextColor,
              fontFamily: theme.fontBody,
              fontSize: 26,
            }}
          >
            {footnote}
          </div>
        )}
      </div>
    </AbsoluteFill>
  );
};

interface BarDatum {
  label: string;
  value: number;
}

export const BarChartAnimatedCard: React.FC<CardRenderContext> = ({ clip, theme }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const title = asString(clip.props.title, "Performance Comparison");
  const subtitle = asString(clip.props.subtitle, "");
  const unit = asString(clip.props.unit, "%");
  const accentColor = asString(clip.props.accentColor, theme.accentColor);
  const highlightIndex = asNumber(clip.props.highlightIndex, 0);
  const bars: BarDatum[] = Array.isArray(clip.props.bars) ? (clip.props.bars as BarDatum[]) : [];
  const maxVal = Math.max(1, ...bars.map((b) => Number(b.value) || 0));

  const headerP = spring({ frame, fps, config: { damping: 16, stiffness: 145 } });

  return (
    <AbsoluteFill
      style={{
        justifyContent: "center",
        alignItems: "center",
        padding: "70px 140px 110px",
      }}
    >
      <div
        style={{
          width: "100%",
          maxWidth: 1480,
          padding: "56px 68px",
          borderRadius: theme.borderRadius + 8,
          backgroundColor: "rgba(13, 18, 30, 0.86)",
          border: "1px solid rgba(255,255,255,0.1)",
          boxShadow: "0 30px 95px rgba(0,0,0,0.55)",
          display: "flex",
          flexDirection: "column",
          gap: 36,
        }}
      >
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            gap: 10,
            opacity: headerP,
            transform: `translateY(${(1 - headerP) * 18}px)`,
          }}
        >
          <div
            style={{
              color: theme.textColor,
              fontFamily: theme.fontHeading,
              fontSize: 54,
              fontWeight: 800,
              letterSpacing: "-0.025em",
            }}
          >
            {title}
          </div>
          {subtitle && (
            <div
              style={{
                color: theme.mutedTextColor,
                fontFamily: theme.fontBody,
                fontSize: 26,
              }}
            >
              {subtitle}
            </div>
          )}
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 26 }}>
          {bars.slice(0, 7).map((bar, idx) => {
            const p = spring({
              frame: Math.max(0, frame - 8 - idx * 6),
              fps,
              config: { damping: 16, stiffness: 120 },
            });
            const isHero = idx === highlightIndex;
            const pct = Math.max(4, ((Number(bar.value) || 0) / maxVal) * 100) * p;
            const currentNum = Math.round((Number(bar.value) || 0) * p);

            return (
              <div
                key={`${bar.label}-${idx}`}
                style={{
                  display: "flex",
                  flexDirection: "column",
                  gap: 10,
                  opacity: interpolate(p, [0, 0.25], [0, 1], { extrapolateRight: "clamp" }),
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
                  <span
                    style={{
                      color: isHero ? theme.textColor : theme.mutedTextColor,
                      fontFamily: theme.fontBody,
                      fontSize: 28,
                      fontWeight: isHero ? 700 : 500,
                    }}
                  >
                    {bar.label}
                  </span>
                  <span
                    style={{
                      color: isHero ? theme.secondaryAccent : theme.textColor,
                      fontFamily: theme.fontMono,
                      fontSize: 30,
                      fontWeight: 700,
                      fontVariantNumeric: "tabular-nums",
                    }}
                  >
                    {currentNum}
                    {unit}
                  </span>
                </div>
                <div
                  style={{
                    width: "100%",
                    height: 30,
                    borderRadius: 10,
                    backgroundColor: "rgba(255,255,255,0.06)",
                    overflow: "hidden",
                  }}
                >
                  <div
                    style={{
                      width: `${pct}%`,
                      height: "100%",
                      borderRadius: 10,
                      background: isHero
                        ? `linear-gradient(90deg, ${accentColor}, ${theme.secondaryAccent})`
                        : "rgba(148, 163, 184, 0.38)",
                      boxShadow: isHero ? `0 0 24px ${accentColor}66` : "none",
                    }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </AbsoluteFill>
  );
};

export const ComparisonSplitCard: React.FC<CardRenderContext> = ({ clip, theme }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const heading = asString(clip.props.heading, "Before vs. After");
  const leftTitle = asString(clip.props.leftTitle, "Before");
  const leftBadge = asString(clip.props.leftBadge, "OLD");
  const leftPoints: string[] = Array.isArray(clip.props.leftPoints)
    ? (clip.props.leftPoints as string[])
    : [];
  const rightTitle = asString(clip.props.rightTitle, "After");
  const rightBadge = asString(clip.props.rightBadge, "NEW");
  const rightPoints: string[] = Array.isArray(clip.props.rightPoints)
    ? (clip.props.rightPoints as string[])
    : [];
  const accentColor = asString(clip.props.accentColor, theme.secondaryAccent);

  const headP = spring({ frame, fps, config: { damping: 16, stiffness: 150 } });
  const leftP = spring({ frame: Math.max(0, frame - 6), fps, config: { damping: 16, stiffness: 140 } });
  const rightP = spring({ frame: Math.max(0, frame - 14), fps, config: { damping: 15, stiffness: 145 } });

  return (
    <AbsoluteFill
      style={{
        justifyContent: "center",
        alignItems: "center",
        padding: "70px 120px 110px",
        gap: 38,
      }}
    >
      <div
        style={{
          color: theme.textColor,
          fontFamily: theme.fontHeading,
          fontSize: 60,
          fontWeight: 800,
          letterSpacing: "-0.03em",
          opacity: headP,
          transform: `translateY(${(1 - headP) * 20}px)`,
        }}
      >
        {heading}
      </div>

      <div
        style={{
          width: "100%",
          maxWidth: 1560,
          display: "grid",
          gridTemplateColumns: "1fr 1fr",
          gap: 32,
        }}
      >
        {/* Left */}
        <div
          style={{
            padding: "46px 50px",
            borderRadius: theme.borderRadius + 6,
            backgroundColor: "rgba(15, 19, 28, 0.72)",
            border: "1px solid rgba(255,255,255,0.09)",
            display: "flex",
            flexDirection: "column",
            gap: 24,
            opacity: leftP,
            transform: `translateX(${(1 - leftP) * -40}px)`,
          }}
        >
          <span
            style={{
              alignSelf: "flex-start",
              padding: "6px 14px",
              borderRadius: 8,
              backgroundColor: "rgba(148,163,184,0.16)",
              color: "#94a3b8",
              fontFamily: theme.fontMono,
              fontSize: 18,
              fontWeight: 700,
              letterSpacing: "0.12em",
            }}
          >
            {leftBadge}
          </span>
          <div
            style={{
              color: theme.mutedTextColor,
              fontFamily: theme.fontHeading,
              fontSize: 40,
              fontWeight: 700,
            }}
          >
            {leftTitle}
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
            {leftPoints.map((pt, i) => (
              <div
                key={i}
                style={{
                  display: "flex",
                  alignItems: "flex-start",
                  gap: 14,
                  color: theme.mutedTextColor,
                  fontFamily: theme.fontBody,
                  fontSize: 26,
                  lineHeight: 1.4,
                }}
              >
                <span style={{ color: "#f87171", fontWeight: 800 }}>✕</span>
                <span>{pt}</span>
              </div>
            ))}
          </div>
        </div>

        {/* Right */}
        <div
          style={{
            padding: "46px 50px",
            borderRadius: theme.borderRadius + 6,
            backgroundColor: "rgba(14, 21, 36, 0.9)",
            border: `1px solid ${accentColor}66`,
            boxShadow: `0 28px 80px rgba(0,0,0,0.5), 0 0 60px ${accentColor}22`,
            display: "flex",
            flexDirection: "column",
            gap: 24,
            opacity: rightP,
            transform: `translateX(${(1 - rightP) * 40}px)`,
          }}
        >
          <span
            style={{
              alignSelf: "flex-start",
              padding: "6px 14px",
              borderRadius: 8,
              backgroundColor: `${accentColor}26`,
              color: accentColor,
              fontFamily: theme.fontMono,
              fontSize: 18,
              fontWeight: 700,
              letterSpacing: "0.12em",
            }}
          >
            {rightBadge}
          </span>
          <div
            style={{
              color: theme.textColor,
              fontFamily: theme.fontHeading,
              fontSize: 40,
              fontWeight: 800,
            }}
          >
            {rightTitle}
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
            {rightPoints.map((pt, i) => (
              <div
                key={i}
                style={{
                  display: "flex",
                  alignItems: "flex-start",
                  gap: 14,
                  color: theme.textColor,
                  fontFamily: theme.fontBody,
                  fontSize: 26,
                  lineHeight: 1.4,
                }}
              >
                <span style={{ color: accentColor, fontWeight: 800 }}>✓</span>
                <span>{pt}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </AbsoluteFill>
  );
};
