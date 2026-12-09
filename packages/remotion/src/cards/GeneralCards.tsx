import React from "react";
import { AbsoluteFill, interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import { asBoolean, asNumber, asString, CardRenderContext, EASE_OUT } from "../utils.js";

export const AmbientBackdropCard: React.FC<CardRenderContext> = ({ clip, theme }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const variant = asString(clip.props.variant, "mesh-dark");
  const isLight = variant === "mesh-light" || theme.mode === "light";
  const baseColor = asString(clip.props.baseColor, isLight ? "#f7f8fc" : theme.bgColor);
  const primaryColor = asString(clip.props.primaryColor, theme.accentColor);
  const secondaryColor = asString(clip.props.secondaryColor, theme.secondaryAccent);
  const showGrid = asBoolean(clip.props.showGrid, true);
  const gridOpacity = asNumber(clip.props.gridOpacity, isLight ? 0.12 : 0.14);
  const speed = asNumber(clip.props.motionSpeed, 1);

  const t = (frame / fps) * speed;
  const orb1X = 18 + Math.sin(t * 0.45) * 9;
  const orb1Y = 22 + Math.cos(t * 0.35) * 8;
  const orb2X = 78 + Math.cos(t * 0.4) * 10;
  const orb2Y = 74 + Math.sin(t * 0.3) * 9;
  const gridShift = (frame * 0.45 * speed) % 48;

  return (
    <AbsoluteFill style={{ backgroundColor: baseColor, overflow: "hidden" }}>
      {variant !== "grid-clean" && (
        <>
          <div
            style={{
              position: "absolute",
              left: `${orb1X}%`,
              top: `${orb1Y}%`,
              width: 980,
              height: 980,
              transform: "translate(-50%, -50%)",
              borderRadius: "50%",
              background: `radial-gradient(circle, ${primaryColor}${isLight ? "33" : "52"} 0%, transparent 68%)`,
              filter: "blur(60px)",
            }}
          />
          <div
            style={{
              position: "absolute",
              left: `${orb2X}%`,
              top: `${orb2Y}%`,
              width: 860,
              height: 860,
              transform: "translate(-50%, -50%)",
              borderRadius: "50%",
              background: `radial-gradient(circle, ${secondaryColor}${isLight ? "2a" : "40"} 0%, transparent 68%)`,
              filter: "blur(70px)",
            }}
          />
        </>
      )}

      {showGrid && (
        <div
          style={{
            position: "absolute",
            inset: -48,
            opacity: gridOpacity,
            backgroundImage: `radial-gradient(${isLight ? "#0f172a" : "#e2e8f0"} 1.4px, transparent 1.4px)`,
            backgroundSize: "48px 48px",
            transform: `translate3d(${gridShift}px, ${gridShift * 0.5}px, 0)`,
          }}
        />
      )}

      <div
        style={{
          position: "absolute",
          inset: 0,
          background: isLight
            ? "radial-gradient(circle at 50% 45%, transparent 52%, rgba(15,23,42,0.08) 100%)"
            : "radial-gradient(circle at 50% 45%, transparent 45%, rgba(0,0,0,0.58) 100%)",
        }}
      />
    </AbsoluteFill>
  );
};

export const ChapterTitleCard: React.FC<CardRenderContext> = ({ clip, theme }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const eyebrow = asString(clip.props.eyebrow, "CHAPTER 01");
  const title = asString(clip.props.title, "Agent-Driven Video Studio");
  const subtitle = asString(clip.props.subtitle, "");
  const align = asString(clip.props.align, "center");
  const accentColor = asString(clip.props.accentColor, theme.accentColor);
  const showRule = asBoolean(clip.props.showRule, true);

  const badgeP = spring({ frame, fps, config: { damping: 16, stiffness: 160 } });
  const titleP = spring({ frame: Math.max(0, frame - 5), fps, config: { damping: 16, stiffness: 130 } });
  const subP = interpolate(frame, [14, 30], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: EASE_OUT,
  });
  const ruleW = interpolate(frame, [10, 32], [0, 140], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: EASE_OUT,
  });
  const driftScale = interpolate(frame, [0, clip.durationInFrames], [1, 1.035], {
    extrapolateRight: "clamp",
  });

  const isCenter = align === "center";

  return (
    <AbsoluteFill
      style={{
        justifyContent: "center",
        alignItems: isCenter ? "center" : "flex-start",
        padding: isCenter ? "0 140px" : "0 160px",
        transform: `scale(${driftScale})`,
      }}
    >
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          alignItems: isCenter ? "center" : "flex-start",
          textAlign: isCenter ? "center" : "left",
          maxWidth: 1460,
          gap: 24,
        }}
      >
        {eyebrow && (
          <div
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 10,
              padding: "10px 22px",
              borderRadius: 999,
              border: `1px solid ${accentColor}66`,
              backgroundColor: `${accentColor}1f`,
              color: accentColor,
              fontFamily: theme.fontMono,
              fontSize: 22,
              fontWeight: 600,
              letterSpacing: "0.18em",
              textTransform: "uppercase",
              opacity: badgeP,
              transform: `translateY(${(1 - badgeP) * 18}px)`,
            }}
          >
            <span
              style={{
                width: 9,
                height: 9,
                borderRadius: "50%",
                backgroundColor: accentColor,
                boxShadow: `0 0 12px ${accentColor}`,
              }}
            />
            {eyebrow}
          </div>
        )}

        <h1
          style={{
            margin: 0,
            color: theme.textColor,
            fontFamily: theme.fontHeading,
            fontSize: 104,
            fontWeight: 800,
            lineHeight: 1.06,
            letterSpacing: "-0.03em",
            opacity: titleP,
            transform: `translateY(${(1 - titleP) * 34}px)`,
          }}
        >
          {title}
        </h1>

        {showRule && (
          <div
            style={{
              width: ruleW,
              height: 5,
              borderRadius: 999,
              background: `linear-gradient(90deg, ${accentColor}, ${theme.secondaryAccent})`,
            }}
          />
        )}

        {subtitle && (
          <p
            style={{
              margin: 0,
              color: theme.mutedTextColor,
              fontFamily: theme.fontBody,
              fontSize: 36,
              fontWeight: 400,
              lineHeight: 1.45,
              maxWidth: 1120,
              opacity: subP,
              transform: `translateY(${(1 - subP) * 20}px)`,
            }}
          >
            {subtitle}
          </p>
        )}
      </div>
    </AbsoluteFill>
  );
};

