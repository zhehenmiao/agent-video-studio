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

export type WorkflowProductionMode =
  | "code-first"
  | "hybrid"
  | "ai-video-first"
  | "footage-code";

export interface WorkflowDefinition {
  id: WorkflowId;
  name: string;
  shortName: string;
  tagline: string;
  description: string;
  productionMode: WorkflowProductionMode;
  productionBadge: string;
  productionRatio: string;
  productionGuidance: string;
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
    tagline: "真实网页 2× 抓图 + HyperFrames 3D 展示舞台 + FFmpeg 鼓点混音",
    description:
      "专为 SaaS、桌面软件、开源项目与发布会短片打造：先用无头浏览器抓取 2× 高清页面与 DOM 坐标，再由 AI 用 HyperFrames 编排 3D 浏览器舞台、光标聚光灯与 KPI 动效，自动跑护栏质检并经 FFmpeg -14 LUFS 混音输出 4K 成片。",
    productionMode: "code-first",
    productionBadge: "代码为主 · 少量混合",
    productionRatio: "HyperFrames 代码 80% + AI 空镜 20%",
    productionGuidance:
      "2× 真实界面、聚光灯点击、能力墙与片尾必须用 HyperFrames 代码保清晰；仅开头 0–3 秒宏大科技空镜可搭配 Google Flow / Kling 提档次。",
    accentFrom: "#3b82f6",
    accentTo: "#06b6d4",
    recommendedResolution: { width: 1920, height: 1080, label: "16:9 横屏（支持 2K / 4K）" },
    skillPath: "/skills/product-promo.md",
    recommendedCards: [
      "2× 真实网页 3D 浏览器舞台",
      "DOM 坐标聚光灯 + 光标点击波纹",
      "2 秒单主体大字强钩子",
      "发牌式错峰能力矩阵卡",
      "代码终端打字机演示",
      "动态增长 KPI 与柱状图",
      "发布会定格片尾 CTA",
    ],
    steps: [
      {
        id: "brief",
        title: "产品卖点定调",
        description: "确定 2 秒开场钩子、3 个核心功能演示点与目标网址",
        actionLabel: "召唤 AI 导演",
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
        title: "HyperFrames 画面编排",
        description: "由 AI 编写确定性 HTML+GSAP 分幕动效并自动通过护栏质检",
        actionLabel: "让 AI 编排",
        quickAction: "open-cards",
      },
      {
        id: "audio",
        title: "配音与 FFmpeg 鼓点混音",
        description: "合成产品旁白、上传 BGM 提取鼓点并交由 FFmpeg 独立防爆音混音",
        actionLabel: "配音 / 音效",
        quickAction: "open-tts",
      },
      {
        id: "qa_export",
        title: "4×2 审片与 4K 导出",
        description: "生成 8 帧拼图检查文字可读性与安全边距，通过后一键导出 1080p/2K/4K",
        actionLabel: "审片 / 导出",
        quickAction: "open-export",
      },
    ],
    curatedSkills: [
      {
        name: "hyperframes + registry",
        repo: "heygen-com/hyperframes",
        url: "https://github.com/heygen-com/hyperframes",
        role: "零编译 HyperFrames 底座",
        highlights: "官方 HTML/CSS/暂停态 GSAP 渲染契约 + 450+ 组件动效配方，100% 确定性 4K 导出",
      },
      {
        name: "video-shotcraft",
        repo: "Vincentwei1021/video-shotcraft",
        url: "https://github.com/Vincentwei1021/video-shotcraft",
        role: "产品宣传片总导演",
        highlights: "真实页面 2× 抓取、DOM 聚光灯标注、发牌式加速隐喻与返工判例库",
      },
      {
        name: "demo-clip-storyboard",
        repo: "pm-claude-skills",
        url: "https://github.com/search?q=demo-clip-storyboard+SKILL.md",
        role: "20 秒发布会分镜",
        highlights: "专注 2 秒强钩子、前后对比框架与精确时间戳分镜清单",
      },
      {
        name: "motion-design + sound-design",
        repo: "内置通用底座",
        url: "https://github.com/zhehenmiao/agent-video-studio",
        role: "缓动与 FFmpeg 混音",
        highlights: "统一 GSAP 缓动曲线、≥30ms 防爆音淡入淡出、-14 LUFS 响度与 4×2 视觉自检",
      },
    ],
    agentPromptSample:
      "请先读取本工作台的 /skills/product-promo.md 融合导演手册，用 workflow_create_project 创建「软件宣传片」工程，抓取目标产品首页 2x 截图与核心按钮坐标，用 composition_set 编写 15 秒 HyperFrames 高燃宣传片并自动通过护栏质检。",
  },
  {
    id: "talking-head",
    name: "口播 / 知识科普解说工作流",
    shortName: "口播科普",
    tagline: "声画字级同步 + 七层反 PPT 分幕 + 圆形画中画",
    description:
      "专为知识博主、科技解说与播客口播打造：以声音和字级时间戳为绝对时间锚点，贯彻「一个节拍一个主角、说完即让位」的反 PPT 原则，配以圆形画中画、荧光笔摘录、金句卡与同步字幕。",
    productionMode: "code-first",
    productionBadge: "代码包装 + 实拍/空镜",
    productionRatio: "HyperFrames 代码 80% + 实拍/AI 空镜 20%",
    productionGuidance:
      "反 PPT 信息卡、荧光笔划重点、字幕与去气口全交由代码与 FFmpeg；抽象概念段落可用 Flow/Veo 垫 3–5 秒意境 B-Roll。",
    accentFrom: "#ec4899",
    accentTo: "#8b5cf6",
    recommendedResolution: { width: 1920, height: 1080, label: "16:9 横屏 / 9:16 竖屏" },
    skillPath: "/skills/talking-head.md",
    recommendedCards: [
      "圆形主讲人画中画 + 人物名牌",
      "顶层安全区同步高亮字幕",
      "荧光笔划重点金句幕",
      "左右新旧方案对比幕",
      "问答气泡反转幕",
      "拼贴 / 财经深度解说风格",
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
        actionLabel: "让 AI 编幕",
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
        name: "b-roll-skills + cangshu-koubo",
        repo: "iart-ai/motion-skills + QQTangBa/cangshu-koubo-video-skills",
        url: "https://github.com/iart-ai/motion-skills",
        role: "B-Roll 节奏护栏与中文删前保后",
        highlights: "纯人脸不超 8 秒、全屏 B-Roll 维持 3–8 秒、绝不遮脸，中文重说自动删前保后与关键词智能划重点",
      },
      {
        name: "ffmpeg-skill (15.3k★)",
        repo: "kajisho5/ffmpeg-skill",
        url: "https://github.com/kajisho5/ffmpeg-skill",
        role: "智能去气口与本地剪辑",
        highlights: "带 0.18s 自然呼吸边距的静音自动切除（audio_trim_silences）与 EBU R128 响度校验",
      },
    ],
    agentPromptSample:
      "请先读取 /skills/talking-head.md 融合导演手册，创建「口播科普」工程：先调用 tts_synthesize 合成中文口播并自动加入 FFmpeg 音轨与字级字幕，再用 composition_set 编写反 PPT 的 HyperFrames 分幕画面并通过护栏质检。",
  },
  {
    id: "data-story",
    name: "数据故事 / 硬核科普工作流",
    shortName: "数据硬核科普",
    tagline: "动态 SVG 图表 + 公式/架构推导板 + 纯时间函数 Canvas 沙盒",
    description:
      "专为财报解读、论文拆解、算法/数学原理与行业榜单视频打造：融合 3Blue1Brown 黑板推导美学、HyperFrames 动态 SVG 折线/柱状/环形图表以及零编译 Canvas/3D 确定性动画。",
    productionMode: "code-first",
    productionBadge: "纯代码生成（推荐）",
    productionRatio: "HyperFrames / SVG / Canvas 代码 95%",
    productionGuidance:
      "公式推导、动态图表与坐标数字必须 100% 确定性代码直出，杜绝 AI 幻觉错数，原生 4K 矢量锐利且零抽卡成本。",
    accentFrom: "#10b981",
    accentTo: "#22d3ee",
    recommendedResolution: { width: 1920, height: 1080, label: "16:9 4K 矢量锐利图表" },
    skillPath: "/skills/data-story.md",
    recommendedCards: [
      "3Blue1Brown 渐进公式推导板",
      "SVG 描边动态折线趋势图",
      "多主体竞速柱状榜单",
      "环形占比与大号滚动 KPI",
      "演进时间线里程碑",
      "纯时间函数 Canvas 机制模拟",
    ],
    steps: [
      {
        id: "data_brief",
        title: "事实与数据核验",
        description: "整理核心数字、趋势曲线、推导公式或架构演进节点，建立事实红线",
        actionLabel: "告知 AI 导演",
        quickAction: "open-cards",
      },
      {
        id: "charts",
        title: "SVG 图表与推导板编排",
        description: "由 AI 编写动态折线图、公式推导板、柱状榜单与滚动 KPI 动效",
        actionLabel: "让 AI 生成",
        quickAction: "open-cards",
      },
      {
        id: "sandbox",
        title: "可选 Canvas/SVG 机制模拟",
        description: "遇到特殊可视化/粒子/机制演示时，用 window.__hfSeek(t) 纯时间函数实现",
        actionLabel: "定制模拟",
        quickAction: "open-cards",
      },
      {
        id: "narration",
        title: "解说配音与 FFmpeg 混音",
        description: "生成清晰沉稳的解说配音并添加数据弹出音效走 FFmpeg 独立混音",
        actionLabel: "合成解说",
        quickAction: "open-tts",
      },
      {
        id: "qa_export",
        title: "4K 锐利矢量导出",
        description: "通过 4×2 拼图核查坐标轴数字清晰度，一键导出 4K H.265 或透明 WebM",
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
        highlights: "纯时间函数 window.__hfSeek(t) 粒子与机制动画规范，4K 零闪烁渲染",
      },
      {
        name: "style-sampling",
        repo: "heygen-com/hyperframes",
        url: "https://github.com/heygen-com/hyperframes",
        role: "爆款科普/财经语法",
        highlights: "融合拼贴解说、财经深度拆解与扁平动画科普的视觉节奏与版式规范",
      },
    ],
    agentPromptSample:
      "请先读取 /skills/data-story.md 融合导演手册，创建「数据硬核科普」工程：用 composition_set 编写渐进公式推导板与动态 SVG 折线/柱状图，配中文解说与同步字幕，自动通过护栏质检。",
  },
  {
    id: "ai-drama",
    name: "AI 剧情短片 / 漫剧混剪工作流",
    shortName: "AI 剧情短片",
    tagline: "剧本角色定妆 + 关键帧生图 + Seedance/Kling/Veo 运镜拼剪",
    description:
      "专为 AI 微电影、漫剧、故事短片与视觉概念片打造：先锁定剧本与角色画风，再通过 Gemini/OpenAI 生成一致性关键帧、异步调用 Seedance/Kling/Veo 生成镜头视频，最后用 2.39:1 电影宽银幕与分镜卡拼剪成片。",
    productionMode: "ai-video-first",
    productionBadge: "AI 生视频为主 + 代码总装",
    productionRatio: "Google Flow / Seedance / Kling 80% + 代码总装 20%",
    productionGuidance:
      "角色演戏、微表情与电影运镜交由 Google Flow（Ingredients 锁脸 + 首尾帧）或 Seedance/Kling；本工作台负责前期省钱故事板预演、2.39:1 遮幅、双语字幕与 FFmpeg 混音。",
    accentFrom: "#f59e0b",
    accentTo: "#ef4444",
    recommendedResolution: { width: 1920, height: 1080, label: "16:9 电影宽银幕 / 9:16 竖屏漫剧" },
    skillPath: "/skills/ai-drama.md",
    recommendedCards: [
      "2.39:1 电影宽银幕黑遮幅",
      "静态关键帧 Animatic 故事板预演",
      "GSAP 缓慢推拉摇移电影运镜",
      "Seedance / Kling / Veo 动态镜头合成",
      "电影级双语台词与情感旁白",
    ],
    steps: [
      {
        id: "script_cast",
        title: "剧本与视觉圣经",
        description: "确定剧情三幕结构、角色外貌锚定词、色调光影与镜头清单",
        actionLabel: "告知 AI 导演",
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
        name: "generate-comic-drama-video",
        repo: "niuhuoshan/generate-comic-drama-video",
        url: "https://github.com/niuhuoshan/generate-comic-drama-video",
        role: "HyperFrames 漫剧与防烧钱双检",
        highlights: "原生基于 HyperFrames 合成漫剧，先锁剧本与风格锚点经用户确认后再调生图/生视频 API，避免废卡烧钱",
      },
    ],
    agentPromptSample:
      "请先读取 /skills/ai-drama.md 融合导演手册，创建「AI 剧情短片」工程：先调用 ai_generate_image 生成 4 镜关键帧，用 HyperFrames 2.39:1 电影宽银幕 + GSAP 推拉运镜搭好故事板预演，并配 BreezeBlue 情感旁白走 FFmpeg 独立混音。",
  },
  {
    id: "short-viral",
    name: "竖屏爆款 / 电商带货工作流",
    shortName: "竖屏爆款/带货",
    tagline: "9:16 国内平台安全区 + 前 3 秒强钩子 + 折扣动效与批量变量变体",
    description:
      "专为抖音、视频号、小红书、TikTok 与电商 SKU 带货打造：默认 1080×1920 竖屏并严格避开右侧点赞栏与底部文案安全区，融合 2–3 秒视觉打断留存语法、价格划线折扣爆弹、卡拉 OK 重点字幕与 Hypit {{变量槽}} 一键批量出新商品变体。",
    productionMode: "hybrid",
    productionBadge: "50/50 黄金混合流",
    productionRatio: "Google Flow / Kling 商品大片 50% + HyperFrames 营销包装 50%",
    productionGuidance:
      "底层物理质感画面（拉丝、喷雾、试穿）交由 Flow Ingredients / Kling；严禁让 AI 画字和价格——所有卖点、原价划线、¥99 弹跳价与安全区字幕全靠代码叠层 + 变量槽批量换 SKU。",
    accentFrom: "#f97316",
    accentTo: "#ec4899",
    recommendedResolution: { width: 1080, height: 1920, label: "9:16 竖屏（抖音 / 小红书 / 视频号）" },
    skillPath: "/skills/short-viral.md",
    recommendedCards: [
      "前 3 秒防划走冲突大字钩子",
      "9:16 抖音/小红书安全区卡拉OK字幕",
      "商品主图 3D 浮现 + 卖点标签",
      "原价划线 + 限时特惠倒计时爆弹",
      "每 2.5 秒视觉打断（Pattern Interrupt）",
      "Hypit {{变量槽}} 批量换 SKU 模板",
    ],
    steps: [
      {
        id: "hook_offer",
        title: "单点钩子与卖点定调",
        description: "贯彻「一条视频只打一个核心结论 / 卖点」，确定前 3 秒防划走话术与核心利益点",
        actionLabel: "告知 AI 导演",
        quickAction: "open-cards",
      },
      {
        id: "assets_sku",
        title: "商品图 / 实拍素材入库",
        description: "上传商品实拍图、产品截图或由 AI 生图补齐高质感主视觉",
        actionLabel: "AI 生图 / 素材",
        quickAction: "open-ai-image",
      },
      {
        id: "compose_916",
        title: "9:16 安全区爆款编排",
        description: "避开顶 150px / 右 150px / 底 380px 平台遮挡，编排高频视觉打断与 {{变量槽}} 模板",
        actionLabel: "让 AI 编排",
        quickAction: "open-cards",
      },
      {
        id: "voice_beats",
        title: "快节奏配音、去气口与鼓点",
        description: "合成利落口播或给实拍素材一键去气口，提取 BGM 鼓点做强卡点",
        actionLabel: "配音与去气口",
        quickAction: "open-tts",
      },
      {
        id: "qa_export",
        title: "竖屏安全区审片与导出",
        description: "4×2 抽帧确认点赞栏与底部不遮挡文字，导出 9:16 成片或改变量批量产变体",
        actionLabel: "审片 / 导出",
        quickAction: "open-export",
      },
    ],
    curatedSkills: [
      {
        name: "motion-skills (tiktok + ecommerce)",
        repo: "iart-ai/motion-skills (2.8k★)",
        url: "https://github.com/iart-ai/motion-skills",
        role: "竖屏留存与电商动效",
        highlights: "9:16 单一结论契约、每 2–3s 视觉打断、卡拉OK字幕、价格划线折扣与批量 SKU 生成法",
      },
      {
        name: "speclip-skills (portrait safe zone)",
        repo: "linyqh/speclip-skills",
        url: "https://github.com/linyqh/speclip-skills",
        role: "国内竖屏平台安全区",
        highlights: "抖音/小红书/视频号精确避让像素边界（顶≥150px/右≥150px/底≥380px）与竖屏折行规范",
      },
      {
        name: "hypit 变量模板复刻",
        repo: "hypit-ai/hypit",
        url: "https://github.com/hypit-ai/hypit",
        role: "批量同款 SKU 变体",
        highlights: "将商品标题、原价、现价与主图抽成 {{变量槽}}，左侧填表即可秒出下一款商品视频",
      },
    ],
    agentPromptSample:
      "请先读取 /skills/short-viral.md 融合导演手册，创建 1080x1920 竖屏「竖屏爆款/带货」工程：严格遵守抖音/小红书安全区，用 HyperFrames 编排 15 秒前 3 秒强钩子 + 价格划线特惠动画，并把商品名、原价、现价、主色抽成 variables 变量槽。",
  },
  {
    id: "video-recap",
    name: "影视解说 / 混剪二创工作流",
    shortName: "影视解说/混剪",
    tagline: "FFmpeg 自动拉片拆镜 + 倒叙悬念叙事 + 原片字幕避让 + 剪映草稿交付",
    description:
      "专为电影解说、短剧二创、热点长视频混剪与深度拉片打造：先用 FFmpeg 自动拆解原片镜头与鼓点，再用倒叙悬念重构解说与原声穿插节拍表，自动做底部原片字幕避让与 -14 LUFS/-1.0 dBTP 混音，支持直出成片或一键导出剪映草稿继续精修。",
    productionMode: "footage-code",
    productionBadge: "原片素材 + 代码/FFmpeg 包装",
    productionRatio: "已有原片 + FFmpeg 拆镜去气口 + 代码遮字幕 100%",
    productionGuidance:
      "直接使用原片或短剧素材，无需额外烧额度生视频；通过本台自动拆镜、去气口、2.39:1 遮幅消原片硬字幕并支持一键进剪映精修。",
    accentFrom: "#eab308",
    accentTo: "#f43f5e",
    recommendedResolution: { width: 1920, height: 1080, label: "16:9 宽银幕解说 / 9:16 竖屏短剧解说" },
    skillPath: "/skills/video-recap.md",
    recommendedCards: [
      "FFmpeg 自动拉片分镜编号表",
      "开场 3 秒高能倒叙悬念钩子",
      "2.39:1 宽银幕解说与章节进度条",
      "原片硬字幕底部安全遮罩区",
      "解说词 + 原片原声穿插混音",
      "剪映专业版多轨草稿无缝交付",
    ],
    steps: [
      {
        id: "ingest_breakdown",
        title: "上传原片与自动拉片拆镜",
        description: "上传原片或参考视频，点击「拆镜」自动切出镜头时间点与分镜编号拼图",
        actionLabel: "上传并拆镜",
        quickAction: "open-cards",
      },
      {
        id: "narrative_script",
        title: "倒叙悬念重构与节拍表",
        description: "由 AI 编写「高能倒叙开场 → 冲突推进 → 留白悬念」解说稿并标出保留原声高光句",
        actionLabel: "让 AI 写稿",
        quickAction: "open-cards",
      },
      {
        id: "dubbing_trim",
        title: "情感解说配音与气口清理",
        description: "用 BreezeBlue / Edge-TTS 合成磁性解说音，必要时对录音做智能去气口",
        actionLabel: "合成解说配音",
        quickAction: "open-tts",
      },
      {
        id: "compose_recap",
        title: "HyperFrames 混剪包装与遮字幕",
        description: "编排原片画面切点、顶部/底部电影遮幅（顺带遮挡原片硬字幕）、章节条与同步解说字幕",
        actionLabel: "让 AI 编排",
        quickAction: "open-cards",
      },
      {
        id: "qa_jianying",
        title: "响度审片 / 导出或进剪映",
        description: "4×2 抽帧核查原片字幕无重影，-14 LUFS 导出 MP4 或一键生成剪映草稿精调",
        actionLabel: "导出 / 进剪映",
        quickAction: "open-export",
      },
    ],
    curatedSkills: [
      {
        name: "video-recap-skills",
        repo: "zenstory-ai/video-recap-skills (~600★)",
        url: "https://github.com/zenstory-ai/video-recap-skills",
        role: "影视解说全链路总控",
        highlights: "拉片看图 → 悬念叙事节拍表 → 解说/原声穿插 → -1.0 dBTP 响度质检 → 剪映草稿交付",
      },
      {
        name: "speclip-skills (drama commentary)",
        repo: "linyqh/speclip-skills",
        url: "https://github.com/linyqh/speclip-skills",
        role: "短剧解说与字幕避让",
        highlights: "短剧解说节奏结构、原片字幕遮罩避重影与横竖屏安全区布局",
      },
      {
        name: "ffmpeg-skill (15.3k★)",
        repo: "kajisho5/ffmpeg-skill",
        url: "https://github.com/kajisho5/ffmpeg-skill",
        role: "精准切镜与去气口",
        highlights: "自动静音切除、帧级切点对齐与 EBU R128 专业响度校准",
      },
    ],
    agentPromptSample:
      "请先读取 /skills/video-recap.md 融合导演手册，创建「影视解说/混剪」工程：先对上传的原片调 reference_analyze_video 拉片拆镜，按倒叙悬念结构写解说稿并配音，再用 HyperFrames 编排带电影遮幅与防重影字幕的解说成片。",
  },
  {
    id: "freeform",
    name: "自由导演审片台",
    shortName: "自由创作",
    tagline: "纯 HyperFrames 无限创意画布 + 3 大防翻车护栏",
    description:
      "不受特定模板约束的开放式 AI 导演创作模式，支持跨界混剪、复刻爆款参考视频（Reverse Any Video）或完全自定义的 HTML/GSAP/Canvas 动效实验。",
    productionMode: "hybrid",
    productionBadge: "纯代码 / 混合流自由组合",
    productionRatio: "按创意自由搭配 HyperFrames + AI 视频 + FFmpeg",
    productionGuidance:
      "可纯代码秒出动效，也可把 Google Flow / Kling / Seedance 抽好的 MP4 拖进素材箱做最终总装、字幕与 4K 混音。",
    accentFrom: "#6366f1",
    accentTo: "#a855f7",
    recommendedResolution: { width: 1920, height: 1080, label: "1080p / 2K / 4K 任意分辨率" },
    skillPath: "/skill.md",
    recommendedCards: [],
    steps: [
      {
        id: "compose",
        title: "自然语言指挥 AI 画面",
        description: "直接告诉 AI 导演你的创意或上传参考素材，由 HyperFrames 秒出预览",
        actionLabel: "打开 AI 导演",
        quickAction: "open-cards",
      },
      {
        id: "media",
        title: "按需调用 AI 生产与 FFmpeg 混音",
        description: "随时调用配音、2× 截图、BGM 鼓点提取、免版权素材与 AI 生图生视频",
        actionLabel: "打开 AI 工具",
        quickAction: "open-tts",
      },
      {
        id: "qa_export",
        title: "护栏审片与多格式导出",
        description: "自动质检 + 4×2 拼图，一键导出 1080p/2K/4K MP4、透明 WebM 或剪映草稿",
        actionLabel: "导出 / 自检",
        quickAction: "open-export",
      },
    ],
    curatedSkills: [
      {
        name: "agent-video-studio v2.0 (总手册)",
        repo: "zhehenmiao/agent-video-studio",
        url: "https://github.com/zhehenmiao/agent-video-studio",
        role: "HyperFrames + 3 大护栏",
        highlights: "纯 HyperFrames 零编译底座 + 自动质检自修闭环 + FFmpeg -14 LUFS 独立混音 + 本机 4K Worker + 剪映双模式导出",
      },
      {
        name: "reverse-any-video",
        repo: "heygen-com/hyperframes",
        url: "https://github.com/heygen-com/hyperframes",
        role: "爆款视频复刻法",
        highlights: "按帧切点计算、图层分离重建与抽帧对照微调方法论",
      },
    ],
    agentPromptSample:
      "请连接本工作台 MCP，阅读 /skill.md 后按我的创意用 HyperFrames 编排画面，自动通过护栏质检并做一次 4×2 拼图自检。",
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
