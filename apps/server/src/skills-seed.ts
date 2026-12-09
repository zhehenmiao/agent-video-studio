export type SkillModuleCategory =
  | "shared-core"
  | "product-promo"
  | "talking-head"
  | "data-story"
  | "ai-drama"
  | "model-syntax"
  | "custom";

export type SkillModuleTier = "core" | "deep";

export interface SkillModuleRecord {
  slug: string;
  title: string;
  category: SkillModuleCategory;
  tier: SkillModuleTier;
  workflows: string[]; // WorkflowId[] or ["all"]
  sourceAttribution: string;
  summary: string;
  contentMd: string;
  priority: number;
  enabled: boolean;
  isBuiltin: boolean;
  updatedAt: string;
}

export const BUILTIN_SKILL_SEEDS: Array<Omit<SkillModuleRecord, "updatedAt">> = [
  // ── A. 跨类通用底座（去重合并四大高星仓重叠红线） ─────────────────────────
  {
    slug: "core-qa-hard-rules",
    title: "硬性审片与生产红线（去重合并）",
    category: "shared-core",
    tier: "core",
    workflows: ["all"],
    sourceAttribution: "browser-use/video-use (32.1k★) + review-loop + video-shotcraft/final-review (24.4k★)",
    summary: "不可妥协的生产正确性底线与 4×2 拼图视觉闭环自检清单，消除四大仓库重叠条款。",
    priority: 10,
    enabled: true,
    isBuiltin: true,
    contentMd: `### 硬性生产红线（Non-Negotiable）
1. **字幕永远位于最顶层**：字幕轨/字级字幕卡必须放在所有视觉叠层之上，防止任何卡片或遮罩把字幕挡住。
2. **第 0 帧严禁黑屏**：首帧必须有真实画面或开场构图（它会成为平台封面缩略图）。
3. **单帧单主角**：同一时刻画面只保留一个视觉焦点；若两样元素争抢注意力，必须让其中一个退后或错峰进场。
4. **安全边距与手机可读性**：重要文字与主视觉距离画布边缘保持 ≥60px（1080p 基准）；缩到手机屏幕宽度时核心字句仍须一眼读清，文字处于阅读态时严禁继续晃动。
5. **数据与隐私红线**：绝不编造未经确认的功能宣称或统计数字；真实截图不得泄露客户姓名、私密密钥或内网地址，必要时先脱敏/使用确认后的演示数据。

### 视觉自检闭环（交付前必做）
- 每次实质修改时间轴或卡片参数后，调用 \`qa_render_contact_sheet\` 生成 4×2 抽帧拼图并审视：
  - **构图**：有无意外遮挡、文字裁切、安全区越界？
  - **节奏**：核心信息落定后是否有完整静止停留？场景切换有无意外空帧？
  - **一致性**：整片只使用 \`meta.theme\` 统一配色，禁止逐镜随手乱取色。`,
  },
  {
    slug: "core-motion-aesthetics",
    title: "动效节奏、物理缓动与构图品味",
    category: "shared-core",
    tier: "core",
    workflows: ["all"],
    sourceAttribution: "motion-design + video-shotcraft/aesthetic-rules (24.4k★) + remotion-dev/skills (9.0k★)",
    summary: "统一贝塞尔曲线、弹簧参数、呼吸停顿规则与防糊字高清链路。",
    priority: 20,
    enabled: true,
    isBuiltin: true,
    contentMd: `### 动效与物理参数基准
- **缓动曲线**：入场用 \`easeOut (0.16, 1, 0.3, 1)\`；退场用 \`easeIn (0.6, 0, 0.9, 0.35)\` 且退场比入场更快；状态切换用 \`easeInOut (0.65, 0, 0.35, 1)\`。线性仅限连续旋转、缓慢漂移或进度条，**严禁把普通入场做成廉价匀速 PPT**。
- **弹簧性格**：常规 UI 入场 \`damping 14 / stiffness 140\`；大面板稳重落位 \`damping 18 / stiffness 180\`；标签/徽章弹出 \`damping 10 / stiffness 210\`；高弹性主视觉全片最多用 1 处。
- **错峰节奏**：文字逐词错峰约 \`0.09s\`，卡片/列表项错峰 \`0.20–0.25s\`。

### 节奏与构图纪律（R1–R4 / Q2–Q4 精炼）
1. **信息落定必留呼吸**：品牌字标与关键标题落定后至少静止 hold 满 **1.0 秒**；群体卡片飞入收尾后至少静止 **0.5 秒**；初版节奏宁慢勿快，主体动作弧 ≥3 秒。
2. **卡点约束时机不滥用震屏**：全画面级强冲击（震屏/闪帧/整画幅泵动）全片 **≤3 处**，其余拍点只作用于主角元素层，避免整片随鼓点抖动。
3. **清晰度与镜头稳定**：亮场 UI 片禁止无意手持抖动；产品页面纹理必须用 2× 抓图向下采样防模糊；扫光/高光特效不群发，每镜最多给主角 1 次且裁在圆角边界内。`,
  },
  {
    slug: "core-audio-subtitle-rules",
    title: "音频防爆音、响度与字幕工程规范",
    category: "shared-core",
    tier: "core",
    workflows: ["all"],
    sourceAttribution: "sound-design + browser-use/video-use (32.1k★) + video-talkcraft",
    summary: "切点淡入淡出防爆音、-14 LUFS 响度层级、SFX 对齐与截断规范。",
    priority: 30,
    enabled: true,
    isBuiltin: true,
    contentMd: `### 音频工程铁律（护栏 #2：独立 FFmpeg 多轨混音）
1. **声音绝不交给网页音频硬拼**：BGM、口播配音、转场 SFX 全部通过 \`audio_upsert\` 写入工程独立音轨 \`project.audioTracks\`，由后端 FFmpeg 在导出时统一精确延迟（\`adelay\`）、自动防爆音淡入淡出（\`afade ≥ 0.03s\`）并标准化至 **-14 LUFS**。
2. **响度层级建议**：人声旁白 \`kind: "voice"\`（volume \`1.0\`）；转场/交互音效 \`kind: "sfx"\`（volume \`0.35–0.55\`）；背景 BGM \`kind: "bgm"\`（volume \`0.15–0.22\`，fadeInSec \`0.4\`，fadeOutSec \`0.8\`）。
3. **自动提鼓点卡点**：用户上传 BGM 后，立即调用 \`audio_extract_beats({ assetId })\`，FFmpeg 会在 150ms 内提取鼓点秒数写入 \`window.__beats\`，直接在 GSAP 时间线中按鼓点切镜或做主角缩放脉冲！`,
  },
  {
    slug: "core-hyperframes-contract",
    title: "HyperFrames HTML/CSS/GSAP 纯确定性规范与防翻车护栏（v2.0）",
    category: "shared-core",
    tier: "core",
    workflows: ["all"],
    sourceAttribution: "heygen-com/hyperframes (Apache 2.0) + 3 大防翻车护栏",
    summary: "零编译 HTML+CSS+GSAP 规范、独立 FFmpeg 多轨音频、鼓点同步与自动质检自修闭环。",
    priority: 15,
    enabled: true,
    isBuiltin: true,
    contentMd: `### HyperFrames 确定性画面契约（写完秒渲染 1080p / 2K / 4K，永不编挂）
1. **分幕结构**：所有定时场景元素使用 \`<section class="clip" data-start="开始秒" data-duration="持续秒">\`；画布尺寸自动适配工程分辨率（如 1920×1080 或 1080×1920），第 0 秒必须有完整可见画面，严禁黑屏。
2. **唯一动画驱动（暂停态 GSAP Timeline）**：
   \`\`\`js
   const tl = gsap.timeline({ paused: true });
   tl.fromTo("#hero-title", { opacity: 0, y: 40 }, { opacity: 1, y: 0, duration: 0.7, ease: "power3.out" }, 0.1);
   window.__timelines["main"] = tl;
   \`\`\`
   导出器和审片播放器会在每一帧精确调用 \`tl.time(t, false)\`。也可定义 \`window.__hfSeek = (t) => { ... }\` 驱动 Canvas/SVG 帧绘制。
3. **全局可用上下文**：
   - \`asset://<assetId>\`：在 HTML \`src\` 或 CSS \`url()\` 中直接引用工程素材，系统在预览与 4K 渲染时自动重写为真实地址。
   - \`window.__beats\`：由 FFmpeg 提取的 BGM 鼓点秒数数组，可直接用 \`tl.to(..., beatTime)\` 精准卡点。
   - \`window.__hfRand(seed)\`：确定性伪随机数（0–1），替代 \`Math.random()\`。
   - \`window.__captions\`：自动同步到画布最顶层安全区，无需手写重复字幕 DOM。
4. **绝对禁令（触发护栏 #1 立即拦截并要求自修）**：
   - 严禁 \`setTimeout\` / \`setInterval\` / \`requestAnimationFrame\` / \`Date.now()\` / \`performance.now()\` / \`Math.random()\`。
   - 严禁 CSS \`@keyframes\` / \`animation:\` / \`transition:\`（会导致逐帧导出错位鬼畜）。
   - 严禁 GSAP \`repeat: -1\` 无限循环，以及对 \`.clip\` 本身做 \`display\`/\`visibility\` 补间。
5. **自动质检自修闭环（护栏 #1）**：每次调用 \`composition_set\` 后，系统自动执行静态契约校验 + 无头浏览器 3 帧运行审计；只要 \`lint.ok === false\` 或 \`runtimeAudit.ok === false\`，**必须在回复用户前根据 \`Fix:\` 提示自行修复并重提直至全部通过**，绝不让不懂代码的用户看到报错！`,
  },

  // ── B. 4 大垂类核心融合导演法 ──────────────────────────────────────────
  {
    slug: "wf-product-promo-director",
    title: "软件 / 产品宣传片导演法",
    category: "product-promo",
    tier: "core",
    workflows: ["product-promo"],
    sourceAttribution: "Vincentwei1021/video-shotcraft (24.4k★) + pm-claude-skills/demo-clip-storyboard",
    summary: "真实 2× 网页抓图 + DOM 精准坐标聚光灯 + 单主体开场弧 + 发布会合影收尾。",
    priority: 40,
    enabled: true,
    isBuiltin: true,
    contentMd: `### 软件 / 产品宣传片核心技法
1. **真实页面优先，禁止低质手搓复刻（Q1）**：只要用户提供了目标产品网址，第一步就调用 \`capture_webpage\` 抓取 \`deviceScaleFactor: 2\` 高清截图，并同时传入关键按钮/标题 CSS 选择器拿到精确 \`centerXPercent / centerYPercent\`，直接喂给 \`browser-frame-showcase\`、\`webpage-scroll-tour\` 和 \`spotlight-focus-callout\`。
2. **2 秒单主体强钩子（Q5）**：前 60–90 帧用 \`chapter-title-card\` 只抛出一个直击痛点/结果的单句标题（≤12 字），单主角完整起承落，切忌群魔乱舞。
3. **15–30s 黄金能量弧**：
   - **0–3s 开场钩子**：\`chapter-title-card\`
   - **3–7s 核心界面实证**：\`browser-frame-showcase\` / \`webpage-scroll-tour\` + 叠加轨 \`spotlight-focus-callout\` 指向真实 DOM 坐标；模拟交互（打字/筛选）按真人操作速度走，让观众能看清。
   - **7–11s 能力矩阵 / CLI 体验**：\`card-wall-3d\`、\`code-terminal-typer\` 或 \`split-screen-dual\`（信息密集列表页保持正视机位，切忌大角度倾斜导致文字难读）。
   - **11–13s 量化背书**：\`kpi-counter-card\` 或 \`bar-chart-animated\`。
   - **13–15s 发布会式收尾（Q8）**：\`outro-cta-card\` 定格品牌徽标、核心口号与网址，hold 满 ≥1 秒。`,
  },
  {
    slug: "wf-talking-head-director",
    title: "口播 / 知识科普七层反 PPT 导演法",
    category: "talking-head",
    tier: "core",
    workflows: ["talking-head"],
    sourceAttribution: "Vincentwei1021/video-talkcraft + browser-use/video-use (32.1k★) + video-podcast-maker",
    summary: "音频与字级时间戳为唯一锚点、语义拍让位反 PPT、画中画与高亮字幕编排。",
    priority: 40,
    enabled: true,
    isBuiltin: true,
    contentMd: `### 口播 / 知识科普核心技法
1. **声音先行，时间戳为真值**：
   - 无现成录音时：先写口播稿（钩子放第 1 句，数字尽量写汉字便于中文字级对齐），调用 \`tts_synthesize\`（Edge-TTS 免费精准词级时间戳，或 BreezeBlue 情感声线）自动落音频轨并写入 \`project.captions\`；
   - 有真人录音/数字人素材时：上传后先调 \`caption_transcribe_asset\`（Whisper）提取精准字级时间戳；若为真人毛片，先处理完口水词/长静音停顿（≥0.7s 压至 ~0.35s）再定时间轴。
2. **反 PPT 铁律（拒绝“一句一个新元素”）**：
   - 新视觉卡片只在**语义段落边界**进场（每 3.5–5 秒换一幕），禁止每句话硬塞新元素造成堆积感；
   - **一个节拍只有一个视觉主角，说完立刻让位**，不把多张文字卡叠在画面中央。
3. **典型分幕配方**：
   - **破题金句**：\`callout-quote-card\`（反常识观点 / 冲击数据）
   - **核心拆解**：\`highlighter-annotation\`（荧光笔划重点）或 \`chat-bubble-dialog\`（问答反转）
   - **新旧对比**：\`comparison-split-card\`
   - **主讲人陪伴**：叠加轨放 \`host-pip-overlay\`（圆形画中画避开底部字幕安全区）+ 开场 4 秒 \`lower-third-badge\` 身份名牌
   - **全程字幕**：字幕轨铺满 \`word-sync-subtitles\`（\`useProjectCaptions: true\`）锁定每字高亮。`,
  },
  {
    slug: "wf-data-story-director",
    title: "数据故事 / 硬核科普推导与沙盒法",
    category: "data-story",
    tier: "core",
    workflows: ["data-story"],
    sourceAttribution: "web-sims + manim 3Blue1Brown 推导美学 + claude-remotion-kickstart",
    summary: "事实红线 + 黑板渐进公式推导 + 动态趋势/占比图表 + 确定性 HTML/SVG 沙盒。",
    priority: 40,
    enabled: true,
    isBuiltin: true,
    contentMd: `### 数据故事 / 硬核科普核心技法
1. **先立事实红线，再做视觉**：所有引用数据、公式、年份与单位先在工程 \`brief\` 中核实写死，严禁估算编造。
2. **3Blue1Brown 渐进叙事结构**：
   - **抛出问题与机制推导**：先用 \`formula-step-board\` 分 3 步逐行点亮公式或系统架构流向，最后点亮底部结论框；
   - **趋势与结构佐证**：用 \`line-trend-chart\` 呈现增长拐点与峰值气泡、\`bar-chart-animated\` 呈现多主体榜单对比、\`donut-metric-ring\` 拆解占比构成、\`timeline-milestone\` 串联演进节点、\`code-terminal-typer\` 展示核心代码。
3. **确定性 HTML / SVG 沙盒逃生舱（来自 \`web-sims\`）**：
   - 遇到内置图表覆盖不了的机制演示（如神经网络连接、粒子传播、几何切分），调用 \`custom-html-card\`，用 \`{{progress}}\` / \`{{frame}}\` 或纯函数 \`renderScript(frame, fps, ...)\` 渲染；
   - **严格纯时间函数**：禁止 \`Math.random()\`、\`Date.now()\` 或 CSS \`transition/animation\`，确保 4K 多进程逐帧渲染 100% 确定不闪烁。
4. **单焦点高亮**：同一张图表只高亮 1 个最关键的柱子或峰值点，其余用中性灰/低饱和度退作背景。`,
  },
  {
    slug: "wf-ai-drama-director",
    title: "AI 剧情短片 / 漫剧导演与留存率法",
    category: "ai-drama",
    tier: "core",
    workflows: ["ai-drama"],
    sourceAttribution: "zenstory-ai/drama-skills (5.5k★) + smixs/visual-skills/video",
    summary: "剧本角色视觉圣经 + 静态关键帧预演 Animatic + 三细节法则 + 无进展镜头淘汰与峰值收尾。",
    priority: 40,
    enabled: true,
    isBuiltin: true,
    contentMd: `### AI 剧情短片工业管线（融合 drama-skills + visual-skills/video）
1. **角色视觉圣经优先（防串脸铁律）**：开工先在工程 \`brief\` 写死每个角色的外貌锚定词（年龄、发型、服装材质、标志道具）与全片色调/光照基调；后续每镜生图与生视频提示词必须原样复用这套锚定词。
2. **先做故事板预演（Animatic First），再烧视频算力**：
   - 先用 \`storyboard-shot-frame\` 和 \`cinematic-letterbox-scene\`（2.39:1 电影宽银幕 + 推拉运镜 + 中英双语字幕）搭齐 4–6 个镜头的完整节奏；
   - 先调 \`ai_generate_image\`（Gemini / OpenAI）快速产出每个镜头的关键帧并绑定 \`imageAssetId\` 审片；确认节奏无误后，再逐镜调 \`ai_generate_video\`（Seedance / Kling / Veo，传关键帧 \`imageUrl\`）升级为动态画面。
3. **Details Law 三细节法则（消除 AI “壁纸感/糊片”）**：
   - 每一镜提示词必须同时具备：**① 1 个环境压力**（冷蓝冰箱光/湿沥青/闪烁荧光灯/雨打窗面）+ **② 1 个物理微动作**（下颌咬紧/指节发白/咽口水，严禁抽象写“他很害怕/悲伤”）+ **③ 1 个声音或视觉母题**；
   - **禁用懒惰废词**：禁止堆砌 \`cinematic, masterpiece, high quality, stunning, epic\`，改用给摄影指导（DOP）下指令的自然语言英文完整句；每个 5 秒镜头只做 **1 个主导运镜**。
4. **剪辑留存率双检**：
   - **无进展淘汰**：检查每镜首帧与末帧的观众情绪/剧情状态——若完全无推进，删掉或重写动作；
   - **Peak-End 法则**：明确标注全片最强高潮点（Peak）与最后定格画面（Final Image），切忌虎头蛇尾。`,
  },

  // ── C. 渐进式按需深度模块（tier: "deep"，Agent 用 skill_get 按需精准拉取）──
  {
    slug: "deep-model-seedance",
    title: "Seedance 1.5 / 2.0 / 2.5 提示词与多镜语法",
    category: "model-syntax",
    tier: "deep",
    workflows: ["ai-drama", "product-promo"],
    sourceAttribution: "smixs/visual-skills/video (seedance.md)",
    summary: "单次生成多镜蒙太奇、@img1 角色锚定、CLI 参数与 2.0/2.5 选型策略。",
    priority: 60,
    enabled: true,
    isBuiltin: true,
    contentMd: `### Seedance 专属选型与提示词语法
- **核心优势**：唯一能在单次 5–10s（2.5 最长 30s）生成中完成多镜头切换（Multi-Shot Montage）的主流视频模型。
- **版本选型**：长弧线/多参考图/真人对白口型优先 **2.5**；纯场景/产品/建筑短蒙太奇用 **2.0**；低成本试错先用 **2.0 Mini**。
- **1.x / 2.0 尾部参数语法**（2.5 请改由界面/API 传参）：
  \`--resolution 1080p --duration 5 --camerafixed false --seed 42\`
- **6 步单镜提示词骨架（英文效果最佳）**：
  \`Subject → Motion (现在时单一明确动作) → Camera (运镜+景别+焦段) → Environment (具体道具与空气感) → Lighting (光向+色温) → Style\`
- **多镜语法**：在提示词中按时间段切分并显式写 \`Cut to\`，用 \`@img1\` / \`@Image 1\` 锁定角色与主体一致性；提示词前 35% 放主体与动作，风格修饰放最后。`,
  },
  {
    slug: "deep-model-kling",
    title: "Kling 可灵 2.6 / 3.0 提示词与多角色锁定语法",
    category: "model-syntax",
    tier: "deep",
    workflows: ["ai-drama", "product-promo"],
    sourceAttribution: "smixs/visual-skills/video (kling.md)",
    summary: "Kling 3.0 15 秒多镜语法、[Character A] 角色标签锁、原生口型与元素上限控制。",
    priority: 65,
    enabled: true,
    isBuiltin: true,
    contentMd: `### Kling 可灵专属语法
- **元素上限铁律**：2.5 Turbo 最多 3–4 个独立元素；2.6 Pro 最多 5–7 个；过度堆砌必然导致融脸/断手。
- **Kling 3.0 五层导演结构**：\`Scene → Characters → Action → Camera → Audio\`，支持单次最多 6 镜、最长 15s 与原生对白口型。
- **内联角色锁（必须在镜头描述之前声明）**：
  \`\`\`text
  [Character A: Exhausted Engineer — early 30s, dark stubble, matte charcoal jacket]
  [Character B: Calm Founder — late 20s, silver-rimmed glasses, cream knit]
  Shot 1 (0-3s). Wide tracking shot. Character A enters from left...
  Shot 2 (3-6s). Shot-reverse-shot close-up on Character B. She does not blink...
  \`\`\`
- **负向约束**：可灵有独立负向提示词字段，只在需要抑制具体伪影时填写，禁止和正向描述互相矛盾。`,
  },
  {
    slug: "deep-model-veo",
    title: "Google Veo 3 / 3.1 原生对白与声画同步语法",
    category: "model-syntax",
    tier: "deep",
    workflows: ["ai-drama", "product-promo"],
    sourceAttribution: "smixs/visual-skills/video (veo.md)",
    summary: "Veo 双引号对白口型语法、8 秒台词预算、SFX/Audio 同步写法与最佳词数区间。",
    priority: 70,
    enabled: true,
    isBuiltin: true,
    contentMd: `### Google Veo 3 / 3.1 专属语法
- **核心优势**：原生音画同步（同时生成对白口型、环境音、SFX 与配乐），单段支持 4 / 6 / 8 秒，提示词黄金长度 **50–200 英文词**。
- **对白必填格式（双引号 + 引导动词）**：
  \`\`\`text
  He says in a weary voice: "We are out of time."
  She whispers nervously: "Don't turn off the server."
  \`\`\`
  *重要*：单段最多塞 **8 秒语速**台词，字数过多会导致语速异常加速变形。
- **声效语法**：显式写 \`SFX: thunder cracks in the distance\` 或 \`Audio: rain on glass, distant traffic, one slow breath\`。
- **提示词顺序**：\`[Subject/Action] + [Environment] + [Camera/Lens] + [Lighting] + [Style] + [Audio] + [Duration]\`。`,
  },
  {
    slug: "deep-shotcraft-cases",
    title: "产品宣传片实战返工判例库（R1–R4 / Q1–Q8）",
    category: "product-promo",
    tier: "deep",
    workflows: ["product-promo"],
    sourceAttribution: "Vincentwei1021/video-shotcraft (aesthetic-rules.md)",
    summary: "高价值返工踩坑判例：3D 模糊文字排查链、加速发牌隐喻、斜角机位边界与物件特写四件套。",
    priority: 75,
    enabled: true,
    isBuiltin: true,
    contentMd: `### 高频返工判例速查
- **R2 群体入场物理隐喻**：批量卡片飞入如果匀速移动会像廉价 PPT；改成「发牌式越来越快」硬加速，满板后静止 **0.5 秒** 再切下一拍。
- **Q2 文字发糊排查链**：透视/放大镜头文字出现锯齿或发糊时，先查截图倍率（必须 2× 以上）→ 再查缩放路径（优先原生高分辨率向下采样而非低分拉伸），不要盲目调景深模糊。
- **Q6 机位可读性边界**：情绪/抽象镜头可倾斜，但**列表页、表格、代码、文档页必须保持正视或水平侧拍**，避免仰拍/俯拍毁掉文字可读性。
- **Q7 物件/组件特写四件套**：侧面倾斜角 + 堆叠厚度感 + 镜头缓慢环绕 + 反差深色材质底，再通过拉远衔接回主界面。`,
  },
  {
    slug: "deep-retention-audit",
    title: "镜头焦段词典与观众留存率审计清单",
    category: "model-syntax",
    tier: "deep",
    workflows: ["ai-drama", "product-promo", "talking-head"],
    sourceAttribution: "smixs/visual-skills/video (universal-rules.md + retention)",
    summary: "精准焦段语言（24–100mm / 变形宽银幕）、一镜一主运镜与多镜留存率防划走检查。",
    priority: 80,
    enabled: true,
    isBuiltin: true,
    contentMd: `### 精准焦段词典（全主流 AI 视频模型通用）
- \`24mm\`：广角、强空间纵深与压迫感
- \`35mm\`：自然纪实感、人物与环境兼顾
- \`50mm\`：贴近人眼视角、克制亲密
- \`85mm\`：人像特写、柔和背景压缩
- \`100mm macro\`：材质纹理、指尖/按钮微距细节
- \`40mm anamorphic\`：电影宽银幕横拉光晕质感

### 观众划走风险审计（>15s 或多镜作品必查）
1. **前 3 秒钩子**：是否在 3 秒内抛出明确视觉冲突、结果数字或悬念问题？
2. **连续两块价值去重**：相邻两个段落各自给观众带来什么新信息或情绪推进？如果两段传达同一价值，立刻删并。
3. **单一主导运镜**：每个 5 秒镜头只选 1 个主运镜（推 / 拉 / 摇 / 移 / 固定），严禁同时叠加推+摇+旋转造成眩晕。`,
  },
];
