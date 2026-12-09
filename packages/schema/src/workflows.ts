import type { WorkflowId, WorkflowState } from "./types.js";

export type WorkflowQuickAction =
  | "open-capture"
  | "open-tts"
  | "open-stock"
  | "open-ai-image"
  | "open-ai-video"
  | "open-cards"
  | "open-export"
  | "open-settings";

export interface WorkflowStepDefinition {
  id: string;
  title: string;
  description: string;
  actionLabel: string;
  quickAction: WorkflowQuickAction;
}

export interface CuratedSkillReference {
  name: string;
  repo: string;
  url: string;
  role: string;
  highlights: string;
}

export interface WorkflowDefinition {
  id: WorkflowId;
  name: string;
  shortName: string;
  tagline: string;
  description: string;
  accentFrom: string;
  accentTo: string;
  recommendedResolution: { width: number; height: number; label: string };
  skillPath: string;
  recommendedCards: string[];
  steps: WorkflowStepDefinition[];
  curatedSkills: CuratedSkillReference[];
  agentPromptSample: string;
}

export const WORKFLOW_CATALOG: WorkflowDefinition[] = [
  {
    id: "product-promo",
    name: "软件 / 产品宣传片工作流",
    shortName: "软件宣传片",
    tagline: "真实网页 2× 抓图 + 电影感镜头卡 + 节拍音效对齐",
    description:
      "专为 SaaS、桌面软件、开源项目与发布会短片打造：先用无头浏览器抓取 2× 高清页面与 DOM 坐标，再编排浏览器展示、聚光灯标注、3D 卡片墙与终端演示，最后经 4×2 审片输出 4K 成片。",
    accentFrom: "#3b82f6",
    accentTo: "#06b6d4",
    recommendedResolution: { width: 1920, height: 1080, label: "16:9 横屏（支持 4K）" },
    skillPath: "/skills/product-promo.md",
    recommendedCards: [
      "browser-frame-showcase",
      "webpage-scroll-tour",
      "spotlight-focus-callout",
      "card-wall-3d",
      "code-terminal-typer",
      "split-screen-dual",
      "kpi-counter-card",
      "chapter-title-card",
      "outro-cta-card",
    ],
    steps: [
      {
        id: "brief",
        title: "产品卖点定调",
        description: "确定 2 秒开场钩子、3 个核心功能演示点与目标网址",
        actionLabel: "看推荐卡",
        quickAction: "open-cards",
      },
      {
        id: "capture",
        title: "2× 网页抓图与坐标",
        description: "用 Playwright 抓取 2× 高清页面并自动提取按钮/标题 DOM 坐标",
        actionLabel: "网页 2× 截图",
        quickAction: "open-capture",
      },
      {
        id: "storyboard",
        title: "镜头卡片编排",
        description: "按钩子 → 痛点 → 产品滚动/聚光灯 → 指标证明 → 片尾 CTA 排布时间轴",
        actionLabel: "添加动效卡",
        quickAction: "open-cards",
      },
      {
        id: "audio",
        title: "旁白与卡点音效",
        description: "合成产品旁白或搜索 Whoosh/Click 转场音效卡准视觉节拍",
        actionLabel: "配音 / 音效",
        quickAction: "open-tts",
      },
      {
        id: "qa_export",
        title: "4×2 审片与 4K 导出",
        description: "生成 8 帧拼图检查文字可读性与安全边距，通过后导出 4K 成片",
        actionLabel: "审片 / 导出",
        quickAction: "open-export",
      },
    ],
    curatedSkills: [
      {
        name: "video-shotcraft",
        repo: "Vincentwei1021/video-shotcraft",
        url: "https://github.com/Vincentwei1021/video-shotcraft",
        role: "产品宣传片总导演",
        highlights: "124 张电影感产品镜头卡、真实页面抓取、节拍卡点与音效对齐、剪映导出工作流",
      },
      {
        name: "demo-clip-storyboard",
        repo: "pm-claude-skills",
        url: "https://github.com/search?q=demo-clip-storyboard+SKILL.md",
        role: "20 秒发布会分镜",
        highlights: "专注 2 秒强钩子、前后对比框架与精确时间戳分镜清单",
      },
      {
        name: "remotion-dev/skills",
        repo: "remotion-dev/skills",
        url: "https://github.com/remotion-dev/skills",
        role: "Remotion 官方规范",
        highlights: "官方 React 视频合成、弹簧缓动与音频同步最佳实践",
      },
      {
        name: "motion-design + sound-design",
        repo: "内置通用底座",
        url: "https://github.com/zhehenmiao/agent-video-studio",
        role: "缓动与音效品味",
        highlights: "统一贝塞尔曲线、弹簧参数、-14 LUFS 响度与 4×2 视觉自检循环",
      },
    ],
    agentPromptSample:
      "请先读取本工作台的 /skills/product-promo.md 导演手册，用 workflow_create_project 创建「软件宣传片」工程，抓取目标产品首页 2x 截图与核心按钮坐标，编排 15 秒高燃宣传片并实时推进每个工作流步骤。",
  },
  {
    id: "talking-head",
    name: "口播 / 知识科普解说工作流",
    shortName: "口播科普",
    tagline: "声画字级同步 + 七层反 PPT 分幕 + 圆形画中画",
    description:
      "专为知识博主、科技解说与播客口播打造：以声音和字级时间戳为绝对时间锚点，贯彻「一个节拍一个主角、说完即让位」的反 PPT 原则，配以圆形画中画、荧光笔摘录、金句卡与同步字幕。",
    accentFrom: "#ec4899",
    accentTo: "#8b5cf6",
    recommendedResolution: { width: 1920, height: 1080, label: "16:9 横屏 / 9:16 竖屏" },
    skillPath: "/skills/talking-head.md",
    recommendedCards: [
      "host-pip-overlay",
      "word-sync-subtitles",
      "highlighter-annotation",
      "callout-quote-card",
      "comparison-split-card",
      "chat-bubble-dialog",
      "audio-spectrum-bars",
      "lower-third-badge",
      "chapter-title-card",
    ],
    steps: [
      {
        id: "script",
        title: "口播稿与钩子",
        description: "首句抛冲突或数字钩子，按语义段落切分节奏（拒绝一句一图堆砌）",
        actionLabel: "去合成配音",
        quickAction: "open-tts",
      },
      {
        id: "voice",
        title: "配音 / 字级时间戳",
        description: "用 Edge-TTS / BreezeBlue 合成，或用 Whisper 给真人录音对齐字级字幕",
        actionLabel: "配音与字幕",
        quickAction: "open-tts",
      },
      {
        id: "visuals",
        title: "反 PPT 画面分幕",
        description: "搭配圆形画中画、荧光笔摘录、对比卡与对话气泡响应关键语义拍",
        actionLabel: "添加口播卡",
        quickAction: "open-cards",
      },
      {
        id: "polish",
        title: "B-Roll 与音频润色",
        description: "补充免版权空镜、频谱条、人物名牌与 BGM 淡入淡出包络",
        actionLabel: "搜免版权素材",
        quickAction: "open-stock",
      },
      {
        id: "qa_export",
        title: "审片 / 导出或进剪映",
        description: "4×2 拼图核对字幕不遮挡主视觉，直接导出成片或一键生成剪映草稿",
        actionLabel: "导出 / 进剪映",
        quickAction: "open-export",
      },
    ],
    curatedSkills: [
      {
        name: "video-talkcraft",
        repo: "Vincentwei1021/video-talkcraft",
        url: "https://github.com/Vincentwei1021/video-talkcraft",
        role: "口播解说总导演",
        highlights: "口播稿 → 字级时间戳 → SHOTBOOK 七层反 PPT 分镜系统与 Apple 极简视觉语言",
      },
      {
        name: "talking-head-video",
        repo: "Vibetool/talking-head-video",
        url: "https://github.com/Vibetool/talking-head-video",
        role: "真人画中画编排",
        highlights: "自拍口播自动切换全屏/圆形画中画、叠加知识信息卡与烧录高亮字幕",
      },
      {
        name: "video-podcast-maker",
        repo: "Agents365-ai/video-podcast-maker",
        url: "https://github.com/Agents365-ai/video-podcast-maker",
        role: "播客视频化",
        highlights: "长文案/播客一键转配音、同步字幕、声浪可视化与背景音乐混音",
      },
      {
        name: "video-use",
        repo: "browser-use/video-use",
        url: "https://github.com/browser-use/video-use",
        role: "自动粗剪与字幕",
        highlights: "口水词裁剪、音频淡入淡出与程序化动效叠层思路",
      },
    ],
    agentPromptSample:
      "请先读取 /skills/talking-head.md 导演手册，创建「口播科普」工程：先调用 tts_synthesize 合成中文口播并生成精准字级字幕，再严格按语义节拍编排画中画、荧光笔摘录与同步字幕，最后做 4×2 审片。",
  },
  {
    id: "data-story",
    name: "数据故事 / 硬核科普工作流",
    shortName: "数据硬核科普",
    tagline: "动态图表 + 公式/架构推导板 + 3D/HTML 沙盒动画",
    description:
      "专为财报解读、论文拆解、算法/数学原理与行业榜单视频打造：融合 3Blue1Brown 黑板推导美学、动态折线/柱状/环形图表以及零编译 HTML/Canvas/SVG 沙盒动画。",
    accentFrom: "#10b981",
    accentTo: "#22d3ee",
    recommendedResolution: { width: 1920, height: 1080, label: "16:9 4K 高清图表" },
    skillPath: "/skills/data-story.md",
    recommendedCards: [
      "line-trend-chart",
      "formula-step-board",
      "bar-chart-animated",
      "donut-metric-ring",
      "kpi-counter-card",
      "timeline-milestone",
      "code-terminal-typer",
      "custom-html-card",
      "comparison-split-card",
    ],
    steps: [
      {
        id: "data_brief",
        title: "事实与数据核验",
        description: "整理核心数字、趋势曲线、推导公式或架构演进节点，建立事实红线",
        actionLabel: "看数据卡片",
        quickAction: "open-cards",
      },
      {
        id: "charts",
        title: "图表与公式板编排",
        description: "组合动态折线趋势图、公式推导板、柱状榜单、环形占比与大号 KPI",
        actionLabel: "添加数据卡",
        quickAction: "open-cards",
      },
      {
        id: "sandbox",
        title: "可选 3D/SVG 沙盒",
        description: "遇到特殊可视化/粒子/机制演示时，用自定义 HTML/SVG 沙盒卡零编译实现",
        actionLabel: "使用沙盒卡",
        quickAction: "open-cards",
      },
      {
        id: "narration",
        title: "解说配音与标尺对齐",
        description: "生成清晰沉稳的解说配音并添加数据弹出 Chime 音效锚点",
        actionLabel: "合成解说",
        quickAction: "open-tts",
      },
      {
        id: "qa_export",
        title: "4K 锐利矢量导出",
        description: "通过 4×2 拼图核查坐标轴数字清晰度，导出 4K H.265 或透明 WebM",
        actionLabel: "4K 导出",
        quickAction: "open-export",
      },
    ],
    curatedSkills: [
      {
        name: "manim-skill",
        repo: "vumichien/manim-skill",
        url: "https://github.com/vumichien/manim-skill",
        role: "3Blue1Brown 推导美学",
        highlights: "把论文、数学与系统架构拆成「逐步高亮推导 + 视觉焦点引导」的叙事节奏",
      },
      {
        name: "web-sims",
        repo: "内置物理/3D模拟技能",
        url: "https://github.com/zhehenmiao/agent-video-studio",
        role: "HTML/Canvas/3D 沙盒",
        highlights: "纯时间函数 render(t) 粒子/机制动画规范，无缝对接本站 custom-html-card",
      },
      {
        name: "claude-remotion-kickstart",
        repo: "jhartquist/claude-remotion-kickstart",
        url: "https://github.com/jhartquist/claude-remotion-kickstart",
        role: "代码与图表模板",
        highlights: "程序化数据幻灯片、代码块高亮与时间线组件编排范式",
      },
    ],
    agentPromptSample:
      "请先读取 /skills/data-story.md 导演手册，创建「数据硬核科普」工程：用 formula-step-board 讲清核心原理，用 line-trend-chart 和 bar-chart-animated 展示关键数据增长，配中文解说与同步字幕。",
  },
  {
    id: "ai-drama",
    name: "AI 剧情短片 / 漫剧混剪工作流",
    shortName: "AI 剧情短片",
    tagline: "剧本角色定妆 + 关键帧生图 + Seedance/Kling/Veo 运镜拼剪",
    description:
      "专为 AI 微电影、漫剧、故事短片与视觉概念片打造：先锁定剧本与角色画风，再通过 Gemini/OpenAI 生成一致性关键帧、异步调用 Seedance/Kling/Veo 生成镜头视频，最后用 2.39:1 电影宽银幕与分镜卡拼剪成片。",
    accentFrom: "#f59e0b",
    accentTo: "#ef4444",
    recommendedResolution: { width: 1920, height: 1080, label: "16:9 电影宽银幕 / 9:16 竖屏漫剧" },
    skillPath: "/skills/ai-drama.md",
    recommendedCards: [
      "cinematic-letterbox-scene",
      "storyboard-shot-frame",
      "chapter-title-card",
      "chat-bubble-dialog",
      "callout-quote-card",
      "word-sync-subtitles",
      "outro-cta-card",
    ],
    steps: [
      {
        id: "script_cast",
        title: "剧本与视觉圣经",
        description: "确定剧情三幕结构、角色外貌锚定词、色调光影与镜头清单",
        actionLabel: "查看分镜卡",
        quickAction: "open-cards",
      },
      {
        id: "keyframes",
        title: "AI 生图定妆与关键帧",
        description: "用 Gemini / OpenAI 生图快速生成角色定妆照与关键分镜底图入库",
        actionLabel: "AI 生图",
        quickAction: "open-ai-image",
      },
      {
        id: "broll_gen",
        title: "AI 批量生视频",
        description: "带运镜/光影提示词提交 Seedance / Kling / Veo 异步任务并自动回调入库",
        actionLabel: "AI 生视频",
        quickAction: "open-ai-video",
      },
      {
        id: "assemble",
        title: "电影宽银幕拼剪配音",
        description: "用 2.39:1 宽银幕镜头卡、漫剧分镜卡叠加对白配音（如 BreezeBlue 情感配音）与环境音效",
        actionLabel: "角色配音",
        quickAction: "open-tts",
      },
      {
        id: "qa_export",
        title: "连贯性审片与导出",
        description: "用 4×2 拼图检查角色一致性和节奏张力，导出成片或转剪映继续调色",
        actionLabel: "审片 / 导出",
        quickAction: "open-export",
      },
    ],
    curatedSkills: [
      {
        name: "drama-skills",
        repo: "zenstory-ai/drama-skills",
        url: "https://github.com/zenstory-ai/drama-skills",
        role: "AI 短剧与漫剧管线",
        highlights: "12 模块全链路：剧本拆解 → 角色视觉设定 → 逐镜分镜表 → 生成队列管理",
      },
      {
        name: "visual-skills/video",
        repo: "内置 AI 视频导演技能",
        url: "https://github.com/zhehenmiao/agent-video-studio",
        role: "Veo/Kling/Seedance 导演",
        highlights: "镜头语言、灯光调度、角色连贯性提示词公式与前 3 秒留存率审计",
      },
      {
        name: "video-storyboard",
        repo: "ai-agent-camp",
        url: "https://github.com/search?q=video-storyboard+SKILL.md",
        role: "视觉分镜预演",
        highlights: "先以静态关键帧拼出完整动态故事板（Animatic），确认节奏后再烧视频算力",
      },
    ],
    agentPromptSample:
      "请先读取 /skills/ai-drama.md 导演手册，创建「AI 剧情短片」工程：先用 storyboard-shot-frame 搭出 4 镜故事板预演，调用 ai_generate_image 生成关键帧并用 cinematic-letterbox-scene 配 BreezeBlue 情感旁白拼成电影感短片。",
  },
  {
    id: "freeform",
    name: "自由画布工作台",
    shortName: "自由画布",
    tagline: "全量 29 张动效卡 + 任意多轨自由混剪",
    description:
      "不受特定模板约束的开放式多轨剪辑模式，适合跨界混剪、单镜头实验或完全自定义的 Agent 程序化创作。",
    accentFrom: "#6366f1",
    accentTo: "#a855f7",
    recommendedResolution: { width: 1920, height: 1080, label: "任意自定义分辨率（最高 4K）" },
    skillPath: "/skill.md",
    recommendedCards: [],
    steps: [
      {
        id: "compose",
        title: "自由编排轨道与卡片",
        description: "从全量 29 张动效卡或上传的实拍素材自由组合",
        actionLabel: "浏览全部卡片",
        quickAction: "open-cards",
      },
      {
        id: "media",
        title: "按需调用 AI 生产工具",
        description: "随时调用配音、2× 截图、免版权素材与 AI 生图生视频",
        actionLabel: "打开 AI 工具",
        quickAction: "open-tts",
      },
      {
        id: "qa_export",
        title: "审片与多格式导出",
        description: "支持 H.264 / H.265 4K / VP9 透明通道与剪映双模式草稿",
        actionLabel: "导出 / 自检",
        quickAction: "open-export",
      },
    ],
    curatedSkills: [
      {
        name: "agent-video-studio (总手册)",
        repo: "zhehenmiao/agent-video-studio",
        url: "https://github.com/zhehenmiao/agent-video-studio",
        role: "全能 MCP 工作台",
        highlights: "38 个 MCP 工具 + 29 张动效卡 + 人工锁保护 + 4K 本机 Worker + 剪映双模式导出",
      },
    ],
    agentPromptSample:
      "请连接本工作台 MCP，按我的创意自由组合动效卡与素材，完成后做一次 4×2 拼图自检。",
  },
];

export const WORKFLOW_MAP: Record<WorkflowId, WorkflowDefinition> = Object.fromEntries(
  WORKFLOW_CATALOG.map((w) => [w.id, w]),
) as Record<WorkflowId, WorkflowDefinition>;

export function getWorkflowDefinition(workflowId?: string | null): WorkflowDefinition {
  if (workflowId && workflowId in WORKFLOW_MAP) {
    return WORKFLOW_MAP[workflowId as WorkflowId];
  }
  return WORKFLOW_MAP.freeform;
}

export function createInitialWorkflowState(
  workflowId: WorkflowId,
  brief = "",
): WorkflowState {
  const def = getWorkflowDefinition(workflowId);
  const steps: WorkflowState["steps"] = {};
  def.steps.forEach((s, idx) => {
    steps[s.id] = idx === 0 ? "in_progress" : "pending";
  });
  return {
    workflowId: def.id,
    brief,
    steps,
  };
}
