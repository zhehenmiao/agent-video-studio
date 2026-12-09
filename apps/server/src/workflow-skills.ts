import {
  CARD_MAP,
  getWorkflowDefinition,
  WORKFLOW_CATALOG,
  type WorkflowId,
} from "@studio/schema";
import { config } from "./config.js";

const WORKFLOW_DIRECTOR_RULES: Record<WorkflowId, string> = {
  "product-promo": `## 导演心法（融合 video-shotcraft + demo-clip-storyboard + motion-design）

1. **2 秒开场钩子铁律**：前 60 帧必须用 \`chapter-title-card\` 抛出「一句直击痛点/成果的主标题」，字数控制在 12 字以内，禁止大段文字堆砌。
2. **先真抓图，再写镜头**：只要用户提供了目标网址，先调 \`capture_webpage\` 抓取 \`deviceScaleFactor: 2\` 的高清截图，并传入关键 CSS 选择器（如 \`h1\`, \`nav\`, \`button\`, \`.hero\`），拿到精确的 \`centerXPercent / centerYPercent\`。
3. **镜头节奏配方（15–30s 黄金结构）**：
   - **0–3s**：\`chapter-title-card\`（开场强钩子）
   - **3–7s**：\`browser-frame-showcase\` 或 \`webpage-scroll-tour\`（完整展示产品界面），并在高亮轨道叠加 \`spotlight-focus-callout\` 指向刚抓出的按钮坐标！
   - **7–11s**：\`card-wall-3d\` 或 \`code-terminal-typer\` 或 \`split-screen-dual\`（展示核心卖点矩阵/CLI 体验/前后对比）
   - **11–13s**：\`kpi-counter-card\` 或 \`bar-chart-animated\`（用真实指标佐证价值）
   - **13–15s**：\`outro-cta-card\`（品牌徽标 + 开源/官网地址定格收尾）
4. **节拍与音效**：在关键切换帧写入 \`markers_set\`，并用 \`sfx_search\` 搜索 \`whoosh\` / \`click\` / \`chime\` 音效通过 \`asset_import_url\` 导入对齐。
5. **收尾必做视觉自检**：调用 \`qa_render_contact_sheet\` 检查 8 帧文字对比度与边距，确认无误再调 \`render_mp4\`（4K 推荐 \`codec: "h265"\`）。`,

  "talking-head": `## 导演心法（融合 video-talkcraft + talking-head-video + video-podcast-maker）

1. **声音与字级时间戳是唯一时间锚点**：
   - 先用 \`tts_synthesize\`（Edge-TTS 免费免 Key 原生精确词级时间戳，或 BreezeBlue 声线设计/情感提示词）生成完整旁白并自动写入 \`project.captions\`；
   - 若用户已有真人录音/数字人音频，先上传后调 \`caption_transcribe_asset\`（Whisper）提取精准字级时间戳。
2. **七层反 PPT 铁律（拒绝机械“一句一图”）**：
   - 新视觉元素只在**语义段落边界**进场，每 3.5–5 秒换一幕；
   - **一个节拍只有一个视觉主角，说完就让位**，切忌把 3 张卡片同时叠在画面中间。
3. **典型分幕卡片组合**：
   - **破题钩子**：\`callout-quote-card\`（反常识观点 / 冲突数字）
   - **核心拆解**：\`highlighter-annotation\`（荧光笔划重点）或 \`chat-bubble-dialog\`（问答/反转对话）
   - **对比论证**：\`comparison-split-card\`（旧做法 vs 新范式）
   - **主讲人伴随**：在叠加轨放置 \`host-pip-overlay\`（圆形画中画，避开底部字幕区）+ \`lower-third-badge\`（开场 4 秒人物身份名牌）
   - **同步字幕**：字幕轨全程铺一条 \`word-sync-subtitles\`（\`useProjectCaptions: true\`）
4. **剪映无缝衔接**：若用户需要继续进剪映精调气口或加花字，收尾可直接调 \`export_jianying_draft\`（\`mode: "zip"\` 或本机在线时 \`mode: "local-worker"\`）。`,

  "data-story": `## 导演心法（融合 manim-skill + web-sims + claude-remotion-kickstart）

1. **建立事实红线**：先在工程 \`brief\` 中锁定每一项引用的精确数字、单位与统计口径，禁止编造未核实的指标。
2. **3Blue1Brown 渐进推导节奏**：
   - 遇到算法、架构、金融模型或物理机制时，先用 \`formula-step-board\` 分 3 步逐行点亮推导逻辑，最后亮出底部结论框；
   - 再切到 \`line-trend-chart\`（增长/趋势曲线，标注峰值）或 \`bar-chart-animated\`（多主体榜单排行）或 \`donut-metric-ring\`（占比拆解）给出实证；
   - 演进类话题搭配 \`timeline-milestone\` 横向时间轴；代码对比搭配 \`code-terminal-typer\`。
3. **物理/粒子/3D 沙盒逃生舱**：
   - 当内置图表无法表达某种特殊机制（如神经网络连线、粒子扩散、几何证明）时，直接调用 \`custom-html-card\`，用纯时间函数 \`progress\` / \`frame\` 写确定性 SVG/HTML 动画（严禁使用 \`Math.random()\` 或 CSS \`transition\`，保证 4K 逐帧渲染零闪烁）。
4. **4K 锐利矢量输出**：数据文字和坐标轴在 4K（3840×2160）下收益最大，导出前务必用 \`qa_render_contact_sheet\` 放大确认坐标数字不重叠。`,

  "ai-drama": `## 导演心法（融合 drama-skills + visual-skills/video + video-storyboard）

1. **先建视觉圣经，再烧视频算力**：
   - 先用 \`workflow_update_step\` 记录剧本梗概、角色外貌锚定词（发型、服装、年龄、光线风格），全片每个镜头的生图/生视频提示词都必须复用同一套角色锚定词与色调词！
2. **故事板预演（Animatic First）**：
   - 先用 \`storyboard-shot-frame\` 和 \`cinematic-letterbox-scene\`（2.39:1 宽银幕电影黑边 + Ken Burns 推进/拉远 + 中英双语字幕）把 4–6 个镜头节奏拼出来；
   - 调用 \`ai_generate_image\`（Gemini / OpenAI）快速生成每个镜头的高清关键帧并绑定到对应卡片的 \`imageAssetId\`，此时即可零视频算力成本预览整片节奏！
3. **异步批量生成动态镜头（Seedance / Kling / Veo）**：
   - 故事板确认后，逐镜调用 \`ai_generate_video\`（携带关键帧 \`imageUrl\` + 精确运镜词如 \`Slow dolly-in, 35mm anamorphic, volumetric lighting\`）；
   - 通过 \`ai_media_task_status\` 轮询或等待公网 Webhook 自动回传，成片视频自动注册为工程素材，替换到主轨道即可。
4. **角色配音与电影氛围**：
   - 优先选用 **BreezeBlue（Breeze TTS 2）** 按角色定制不同声线描述（\`instructions\`）与中文情感标签（如 \`[叹气]\`、\`[低声]\`），并用 \`sfx_search\` 搜索雨声、电流、低频冲击等环境音铺底。`,

  freeform: `## 自由画布通用指南

你可以自由组合全部内置动效卡、素材上传、AI 配音、2× 网页抓图与 AI 生图/生视频工具。遵循 \`timeline_batch_apply\` 批量编排、尊重人工锁、导出前 \`qa_render_contact_sheet\` 审片即可。`,
};

