import React from "react";
import { Composition } from "remotion";
import { createShowcaseDemoProject } from "@studio/schema";
import { MainComposition, MainCompositionProps } from "./MainComposition.js";

const fallbackProject = createShowcaseDemoProject("demo-launch");

export const StudioRemotionRoot: React.FC = () => {
  return (
    <Composition
      id="AgentVideoMain"
      component={MainComposition as unknown as React.FC<Record<string, unknown>>}
      durationInFrames={fallbackProject.meta.durationInFrames}
      fps={fallbackProject.meta.fps}
      width={fallbackProject.meta.width}
      height={fallbackProject.meta.height}
      defaultProps={{
        project: fallbackProject,
        assetBaseUrl: "",
      }}
      calculateMetadata={({ props }) => {
        const typed = props as unknown as MainCompositionProps;
        const meta = typed?.project?.meta ?? fallbackProject.meta;
        return {
          durationInFrames: Math.max(1, meta.durationInFrames),
          fps: meta.fps,
          width: meta.width,
          height: meta.height,
        };
      }}
    />
  );
};
