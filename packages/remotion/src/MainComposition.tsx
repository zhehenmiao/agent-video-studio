import React from "react";
import { AbsoluteFill, Audio, Img, OffthreadVideo, Sequence } from "remotion";
import type { Clip, TimelineProject } from "@studio/schema";
import { CardRenderContext, ClipTransitionWrapper, resolveAssetUrl } from "./utils.js";
import {
  AmbientBackdropCard,
  ChapterTitleCard,
  KineticHeadlineCard,
} from "./cards/GeneralCards.js";
import {
  CalloutQuoteCard,
  HostPipOverlayCard,
  LowerThirdBadgeCard,
  WordSyncSubtitlesCard,
} from "./cards/TalkingHeadCards.js";
import {
  BrowserFrameShowcaseCard,
  FeatureBentoGridCard,
  PageCam25dCard,
  SpotlightFocusCalloutCard,
} from "./cards/ProductCards.js";
import {
  BarChartAnimatedCard,
  ComparisonSplitCard,
  KpiCounterCard,
} from "./cards/DataCards.js";

const CARD_RENDERERS: Record<string, React.FC<CardRenderContext>> = {
  "ambient-backdrop": AmbientBackdropCard,
  "chapter-title-card": ChapterTitleCard,
  "kinetic-headline": KineticHeadlineCard,
  "host-pip-overlay": HostPipOverlayCard,
  "lower-third-badge": LowerThirdBadgeCard,
  "callout-quote-card": CalloutQuoteCard,
  "word-sync-subtitles": WordSyncSubtitlesCard,
  "page-cam-25d": PageCam25dCard,
  "browser-frame-showcase": BrowserFrameShowcaseCard,
  "spotlight-focus-callout": SpotlightFocusCalloutCard,
  "feature-bento-grid": FeatureBentoGridCard,
  "kpi-counter-card": KpiCounterCard,
  "bar-chart-animated": BarChartAnimatedCard,
  "comparison-split-card": ComparisonSplitCard,
};

export interface MainCompositionProps {
  project: TimelineProject;
  assetBaseUrl?: string;
}

const ClipContent: React.FC<{
  clip: Clip;
  project: TimelineProject;
  assetBaseUrl: string;
  trackMuted: boolean;
}> = ({ clip, project, assetBaseUrl, trackMuted }) => {
  const theme = project.meta.theme;

  if (clip.kind === "motion-card" && clip.cardId) {
    const CardComponent = CARD_RENDERERS[clip.cardId];
    if (!CardComponent) {
      return (
        <AbsoluteFill
          style={{
            justifyContent: "center",
            alignItems: "center",
            color: "#f87171",
            fontFamily: "monospace",
            fontSize: 28,
          }}
        >
          Unknown motion card: {clip.cardId}
        </AbsoluteFill>
      );
    }
    return (
      <ClipTransitionWrapper clip={clip}>
        <CardComponent
          clip={clip}
          project={project}
          theme={theme}
          assetBaseUrl={assetBaseUrl}
        />
      </ClipTransitionWrapper>
    );
  }

  if (clip.kind === "video") {
    const resolved = resolveAssetUrl(project, clip.assetId, assetBaseUrl);
    if (!resolved) return null;
    return (
      <ClipTransitionWrapper clip={clip}>
        <OffthreadVideo
          src={resolved.url}
          startFrom={clip.trimStartFrame ?? 0}
          volume={trackMuted ? 0 : (clip.volume ?? 1)}
          style={{ width: "100%", height: "100%", objectFit: "cover" }}
        />
      </ClipTransitionWrapper>
    );
  }

  if (clip.kind === "image") {
    const resolved = resolveAssetUrl(project, clip.assetId, assetBaseUrl);
    if (!resolved) return null;
    return (
      <ClipTransitionWrapper clip={clip}>
        <Img
          src={resolved.url}
          style={{ width: "100%", height: "100%", objectFit: "cover" }}
        />
      </ClipTransitionWrapper>
    );
  }

  if (clip.kind === "audio") {
    const resolved = resolveAssetUrl(project, clip.assetId, assetBaseUrl);
    if (!resolved || trackMuted) return null;
    return (
      <Audio
        src={resolved.url}
        startFrom={clip.trimStartFrame ?? 0}
        volume={clip.volume ?? 1}
      />
    );
  }

  if (clip.kind === "subtitle-block") {
    const text = typeof clip.props.text === "string" ? clip.props.text : clip.name;
    return (
      <ClipTransitionWrapper clip={clip}>
        <AbsoluteFill
          style={{
            justifyContent: "flex-end",
            alignItems: "center",
            paddingBottom: 64,
            paddingLeft: 120,
            paddingRight: 120,
          }}
        >
          <div
            style={{
              padding: "14px 30px",
              borderRadius: 16,
              backgroundColor: "rgba(7, 9, 15, 0.8)",
              border: "1px solid rgba(255,255,255,0.12)",
              color: theme.textColor,
              fontFamily: theme.fontHeading,
              fontSize: 42,
              fontWeight: 700,
              textAlign: "center",
            }}
          >
            {text}
          </div>
        </AbsoluteFill>
      </ClipTransitionWrapper>
    );
  }

  return null;
};

export const MainComposition: React.FC<MainCompositionProps> = ({
  project,
  assetBaseUrl = "",
}) => {
  const { fps } = project.meta;

  return (
    <AbsoluteFill
      style={{
        backgroundColor: project.meta.theme.bgColor,
        overflow: "hidden",
      }}
    >
      {project.tracks
        .filter((track) => !track.hidden)
        .map((track) => (
          <React.Fragment key={track.id}>
            {track.clips.map((clip) => (
              <Sequence
                key={clip.id}
                name={clip.name}
                from={clip.fromFrame}
                durationInFrames={clip.durationInFrames}
                premountFor={fps}
              >
                <ClipContent
                  clip={clip}
                  project={project}
                  assetBaseUrl={assetBaseUrl}
                  trackMuted={track.muted}
                />
              </Sequence>
            ))}
          </React.Fragment>
        ))}
    </AbsoluteFill>
  );
};
