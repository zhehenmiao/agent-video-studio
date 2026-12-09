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
  // ── 1. 通用与幕底 (3) ───────────────────────────────────────────────────
  {
    id: "ambient-backdrop",
    name: "动态氛围幕底",
    category: "general",
    description: "缓慢流动的渐变光晕、漂移点阵网格与暗角幕底，让每一帧保持电影感呼吸。",
    recommendedDurationSec: 15,
    tags: ["backdrop", "mesh", "grid", "幕底", "背景"],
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
        label: "幕底风格",
        type: "select",
        description: "背景视觉预设",
        options: [
          { label: "深色流动光晕", value: "mesh-dark" },
          { label: "浅色杂志渐变", value: "mesh-light" },
          { label: "中心聚光", value: "spotlight" },
          { label: "极简纯点阵", value: "grid-clean" },
        ],
      },
      { key: "baseColor", label: "画布底色", type: "color", description: "背景基底颜色" },
      { key: "primaryColor", label: "主光晕色", type: "color", description: "第一团氛围光颜色" },
      { key: "secondaryColor", label: "辅光晕色", type: "color", description: "第二团氛围光颜色" },
      { key: "showGrid", label: "显示点阵网格", type: "boolean", description: "叠加缓慢漂移的点阵纹理" },
      { key: "gridOpacity", label: "点阵透明度", type: "number", description: "范围 0 到 0.5", min: 0, max: 0.5, step: 0.02 },
      { key: "motionSpeed", label: "流动速度", type: "number", description: "动态漂移倍率", min: 0, max: 3, step: 0.1 },
    ],
  },
  {
    id: "chapter-title-card",
    name: "电影感章节标题卡",
    category: "general",
    description: "用于开场或章节转场的标题卡，含眉标胶囊、弹簧主标题、副标题和流光分割线。",
    recommendedDurationSec: 3.5,
    tags: ["intro", "chapter", "title", "开场", "标题"],
    defaultProps: {
      eyebrow: "CHAPTER 01 · 开场",
      title: "Agent 驱动的视频制作台",
      subtitle: "结构化时间轴 · 浏览器实时微调 · 本机 4K 极速出片",
      align: "center",
      accentColor: "#6366f1",
      showRule: true,
    },
    fields: [
      { key: "eyebrow", label: "顶部眉标", type: "text", description: "主标题上方的小标签" },
      { key: "title", label: "主标题", type: "text", description: "核心大标题文案" },
      { key: "subtitle", label: "副标题", type: "textarea", description: "标题下方的一句话说明" },
      {
        key: "align",
        label: "对齐方式",
        type: "select",
        description: "整体版式对齐",
        options: [
          { label: "居中对齐", value: "center" },
          { label: "左对齐（杂志风）", value: "left" },
        ],
      },
      { key: "accentColor", label: "强调色", type: "color", description: "标签与分割线颜色" },
      { key: "showRule", label: "显示流光分割线", type: "boolean", description: "标题下方的动态强调条" },
    ],
  },
  {
    id: "kinetic-headline",
    name: "逐词动态金句",
    category: "general",
    description: "遮罩逐词弹出的高冲击力动态排版，支持指定一个核心词高亮强调。",
    recommendedDurationSec: 3,
    tags: ["typography", "hook", "kinetic", "金句", "文字动效"],
    defaultProps: {
      words: "一条指令 AI 导演 4K 成片",
      highlightWord: "4K",
      fontSize: 96,
      accentColor: "#22d3ee",
      staggerFrames: 4,
    },
    fields: [
      { key: "words", label: "金句文案（空格分词）", type: "textarea", description: "按空格拆分为逐词弹出动画" },
      { key: "highlightWord", label: "高亮关键词", type: "text", description: "需要用强调色突出的词" },
      { key: "fontSize", label: "字号（px）", type: "number", description: "基础标题字号", min: 40, max: 160, step: 4 },
      { key: "accentColor", label: "高亮颜色", type: "color", description: "关键词强调色" },
      { key: "staggerFrames", label: "逐词间隔（帧）", type: "number", description: "相邻两词的弹出帧差", min: 1, max: 15, step: 1 },
    ],
  },

  // ── 2. 口播 / 解说 (4) ──────────────────────────────────────────────────
  {
    id: "host-pip-overlay",
    name: "口播人物角标画中画",
    category: "talking-head",
    description: "固定在角落的口播人物圆形/圆角画中画挂件，带渐变描边与姓名标签。",
    recommendedDurationSec: 8,
    tags: ["host", "avatar", "pip", "口播", "人物", "画中画"],
    defaultProps: {
      assetId: "",
      label: "主讲人",
      position: "bottom-left",
      shape: "circle",
      size: 230,
      ringColor: "#6366f1",
    },
    fields: [
      { key: "assetId", label: "人物视频/头像素材", type: "asset", assetKind: "video", description: "从素材库选择口播视频或头像" },
      { key: "label", label: "底部铭牌文字", type: "text", description: "头像下方的小标签" },
      {
        key: "position",
        label: "停靠角落",
        type: "select",
        description: "画中画位置",
        options: [
          { label: "左下角", value: "bottom-left" },
          { label: "右下角", value: "bottom-right" },
          { label: "右上角", value: "top-right" },
        ],
      },
      {
        key: "shape",
        label: "外框形状",
        type: "select",
        description: "裁切造型",
        options: [
          { label: "正圆形", value: "circle" },
          { label: "圆角卡片", value: "rounded" },
        ],
      },
      { key: "size", label: "尺寸（px）", type: "number", description: "画中画直径/边长", min: 140, max: 420, step: 10 },
      { key: "ringColor", label: "描边强调色", type: "color", description: "外圈光环颜色" },
    ],
  },
  {
    id: "lower-third-badge",
    name: "人名条 / 身份铭牌",
    category: "talking-head",
    description: "广电级底部人名条与身份标签，带竖向强调条和丝滑侧滑入场。",
    recommendedDurationSec: 4,
    tags: ["lower-third", "speaker", "人名条", "身份"],
    defaultProps: {
      name: "陈默",
      role: "视频制作台 · 首席动效导演",
      position: "bottom-left",
      accentColor: "#6366f1",
    },
    fields: [
      { key: "name", label: "姓名 / 主标", type: "text", description: "主讲人姓名或模块名称" },
      { key: "role", label: "头衔 / 副标", type: "text", description: "身份说明或来源标注" },
      {
        key: "position",
        label: "停靠位置",
        type: "select",
        description: "画面底部左/右停靠",
        options: [
          { label: "左下角", value: "bottom-left" },
          { label: "右下角", value: "bottom-right" },
        ],
      },
      { key: "accentColor", label: "强调色条", type: "color", description: "左侧竖条颜色" },
    ],
  },
  {
    id: "callout-quote-card",
    name: "金句引用 / 观点卡",
    category: "talking-head",
    description: "磨砂玻璃质感观点卡片，适合口播讲解中提炼核心结论、概念定义或权威引用。",
    recommendedDurationSec: 4.5,
    tags: ["quote", "callout", "观点", "引用", "科普"],
    defaultProps: {
      tag: "核心观点",
      quote: "结构化 JSON 时间轴让 AI 精确编排每一帧，同时人类可以随时在网页中锁定微调。",
      source: "Agent Video Studio · 设计理念",
      accentColor: "#22d3ee",
      layout: "center",
    },
    fields: [
      { key: "tag", label: "顶部标签", type: "text", description: "分类胶囊文案" },
      { key: "quote", label: "核心内容", type: "textarea", description: "高亮展示的观点或引用" },
      { key: "source", label: "出处署名", type: "text", description: "底部来源说明" },
      { key: "accentColor", label: "强调色", type: "color", description: "边框与标签颜色" },
      {
        key: "layout",
        label: "版面位置",
        type: "select",
        description: "居中或右侧避让口播人物",
        options: [
          { label: "画面居中", value: "center" },
          { label: "靠右栏（避让左侧人物）", value: "right" },
        ],
      },
    ],
  },
  {
    id: "word-sync-subtitles",
    name: "字级同步字幕",
    category: "talking-head",
    description: "自动读取工程字级时间戳（或内置分句时间表），支持当前词高亮与半透明底条。",
    recommendedDurationSec: 15,
    tags: ["subtitles", "captions", "字幕", "口播"],
    defaultProps: {
      useProjectCaptions: true,
      lines: [
        { text: "外部 AI Agent 通过 MCP 实时编排视频时间轴", startSec: 0, endSec: 4 },
        { text: "你在浏览器里随时预览微调，并用本机 4K 极速导出", startSec: 4, endSec: 8 },
      ],
      fontSize: 44,
      bottomOffset: 68,
      accentColor: "#22d3ee",
      showPillBackdrop: true,
    },
    fields: [
      { key: "useProjectCaptions", label: "优先使用工程字级时间戳", type: "boolean", description: "当工程含字级 captions 时优先启用" },
      { key: "lines", label: "分句字幕表（JSON）", type: "json", description: "数组格式：{ text, startSec, endSec }" },
      { key: "fontSize", label: "字幕字号（px）", type: "number", description: "字幕大小", min: 24, max: 76, step: 2 },
      { key: "bottomOffset", label: "距底边距（px）", type: "number", description: "字幕离底部边缘的距离", min: 24, max: 240, step: 4 },
      { key: "accentColor", label: "当前词高亮色", type: "color", description: "正在读到的词高亮颜色" },
      { key: "showPillBackdrop", label: "显示深色字幕底条", type: "boolean", description: "提升复杂背景下的字幕可读性" },
    ],
  },

  // ── 3. 产品宣传片 / UI 演示 (4) ─────────────────────────────────────────
  {
    id: "page-cam-25d",
    name: "2.5D 网页透视运镜",
    category: "product",
    description: "带 3D 俯仰透视、平滑推进缩放与纵向滚动的网页产品镜头（未绑素材时显示内置界面预览）。",
    recommendedDurationSec: 5,
    tags: ["product", "2.5d", "camera", "产品", "网页", "运镜"],
    defaultProps: {
      assetId: "",
      title: "多轨实时同步工作台",
      caption: "任意 MCP Agent 调用即刻呈现在画布上",
      startScale: 1.05,
      endScale: 1.24,
      tiltX: 10,
      tiltY: -12,
      panY: -80,
      accentColor: "#6366f1",
    },
    fields: [
      { key: "assetId", label: "网页截图素材", type: "asset", assetKind: "image", description: "高清网页长图（留空则展示内置预览界面）" },
      { key: "title", label: "左上角标题", type: "text", description: "镜头核心卖点标题" },
      { key: "caption", label: "补充说明", type: "text", description: "标题下方简短说明" },
      { key: "startScale", label: "起始缩放", type: "number", description: "开场缩放倍率", min: 0.7, max: 2, step: 0.05 },
      { key: "endScale", label: "结束缩放", type: "number", description: "推近结束倍率", min: 0.7, max: 2.5, step: 0.05 },
      { key: "tiltX", label: "X 轴俯仰角（度）", type: "number", description: "上下倾斜角度", min: -25, max: 25, step: 1 },
      { key: "tiltY", label: "Y 轴侧倾角（度）", type: "number", description: "左右透视角度", min: -25, max: 25, step: 1 },
      { key: "panY", label: "纵向滚动偏移（px）", type: "number", description: "镜头内页面上下移动距离", min: -800, max: 800, step: 20 },
      { key: "accentColor", label: "强调光效色", type: "color", description: "边框与阴影泛光色" },
    ],
  },
  {
    id: "browser-frame-showcase",
    name: "精致浏览器窗口展示",
    category: "product",
    description: "macOS 风格浏览器外框包裹产品截图或录屏视频，自带顶部卖点标题与微推进运镜。",
    recommendedDurationSec: 5,
    tags: ["browser", "mockup", "demo", "浏览器", "录屏", "产品"],
    defaultProps: {
      url: "https://studio.example.com/projects/launch-demo",
      assetId: "",
      headline: "一次 MCP 调用 · 实时搭建多轨时间轴",
      badge: "MCP + REST API",
      frameStyle: "glass-dark",
      accentColor: "#6366f1",
    },
    fields: [
      { key: "url", label: "地址栏网址", type: "text", description: "窗口顶部显示的 URL" },
      { key: "assetId", label: "画面素材（图片/视频）", type: "asset", assetKind: "image", description: "产品截图或录屏素材" },
      { key: "headline", label: "顶部主标题", type: "text", description: "窗口上方的卖点大字" },
      { key: "badge", label: "特性角标", type: "text", description: "标题旁的小徽章" },
      {
        key: "frameStyle",
        label: "窗口外观",
        type: "select",
        description: "浏览器外壳风格",
        options: [
          { label: "深色玻璃", value: "glass-dark" },
          { label: "浅色极简", value: "clean-light" },
        ],
      },
      { key: "accentColor", label: "光晕强调色", type: "color", description: "窗口外发光颜色" },
    ],
  },
  {
    id: "spotlight-focus-callout",
    name: "网页局部聚光高亮标注",
    category: "product",
    description: "压暗背景界面并在指定百分比坐标上亮起聚光框与悬浮注释卡，突出关键按钮或数据证据。",
    recommendedDurationSec: 4,
    tags: ["spotlight", "zoom", "annotation", "聚光", "高亮", "标注"],
    defaultProps: {
      assetId: "",
      targetXPercent: 52,
      targetYPercent: 46,
      boxWidthPercent: 34,
      boxHeightPercent: 22,
      label: "人工锁定保护，防止 Agent 误覆盖",
      detail: "开启锁定的轨道或片段会直接拦截外部 Agent 修改",
      accentColor: "#22d3ee",
    },
    fields: [
      { key: "assetId", label: "底图素材", type: "asset", assetKind: "image", description: "需要局部高亮的界面截图" },
      { key: "targetXPercent", label: "目标中心 X（%）", type: "number", description: "横向位置 5–95", min: 5, max: 95, step: 1 },
      { key: "targetYPercent", label: "目标中心 Y（%）", type: "number", description: "纵向位置 5–95", min: 5, max: 95, step: 1 },
      { key: "boxWidthPercent", label: "高亮框宽度（%）", type: "number", description: "框体占画宽百分比", min: 10, max: 85, step: 1 },
      { key: "boxHeightPercent", label: "高亮框高度（%）", type: "number", description: "框体占画高百分比", min: 8, max: 80, step: 1 },
      { key: "label", label: "注释标题", type: "text", description: "悬浮注释卡主文案" },
      { key: "detail", label: "注释详情", type: "text", description: "补充说明文字" },
      { key: "accentColor", label: "聚光框颜色", type: "color", description: "高亮边框颜色" },
    ],
  },
  {
    id: "feature-bento-grid",
    name: "产品特性 Bento 宫格",
    category: "product",
    description: "交错弹出的 2×2 / 3 列 Bento 架构卡片墙，快速呈现产品核心卖点矩阵。",
    recommendedDurationSec: 4.5,
    tags: ["bento", "features", "grid", "卖点", "宫格"],
    defaultProps: {
      heading: "专为 AI Agent 工作流打造",
      accentColor: "#6366f1",
      items: [
        { tag: "MCP", title: "原生协议直连", body: "内置 Streamable HTTP 与本地 stdio 双通道 MCP" },
        { tag: "SYNC", title: "网页实时同步", body: "Agent 每一步改动秒级推送到浏览器画布" },
        { tag: "QA", title: "视觉抽帧自检", body: "自动输出静帧与 4×2 拼图，让 Agent 看片修错" },
        { tag: "4K", title: "本机 4K 极速导出", body: "2C 服务器轻量排队，本机满核渲染 4K 高清成片" },
      ],
    },
    fields: [
      { key: "heading", label: "顶部大标题", type: "text", description: "宫格区块标题" },
      { key: "accentColor", label: "强调色", type: "color", description: "首卡边框与标签颜色" },
      { key: "items", label: "卡片列表（JSON）", type: "json", description: "2–6 项数组：{ tag, title, body }" },
    ],
  },

  // ── 4. 信息图文 / 数据动态 (3) ──────────────────────────────────────────
  {
    id: "kpi-counter-card",
    name: "KPI 滚动大数字指标卡",
    category: "data",
    description: "带等宽滚动计数、绿色增幅徽章和注释底行的核心数据大字卡。",
    recommendedDurationSec: 3.5,
    tags: ["kpi", "number", "metric", "数据", "数字滚动"],
    defaultProps: {
      label: "制作效率提升",
      prefix: "",
      value: 14.8,
      decimals: 1,
      suffix: "倍",
      delta: "+340% 迭代速度",
      footnote: "从文案创意到 4K 成片导出的综合耗时对比",
      accentColor: "#22d3ee",
    },
    fields: [
      { key: "label", label: "指标名称", type: "text", description: "上方指标标签" },
      { key: "prefix", label: "数值前缀", type: "text", description: "例如 ¥、$、+" },
      { key: "value", label: "目标数值", type: "number", description: "滚动停止后的最终数字", step: 0.1 },
      { key: "decimals", label: "小数位数", type: "number", description: "0 到 3 位小数", min: 0, max: 3, step: 1 },
      { key: "suffix", label: "数值后缀", type: "text", description: "例如 %、倍、万、x" },
      { key: "delta", label: "增幅徽章", type: "text", description: "绿色增长胶囊文案" },
      { key: "footnote", label: "底部注释", type: "text", description: "统计口径或背景说明" },
      { key: "accentColor", label: "强调色", type: "color", description: "数字渐变高亮色" },
    ],
  },
  {
    id: "bar-chart-animated",
    name: "动态排行柱状图",
    category: "data",
    description: "带弹性增长动画、等宽数值读数与冠军高亮的横向数据排行图表。",
    recommendedDurationSec: 4.5,
    tags: ["chart", "ranking", "data", "图表", "柱状图", "排行"],
    defaultProps: {
      title: "AI 视频生成路线首遍成片准确率",
      subtitle: "文字清晰度、排版与时间轴精度综合评分（%）",
      unit: "%",
      accentColor: "#6366f1",
      highlightIndex: 0,
      bars: [
        { label: "声明式 JSON + Remotion 动效卡", value: 96 },
        { label: "纯代码从零手写生成", value: 74 },
        { label: "原生 FFmpeg 滤镜拼接", value: 58 },
        { label: "纯生成式 T2V 模型直出文字界面", value: 31 },
      ],
    },
    fields: [
      { key: "title", label: "图表主标题", type: "text", description: "顶部标题" },
      { key: "subtitle", label: "副标题 / 口径说明", type: "text", description: "指标说明" },
      { key: "unit", label: "数值单位", type: "text", description: "例如 %、ms、万元" },
      { key: "accentColor", label: "高亮条颜色", type: "color", description: "重点强调项的颜色" },
      { key: "highlightIndex", label: "高亮项序号（从 0 起）", type: "number", description: "需要重点高亮的行索引", min: 0, max: 10, step: 1 },
      { key: "bars", label: "图表数据（JSON）", type: "json", description: "数组格式：{ label, value }" },
    ],
  },
  {
    id: "comparison-split-card",
    name: "左右双栏对比卡",
    category: "data",
    description: "鲜明的左右对比版式，直观呈现「传统方案 vs 新方案」或两套产品优劣。",
    recommendedDurationSec: 4.5,
    tags: ["comparison", "versus", "split", "对比", "优缺点"],
    defaultProps: {
      heading: "传统手工剪辑 vs Agent 视频制作台",
      leftTitle: "传统人工时间轴",
      leftBadge: "优化前",
      leftPoints: [
        "重复打关键帧耗时数小时",
        "缺乏 API，无法让 AI 自动接入",
        "多条视频难以复用统一视觉规范",
      ],
      rightTitle: "Agent 视频制作台",
      rightBadge: "优化后",
      rightPoints: [
        "AI Agent 通过 MCP 自动搭建粗剪",
        "人在网页实时锁定微调、一键撤销",
        "本机 4K 高清出片 + 视觉拼图自检",
      ],
      accentColor: "#22d3ee",
    },
    fields: [
      { key: "heading", label: "顶部对比标题", type: "text", description: "主标题" },
      { key: "leftTitle", label: "左栏标题", type: "text", description: "旧方案 / 方案 A" },
      { key: "leftBadge", label: "左栏标签", type: "text", description: "短徽章" },
      { key: "leftPoints", label: "左栏要点（JSON）", type: "json", description: "字符串数组" },
      { key: "rightTitle", label: "右栏标题", type: "text", description: "新方案 / 方案 B" },
      { key: "rightBadge", label: "右栏标签", type: "text", description: "短徽章" },
      { key: "rightPoints", label: "右栏要点（JSON）", type: "json", description: "字符串数组" },
      { key: "accentColor", label: "右栏强调色", type: "color", description: "推荐侧高亮颜色" },
    ],
  },
];

export const CARD_MAP: Record<string, MotionCardDefinition> = Object.fromEntries(
  CARD_CATALOG.map((card) => [card.id, card]),
);

export function getCardDefinition(cardId: string): MotionCardDefinition | undefined {
  return CARD_MAP[cardId];
}
