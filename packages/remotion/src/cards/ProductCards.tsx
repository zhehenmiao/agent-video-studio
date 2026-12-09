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
  asNumber,
  asString,
  CardRenderContext,
  EASE_IN_OUT,
  EASE_OUT,
  resolveAssetUrl,
} from "../utils.js";

/** Built-in rich mockup UI shown when no screenshot assetId is bound yet */
const StudioPreviewSurface: React.FC<{ accentColor: string; url?: string }> = ({
  accentColor,
  url,
}) => (
  <div
    style={{
      width: "100%",
      height: "100%",
      background: "linear-gradient(160deg, #0d111c 0%, #13192b 100%)",
      display: "flex",
      flexDirection: "column",
      padding: 28,
      gap: 20,
      fontFamily: "Inter, system-ui, sans-serif",
      color: "#e2e8f0",
    }}
  >
    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
        <div
          style={{
            width: 34,
            height: 34,
            borderRadius: 10,
            background: `linear-gradient(135deg, ${accentColor}, #22d3ee)`,
          }}
        />
        <div>
          <div style={{ fontSize: 18, fontWeight: 700 }}>Agent Video Studio</div>
          <div style={{ fontSize: 12, color: "#64748b" }}>{url ?? "MCP Connected · v0.1"}</div>
        </div>
      </div>
      <div style={{ display: "flex", gap: 10 }}>
        <div
          style={{
            padding: "6px 14px",
            borderRadius: 8,
            backgroundColor: "rgba(34, 211, 238, 0.14)",
            color: "#22d3ee",
            fontSize: 13,
            fontWeight: 600,
          }}
        >
          ● WS Live
        </div>
        <div
          style={{
            padding: "6px 14px",
            borderRadius: 8,
            backgroundColor: accentColor,
            color: "#fff",
            fontSize: 13,
            fontWeight: 600,
          }}
        >
          Export MP4
        </div>
      </div>
    </div>

    <div style={{ display: "flex", flex: 1, gap: 20 }}>
      <div
        style={{
          flex: 2,
          borderRadius: 16,
          backgroundColor: "#070a12",
          border: "1px solid rgba(255,255,255,0.08)",
          display: "flex",
          flexDirection: "column",
          justifyContent: "center",
          alignItems: "center",
          gap: 12,
          padding: 24,
        }}
      >
        <div
          style={{
            fontSize: 13,
            letterSpacing: "0.18em",
            color: "#22d3ee",
            fontWeight: 700,
          }}
        >
          1920 × 1080 · 30 FPS · REMONTION PLAYER
        </div>
        <div style={{ fontSize: 38, fontWeight: 800, textAlign: "center" }}>
          Declarative Motion Canvas
        </div>
        <div style={{ width: "68%", height: 6, borderRadius: 99, backgroundColor: "#1e293b" }}>
          <div
            style={{
              width: "64%",
              height: "100%",
              borderRadius: 99,
              background: `linear-gradient(90deg, ${accentColor}, #22d3ee)`,
            }}
          />
        </div>
      </div>
      <div
        style={{
          flex: 1,
          borderRadius: 16,
          backgroundColor: "rgba(255,255,255,0.03)",
          border: "1px solid rgba(255,255,255,0.08)",
          padding: 18,
          display: "flex",
          flexDirection: "column",
          gap: 12,
        }}
      >
        <div style={{ fontSize: 13, fontWeight: 700, color: "#94a3b8" }}>AGENT TOOL LOG</div>
        {[
          "clip.add → chapter-title-card",
          "clip.add → browser-frame-showcase",
          "clip.add → bar-chart-animated",
          "qa.render_contact_sheet → PASS",
        ].map((line, i) => (
          <div
            key={i}
            style={{
              padding: "10px 12px",
              borderRadius: 10,
              backgroundColor: i === 3 ? "rgba(16,185,129,0.14)" : "rgba(255,255,255,0.04)",
              border: `1px solid ${i === 3 ? "rgba(16,185,129,0.35)" : "rgba(255,255,255,0.06)"}`,
              fontSize: 13,
              fontFamily: "monospace",
              color: i === 3 ? "#34d399" : "#cbd5e1",
            }}
          >
            {line}
          </div>
        ))}
      </div>
    </div>

    <div
      style={{
        height: 118,
        borderRadius: 14,
        backgroundColor: "#0a0d16",
        border: "1px solid rgba(255,255,255,0.08)",
        padding: "12px 16px",
        display: "flex",
        flexDirection: "column",
        gap: 8,
      }}
    >
      {[
        { name: "MOTION", color: accentColor, left: "4%", width: "36%" },
        { name: "OVERLAY", color: "#22d3ee", left: "28%", width: "26%" },
        { name: "SUBTITLE", color: "#a855f7", left: "0%", width: "92%" },
      ].map((row) => (
        <div key={row.name} style={{ display: "flex", alignItems: "center", gap: 12, flex: 1 }}>
          <div style={{ width: 78, fontSize: 11, color: "#64748b", fontFamily: "monospace" }}>
            {row.name}
          </div>
          <div
            style={{
              flex: 1,
              height: 22,
              borderRadius: 6,
              backgroundColor: "rgba(255,255,255,0.03)",
              position: "relative",
            }}
          >
            <div
              style={{
                position: "absolute",
                left: row.left,
                width: row.width,
                top: 2,
                bottom: 2,
                borderRadius: 5,
                backgroundColor: `${row.color}aa`,
              }}
            />
          </div>
        </div>
      ))}
    </div>
  </div>
);

