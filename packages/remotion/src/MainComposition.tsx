import React from "react";
import { AbsoluteFill, Audio, Img, OffthreadVideo, Sequence, interpolate } from "remotion";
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
import {
  AudioSpectrumBarsCard,
  CardWall3dCard,
  ChatBubbleDialogCard,
  CodeTerminalTyperCard,
  DonutMetricRingCard,
  HighlighterAnnotationCard,
  OutroCtaCard,
  SplitScreenDualCard,
  TimelineMilestoneCard,
  WebpageScrollTourCard,
} from "./cards/AdvancedCards.js";
import { CustomHtmlCard, CustomTsxCard } from "./cards/CustomSandboxCard.js";
import {
  CinematicLetterboxSceneCard,
  FormulaStepBoardCard,
  LineTrendChartCard,
  StoryboardShotFrameCard,
} from "./cards/VerticalWorkflowCards.js";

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
  "webpage-scroll-tour": WebpageScrollTourCard,
  "highlighter-annotation": HighlighterAnnotationCard,
  "card-wall-3d": CardWall3dCard,
  "code-terminal-typer": CodeTerminalTyperCard,
  "timeline-milestone": TimelineMilestoneCard,
  "donut-metric-ring": DonutMetricRingCard,
  "split-screen-dual": SplitScreenDualCard,
  "chat-bubble-dialog": ChatBubbleDialogCard,
  "audio-spectrum-bars": AudioSpectrumBarsCard,
  "outro-cta-card": OutroCtaCard,
  "custom-html-card": CustomHtmlCard,
  "custom-tsx-card": CustomTsxCard,
  "line-trend-chart": LineTrendChartCard,
  "formula-step-board": FormulaStepBoardCard,
  "cinematic-letterbox-scene": CinematicLetterboxSceneCard,
  "storyboard-shot-frame": StoryboardShotFrameCard,
};

function computeVolumeAtFrame(clip: Clip, f: number, trackMuted: boolean): number {
  if (trackMuted) return 0;
  const base = clip.volume ?? 1;
  let env = 1;
  const fadeIn = clip.fadeInFrames ?? 0;
  const fadeOut = clip.fadeOutFrames ?? 0;
  if (fadeIn > 0 && f < fadeIn) {
    env *= interpolate(f, [0, fadeIn], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  }
  if (fadeOut > 0 && f > clip.durationInFrames - fadeOut) {
    env *= interpolate(f, [clip.durationInFrames - fadeOut, clip.durationInFrames], [1, 0], {
      extrapolateLeft: "clamp",
      extrapolateRight: "clamp",
    });
  }
  return Math.max(0, base * env);
}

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
          volume={(f) => computeVolumeAtFrame(clip, f, trackMuted)}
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
        volume={(f) => computeVolumeAtFrame(clip, f, trackMuted)}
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
  const { fps, width, height } = project.meta;
  // Auto-scale logical 1080p layout onto 4K (3840x2160 / 2160x3840) at native 4K vector crispness
  const baseW = width >= height ? 1920 : 1080;
  const baseH = width >= height ? 1080 : 1920;
  const scaleFactor =
    width > baseW || height > baseH ? Math.min(width / baseW, height / baseH) : 1;

  return (
    <AbsoluteFill
      style={{
        backgroundColor: project.meta.theme.bgColor,
        overflow: "hidden",
      }}
    >
      <div
        style={{
          position: "absolute",
          top: 0,
          left: 0,
          width: scaleFactor > 1 ? width / scaleFactor : "100%",
          height: scaleFactor > 1 ? height / scaleFactor : "100%",
          transform: scaleFactor > 1 ? `scale(${scaleFactor})` : undefined,
          transformOrigin: "top left",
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
      </div>
    </AbsoluteFill>
  );
};
