import React, { useMemo } from "react";
import { AbsoluteFill, useCurrentFrame, useVideoConfig } from "remotion";
import { asString, CardRenderContext } from "../utils.js";

function interpolateTemplate(
  tpl: string,
  vars: Record<string, string | number>,
): string {
  return tpl.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_, key: string) =>
    key in vars ? String(vars[key]) : "",
  );
}

/**
 * Zero-compile deterministic HTML/SVG sandbox card ("Escape Hatch").
 * Agents can pass pure HTML/CSS/SVG with {{frame}}/{{progress}}/{{progressPct}}
 * variables or a pure deterministic renderScript function body without rebuilding React.
 */
export const CustomHtmlCard: React.FC<CardRenderContext> = ({ clip, theme }) => {
  const frame = useCurrentFrame();
  const { fps, width, height } = useVideoConfig();
  const duration = Math.max(1, clip.durationInFrames);
  const progress = Math.min(1, Math.max(0, frame / duration));
  const sec = Number((frame / fps).toFixed(3));

  const htmlTpl = asString(clip.props.html, "");
  const css = asString(clip.props.css, "");
  const renderScript = asString(clip.props.renderScript, "").trim();
  const customData =
    clip.props.customData && typeof clip.props.customData === "object"
      ? clip.props.customData
      : {};

  const scopeClass = useMemo(
    () => `avs-custom-${clip.id.replace(/[^a-zA-Z0-9_-]/g, "")}`,
    [clip.id],
  );

  let renderedHtml = "";
  let scriptError: string | null = null;

  if (renderScript) {
    try {
      const fn = new Function(
        "frame",
        "fps",
        "durationInFrames",
        "progress",
        "width",
        "height",
        "data",
        renderScript,
      );
      const out = fn(frame, fps, duration, progress, width, height, customData);
      renderedHtml = typeof out === "string" ? out : String(out ?? "");
    } catch (err) {
      scriptError = err instanceof Error ? err.message : String(err);
    }
  } else {
    renderedHtml = interpolateTemplate(htmlTpl, {
      frame,
      fps,
      sec,
      durationInFrames: duration,
      progress: progress.toFixed(4),
      progressPct: Math.round(progress * 100),
      width,
      height,
      accentColor: theme.accentColor,
      secondaryAccent: theme.secondaryAccent,
    });
  }

  return (
    <AbsoluteFill
      className={scopeClass}
      style={{
        justifyContent: "center",
        alignItems: "center",
      }}
    >
      {css && <style>{`.${scopeClass} { display:flex; align-items:center; justify-content:center; } ${css}`}</style>}
      {scriptError ? (
        <div
          style={{
            padding: "28px 36px",
            borderRadius: 18,
            backgroundColor: "rgba(127, 29, 29, 0.9)",
            border: "1px solid #f87171",
            color: "#fecaca",
            fontFamily: "monospace",
            fontSize: 22,
            maxWidth: 1200,
          }}
        >
          自定义沙箱渲染脚本错误：{scriptError}
        </div>
      ) : (
        <div dangerouslySetInnerHTML={{ __html: renderedHtml }} />
      )}
    </AbsoluteFill>
  );
};