export const PageCam25dCard: React.FC<CardRenderContext> = ({
  clip,
  project,
  theme,
  assetBaseUrl,
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const title = asString(clip.props.title, "Live Multi-Track Timeline");
  const caption = asString(clip.props.caption, "");
  const startScale = asNumber(clip.props.startScale, 1.05);
  const endScale = asNumber(clip.props.endScale, 1.24);
  const tiltX = asNumber(clip.props.tiltX, 10);
  const tiltY = asNumber(clip.props.tiltY, -12);
  const panY = asNumber(clip.props.panY, -80);
  const accentColor = asString(clip.props.accentColor, theme.accentColor);
  const resolved = resolveAssetUrl(project, clip.props.assetId, assetBaseUrl);

  const progress = interpolate(frame, [0, clip.durationInFrames], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: EASE_IN_OUT,
  });
  const enterP = spring({ frame, fps, config: { damping: 16, stiffness: 130 } });
  const scale = interpolate(progress, [0, 1], [startScale, endScale]);
  const currentPanY = interpolate(progress, [0, 1], [0, panY]);
  const rotY = interpolate(progress, [0, 1], [tiltY, tiltY * 0.4]);

  return (
    <AbsoluteFill style={{ justifyContent: "center", alignItems: "center", perspective: 1800 }}>
      <div
        style={{
          width: 1420,
          height: 820,
          borderRadius: 24,
          overflow: "hidden",
          border: `1px solid ${accentColor}55`,
          boxShadow: `0 40px 120px rgba(0,0,0,0.68), 0 0 80px ${accentColor}26`,
          transform: `rotateX(${tiltX}deg) rotateY(${rotY}deg) scale(${scale * (0.94 + 0.06 * enterP)})`,
          transformStyle: "preserve-3d",
          backgroundColor: "#0a0d16",
        }}
      >
        <div
          style={{
            width: "100%",
            height: "100%",
            transform: `translateY(${currentPanY}px)`,
          }}
        >
          {resolved ? (
            <Img
              src={resolved.url}
              style={{ width: "100%", height: "auto", minHeight: "100%", objectFit: "cover" }}
            />
          ) : (
            <StudioPreviewSurface accentColor={accentColor} />
          )}
        </div>
      </div>

      {(title || caption) && (
        <div
          style={{
            position: "absolute",
            top: 56,
            left: 96,
            display: "flex",
            flexDirection: "column",
            gap: 8,
            opacity: enterP,
            transform: `translateY(${(1 - enterP) * 20}px)`,
          }}
        >
          {title && (
            <div
              style={{
                color: theme.textColor,
                fontFamily: theme.fontHeading,
                fontSize: 44,
                fontWeight: 800,
                letterSpacing: "-0.02em",
                textShadow: "0 6px 24px rgba(0,0,0,0.65)",
              }}
            >
              {title}
            </div>
          )}
          {caption && (
            <div
              style={{
                color: theme.mutedTextColor,
                fontFamily: theme.fontBody,
                fontSize: 24,
              }}
            >
              {caption}
            </div>
          )}
        </div>
      )}
    </AbsoluteFill>
  );
};

