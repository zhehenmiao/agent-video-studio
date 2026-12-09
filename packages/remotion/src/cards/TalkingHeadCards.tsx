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
  EASE_OUT,
  resolveAssetUrl,
} from "../utils.js";

export const HostPipOverlayCard: React.FC<CardRenderContext> = ({
  clip,
  project,
  theme,
  assetBaseUrl,
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const label = asString(clip.props.label, "HOST");
  const position = asString(clip.props.position, "bottom-left");
  const shape = asString(clip.props.shape, "circle");
  const size = asNumber(clip.props.size, 230);
  const ringColor = asString(clip.props.ringColor, theme.accentColor);
  const resolved = resolveAssetUrl(project, clip.props.assetId, assetBaseUrl);

  const p = spring({ frame, fps, config: { damping: 15, stiffness: 150 } });
  const posStyle: React.CSSProperties =
    position === "bottom-right"
      ? { right: 64, bottom: 130 }
      : position === "top-right"
        ? { right: 64, top: 64 }
        : { left: 64, bottom: 130 };

  const borderRadius = shape === "circle" ? "50%" : 28;

  return (
    <AbsoluteFill style={{ pointerEvents: "none" }}>
      <div
        style={{
          position: "absolute",
          ...posStyle,
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          gap: 12,
          opacity: p,
          transform: `scale(${0.86 + 0.14 * p}) translateY(${(1 - p) * 24}px)`,
        }}
      >
        <div
          style={{
            width: size,
            height: size,
            borderRadius,
            padding: 5,
            background: `linear-gradient(135deg, ${ringColor}, ${theme.secondaryAccent})`,
            boxShadow: `0 18px 46px rgba(0,0,0,0.55)`,
          }}
        >
          <div
            style={{
              width: "100%",
              height: "100%",
              borderRadius,
              overflow: "hidden",
              backgroundColor: theme.surfaceColor,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            {resolved ? (
              resolved.asset.kind === "video" ? (
                <OffthreadVideo
                  src={resolved.url}
                  muted
                  style={{ width: "100%", height: "100%", objectFit: "cover" }}
                />
              ) : (
                <Img
                  src={resolved.url}
                  style={{ width: "100%", height: "100%", objectFit: "cover" }}
                />
              )
            ) : (
              <div
                style={{
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "center",
                  gap: 8,
                  color: theme.mutedTextColor,
                  fontFamily: theme.fontMono,
                  fontSize: 18,
                }}
              >
                <div
                  style={{
                    width: size * 0.34,
                    height: size * 0.34,
                    borderRadius: "50%",
                    backgroundColor: `${ringColor}40`,
                    border: `2px solid ${ringColor}`,
                  }}
                />
                <span>HOST CAM</span>
              </div>
            )}
          </div>
        </div>
        {label && (
          <div
            style={{
              padding: "6px 18px",
              borderRadius: 999,
              backgroundColor: "rgba(9, 11, 16, 0.86)",
              border: `1px solid ${ringColor}66`,
              color: theme.textColor,
              fontFamily: theme.fontMono,
              fontSize: 18,
              fontWeight: 600,
              letterSpacing: "0.08em",
            }}
          >
            {label}
          </div>
        )}
      </div>
    </AbsoluteFill>
  );
};

export const LowerThirdBadgeCard: React.FC<CardRenderContext> = ({ clip, theme }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const name = asString(clip.props.name, "Alex Chen");
  const role = asString(clip.props.role, "Staff Motion Engineer");
  const position = asString(clip.props.position, "bottom-left");
  const accentColor = asString(clip.props.accentColor, theme.accentColor);

  const p = spring({ frame, fps, config: { damping: 16, stiffness: 165 } });
  const isRight = position === "bottom-right";

  return (
    <AbsoluteFill style={{ pointerEvents: "none" }}>
      <div
        style={{
          position: "absolute",
          bottom: 142,
          left: isRight ? undefined : 78,
          right: isRight ? 78 : undefined,
          display: "flex",
          alignItems: "stretch",
          gap: 20,
          padding: "20px 30px 20px 22px",
          borderRadius: theme.borderRadius,
          backgroundColor: "rgba(12, 16, 26, 0.88)",
          border: "1px solid rgba(255,255,255,0.12)",
          boxShadow: "0 20px 50px rgba(0,0,0,0.45)",
          backdropFilter: "blur(14px)",
          opacity: p,
          transform: `translateX(${(1 - p) * (isRight ? 54 : -54)}px)`,
        }}
      >
        <div
          style={{
            width: 7,
            borderRadius: 999,
            background: `linear-gradient(180deg, ${accentColor}, ${theme.secondaryAccent})`,
          }}
        />
        <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          <div
            style={{
              color: theme.textColor,
              fontFamily: theme.fontHeading,
              fontSize: 34,
              fontWeight: 700,
              letterSpacing: "-0.02em",
            }}
          >
            {name}
          </div>
          <div
            style={{
              color: theme.mutedTextColor,
              fontFamily: theme.fontBody,
              fontSize: 22,
              fontWeight: 500,
            }}
          >
            {role}
          </div>
        </div>
      </div>
    </AbsoluteFill>
  );
};

export const CalloutQuoteCard: React.FC<CardRenderContext> = ({ clip, theme }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const tag = asString(clip.props.tag, "KEY INSIGHT");
  const quote = asString(
    clip.props.quote,
    "Deterministic JSON timelines let AI agents direct videos without breaking syntax.",
  );
  const source = asString(clip.props.source, "");
  const accentColor = asString(clip.props.accentColor, theme.secondaryAccent);
  const layout = asString(clip.props.layout, "center");

  const p = spring({ frame, fps, config: { damping: 16, stiffness: 145 } });
  const drift = interpolate(frame, [0, clip.durationInFrames], [1, 1.025], {
    extrapolateRight: "clamp",
  });

  const isRight = layout === "right";

  return (
    <AbsoluteFill
      style={{
        justifyContent: "center",
        alignItems: isRight ? "flex-end" : "center",
        padding: isRight ? "0 110px 0 420px" : "0 160px",
      }}
    >
      <div
        style={{
          width: "100%",
          maxWidth: isRight ? 1160 : 1340,
          padding: "56px 64px",
          borderRadius: theme.borderRadius + 8,
          backgroundColor: "rgba(15, 20, 32, 0.84)",
          border: `1px solid ${accentColor}44`,
          boxShadow: `0 30px 90px rgba(0,0,0,0.52), inset 0 1px 0 rgba(255,255,255,0.08)`,
          opacity: p,
          transform: `translateY(${(1 - p) * 32}px) scale(${(0.96 + 0.04 * p) * drift})`,
          display: "flex",
          flexDirection: "column",
          gap: 28,
        }}
      >
        <div
          style={{
            display: "inline-flex",
            alignSelf: "flex-start",
            padding: "8px 18px",
            borderRadius: 999,
            backgroundColor: `${accentColor}22`,
            color: accentColor,
            fontFamily: theme.fontMono,
            fontSize: 20,
            fontWeight: 700,
            letterSpacing: "0.14em",
          }}
        >
          {tag}
        </div>
        <div
          style={{
            color: theme.textColor,
            fontFamily: theme.fontHeading,
            fontSize: 54,
            fontWeight: 700,
            lineHeight: 1.28,
            letterSpacing: "-0.02em",
          }}
        >
          “{quote}”
        </div>
        {source && (
          <div
            style={{
              color: theme.mutedTextColor,
              fontFamily: theme.fontMono,
              fontSize: 24,
              letterSpacing: "0.04em",
            }}
          >
            — {source}
          </div>
        )}
      </div>
    </AbsoluteFill>
  );
};

interface FallbackCaptionLine {
  text: string;
  startSec: number;
  endSec: number;
}

export const WordSyncSubtitlesCard: React.FC<CardRenderContext> = ({
  clip,
  project,
  theme,
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const useProjectCaptions = asBoolean(clip.props.useProjectCaptions, true);
  const fontSize = asNumber(clip.props.fontSize, 44);
  const bottomOffset = asNumber(clip.props.bottomOffset, 64);
  const accentColor = asString(clip.props.accentColor, theme.secondaryAccent);
  const showPillBackdrop = asBoolean(clip.props.showPillBackdrop, true);

  const absSec = (clip.fromFrame + frame) / fps;
  const absMs = absSec * 1000;

  let content: React.ReactNode = null;

  if (useProjectCaptions && project.captions.length > 0) {
    // Group captions into readable 8-word pages around the current timestamp
    const pageSize = 8;
    const activeIdx = project.captions.findIndex(
      (w) => absMs >= w.startMs && absMs <= w.endMs + 250,
    );
    if (activeIdx !== -1) {
      const pageStart = Math.floor(activeIdx / pageSize) * pageSize;
      const pageWords = project.captions.slice(pageStart, pageStart + pageSize);
      content = (
        <span>
          {pageWords.map((w, i) => {
            const isCurrent = absMs >= w.startMs && absMs <= w.endMs + 100;
            return (
              <span
                key={`${w.startMs}-${i}`}
                style={{
                  color: isCurrent || w.highlight ? accentColor : theme.textColor,
                  fontWeight: isCurrent ? 800 : 600,
                }}
              >
                {w.text}{" "}
              </span>
            );
          })}
        </span>
      );
    }
  } else if (Array.isArray(clip.props.lines)) {
    const lines = clip.props.lines as FallbackCaptionLine[];
    const localSec = frame / fps;
    const active = lines.find(
      (l) => typeof l?.text === "string" && localSec >= l.startSec && localSec <= l.endSec,
    );
    if (active) {
      const words = active.text.split(/\s+/).filter(Boolean);
      const progress = interpolate(localSec, [active.startSec, active.endSec], [0, 1], {
        extrapolateLeft: "clamp",
        extrapolateRight: "clamp",
        easing: EASE_OUT,
      });
      const activeWordIdx = Math.min(words.length - 1, Math.floor(progress * words.length));
      content = (
        <span>
          {words.map((w, idx) => (
            <span
              key={`${w}-${idx}`}
              style={{
                color: idx === activeWordIdx ? accentColor : "#f8fafc",
              }}
            >
              {w}
              {idx < words.length - 1 ? " " : ""}
            </span>
          ))}
        </span>
      );
    }
  }

  if (!content) return null;

  return (
    <AbsoluteFill
      style={{
        justifyContent: "flex-end",
        alignItems: "center",
        paddingBottom: bottomOffset,
        paddingLeft: 120,
        paddingRight: 120,
        pointerEvents: "none",
      }}
    >
      <div
        style={{
          padding: showPillBackdrop ? "16px 34px" : "0px",
          borderRadius: 18,
          backgroundColor: showPillBackdrop ? "rgba(7, 9, 15, 0.78)" : "transparent",
          border: showPillBackdrop ? "1px solid rgba(255,255,255,0.12)" : "none",
          boxShadow: showPillBackdrop ? "0 14px 40px rgba(0,0,0,0.45)" : "none",
          fontFamily: theme.fontHeading,
          fontSize,
          fontWeight: 700,
          lineHeight: 1.32,
          textAlign: "center",
          textShadow: showPillBackdrop ? "none" : "0 4px 18px rgba(0,0,0,0.85)",
          maxWidth: 1560,
        }}
      >
        {content}
      </div>
    </AbsoluteFill>
  );
};