export function generateWorkflowSkillMarkdown(
  workflowId: WorkflowId,
  baseUrl = config.publicBaseUrl,
): string {
  const wf = getWorkflowDefinition(workflowId);
  const cleanBase = baseUrl.replace(/\/$/, "");
  const authNote = config.apiToken
    ? `所有 \`/mcp\` 与 \`/api/v1/*\` 请求需携带：\n\n\`\`\`http\nAuthorization: Bearer <STUDIO_API_TOKEN>\n\`\`\``
    : `当前处于免密开发模式。`;

  const stepsMd = wf.steps
    .map(
      (s, idx) =>
        `${idx + 1}. **\`${s.id}\` — ${s.title}**：${s.description}`,
    )
    .join("\n");

  const cardsMd = wf.recommendedCards
    .map((cid) => {
      const def = CARD_MAP[cid];
      if (!def) return null;
      return `| \`${def.id}\` | ${def.name} | ${def.recommendedDurationSec}s | ${def.description} |`;
    })
    .filter(Boolean)
    .join("\n");

  const curatedMd = wf.curatedSkills
    .map((sk) => `- **${sk.name}** (\`${sk.repo}\`, ${sk.role})：${sk.highlights}`)
    .join("\n");

  return `---
name: avs-${wf.id}
description: Agent Video Studio 专项工作流手册 — ${wf.name}（${wf.tagline}）
---

# ${wf.name} — Agent 专项导演手册

工作台实例：**${cleanBase}**
- **MCP 端点**：\`${cleanBase}/mcp\`
- **总 Skill 入口**：\`${cleanBase}/skill.md\`
- **当前专项手册**：\`${cleanBase}${wf.skillPath}\`

## 鉴权说明

${authNote}

## 融合的 GitHub 高星 Skill 能力源

${curatedMd}

## 标准阶段流水线（请每完成一步实时调 \`workflow_update_step\` 通知前端进度条！）

${stepsMd}

${WORKFLOW_DIRECTOR_RULES[wf.id]}

## 本工作流核心推荐动效卡

${
  cardsMd
    ? `| Card ID | 中文名称 | 推荐时长 | 用途 |\n| :--- | :--- | :--- | :--- |\n${cardsMd}`
    : `支持全部内置动效卡，请调用 \`catalog_list_cards\` 查看完整目录。`
}

## 快速开工指令模板（MCP）

1. 调用 \`workflow_create_project({ workflowId: "${wf.id}", name: "你的工程名", brief: "核心目标与卖点" })\` 一键基于本工作流专属模板创建工程。
2. 每开始/完成一个阶段，调用 \`workflow_update_step({ projectId, stepId, status: "in_progress" | "done" })\`，用户在网页顶部阶段进度条上会实时看到你的推进！
3. 编排完成后务必调用 \`qa_render_contact_sheet\` 审片，再调用 \`render_mp4\` 或 \`export_jianying_draft\` 交付。
`;
}

export function isValidWorkflowId(id: string): id is WorkflowId {
  return WORKFLOW_CATALOG.some((w) => w.id === id);
}