export const BrowserFrameShowcaseCard: React.FC<CardRenderContext> = ({
  clip,
  project,
  theme,
  assetBaseUrl,
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const url = asString(clip.props.url, "https://studio.agentvideo.dev");
  const headline = asString(clip.props.headline, "One MCP Call. Instant Timeline.");
  const badge = asString(clip.props.badge, "MCP + REST API");
  const frameStyle = asString(clip.props.frameStyle, "glass-dark");
  const accentColor = asString(clip.props.accentColor, theme.accentColor);
  const resolved = resolveAssetUrl(project, clip.props.assetId, assetBaseUrl);

  const p = spring({ frame, fps, config: { damping: 16, stiffness: 140 } });
  const push = interpolate(frame, [0, clip.durationInFrames], [1, 1.045], {
    extrapolateRight: "clamp",
  });
  const isLight = frameStyle === "clean-light";

  return (
    <AbsoluteFill
      style={{
        justifyContent: "center",
        alignItems: "center",
        padding: "56px 110px 110px",
        gap: 28,
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 18,
          opacity: p,
          transform: `translateY(${(1 - p) * 22}px)`,
        }}
      >
        {badge && (
          <span
            style={{
              padding: "7px 16px",
              borderRadius: 999,
              backgroundColor: `${accentColor}26`,
              border: `1px solid ${accentColor}66`,
              color: accentColor,
              fontFamily: theme.fontMono,
              fontSize: 18,
              fontWeight: 700,
              letterSpacing: "0.1em",
            }}
          >
            {badge}
          </span>
        )}
        <span
          style={{
            color: theme.textColor,
            fontFamily: theme.fontHeading,
            fontSize: 48,
            fontWeight: 800,
            letterSpacing: "-0.025em",
          }}
        >
          {headline}
        </span>
      </div>

      <div
        style={{
          width: 1460,
          height: 740,
          borderRadius: 22,
          overflow: "hidden",
          backgroundColor: isLight ? "#f8fafc" : "#0b0f19",
          border: isLight
            ? "1px solid rgba(15,23,42,0.14)"
            : `1px solid rgba(255,255,255,0.14)`,
          boxShadow: `0 36px 100px rgba(0,0,0,0.6), 0 0 90px ${accentColor}24`,
          display: "flex",
          flexDirection: "column",
          opacity: p,
          transform: `translateY(${(1 - p) * 44}px) scale(${push})`,
        }}
      >
        <div
          style={{
            height: 48,
            padding: "0 20px",
            display: "flex",
            alignItems: "center",
            gap: 14,
            backgroundColor: isLight ? "#eef2f7" : "#111624",
            borderBottom: isLight
              ? "1px solid rgba(15,23,42,0.08)"
              : "1px solid rgba(255,255,255,0.08)",
          }}
        >
          <div style={{ display: "flex", gap: 8 }}>
            <span style={{ width: 12, height: 12, borderRadius: "50%", backgroundColor: "#ef4444" }} />
            <span style={{ width: 12, height: 12, borderRadius: "50%", backgroundColor: "#f59e0b" }} />
            <span style={{ width: 12, height: 12, borderRadius: "50%", backgroundColor: "#10b981" }} />
          </div>
          <div
            style={{
              flex: 1,
              maxWidth: 680,
              margin: "0 auto",
              padding: "6px 16px",
              borderRadius: 8,
              backgroundColor: isLight ? "#ffffff" : "rgba(255,255,255,0.05)",
              color: isLight ? "#475569" : "#94a3b8",
              fontFamily: theme.fontMono,
              fontSize: 16,
              textAlign: "center",
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
            }}
          >
            {url}
          </div>
        </div>

        <div style={{ flex: 1, position: "relative", overflow: "hidden" }}>
          {resolved ? (
            resolved.asset.kind === "video" ? (
              <OffthreadVideo
                src={resolved.url}
                style={{ width: "100%", height: "100%", objectFit: "cover" }}
              />
            ) : (
              <Img
                src={resolved.url}
                style={{ width: "100%", height: "100%", objectFit: "cover" }}
              />
            )
          ) : (
            <StudioPreviewSurface accentColor={accentColor} url={url} />
          )}
        </div>
      </div>
    </AbsoluteFill>
  );
};

export const SpotlightFocusCalloutCard: React.FC<CardRenderContext> = ({
  clip,
  project,
  theme,
  assetBaseUrl,
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const xPct = asNumber(clip.props.targetXPercent, 52);
  const yPct = asNumber(clip.props.targetYPercent, 46);
  const wPct = asNumber(clip.props.boxWidthPercent, 34);
  const hPct = asNumber(clip.props.boxHeightPercent, 22);
  const label = asString(clip.props.label, "Highlighted UI Region");
  const detail = asString(clip.props.detail, "");
  const accentColor = asString(clip.props.accentColor, theme.secondaryAccent);
  const resolved = resolveAssetUrl(project, clip.props.assetId, assetBaseUrl);

  const focusP = interpolate(frame, [6, 24], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: EASE_OUT,
  });
  const cardP = spring({ frame: Math.max(0, frame - 12), fps, config: { damping: 16, stiffness: 160 } });

  return (
    <AbsoluteFill style={{ justifyContent: "center", alignItems: "center", padding: 72 }}>
      <div
        style={{
          width: "100%",
          height: "100%",
          borderRadius: 24,
          overflow: "hidden",
          position: "relative",
          border: "1px solid rgba(255,255,255,0.12)",
          boxShadow: "0 30px 90px rgba(0,0,0,0.6)",
        }}
      >
        {resolved ? (
          <Img
            src={resolved.url}
            style={{ width: "100%", height: "100%", objectFit: "cover" }}
          />
        ) : (
          <StudioPreviewSurface accentColor={accentColor} />
        )}

        {/* Spotlight cutout via thick box-shadow */}
        <div
          style={{
            position: "absolute",
            left: `${xPct - wPct / 2}%`,
            top: `${yPct - hPct / 2}%`,
            width: `${wPct}%`,
            height: `${hPct}%`,
            borderRadius: 16,
            border: `3px solid ${accentColor}`,
            boxShadow: `0 0 0 9999px rgba(4, 6, 12, ${(0.64 * focusP).toFixed(3)}), 0 0 40px ${accentColor}88`,
            transform: `scale(${0.92 + 0.08 * focusP})`,
            opacity: focusP,
          }}
        />

        {/* Floating callout pill */}
        <div
          style={{
            position: "absolute",
            left: `${Math.min(62, Math.max(6, xPct - wPct / 2))}%`,
            top: `${yPct + hPct / 2 + 4 > 78 ? Math.max(6, yPct - hPct / 2 - 18) : yPct + hPct / 2 + 4}%`,
            maxWidth: 620,
            padding: "20px 28px",
            borderRadius: 16,
            backgroundColor: "rgba(9, 12, 20, 0.94)",
            border: `1px solid ${accentColor}88`,
            boxShadow: "0 20px 50px rgba(0,0,0,0.6)",
            opacity: cardP,
            transform: `translateY(${(1 - cardP) * 18}px)`,
          }}
        >
          <div
            style={{
              color: accentColor,
              fontFamily: theme.fontHeading,
              fontSize: 28,
              fontWeight: 700,
            }}
          >
            {label}
          </div>
          {detail && (
            <div
              style={{
                marginTop: 6,
                color: theme.mutedTextColor,
                fontFamily: theme.fontBody,
                fontSize: 20,
                lineHeight: 1.4,
              }}
            >
              {detail}
            </div>
          )}
        </div>
      </div>
    </AbsoluteFill>
  );
};

interface BentoItem {
  tag: string;
  title: string;
  body: string;
}

export const FeatureBentoGridCard: React.FC<CardRenderContext> = ({ clip, theme }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const heading = asString(clip.props.heading, "Built for Agentic Workflows");
  const accentColor = asString(clip.props.accentColor, theme.accentColor);
  const items: BentoItem[] = Array.isArray(clip.props.items)
    ? (clip.props.items as BentoItem[])
    : [];

  const titleP = spring({ frame, fps, config: { damping: 16, stiffness: 150 } });
  const cols = items.length <= 2 ? 2 : items.length === 3 ? 3 : 2;

  return (
    <AbsoluteFill
      style={{
        justifyContent: "center",
        alignItems: "center",
        padding: "80px 130px 110px",
        gap: 42,
      }}
    >
      <div
        style={{
          color: theme.textColor,
          fontFamily: theme.fontHeading,
          fontSize: 64,
          fontWeight: 800,
          letterSpacing: "-0.03em",
          opacity: titleP,
          transform: `translateY(${(1 - titleP) * 24}px)`,
        }}
      >
        {heading}
      </div>

      <div
        style={{
          width: "100%",
          maxWidth: 1560,
          display: "grid",
          gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`,
          gap: 26,
        }}
      >
        {items.slice(0, 6).map((item, idx) => {
          const p = spring({
            frame: Math.max(0, frame - 8 - idx * 6),
            fps,
            config: { damping: 15, stiffness: 155 },
          });
          return (
            <div
              key={`${item.title}-${idx}`}
              style={{
                padding: "36px 40px",
                borderRadius: theme.borderRadius + 4,
                backgroundColor: "rgba(15, 20, 32, 0.82)",
                border: `1px solid ${idx === 0 ? `${accentColor}66` : "rgba(255,255,255,0.1)"}`,
                boxShadow: "0 20px 50px rgba(0,0,0,0.4)",
                display: "flex",
                flexDirection: "column",
                gap: 14,
                opacity: p,
                transform: `translateY(${(1 - p) * 34}px) scale(${0.95 + 0.05 * p})`,
              }}
            >
              <span
                style={{
                  alignSelf: "flex-start",
                  padding: "6px 14px",
                  borderRadius: 8,
                  backgroundColor: `${accentColor}24`,
                  color: accentColor,
                  fontFamily: theme.fontMono,
                  fontSize: 17,
                  fontWeight: 700,
                  letterSpacing: "0.12em",
                }}
              >
                {item.tag}
              </span>
              <div
                style={{
                  color: theme.textColor,
                  fontFamily: theme.fontHeading,
                  fontSize: 34,
                  fontWeight: 700,
                  letterSpacing: "-0.02em",
                }}
              >
                {item.title}
              </div>
              <div
                style={{
                  color: theme.mutedTextColor,
                  fontFamily: theme.fontBody,
                  fontSize: 24,
                  lineHeight: 1.45,
                }}
              >
                {item.body}
              </div>
            </div>
          );
        })}
      </div>
    </AbsoluteFill>
  );
};
