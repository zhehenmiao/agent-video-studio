import React from "react";
import { Easing, interpolate, useCurrentFrame } from "remotion";
import type {
  Clip,
  MediaAsset,
  ThemeTokens,
  TimelineProject,
  TransitionSpec,
} from "@studio/schema";

export const EASE_OUT = Easing.bezier(0.16, 1, 0.3, 1);
export const EASE_IN = Easing.bezier(0.6, 0, 0.9, 0.35);
export const EASE_IN_OUT = Easing.bezier(0.65, 0, 0.35, 1);

export interface CardRenderContext {
  clip: Clip;
  project: TimelineProject;
  theme: ThemeTokens;
  assetBaseUrl: string;
}

export function resolveAssetUrl(
  project: TimelineProject,
  assetId: unknown,
  assetBaseUrl: string,
): { url: string; asset: MediaAsset } | null {
  if (typeof assetId !== "string" || !assetId) return null;
  const asset = project.assets[assetId];
  if (!asset) return null;
  if (/^https?:\/\//i.test(asset.url) || asset.url.startsWith("data:")) {
    return { url: asset.url, asset };
  }
  const base = assetBaseUrl.replace(/\/$/, "");
  const rel = asset.url.startsWith("/") ? asset.url : `/${asset.url}`;
  return { url: `${base}${rel}`, asset };
}

export function asString(val: unknown, fallback: string): string {
  return typeof val === "string" ? val : fallback;
}

export function asNumber(val: unknown, fallback: number): number {
  return typeof val === "number" && Number.isFinite(val) ? val : fallback;
}

export function asBoolean(val: unknown, fallback: boolean): boolean {
  return typeof val === "boolean" ? val : fallback;
}

function computeTransitionStyle(
  frame: number,
  durationInFrames: number,
  transitionIn?: TransitionSpec,
  transitionOut?: TransitionSpec,
): React.CSSProperties {
  let opacity = 1;
  let tx = 0;
  let ty = 0;
  let scale = 1;
  let clipPath: string | undefined;

  if (transitionIn && transitionIn.type !== "none" && transitionIn.durationInFrames > 0) {
    const d = Math.min(transitionIn.durationInFrames, Math.floor(durationInFrames / 2));
    const p = interpolate(frame, [0, Math.max(1, d)], [0, 1], {
      extrapolateLeft: "clamp",
      extrapolateRight: "clamp",
      easing: EASE_OUT,
    });
    if (transitionIn.type === "fade") opacity *= p;
    if (transitionIn.type === "slide-up") {
      opacity *= p;
      ty += (1 - p) * 48;
    }
    if (transitionIn.type === "slide-left") {
      opacity *= p;
      tx += (1 - p) * 64;
    }
    if (transitionIn.type === "zoom") {
      opacity *= p;
      scale *= 0.92 + 0.08 * p;
    }
    if (transitionIn.type === "wipe") {
      const rightPct = (1 - p) * 100;
      clipPath = `inset(0 ${rightPct.toFixed(2)}% 0 0)`;
    }
  }

  if (transitionOut && transitionOut.type !== "none" && transitionOut.durationInFrames > 0) {
    const d = Math.min(transitionOut.durationInFrames, Math.floor(durationInFrames / 2));
    const start = Math.max(0, durationInFrames - d);
    const p = interpolate(frame, [start, durationInFrames], [1, 0], {
      extrapolateLeft: "clamp",
      extrapolateRight: "clamp",
      easing: EASE_IN,
    });
    if (transitionOut.type === "fade") opacity *= p;
    if (transitionOut.type === "slide-up") {
      opacity *= p;
      ty -= (1 - p) * 36;
    }
    if (transitionOut.type === "slide-left") {
      opacity *= p;
      tx -= (1 - p) * 48;
    }
    if (transitionOut.type === "zoom") {
      opacity *= p;
      scale *= 1 + (1 - p) * 0.06;
    }
    if (transitionOut.type === "wipe") {
      const leftPct = (1 - p) * 100;
      clipPath = `inset(0 0 0 ${leftPct.toFixed(2)}%)`;
    }
  }

  return {
    opacity,
    transform: `translate3d(${tx}px, ${ty}px, 0) scale(${scale})`,
    clipPath,
  };
}

export const ClipTransitionWrapper: React.FC<{
  clip: Clip;
  children: React.ReactNode;
}> = ({ clip, children }) => {
  const frame = useCurrentFrame();
  const style = computeTransitionStyle(
    frame,
    clip.durationInFrames,
    clip.transitionIn,
    clip.transitionOut,
  );
  return (
    <div
      style={{
        position: "absolute",
        inset: 0,
        opacity: (style.opacity as number) * (clip.opacity ?? 1),
        transform: style.transform,
        clipPath: style.clipPath,
      }}
    >
      {children}
    </div>
  );
};