export const KineticHeadlineCard: React.FC<CardRenderContext> = ({ clip, theme }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const rawWords = asString(clip.props.words, "Write once. Direct with agents. Ship cinema.");
  const highlightWord = asString(clip.props.highlightWord, "").trim().toLowerCase();
  const fontSize = asNumber(clip.props.fontSize, 96);
  const accentColor = asString(clip.props.accentColor, theme.secondaryAccent);
  const stagger = asNumber(clip.props.staggerFrames, 4);

  const tokens = rawWords.split(/\s+/).filter(Boolean);
  const camScale = interpolate(frame, [0, clip.durationInFrames], [0.99, 1.04], {
    extrapolateRight: "clamp",
  });

  return (
    <AbsoluteFill
      style={{
        justifyContent: "center",
        alignItems: "center",
        padding: "0 140px",
        transform: `scale(${camScale})`,
      }}
    >
      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          justifyContent: "center",
          columnGap: 26,
          rowGap: 14,
          maxWidth: 1520,
        }}
      >
        {tokens.map((word, idx) => {
          const p = spring({
            frame: Math.max(0, frame - idx * stagger),
            fps,
            config: { damping: 14, stiffness: 170, mass: 0.75 },
          });
          const isAccent = highlightWord !== "" && word.toLowerCase().includes(highlightWord);
          return (
            <span
              key={`${word}-${idx}`}
              style={{
                display: "inline-block",
                overflow: "hidden",
                paddingBottom: 10,
              }}
            >
              <span
                style={{
                  display: "inline-block",
                  fontFamily: theme.fontHeading,
                  fontSize,
                  fontWeight: 800,
                  letterSpacing: "-0.03em",
                  lineHeight: 1.08,
                  color: isAccent ? accentColor : theme.textColor,
                  fontStyle: isAccent ? "italic" : "normal",
                  opacity: p,
                  transform: `translateY(${(1 - p) * 84}px)`,
                }}
              >
                {word}
              </span>
            </span>
          );
        })}
      </div>
    </AbsoluteFill>
  );
};
