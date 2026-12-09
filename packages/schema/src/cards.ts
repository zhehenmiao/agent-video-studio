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

  // ── 5. 高阶电影感新卡 (10) + 零编译自定义沙箱逃生舱 (1) ─────────────────
  {
    id: "webpage-scroll-tour",
    name: "网页长图滚动巡游",
    category: "product",
    description: "像手持摄影机一样匀速滚过全页长截图，在关键停靠点自动缓速展示，告别死板贴图。",
    recommendedDurationSec: 6,
    tags: ["webpage", "scroll", "tour", "网页", "长图", "滚动"],
    defaultProps: {
      assetId: "",
      title: "全页长图滚动巡游",
      url: "https://example.com/docs",
      startScrollPct: 0,
      endScrollPct: 68,
      pauseMiddle: true,
      accentColor: "#6366f1",
    },
    fields: [
      { key: "assetId", label: "全页长截图素材", type: "asset", assetKind: "image", description: "Playwright 2x 全页长图" },
      { key: "title", label: "顶部胶囊标题", type: "text", description: "浮动在窗口上方的镜头说明" },
      { key: "url", label: "浏览器地址", type: "text", description: "窗口地址栏显示的链接" },
      { key: "startScrollPct", label: "起始滚动位置（%）", type: "number", description: "0–90%", min: 0, max: 90, step: 2 },
      { key: "endScrollPct", label: "结束滚动位置（%）", type: "number", description: "0–95%", min: 0, max: 95, step: 2 },
      { key: "pauseMiddle", label: "中段停顿呼吸", type: "boolean", description: "在滚到一半时停靠 1 秒方便阅读" },
      { key: "accentColor", label: "强调色", type: "color", description: "边框与胶囊强调色" },
    ],
  },
  {
    id: "highlighter-annotation",
    name: "荧光笔高亮 / 手绘圈注",
    category: "talking-head",
    description: "大号阅读文本卡片，带真实荧光笔横扫高亮或手绘红圈/下划线动态勾勒重点词。",
    recommendedDurationSec: 4.5,
    tags: ["highlight", "scribble", "underline", "荧光笔", "圈注", "手绘"],
    defaultProps: {
      kicker: "重点标注",
      sentence: "真正让视频有电影感的不是炫技特效，而是信息落定后的呼吸节奏。",
      targetPhrase: "信息落定后的呼吸节奏",
      styleMode: "highlighter",
      accentColor: "#facc15",
    },
    fields: [
      { key: "kicker", label: "顶部眉标", type: "text", description: "小分类标签" },
      { key: "sentence", label: "完整句子", type: "textarea", description: "展示在卡片中的核心段落" },
      { key: "targetPhrase", label: "要标注的重点词", type: "text", description: "必须完整出现在上方句子中" },
      {
        key: "styleMode",
        label: "标注样式",
        type: "select",
        description: "荧光笔 / 手绘圆圈 / 手绘下划线",
        options: [
          { label: "荧光笔横扫", value: "highlighter" },
          { label: "手绘椭圆圈注", value: "circle" },
          { label: "手绘波浪下划线", value: "underline" },
        ],
      },
      { key: "accentColor", label: "笔触颜色", type: "color", description: "荧光笔或墨水颜色" },
    ],
  },
  {
    id: "card-wall-3d",
    name: "3D 立体滚动卡片墙",
    category: "product",
    description: "斜视角 3D 透视多列无限滚动卡片墙，适合展示生态矩阵、用户评价或功能合集。",
    recommendedDurationSec: 5,
    tags: ["3d", "wall", "ticker", "卡片墙", "矩阵"],
    defaultProps: {
      heading: "开放生态 · 全协议兼容",
      accentColor: "#6366f1",
      speed: 1,
      cards: [
        { tag: "MCP", title: "Claude Code", desc: "Streamable HTTP 直连" },
        { tag: "MCP", title: "Antigravity", desc: "自动发现 23 个视频工具" },
        { tag: "MCP", title: "Cursor", desc: "自然语言编排时间轴" },
        { tag: "TTS", title: "BreezeBlue", desc: "语音克隆与中文语气词" },
        { tag: "TTS", title: "Edge-TTS", desc: "免 Key 字级时间戳对齐" },
        { tag: "4K", title: "本机 Worker", desc: "32 核满速 4K 渲染回传" },
      ],
    },
    fields: [
      { key: "heading", label: "居中浮层标题", type: "text", description: "叠在 3D 墙前方的核心标题" },
      { key: "accentColor", label: "强调色", type: "color", description: "标签与边框高亮色" },
      { key: "speed", label: "滚动速度", type: "number", description: "0.3 到 3 倍速", min: 0.3, max: 3, step: 0.1 },
      { key: "cards", label: "墙面卡片数据（JSON）", type: "json", description: "数组：{ tag, title, desc }" },
    ],
  },
  {
    id: "code-terminal-typer",
    name: "代码打字机终端",
    category: "product",
    description: "macOS 风格深色终端，逐字打出命令并依次弹出彩色执行日志，开发者产品宣传必备。",
    recommendedDurationSec: 5,
    tags: ["code", "terminal", "cli", "代码", "终端", "打字机"],
    defaultProps: {
      title: "bash — agent-video-studio",
      command: "docker compose up -d --build && npm run worker",
      outputLines: [
        "✓ Fastify API + MCP Server listening on :3000",
        "✓ Local 4K Worker connected (3840x2160 CRF 18)",
        "✓ Rendered launch-demo-4k.mp4 in 14.2s",
      ],
      accentColor: "#22d3ee",
    },
    fields: [
      { key: "title", label: "终端标题栏", type: "text", description: "窗口顶部文字" },
      { key: "command", label: "输入命令", type: "text", description: "带打字机效果逐字打出的命令" },
      { key: "outputLines", label: "执行输出行（JSON）", type: "json", description: "命令打完后逐行弹出的字符串数组" },
      { key: "accentColor", label: "光标与高亮色", type: "color", description: "命令提示符与光标颜色" },
    ],
  },
  {
    id: "timeline-milestone",
    name: "发展轴 / 里程碑时间线",
    category: "data",
    description: "横向流光进度线串联 3–5 个关键节点，逐个点亮呈现演进历程或工作流步骤。",
    recommendedDurationSec: 5,
    tags: ["timeline", "roadmap", "steps", "里程碑", "流程"],
    defaultProps: {
      heading: "四步完成 AI 自动化成片",
      accentColor: "#6366f1",
      steps: [
        { step: "01", title: "意图拆解", desc: "Agent 读取脚本与素材清单" },
        { step: "02", title: "多轨编排", desc: "批量写入动效卡与字级字幕" },
        { step: "03", title: "视觉自检", desc: "抽帧拼图排查遮挡与排版" },
        { step: "04", title: "4K 交付", desc: "本机 Worker 满速渲染出片" },
      ],
    },
    fields: [
      { key: "heading", label: "主标题", type: "text", description: "流程/历程标题" },
      { key: "accentColor", label: "进度线强调色", type: "color", description: "连线与节点发光色" },
      { key: "steps", label: "节点数组（JSON）", type: "json", description: "3–5 项：{ step, title, desc }" },
    ],
  },
  {
    id: "donut-metric-ring",
    name: "环形占比 / 进度图",
    category: "data",
    description: "SVG 平滑弹性描边圆环 + 中心等宽滚动百分比 + 右侧多维图例说明。",
    recommendedDurationSec: 4,
    tags: ["donut", "ring", "pie", "环形图", "占比", "数据"],
    defaultProps: {
      title: "4K 自动化制作时间占比",
      percentage: 86,
      centerLabel: "时间节省",
      accentColor: "#22d3ee",
      details: [
        { label: "AI 自动搭建粗剪与字幕", value: "86%" },
        { label: "人工在网页锁定微调", value: "10%" },
        { label: "本机 4K 渲染导出", value: "4%" },
      ],
    },
    fields: [
      { key: "title", label: "图表标题", type: "text", description: "主标题" },
      { key: "percentage", label: "主环百分比（0–100）", type: "number", description: "圆环填充进度", min: 0, max: 100, step: 1 },
      { key: "centerLabel", label: "环内副标", type: "text", description: "百分比下方短词" },
      { key: "accentColor", label: "圆环强调色", type: "color", description: "进度环高亮色" },
      { key: "details", label: "右侧明细（JSON）", type: "json", description: "数组：{ label, value }" },
    ],
  },
  {
    id: "split-screen-dual",
    name: "双画面 60/40 分屏讲解",
    category: "talking-head",
    description: "左侧展示产品截图或实拍视频，右侧呈现结构化要点清单，经典科普/测评布局。",
    recommendedDurationSec: 5,
    tags: ["split", "layout", "explainer", "分屏", "科普", "讲解"],
    defaultProps: {
      assetId: "",
      tag: "核心拆解",
      title: "为什么选择混合编排架构",
      bullets: [
        "网页端实时预览零服务器 CPU 占用",
        "所有参数与轨道均支持人工一键防覆盖锁",
        "本机 32 核直接承担 4K 高码率渲染",
      ],
      accentColor: "#6366f1",
    },
    fields: [
      { key: "assetId", label: "左侧媒体素材（图片/视频）", type: "asset", assetKind: "image", description: "留空时显示内置界面示意" },
      { key: "tag", label: "右侧小标签", type: "text", description: "分类标签" },
      { key: "title", label: "右侧标题", type: "text", description: "要点主标题" },
      { key: "bullets", label: "右侧要点列表（JSON）", type: "json", description: "字符串数组" },
      { key: "accentColor", label: "强调色", type: "color", description: "序号点与边框色" },
    ],
  },
  {
    id: "chat-bubble-dialog",
    name: "AI 对话气泡弹出",
    category: "talking-head",
    description: "模拟微信 / AI 助手真实聊天界面，消息气泡按时间错峰弹出，生动演示对话场景。",
    recommendedDurationSec: 5,
    tags: ["chat", "dialog", "message", "对话", "气泡", "微信"],
    defaultProps: {
      header: "Agent 导演对话演示",
      accentColor: "#6366f1",
      messages: [
        { role: "user", text: "帮我做一条 15 秒 4K 产品宣传片，突出实时同步和剪映导出。" },
        { role: "assistant", text: "收到！已通过 MCP 创建工程，并自动编排 4 个动效镜头与同步字幕。" },
        { role: "user", text: "第 2 幕标题我手动微调并锁定了，帮我直接渲 4K 吧！" },
        { role: "assistant", text: "已避开锁定片段，本机 4K Worker 正在渲染中…" },
      ],
    },
    fields: [
      { key: "header", label: "窗口顶部标题", type: "text", description: "聊天窗名称" },
      { key: "accentColor", label: "助手气泡强调色", type: "color", description: "发送侧高亮颜色" },
      { key: "messages", label: "对话消息（JSON）", type: "json", description: "数组：{ role: 'user'|'assistant', text }" },
    ],
  },
  {
    id: "audio-spectrum-bars",
    name: "律动音频频谱条",
    category: "general",
    description: "确定性多频段跳动可视化频谱条，搭配播客口播或 BGM 背景极具律动感。",
    recommendedDurationSec: 6,
    tags: ["audio", "spectrum", "visualizer", "频谱", "播客", "音乐"],
    defaultProps: {
      label: "正在播报 · 声浪可视化",
      barCount: 36,
      position: "bottom",
      accentColor: "#22d3ee",
      intensity: 1,
    },
    fields: [
      { key: "label", label: "左侧小标签", type: "text", description: "可选状态文字" },
      { key: "barCount", label: "频谱柱数量", type: "number", description: "12–64 根", min: 12, max: 64, step: 4 },
      {
        key: "position",
        label: "布局位置",
        type: "select",
        description: "居中或底部悬浮",
        options: [
          { label: "底部声浪条", value: "bottom" },
          { label: "画面居中主视觉", value: "center" },
        ],
      },
      { key: "accentColor", label: "频谱主色", type: "color", description: "声浪渐变色" },
      { key: "intensity", label: "跳动幅度", type: "number", description: "0.3 到 2.0", min: 0.3, max: 2, step: 0.1 },
    ],
  },
  {
    id: "outro-cta-card",
    name: "电影感片尾关注引导卡",
    category: "general",
    description: "收尾定格卡片，含品牌徽标、核心口号、网址/社交账号胶囊与呼吸光环。",
    recommendedDurationSec: 4,
    tags: ["outro", "cta", "ending", "片尾", "关注", "一键三连"],
    defaultProps: {
      brandMark: "AV",
      headline: "立即体验 Agent 视频制作台",
      ctaText: "点赞 · 关注 · 获取开源地址",
      handle: "github.com/zhehenmiao/agent-video-studio",
      accentColor: "#6366f1",
    },
    fields: [
      { key: "brandMark", label: "徽标文字（1–3字）", type: "text", description: "圆角图标内的缩写" },
      { key: "headline", label: "收尾主口号", type: "text", description: "大标题文案" },
      { key: "ctaText", label: "行动引导按钮", type: "text", description: "高亮胶囊文字" },
      { key: "handle", label: "网址 / 社交账号", type: "text", description: "底部等宽地址栏" },
      { key: "accentColor", label: "品牌强调色", type: "color", description: "徽标与光晕主色" },
    ],
  },
  {
    id: "custom-html-card",
    name: "自定义 HTML/SVG 沙箱卡",
    category: "general",
    description:
      "零编译逃生舱：支持 Agent 传入 HTML/CSS/SVG 与 {{progress}}/{{frame}} 插值或帧函数，秒级实时预览且兼容 4K 渲染。",
    recommendedDurationSec: 4,
    tags: ["custom", "html", "svg", "sandbox", "自定义", "逃生舱"],
    defaultProps: {
      html: `<div class="box">
  <div class="tag">CUSTOM SANDBOX · F{{frame}}</div>
  <h1>自定义 HTML / SVG 零编译渲染</h1>
  <div class="bar"><div class="fill" style="width: {{progressPct}}%"></div></div>
</div>`,
      css: `.box {
  width: 1120px; padding: 56px 64px; border-radius: 28px;
  background: rgba(15, 23, 42, 0.86); border: 1px solid rgba(34,211,238,0.45);
  box-shadow: 0 32px 90px rgba(0,0,0,0.55); font-family: Inter, sans-serif; color: #f8fafc;
}
.tag { font-family: monospace; color: #22d3ee; font-size: 20px; letter-spacing: 0.16em; margin-bottom: 18px; }
h1 { margin: 0 0 28px; font-size: 56px; font-weight: 800; }
.bar { height: 14px; border-radius: 99px; background: rgba(255,255,255,0.1); overflow: hidden; }
.fill { height: 100%; background: linear-gradient(90deg, #6366f1, #22d3ee); }`,
      renderScript: "",
      customData: {},
    },
    fields: [
      {
        key: "html",
        label: "HTML / SVG 模板",
        type: "textarea",
        description: "支持 {{frame}}、{{fps}}、{{sec}}、{{progress}}、{{progressPct}}、{{width}}、{{height}}",
      },
      { key: "css", label: "Scoped CSS 样式", type: "textarea", description: "作用于当前自定义卡片容器" },
      {
        key: "renderScript",
        label: "帧渲染脚本（可选 JS 函数体）",
        type: "textarea",
        description: "入参 (frame, fps, durationInFrames, progress, width, height, data)，返回 HTML 字符串",
      },
      { key: "customData", label: "传入数据（JSON）", type: "json", description: "供 renderScript 读取的 data 对象" },
    ],
  },
  {
    id: "line-trend-chart",
    name: "动态折线趋势图",
    category: "data",
    description: "平滑折线描绘动画与发光渐变面积填充，逐点弹出关键拐点与峰值标注，适合财报、增长曲线与性能基准。",
    recommendedDurationSec: 4.5,
    tags: ["data", "line", "chart", "trend", "折线图", "趋势", "增长"],
    defaultProps: {
      title: "月度推理吞吐量增长曲线",
      subtitle: "4K 矢量锐利渲染 · 实时自动标注峰值",
      unit: "k/s",
      accentColor: "#22d3ee",
      highlightIndex: 5,
      points: [
        { label: "1月", value: 24 },
        { label: "2月", value: 38 },
        { label: "3月", value: 52 },
        { label: "4月", value: 79 },
        { label: "5月", value: 118 },
        { label: "6月", value: 186 },
      ],
    },
    fields: [
      { key: "title", label: "图表主标题", type: "text", description: "顶部大标题" },
      { key: "subtitle", label: "副标题 / 数据口径", type: "text", description: "来源或口径说明" },
      { key: "unit", label: "数值单位", type: "text", description: "如 %、万、ms、k/s" },
      { key: "accentColor", label: "折线主色", type: "color", description: "线条与渐变面积主色" },
      { key: "highlightIndex", label: "重点强调点索引（从0开始）", type: "number", description: "高光峰值气泡位置", min: 0, max: 12 },
      { key: "points", label: "数据点列表（JSON）", type: "json", description: "[{ label, value }]" },
    ],
  },
  {
    id: "formula-step-board",
    name: "公式 / 架构推导板",
    category: "data",
    description: "3Blue1Brown 风格黑板网格推导卡：按时间逐行点亮公式、核心逻辑或系统架构步骤，并用底部结论框收束。",
    recommendedDurationSec: 5,
    tags: ["manim", "formula", "math", "architecture", "公式", "推导", "硬核科普"],
    defaultProps: {
      eyebrow: "CORE MECHANISM · 核心推导",
      title: "为什么注意力机制的复杂度是 O(N²)？",
      accentColor: "#38bdf8",
      steps: [
        { label: "STEP 01", expression: "Q = X·W_Q,  K = X·W_K,  V = X·W_V", note: "将输入序列投影为查询、键、值三个矩阵" },
        { label: "STEP 02", expression: "Scores = (Q · Kᵀ) / √d_k", note: "任意两个 Token 两两计算相关性，形成 N×N 矩阵" },
        { label: "STEP 03", expression: "Output = Softmax(Scores) · V", note: "归一化权重后加权聚合上下文语义" },
      ],
      conclusion: "当上下文长度翻倍，计算量与显存占用会呈 4 倍增长",
    },
    fields: [
      { key: "eyebrow", label: "顶部眉标", type: "text", description: "例如 CORE MECHANISM" },
      { key: "title", label: "推导主题", type: "text", description: "黑板上方主问题" },
      { key: "accentColor", label: "高亮强调色", type: "color", description: "当前激活推导行颜色" },
      { key: "steps", label: "推导步骤（JSON）", type: "json", description: "[{ label, expression, note }]" },
      { key: "conclusion", label: "底部核心结论", type: "text", description: "最终点亮的总结句" },
    ],
  },
  {
    id: "cinematic-letterbox-scene",
    name: "2.39:1 电影宽银幕镜头",
    category: "general",
    description: "为 AI 剧情短片打造的电影感镜框：自动上下黑边、极缓推拉运镜、胶片暗角、镜号水印与电影中英双语字幕。",
    recommendedDurationSec: 5,
    tags: ["cinema", "drama", "letterbox", "film", "电影", "宽银幕", "短剧"],
    defaultProps: {
      imageAssetId: "",
      imageUrl: "",
      sceneTag: "SCENE 01 · EXT. NEON TOKYO · NIGHT",
      captionCn: "当最后一座数据中心熄灭时，只有这盏灯还亮着。",
      captionEn: "When the last data center went dark, only one light remained.",
      cameraMotion: "push-in",
      letterboxHeightPct: 11,
      accentColor: "#f59e0b",
    },
    fields: [
      { key: "imageAssetId", label: "画面图片素材（AI 生图/关键帧）", type: "asset", assetKind: "image", description: "绑定已上传或 AI 生成的关键帧图" },
      { key: "imageUrl", label: "外部图片地址（可选）", type: "text", description: "未绑定素材时使用" },
      { key: "sceneTag", label: "镜号 / 场记标签", type: "text", description: "左上角淡雅电影场记文字" },
      { key: "captionCn", label: "电影中文字幕", type: "text", description: "底部宽银幕中文台词/旁白" },
      { key: "captionEn", label: "电影英文字幕（可选）", type: "text", description: "下方小号英文双语字幕" },
      {
        key: "cameraMotion",
        label: "镜头运镜方式",
        type: "select",
        description: "Ken Burns 缓动运镜",
        options: [
          { label: "极缓推进（Push-In）", value: "push-in" },
          { label: "极缓拉远（Pull-Out）", value: "pull-out" },
          { label: "横向缓慢摇镜（Pan Right）", value: "pan-right" },
        ],
      },
      { key: "letterboxHeightPct", label: "黑边高度占比（%）", type: "number", description: "6–16 之间", min: 6, max: 16, step: 1 },
      { key: "accentColor", label: "色调光晕色", type: "color", description: "无图占位与点缀色调" },
    ],
  },
  {
    id: "storyboard-shot-frame",
    name: "漫剧 / 短剧分镜卡",
    category: "general",
    description: "AI 短剧与动态漫画专用分镜预演/成片卡：展示关键帧画面、景别运镜徽章、角色名牌与打字机台词气泡。",
    recommendedDurationSec: 4,
    tags: ["storyboard", "drama", "comic", "shot", "分镜", "漫剧", "短剧"],
    defaultProps: {
      shotCode: "SHOT 02 · 特写推进",
      cameraPrompt: "Slow dolly-in, volumetric rain, 35mm anamorphic lens",
      speaker: "林默 · 主角",
      dialogue: "别关掉那台服务器——它刚自己写出了第 39 个镜头。",
      moodColor: "#f59e0b",
      imageAssetId: "",
      imageUrl: "",
    },
    fields: [
      { key: "shotCode", label: "镜号与景别", type: "text", description: "例如 SHOT 02 · 特写推进" },
      { key: "cameraPrompt", label: "运镜 / AI 视频提示词备注", type: "text", description: "方便对照 Veo/Kling/Seedance 提示词" },
      { key: "speaker", label: "角色名牌", type: "text", description: "说话角色名称" },
      { key: "dialogue", label: "台词 / 旁白内容", type: "textarea", description: "逐字弹出的剧情对白" },
      { key: "moodColor", label: "情绪主题色", type: "color", description: "边框与角色名牌色调" },
      { key: "imageAssetId", label: "分镜关键帧图片", type: "asset", assetKind: "image", description: "绑定 AI 生图产出的角色/场景关键帧" },
      { key: "imageUrl", label: "外部图片地址（可选）", type: "text", description: "可选图片直链" },
    ],
  },
  {
    id: "custom-tsx-card",
    name: "AI 运行时 TSX 编程卡（Remotion 原生级）",
    category: "general",
    description:
      "用 Sucrase 1ms 实时转译标准 React/Remotion TSX 代码并由 ErrorBoundary 隔离：直接调用 spring/interpolate/Easing/AbsoluteFill/Img/Icons 及 globalFrame/beatIntensity/theme/assetUrl，零编译秒预览且 4K 确定性渲染。",
    recommendedDurationSec: 5,
    tags: ["tsx", "react", "remotion", "code", "sandbox", "编程", "自定义", "动效"],
    defaultProps: {
      code: `// 直接编写标准 React / Remotion TSX！无需 import，以下变量已全局注入：
// React, AbsoluteFill, Img, spring, interpolate, interpolateColors, Easing,
// EASE_OUT, EASE_IN, EASE_IN_OUT, Icons, rand, assetUrl,
// frame, globalFrame, fps, durationInFrames, progress, width, height,
// beatIntensity (0~1 音乐鼓点脉冲), theme, markers, captions, data
export default function Scene({ frame, fps, progress, beatIntensity, theme, Icons, spring, interpolate, data }) {
  const enter = spring({ frame, fps, config: { damping: 14, stiffness: 150 } });
  const barWidth = interpolate(progress, [0.1, 0.85], [0, 100], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  const pulse = 1 + beatIntensity * 0.04;

  return (
    <div style={{
      width: 1180,
      padding: "56px 64px",
      borderRadius: 28,
      background: "rgba(12, 18, 32, 0.88)",
      border: \`1.5px solid \${theme.accentColor}66\`,
      boxShadow: \`0 36px 100px rgba(0,0,0,0.6), 0 0 \${40 + beatIntensity * 50}px \${theme.accentColor}33\`,
      transform: \`translateY(\${(1 - enter) * 40}px) scale(\${pulse})\`,
      opacity: enter,
      fontFamily: theme.fontBody,
      color: theme.textColor,
    }}>
      <div style={{ display: "flex", alignItems: "center", gap: 14, color: theme.secondaryAccent, fontFamily: theme.fontMono, fontSize: 20, fontWeight: 700, letterSpacing: 2, marginBottom: 20 }}>
        <Icons.Sparkles size={24} />
        RUNTIME REMOTION TSX · F{frame} · BEAT {(beatIntensity * 100).toFixed(0)}%
      </div>
      <h1 style={{ margin: "0 0 16px", fontSize: 58, fontWeight: 900, lineHeight: 1.15 }}>
        {data.headline || "AI 直接编写 Remotion TSX 动效"}
      </h1>
      <p style={{ margin: "0 0 36px", fontSize: 26, color: theme.mutedTextColor }}>
        {data.subtitle || "Sucrase 1ms 热转译 · ErrorBoundary 隔离永不挂全站 · 原生 4K 逐帧渲染"}
      </p>
      <div style={{ height: 14, borderRadius: 99, background: "rgba(255,255,255,0.1)", overflow: "hidden" }}>
        <div style={{ width: \`\${barWidth}%\`, height: "100%", borderRadius: 99, background: \`linear-gradient(90deg, \${theme.accentColor}, \${theme.secondaryAccent})\` }} />
      </div>
    </div>
  );
}`,
      css: "",
      preloadAssetIds: [],
      customData: {
        headline: "AI 直接编写 Remotion TSX 动效",
        subtitle: "Sucrase 1ms 热转译 · ErrorBoundary 隔离永不挂全站 · 原生 4K 逐帧渲染",
      },
    },
    fields: [
      {
        key: "code",
        label: "Remotion TSX 组件源码（export default function Scene(...)）",
        type: "textarea",
        description: "支持标准 JSX/TSX 语法，直接调用注入的 spring/interpolate/Easing/Icons/globalFrame/beatIntensity/theme/assetUrl",
      },
      { key: "css", label: "附加 Scoped CSS（可选）", type: "textarea", description: "禁止 @keyframes 与 transition，纯静态样式" },
      { key: "customData", label: "传入参数 data（JSON）", type: "json", description: "在组件中通过 data.xxx 读取" },
      { key: "preloadAssetIds", label: "需提前预加载的素材 ID 数组（JSON）", type: "json", description: "自动触发 delayRender 防止 4K 导出首帧闪白" },
    ],
  },
];

export const CARD_MAP: Record<string, MotionCardDefinition> = Object.fromEntries(
  CARD_CATALOG.map((card) => [card.id, card]),
);

export function getCardDefinition(cardId: string): MotionCardDefinition | undefined {
  return CARD_MAP[cardId];
}
