export type CardCategory = "general" | "talking-head" | "product" | "data";

export type CardFieldType =
  | "text"
  | "textarea"
  | "number"
  | "color"
  | "boolean"
  | "select"
  | "asset"
  | "json";

export interface CardFieldSpec {
  key: string;
  label: string;
  type: CardFieldType;
  description: string;
  min?: number;
  max?: number;
  step?: number;
  options?: Array<{ label: string; value: string }>;
  assetKind?: "video" | "image" | "audio";
}

export interface MotionCardDefinition {
  id: string;
  name: string;
  category: CardCategory;
  description: string;
  recommendedDurationSec: number;
  tags: string[];
  defaultProps: Record<string, unknown>;
  fields: CardFieldSpec[];
}

export const CARD_CATALOG: MotionCardDefinition[] = [
  // ── 1. General & Backdrop (3) ───────────────────────────────────────────
  {
    id: "ambient-backdrop",
    name: "Ambient Backdrop",
    category: "general",
    description:
      "Slow-breathing cinematic mesh gradient, subtle dot grid, and vignette layer that keeps every frame alive.",
    recommendedDurationSec: 15,
    tags: ["backdrop", "mesh", "grid", "ambient"],
    defaultProps: {
      variant: "mesh-dark",
      primaryColor: "#4f46e5",
      secondaryColor: "#06b6d4",
      baseColor: "#07090f",
      showGrid: true,
      gridOpacity: 0.14,
      motionSpeed: 1,
    },
    fields: [
      {
        key: "variant",
        label: "Style Variant",
        type: "select",
        description: "Visual backdrop preset",
        options: [
          { label: "Dark Mesh Flow", value: "mesh-dark" },
          { label: "Light Editorial Mesh", value: "mesh-light" },
          { label: "Radial Spotlight", value: "spotlight" },
          { label: "Minimal Grid", value: "grid-clean" },
        ],
      },
      { key: "baseColor", label: "Base Color", type: "color", description: "Canvas background color" },
      { key: "primaryColor", label: "Primary Glow", type: "color", description: "First ambient orb color" },
      { key: "secondaryColor", label: "Secondary Glow", type: "color", description: "Second ambient orb color" },
      { key: "showGrid", label: "Show Dot Grid", type: "boolean", description: "Overlay subtle drifting dot grid" },
      { key: "gridOpacity", label: "Grid Opacity", type: "number", description: "0 to 0.5", min: 0, max: 0.5, step: 0.02 },
      { key: "motionSpeed", label: "Drift Speed", type: "number", description: "Ambient motion multiplier", min: 0, max: 3, step: 0.1 },
    ],
  },
  {
    id: "chapter-title-card",
    name: "Chapter Title Card",
    category: "general",
    description:
      "Editorial opening or chapter divider with eyebrow tag, crisp spring title, subtitle, and animated accent bar.",
    recommendedDurationSec: 3.5,
    tags: ["intro", "chapter", "title", "opening"],
    defaultProps: {
      eyebrow: "CHAPTER 01",
      title: "Agent-Driven Video Studio",
      subtitle: "Programmatic precision meets real-time visual direction",
      align: "center",
      accentColor: "#6366f1",
      showRule: true,
    },
    fields: [
      { key: "eyebrow", label: "Eyebrow Tag", type: "text", description: "Small uppercase badge above title" },
      { key: "title", label: "Main Title", type: "text", description: "Hero headline text" },
      { key: "subtitle", label: "Subtitle", type: "textarea", description: "Supporting one-liner below title" },
      {
        key: "align",
        label: "Alignment",
        type: "select",
        description: "Text layout alignment",
        options: [
          { label: "Center", value: "center" },
          { label: "Left Editorial", value: "left" },
        ],
      },
      { key: "accentColor", label: "Accent Color", type: "color", description: "Badge & divider accent color" },
      { key: "showRule", label: "Show Accent Rule", type: "boolean", description: "Animated accent bar" },
    ],
  },
  {
    id: "kinetic-headline",
    name: "Kinetic Headline",
    category: "general",
    description:
      "High-impact word-by-word masked kinetic typography with a highlighted accent phrase.",
    recommendedDurationSec: 3,
    tags: ["typography", "hook", "kinetic", "punchline"],
    defaultProps: {
      words: "Write once. Direct with agents. Ship cinema.",
      highlightWord: "cinema.",
      fontSize: 96,
      accentColor: "#22d3ee",
      staggerFrames: 4,
    },
    fields: [
      { key: "words", label: "Headline Text", type: "textarea", description: "Sentence split into animated words" },
      { key: "highlightWord", label: "Accent Word", type: "text", description: "Exact word highlighted in accent color" },
      { key: "fontSize", label: "Font Size (px)", type: "number", description: "Base headline size", min: 40, max: 160, step: 4 },
      { key: "accentColor", label: "Accent Color", type: "color", description: "Highlight color" },
      { key: "staggerFrames", label: "Word Stagger (frames)", type: "number", description: "Frames between words", min: 1, max: 15, step: 1 },
    ],
  },

  // ── 2. Talking-Head / Explainer (4) ─────────────────────────────────────
  {
    id: "host-pip-overlay",
    name: "Host PiP Corner Badge",
    category: "talking-head",
    description:
      "Corner picture-in-picture talking-head avatar or host video with polished ring border and gentle entrance.",
    recommendedDurationSec: 8,
    tags: ["host", "avatar", "pip", "talking-head"],
    defaultProps: {
      assetId: "",
      label: "HOST",
      position: "bottom-left",
      shape: "circle",
      size: 230,
      ringColor: "#6366f1",
    },
    fields: [
      { key: "assetId", label: "Host Video/Image", type: "asset", assetKind: "video", description: "Video or portrait asset" },
      { key: "label", label: "Name Pill", type: "text", description: "Optional badge text under avatar" },
      {
        key: "position",
        label: "Corner Position",
        type: "select",
        description: "Screen corner anchor",
        options: [
          { label: "Bottom Left", value: "bottom-left" },
          { label: "Bottom Right", value: "bottom-right" },
          { label: "Top Right", value: "top-right" },
        ],
      },
      {
        key: "shape",
        label: "Frame Shape",
        type: "select",
        description: "Mask geometry",
        options: [
          { label: "Circle", value: "circle" },
          { label: "Rounded Card", value: "rounded" },
        ],
      },
      { key: "size", label: "Size (px)", type: "number", description: "Avatar frame diameter", min: 140, max: 420, step: 10 },
      { key: "ringColor", label: "Ring Color", type: "color", description: "Border accent color" },
    ],
  },
  {
    id: "lower-third-badge",
    name: "Lower Third Nameplate",
    category: "talking-head",
    description:
      "Broadcast-grade lower-third speaker introduction card with crisp accent strip and slide-in reveal.",
    recommendedDurationSec: 4,
    tags: ["lower-third", "speaker", "identity", "intro"],
    defaultProps: {
      name: "Alex Chen",
      role: "Staff Motion Engineer · Agent Studio",
      position: "bottom-left",
      accentColor: "#6366f1",
    },
    fields: [
      { key: "name", label: "Speaker Name", type: "text", description: "Primary name" },
      { key: "role", label: "Role / Subtitle", type: "text", description: "Title or company" },
      {
        key: "position",
        label: "Position",
        type: "select",
        description: "Anchor position",
        options: [
          { label: "Bottom Left", value: "bottom-left" },
          { label: "Bottom Right", value: "bottom-right" },
        ],
      },
      { key: "accentColor", label: "Accent Strip", type: "color", description: "Vertical accent color" },
    ],
  },
  {
    id: "callout-quote-card",
    name: "Callout Quote / Key Takeaway",
    category: "talking-head",
    description:
      "Frosted editorial callout card for key arguments, citations, or highlighted definitions during narration.",
    recommendedDurationSec: 4.5,
    tags: ["quote", "callout", "explainer", "card"],
    defaultProps: {
      tag: "KEY INSIGHT",
      quote: "Deterministic JSON timelines let AI agents direct videos without breaking syntax.",
      source: "Agent Video Studio · Architecture",
      accentColor: "#22d3ee",
      layout: "center",
    },
    fields: [
      { key: "tag", label: "Label Tag", type: "text", description: "Top category chip" },
      { key: "quote", label: "Quote / Takeaway", type: "textarea", description: "Main body copy" },
      { key: "source", label: "Attribution / Source", type: "text", description: "Small citation line" },
      { key: "accentColor", label: "Accent Color", type: "color", description: "Highlight & border tint" },
      {
        key: "layout",
        label: "Placement",
        type: "select",
        description: "Screen placement",
        options: [
          { label: "Center Focus", value: "center" },
          { label: "Right Column (with Host)", value: "right" },
        ],
      },
    ],
  },
  {
    id: "word-sync-subtitles",
    name: "Word-Sync Subtitles",
    category: "talking-head",
    description:
      "Clean bottom captions driven by project.captions or inline phrases, with optional active-word highlight.",
    recommendedDurationSec: 15,
    tags: ["subtitles", "captions", "karaoke", "narration"],
    defaultProps: {
      useProjectCaptions: true,
      lines: [
        { text: "AI agents build structured timelines in real time", startSec: 0, endSec: 4 },
        { text: "while you fine-tune every layer right in the browser.", startSec: 4, endSec: 8 },
      ],
      fontSize: 44,
      bottomOffset: 68,
      accentColor: "#22d3ee",
      showPillBackdrop: true,
    },
    fields: [
      { key: "useProjectCaptions", label: "Use Project Word Captions", type: "boolean", description: "Read from project.captions when non-empty" },
      { key: "lines", label: "Fallback Lines (JSON)", type: "json", description: "Array of { text, startSec, endSec }" },
      { key: "fontSize", label: "Font Size (px)", type: "number", description: "Caption text size", min: 24, max: 76, step: 2 },
      { key: "bottomOffset", label: "Bottom Margin (px)", type: "number", description: "Distance from bottom edge", min: 24, max: 240, step: 4 },
      { key: "accentColor", label: "Active Word Color", type: "color", description: "Highlight color for active word" },
      { key: "showPillBackdrop", label: "Dark Pill Backdrop", type: "boolean", description: "Add translucent dark backing for legibility" },
    ],
  },

  // ── 3. Product Promo / UI Demo (4) ──────────────────────────────────────
  {
    id: "page-cam-25d",
    name: "2.5D Page Camera",
    category: "product",
    description:
      "Perspective 2.5D camera push-in and pan across a webpage screenshot or product UI mockup with specular tilt.",
    recommendedDurationSec: 5,
    tags: ["product", "2.5d", "camera", "webpage", "promo"],
    defaultProps: {
      assetId: "",
      title: "Live Multi-Track Timeline",
      caption: "Real-time WebSocket sync from any MCP agent",
      startScale: 1.05,
      endScale: 1.24,
      tiltX: 10,
      tiltY: -12,
      panY: -80,
      accentColor: "#6366f1",
    },
    fields: [
      { key: "assetId", label: "Webpage Screenshot", type: "asset", assetKind: "image", description: "High-res webpage capture (optional built-in UI preview if empty)" },
      { key: "title", label: "Overlay Headline", type: "text", description: "Short feature headline" },
      { key: "caption", label: "Overlay Caption", type: "text", description: "Supporting caption" },
      { key: "startScale", label: "Start Zoom", type: "number", description: "Initial scale", min: 0.7, max: 2, step: 0.05 },
      { key: "endScale", label: "End Zoom", type: "number", description: "Final scale", min: 0.7, max: 2.5, step: 0.05 },
      { key: "tiltX", label: "Tilt X (deg)", type: "number", description: "3D pitch angle", min: -25, max: 25, step: 1 },
      { key: "tiltY", label: "Tilt Y (deg)", type: "number", description: "3D yaw angle", min: -25, max: 25, step: 1 },
      { key: "panY", label: "Vertical Pan (px)", type: "number", description: "Vertical scroll offset over clip", min: -800, max: 800, step: 20 },
      { key: "accentColor", label: "Accent Color", type: "color", description: "Glow and tag accent" },
    ],
  },
  {
    id: "browser-frame-showcase",
    name: "Browser Frame Showcase",
    category: "product",
    description:
      "macOS-style sleek browser window framing a live video recording, product screenshot, or built-in app preview.",
    recommendedDurationSec: 5,
    tags: ["browser", "mockup", "demo", "window", "product"],
    defaultProps: {
      url: "https://studio.example.com/projects/launch-demo",
      assetId: "",
      headline: "One MCP Call. Instant Timeline.",
      badge: "MCP + REST API",
      frameStyle: "glass-dark",
      accentColor: "#6366f1",
    },
    fields: [
      { key: "url", label: "Address Bar URL", type: "text", description: "Displayed browser URL" },
      { key: "assetId", label: "Screen Asset (Image/Video)", type: "asset", assetKind: "image", description: "Optional screenshot or video asset" },
      { key: "headline", label: "Top Headline", type: "text", description: "Title above window" },
      { key: "badge", label: "Feature Badge", type: "text", description: "Small badge next to title" },
      {
        key: "frameStyle",
        label: "Window Chrome",
        type: "select",
        description: "Frame appearance",
        options: [
          { label: "Dark Glass", value: "glass-dark" },
          { label: "Light Minimal", value: "clean-light" },
        ],
      },
      { key: "accentColor", label: "Accent Glow", type: "color", description: "Window halo color" },
    ],
  },
  {
    id: "spotlight-focus-callout",
    name: "Spotlight Focus Callout",
    category: "product",
    description:
      "Dims surrounding UI and draws a crisp glowing target bracket + floating annotation pill over exact coordinates.",
    recommendedDurationSec: 4,
    tags: ["spotlight", "zoom", "annotation", "evidence", "product"],
    defaultProps: {
      assetId: "",
      targetXPercent: 52,
      targetYPercent: 46,
      boxWidthPercent: 34,
      boxHeightPercent: 22,
      label: "Human Lock Protects Manual Edits",
      detail: "Locked tracks reject agent overwrites with explicit error codes",
      accentColor: "#22d3ee",
    },
    fields: [
      { key: "assetId", label: "Background Screenshot", type: "asset", assetKind: "image", description: "Image to highlight" },
      { key: "targetXPercent", label: "Target X (%)", type: "number", description: "Horizontal center 0-100", min: 5, max: 95, step: 1 },
      { key: "targetYPercent", label: "Target Y (%)", type: "number", description: "Vertical center 0-100", min: 5, max: 95, step: 1 },
      { key: "boxWidthPercent", label: "Highlight Width (%)", type: "number", description: "Spotlight box width %", min: 10, max: 85, step: 1 },
      { key: "boxHeightPercent", label: "Highlight Height (%)", type: "number", description: "Spotlight box height %", min: 8, max: 80, step: 1 },
      { key: "label", label: "Callout Title", type: "text", description: "Floating callout headline" },
      { key: "detail", label: "Callout Detail", type: "text", description: "Supporting explanation" },
      { key: "accentColor", label: "Bracket Color", type: "color", description: "Spotlight highlight color" },
    ],
  },
  {
    id: "feature-bento-grid",
    name: "Feature Bento Grid",
    category: "product",
    description:
      "Staggered 4-card architectural bento grid showcasing product capabilities with spring entrances.",
    recommendedDurationSec: 4.5,
    tags: ["bento", "features", "grid", "saas", "promo"],
    defaultProps: {
      heading: "Built for Agentic Workflows",
      accentColor: "#6366f1",
      items: [
        { tag: "MCP", title: "Native Tooling", body: "Streamable HTTP & stdio MCP endpoints out of the box" },
        { tag: "SYNC", title: "Live Workbench", body: "Watch every timeline edit land in real time via WebSocket" },
        { tag: "QA", title: "Visual Self-Check", body: "4x2 contact sheets & loudness gates before final export" },
        { tag: "EXPORT", title: "MP4 & Drafts", body: "Queued Remotion rendering tuned for 2C16G servers" },
      ],
    },
    fields: [
      { key: "heading", label: "Section Heading", type: "text", description: "Grid title" },
      { key: "accentColor", label: "Accent Color", type: "color", description: "Tag and highlight accent" },
      { key: "items", label: "Bento Cards (JSON)", type: "json", description: "Array of 2-6 { tag, title, body } items" },
    ],
  },

  // ── 4. Infographic / Data Motion (3) ────────────────────────────────────
  {
    id: "kpi-counter-card",
    name: "KPI Metric Counter",
    category: "data",
    description:
      "Animated rolling number hero stat card with delta badge and supporting context line.",
    recommendedDurationSec: 3.5,
    tags: ["kpi", "number", "metric", "counter", "data"],
    defaultProps: {
      label: "PRODUCTION SPEEDUP",
      prefix: "",
      value: 14.8,
      decimals: 1,
      suffix: "x",
      delta: "+340% faster iteration",
      footnote: "Measured from brief to verified 1080p MP4 export",
      accentColor: "#22d3ee",
    },
    fields: [
      { key: "label", label: "Metric Label", type: "text", description: "Uppercase metric name" },
      { key: "prefix", label: "Prefix", type: "text", description: "e.g. $ or +" },
      { key: "value", label: "Target Number", type: "number", description: "Final numeric value", step: 0.1 },
      { key: "decimals", label: "Decimals", type: "number", description: "Decimal precision", min: 0, max: 3, step: 1 },
      { key: "suffix", label: "Suffix", type: "text", description: "e.g. %, x, K, M" },
      { key: "delta", label: "Delta Badge", type: "text", description: "Growth pill text" },
      { key: "footnote", label: "Footnote", type: "text", description: "Context line below number" },
      { key: "accentColor", label: "Accent Color", type: "color", description: "Metric accent color" },
    ],
  },
  {
    id: "bar-chart-animated",
    name: "Animated Bar Chart",
    category: "data",
    description:
      "Horizontal ranking bar chart with smooth spring growth, tabular numeric labels, and top-item highlight.",
    recommendedDurationSec: 4.5,
    tags: ["chart", "ranking", "data", "bars", "infographic"],
    defaultProps: {
      title: "AI Video Pipeline Reliability",
      subtitle: "First-pass visual & timing accuracy (%)",
      unit: "%",
      accentColor: "#6366f1",
      highlightIndex: 0,
      bars: [
        { label: "Declarative JSON + Remotion", value: 96 },
        { label: "Code-Only Generation", value: 74 },
        { label: "Raw FFmpeg Filtergraph", value: 58 },
        { label: "Pure Generative T2V (Text UI)", value: 31 },
      ],
    },
    fields: [
      { key: "title", label: "Chart Title", type: "text", description: "Main chart heading" },
      { key: "subtitle", label: "Subtitle", type: "text", description: "Axis or methodology caption" },
      { key: "unit", label: "Value Unit", type: "text", description: "Unit suffix (e.g. %, ms, $)" },
      { key: "accentColor", label: "Highlight Color", type: "color", description: "Winner bar color" },
      { key: "highlightIndex", label: "Highlighted Bar Index", type: "number", description: "0-based index to emphasize", min: 0, max: 10, step: 1 },
      { key: "bars", label: "Bar Data (JSON)", type: "json", description: "Array of { label, value }" },
    ],
  },
  {
    id: "comparison-split-card",
    name: "Before / After Comparison Split",
    category: "data",
    description:
      "Two-column side-by-side comparison card contrasting old vs. new approach or two options.",
    recommendedDurationSec: 4.5,
    tags: ["comparison", "versus", "split", "pros-cons", "data"],
    defaultProps: {
      heading: "Traditional NLE vs. Agent Studio",
      leftTitle: "Manual Timeline",
      leftBadge: "BEFORE",
      leftPoints: [
        "Hours of repetitive keyframing",
        "Zero programmatic API access",
        "Hard to reproduce style across videos",
      ],
      rightTitle: "Agent Video Studio",
      rightBadge: "AFTER",
      rightPoints: [
        "Agents assemble full rough cut via MCP",
        "Human locks & polishes in live browser UI",
        "Deterministic 1080p MP4 + QA contact sheets",
      ],
      accentColor: "#22d3ee",
    },
    fields: [
      { key: "heading", label: "Top Heading", type: "text", description: "Comparison title" },
      { key: "leftTitle", label: "Left Column Title", type: "text", description: "Before / Option A title" },
      { key: "leftBadge", label: "Left Badge", type: "text", description: "Short badge" },
      { key: "leftPoints", label: "Left Bullet Points (JSON)", type: "json", description: "Array of strings" },
      { key: "rightTitle", label: "Right Column Title", type: "text", description: "After / Option B title" },
      { key: "rightBadge", label: "Right Badge", type: "text", description: "Short badge" },
      { key: "rightPoints", label: "Right Bullet Points (JSON)", type: "json", description: "Array of strings" },
      { key: "accentColor", label: "Right Accent Color", type: "color", description: "Highlight color for recommended side" },
    ],
  },
];

export const CARD_MAP: Record<string, MotionCardDefinition> = Object.fromEntries(
  CARD_CATALOG.map((card) => [card.id, card]),
);

export function getCardDefinition(cardId: string): MotionCardDefinition | undefined {
  return CARD_MAP[cardId];
}
