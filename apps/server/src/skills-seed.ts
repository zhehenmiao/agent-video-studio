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
  // ── A. 跨类通用底座（HyperFrames v2.0 + 3 大防翻车护栏 + 高星审片/动效/音频规范） ──
  {
    slug: "core-qa-hard-rules",
    title: "硬性审片与生产红线（去重合并）",
    category: "shared-core",
    tier: "core",
    workflows: ["all"],
    sourceAttribution: "heygen-com/hyperframes + browser-use/video-use (32.1k★) + review-loop + video-shotcraft (24.4k★)",
    summary: "不可妥协的生产正确性底线、安全边距与 4×2 拼图视觉闭环自检清单。",
    priority: 10,
    enabled: true,
    isBuiltin: true,
    contentMd: `### 硬性生产红线（Non-Negotiable）
1. **字幕永远位于最顶层**：字幕通过 \`captions_set\` 或 \`tts_synthesize\` 写入 \`project.captions\`，由 HyperFrames 宿主自动置顶渲染在 80% 标题安全区底部，绝不被背景或卡片遮挡。
2. **第 0 秒严禁黑屏**：第 0.0 秒必须立刻呈现清晰开场构图（它会成为平台封面缩略图）。
3. **单帧单主角**：同一时刻画面只保留一个视觉焦点；若两样元素争抢注意力，必须让其中一个退后或错峰进场。
4. **安全边距与手机可读性**：主体内容保留在 90% 动作安全区内，核心文字与字幕保留在 80% 标题安全区内（1080p 基准距边缘 ≥60px）；文字处于阅读态时严禁继续晃动。
5. **数据与隐私红线**：绝不编造未经确认的功能宣称或统计数字；真实截图不得泄露客户姓名、私密密钥或内网地址。

### 视觉自检闭环（交付前必做）
- 每次调用 \`composition_set\` 修改画面后，服务端自动跑**护栏 #1 静态规范校验 + 无头浏览器 3 帧运行审计**；交付前再调 \`qa_render_contact_sheet\` 生成 4×2 抽帧拼图审视构图、节奏留白与配色统一性。`,
  },
  {
    slug: "core-hyperframes-contract",
    title: "HyperFrames 官方渲染契约与防翻车护栏（v2.0）",
    category: "shared-core",
    tier: "core",
    workflows: ["all"],
    sourceAttribution: "heygen-com/hyperframes (Apache 2.0) + 3 大防翻车护栏",
    summary: "零编译 HTML+CSS+暂停态 GSAP 契约、asset://<id> 引用、独立 FFmpeg 多轨音频与自动质检自修闭环。",
    priority: 15,
    enabled: true,
    isBuiltin: true,
    contentMd: `### HyperFrames 确定性画面契约（写完秒预览、原生 1080p/2K/4K 导出、永不编挂）
1. **分幕结构**：每个定时镜头使用 \`<section class="clip" data-start="开始秒" data-duration="持续秒">\`；叠放顺序用 \`z-index\` 控制，不要直接对 \`.clip\` 根节点做 \`display\` / \`visibility\` / \`autoAlpha\` 补间（应动画化 \`.clip\` 内部子元素）。
2. **唯一动画驱动（暂停态 GSAP Timeline）**：
   \`\`\`js
   const tl = gsap.timeline({ paused: true });
   tl.fromTo("#hero-title", { opacity: 0, y: 40 }, { opacity: 1, y: 0, duration: 0.7, ease: "power3.out" }, 0.1);
   window.__timelines["main"] = tl;
   \`\`\`
   - 凡是 GSAP 动画化的元素，不要在 CSS 中再写冲突的 \`transform\`；优先动画化 \`x / y / scale / rotation / opacity\` 而非 \`left / top / width / height\`。
   - 若需 Canvas / Three.js / SVG 逐帧绘制，可额外定义 \`window.__hfSeek = (t) => { ... }\`。
3. **全局可用上下文**：
   - \`asset://<assetId>\`：在 \`<img src>\`、\`<video src>\` 或 CSS \`url()\` 中直接引用工程素材，预览与 4K 渲染自动重写为真实地址（\`<video>\` 必须保持 \`muted playsinline\`，音频交由 FFmpeg 独立音轨）。
   - \`window.__beats\`：由 FFmpeg 提取的 BGM 鼓点秒数数组，直接在 \`tl.to(..., beatTime)\` 精准卡点。
   - \`window.__hfRand(seed)\`：确定性伪随机数（0–1），替代 \`Math.random()\`。
4. **绝对禁令（护栏 #1 自动拦截并附 \`Fix:\` 建议）**：
   - 严禁 \`setTimeout\` / \`setInterval\` / \`requestAnimationFrame\` / \`Date.now()\` / \`performance.now()\` / \`Math.random()\`。
   - 严禁 CSS \`@keyframes\` / \`animation:\` / \`transition:\`。
   - 严禁 GSAP \`repeat: -1\` 无限循环，以及脚本里调用媒体 \`.play()\`/\`.pause()\`。
5. **自动自修铁律**：只要 \`composition_set\` 返回 \`ok: false\`，**必须在回复用户前按 \`errors\` 和 \`Fix:\` 提示自行修复并重提直至全部通过**，绝不让不懂代码的用户看到报错！`,
  },
  {
    slug: "core-motion-aesthetics",
    title: "动效节奏、GSAP 缓动与构图品味",
    category: "shared-core",
    tier: "core",
    workflows: ["all"],
    sourceAttribution: "heygen-com/hyperframes (motion.md) + motion-design + video-shotcraft (24.4k★)",
    summary: "统一 GSAP 缓动曲线、弹性节奏、呼吸停顿规则与防糊字高清链路。",
    priority: 20,
    enabled: true,
    isBuiltin: true,
    contentMd: `### GSAP 缓动与节奏基准
- **入场缓动**：主体入场用 \`power3.out\` 或 \`expo.out\`（0.45–0.75s）；弹性徽章/弹窗用 \`back.out(1.4)\`（全片克制使用，高弹性最多 1–2 处）；退场用 \`power2.in\` 且退场比入场快 30%；状态切换用 \`power2.inOut\`。**严禁普通入场用 \`none\` 匀速做成廉价 PPT**。
- **错峰节奏**：文字逐词/逐行 \`stagger: 0.08\`，卡片/列表项 \`stagger: 0.16–0.22\`。

### 节奏与构图纪律（R1–R4 / Q2–Q4 精炼）
1. **信息落定必留呼吸**：品牌字标与关键标题落定后至少静止 hold 满 **1.0 秒**；群体卡片飞入收尾后至少静止 **0.5 秒**；主体动作弧 ≥2.5–3 秒。
2. **卡点克制不滥用震屏**：全画面级强冲击（震屏/闪白/整画幅泵动）全片 **≤3 处**，其余 \`window.__beats\` 拍点只作用于主角微缩放或高光扫光。
3. **清晰度与镜头稳定**：亮场 UI 片禁止无意手持抖动；产品页面纹理必须用 \`capture_webpage\` 抓取 2× 高清图向下采样防模糊；高光扫光每镜最多给主角 1 次且裁在圆角容器内。`,
  },
  {
    slug: "core-audio-subtitle-rules",
    title: "音频防爆音、响度与字幕工程规范（护栏 #2）",
    category: "shared-core",
    tier: "core",
    workflows: ["all"],
    sourceAttribution: "sound-design + browser-use/video-use (32.1k★) + FFmpeg Audio Engine",
    summary: "独立 FFmpeg 多轨混音、≥30ms 防爆音淡入淡出、-14 LUFS 响度层级与鼓点提取规范。",
    priority: 30,
    enabled: true,
    isBuiltin: true,
    contentMd: `### 音频工程铁律（护栏 #2：独立 FFmpeg 多轨混音）
1. **声音绝不交给网页内嵌 \`<audio>\` 硬拼**：BGM、口播配音、转场 SFX 全部通过 \`audio_upsert\` 写入工程独立音轨 \`project.audioTracks\`，由后端 FFmpeg 在导出时统一精确延迟（\`adelay\`）、强制防爆音淡入淡出（\`afade ≥ 0.03s\`）并标准化至 **-14 LUFS**。
2. **响度层级建议**：人声旁白 \`kind: "voice"\`（volume \`1.0\`，fadeInSec \`0.03\`）；转场/交互音效 \`kind: "sfx"\`（volume \`0.35–0.55\`）；背景 BGM \`kind: "bgm"\`（volume \`0.15–0.22\`，fadeInSec \`0.4\`，fadeOutSec \`0.8\`），绝不让 BGM 盖过人声。
3. **自动提鼓点卡点**：用户上传 BGM 后，立即调用 \`audio_extract_beats({ assetId })\`，FFmpeg 会在 ~150ms 内提取鼓点秒数写入 \`window.__beats\`，直接在 GSAP 时间线中按鼓点切镜或做主角缩放脉冲！`,
  },

  // ── B. 4 大垂类核心融合导演法（100% 适配 HyperFrames v2.0） ──────────────
  {
    slug: "wf-product-promo-director",
    title: "软件 / 产品宣传片 HyperFrames 导演法",
    category: "product-promo",
    tier: "core",
    workflows: ["product-promo"],
    sourceAttribution: "Vincentwei1021/video-shotcraft (24.4k★) + heygen-com/hyperframes + pm-claude-skills",
    summary: "真实 2× 网页抓图 + DOM 精准坐标聚光灯 + 单主体开场弧 + HyperFrames 3D 浏览器舞台与发布会收尾。",
    priority: 40,
    enabled: true,
    isBuiltin: true,
    contentMd: `### 软件 / 产品宣传片 HyperFrames 核心技法
1. **真实页面优先，禁止低质手搓假 UI（Q1）**：只要用户提供了目标产品网址，第一步就调用 \`capture_webpage\` 抓取 \`deviceScaleFactor: 2\` 高清截图，并传入关键按钮/标题 CSS 选择器拿到精确 \`centerXPercent / centerYPercent\`，然后在 HyperFrames HTML 中用 \`<img src="asset://<assetId>">\` 放入精致的 macOS/浏览器窗口框中展示，并在对应百分比坐标放聚光灯脉冲圈与放大标注！
2. **2 秒单主体强钩子（Q5）**：第 0–3 秒只抛出一个直击痛点/结果的单句标题（≤12 字），单主角完整起承落，切忌首屏塞满 5 个浮窗。
3. **15–30s 黄金能量弧（用 \`.clip[data-start][data-duration]\` 组织）**：
   - **0–3s 开场钩子**：深色电影感渐变底 + 品牌小徽标 + 大字号主标题（GSAP \`power3.out\` 逐词切入）。
   - **3–7.5s 核心界面实证**：2× 真实截图放进带微透视的浏览器舞台 + 真实 DOM 坐标聚光灯缩放 + 模拟光标 \`agent-cursor\` 点击波纹。
   - **7.5–11.5s 能力矩阵 / CLI 体验**：三栏错峰能力卡片（发牌式 stagger 入场）或终端打字机效果（列表/代码区保持正视机位确保文字清晰）。
   - **11.5–13.5s 量化背书**：GSAP 数值滚动递增 KPI 指标卡或 SVG 柱状对比图。
   - **13.5–15s 发布会式收尾（Q8）**：定格品牌徽标、核心口号与网址，hold 满 ≥1 秒。`,
  },
  {
    slug: "wf-talking-head-director",
    title: "口播 / 知识科普七层反 PPT HyperFrames 导演法",
    category: "talking-head",
    tier: "core",
    workflows: ["talking-head"],
    sourceAttribution: "Vincentwei1021/video-talkcraft + browser-use/video-use (32.1k★) + heygen-com/hyperframes",
    summary: "音频与字级时间戳为唯一锚点、语义拍让位反 PPT、圆形画中画与自动置顶高亮字幕编排。",
    priority: 40,
    enabled: true,
    isBuiltin: true,
    contentMd: `### 口播 / 知识科普 HyperFrames 核心技法
1. **声音先行，时间戳为真值**：
   - 无现成录音时：先写口播稿（钩子放第 1 句，数字尽量写汉字便于中文字级对齐），调用 \`tts_synthesize\`（Edge-TTS 免费词级时间戳 / BreezeBlue 情感声线），自动加入 FFmpeg \`voice\` 音轨并写入 \`project.captions\`；
   - 有真人录音/数字人素材时：上传后先调 \`caption_transcribe_asset\` 提取字级时间戳，并把真人视频通过 \`<video src="asset://<id>" muted playsinline>\` 放到圆形/分屏画中画容器中，音频由 \`audio_upsert\` 走 FFmpeg 独立混音。
2. **反 PPT 铁律（拒绝“一句一个新元素”）**：
   - 新视觉分幕（\`.clip\`）只在**语义段落边界**切换（每 3.5–5 秒换一幕），禁止每句话硬塞新卡片造成堆积感；
   - **一个节拍只有一个视觉主角，说完立刻让位**，底部预留 18% 空间给宿主自动渲染的同步字幕条。
3. **典型分幕 HTML/GSAP 配方**：
   - **破题金句幕**：极简深色或暖纸底 + 大号引用金句 + 关键词荧光笔划过（GSAP \`scaleX: 0 -> 1\` 背景条）。
   - **新旧对比幕**：左右 50/50 对比卡，左侧低饱和痛点、右侧高亮新方案。
   - **主讲人陪伴层**：右上或右下角圆形画中画（避开底部字幕区）+ 开场 4 秒左下角人物身份名牌。`,
  },
  {
    slug: "wf-data-story-director",
    title: "数据故事 / 硬核科普推导与 SVG/Canvas 沙盒法",
    category: "data-story",
    tier: "core",
    workflows: ["data-story"],
    sourceAttribution: "web-sims + manim 3Blue1Brown 推导美学 + heygen-com/hyperframes",
    summary: "事实红线 + 黑板渐进公式推导 + 动态 SVG 折线/柱状/环形图表 + 纯时间函数 Canvas 模拟。",
    priority: 40,
    enabled: true,
    isBuiltin: true,
    contentMd: `### 数据故事 / 硬核科普 HyperFrames 核心技法
1. **先立事实红线，再做视觉**：所有引用数据、公式、年份与单位先核实写死在 \`brief\` 中，严禁估算编造。
2. **3Blue1Brown 渐进叙事结构**：
   - **机制推导幕**：黑板深底 + 分 3 步逐行点亮公式/系统架构流向（每步用 GSAP 依次提升 opacity 与高亮边框），最后点亮底部结论框；
   - **动态 SVG 图表幕**：手写纯净 SVG 折线（用 \`stroke-dashoffset\` 描边生长 + 峰值气泡弹出）、柱状榜单（\`scaleY\` 从底升起 + 数字滚动）、环形占比（圆弧 \`stroke-dashoffset\` 展开）。
3. **纯时间函数 Canvas/SVG 机制模拟（来自 \`web-sims\`）**：
   - 遇到神经网络连接、粒子传播、流体/几何切分等高级动画时，直接在脚本中注册 \`window.__hfSeek = (t) => { drawCanvas(t); }\`；
   - **严格纯时间函数**：禁止 \`Math.random()\`（改用 \`window.__hfRand(seed)\`）、禁止 \`requestAnimationFrame\`，保证 4K 逐帧渲染 100% 确定不闪烁。
4. **单焦点高亮**：同一张图表只高亮 1 个最关键的柱子或拐点，其余用低饱和度中性灰退作背景。`,
  },
  {
    slug: "wf-ai-drama-director",
    title: "AI 剧情短片 / 漫剧 HyperFrames 导演与留存率法",
    category: "ai-drama",
    tier: "core",
    workflows: ["ai-drama"],
    sourceAttribution: "zenstory-ai/drama-skills (5.5k★) + smixs/visual-skills/video + heygen-com/hyperframes",
    summary: "剧本角色视觉圣经 + 静态关键帧预演 Animatic + 2.39:1 宽银幕 GSAP 运镜 + 三细节法则与峰值收尾。",
    priority: 40,
    enabled: true,
    isBuiltin: true,
    contentMd: `### AI 剧情短片工业管线（融合 drama-skills + visual-skills/video + HyperFrames）
1. **角色视觉圣经优先（防串脸铁律）**：开工先在工程 \`brief\` 写死每个角色的外貌锚定词（年龄、发型、服装材质、标志道具）与全片色调/光照基调；后续每镜生图与生视频提示词必须原样复用这套锚定词。
2. **先做故事板预演（Animatic First），再烧视频算力**：
   - 先调 \`ai_generate_image\`（Gemini / OpenAI）快速产出 4–6 个镜头的静态关键帧；
   - 在 HyperFrames HTML 中用 2.39:1 电影宽银幕黑边（上下各 11% 黑遮幅）+ \`<img src="asset://<id>">\` 配合 GSAP 缓慢推拉摇移（\`scale: 1 -> 1.08, x: 0 -> -24\`）搭齐完整故事板审片；
   - 节奏满意后，再逐镜调 \`ai_generate_video\`（Seedance / Kling / Veo，传关键帧 \`imageUrl\`）替换为 \`<video src="asset://<id>" muted playsinline>\` 动态镜头，对白与环境音交由 \`tts_synthesize\` + \`audio_upsert\` 走 FFmpeg 独立混音。
3. **Details Law 三细节法则（消除 AI “壁纸感/糊片”）**：
   - 每镜提示词必须具备：**① 1 个环境压力**（冷蓝光/湿沥青/雨打窗面）+ **② 1 个物理微动作**（下颌咬紧/指节发白，禁用抽象情绪词）+ **③ 1 个声音或视觉母题**；
   - 禁用懒惰废词（\`cinematic, masterpiece, stunning\`），每个 5 秒镜头只做 **1 个主导运镜**。
4. **剪辑留存率双检**：淘汰首尾无推进的无效镜头，明确全片最强高潮点（Peak）与最后定格画面（Final Image）。`,
  },

  // ── C. 渐进式按需深度模块（tier: "deep"，含官方 HyperFrames 系列精华与模型语法）──
  {
    slug: "deep-hyperframes-recipes",
    title: "HyperFrames 官方 450+ 组件库高频动效配方（精选）",
    category: "shared-core",
    tier: "deep",
    workflows: ["all"],
    sourceAttribution: "heygen-com/hyperframes-registry (~450 blocks & components)",
    summary: "精选高频即写即用的 HyperFrames 转场、标题动效、光标演示、图表、HUD 与纹理叠层实现配方。",
    priority: 52,
    enabled: true,
    isBuiltin: true,
    contentMd: `### HyperFrames Registry 高频视觉配方（可直接用纯 HTML/CSS/GSAP 复现）
- **转场（Transitions）**：
  - \`cinematic-zoom\`：上幕末尾 0.35s 快速放大 \`scale: 1 -> 1.18, opacity: 1 -> 0\`（\`power3.in\`），下幕 \`scale: 0.92 -> 1, opacity: 0 -> 1\`（\`power3.out\`）实现无缝推进感。
  - \`beat-freeze-cut\`：对齐 \`window.__beats[i]\`，切镜瞬间叠一层 0.12s 白/主题色低透明闪帧（\`opacity: 0.22 -> 0\`）。
  - \`before-after-wipe\`：用 \`clip-path: inset(0 100% 0 0)\` 到 \`inset(0 0% 0 0)\` 配合中线光条做丝滑前后对比擦除。
- **产品演示组件**：
  - \`browser-device-stage\`：深色渐变底 + 顶部红黄绿三点地址栏 + 2× 真实截图 + 底部微反光阴影，GSAP 做 \`rotateX / y\` 轻微浮起。
  - \`agent-cursor\`：SVG 鼠标箭头沿 GSAP 坐标点移动至 DOM \`centerXPercent / centerYPercent\`，到达瞬间触发点击波纹圆环（\`scale: 0.3 -> 2.2, opacity: 0.9 -> 0\`）。
- **文字与标题动效**：
  - \`bottom-up-letters\`：外层 \`overflow: hidden\`，内层逐词 \`yPercent: 110 -> 0\`（\`stagger: 0.06, ease: "power4.out"\`）。
  - \`blur-in\`：标题入场 \`opacity: 0 -> 1, filter: "blur(14px)" -> "blur(0px)", scale: 1.04 -> 1\`。
- **质感叠层（Overlays）**：
  - \`aurora\`：2–3 个大圆径向渐变 div，用 GSAP 缓慢漂移 \`x/y/scale\` 营造呼吸光影（不抢主体）。
  - \`lt-clean-bar\`：左下角 4px 主题色竖条先垂直展开，随后右侧主副标题水平滑出。`,
  },
  {
    slug: "deep-style-sampling",
    title: "五大爆款视频风格语法（Style Sampling 精炼）",
    category: "shared-core",
    tier: "deep",
    workflows: ["talking-head", "data-story", "product-promo"],
    sourceAttribution: "heygen-com/style-sampling (5 Proven Series Grammars)",
    summary: "拆解 5 种经验证的高留存系列风格（拼贴解说、财经深度、动画科普、3D品牌拆解、3D暗黑纪实）的视觉与节奏语法。",
    priority: 55,
    enabled: true,
    isBuiltin: true,
    contentMd: `### 5 大爆款系列风格语法（严禁照搬原作者肖像/声音/台标，只复用结构与镜头语法）
1. **拼贴解说（Collage Explainer · Vox 风格）**：暖米色/纸质纹理底 + 剪纸感图层叠加 + 粗黑标题配荧光笔划重点 + 档案照片/地图标注推进 + 节奏明快（每 3–4 秒切换一个视觉证据）。
2. **中文财经深度讲解（Finance Explainer · 深度科普风格）**：干净深色或浅灰信息底 + 右侧/角落主讲人画中画 + 左侧动态折线图、国家/行业数据卡片与通俗类比图标，强调「数字先大后细、结论一屏一句话」。
3. **扁平矢量动画科普（Animated Science · Kurzgesagt 风格）**：高饱和度宇宙/蓝紫/暖橙色板 + 几何矢量 SVG 角色与器官/星体 + 丝滑 GSAP 弹性位移与缩放 + 强对比极简字幕。
4. **3D 品牌/设计拆解（3D Brand Explainer）**：统一微缩/工业白模空间舞台 + 关键物体高亮材质 + 俯视与平视机位切换 + 极简无衬线数据标注线（Callout Lines）。
5. **暗黑纪实/悬疑推理（3D True Crime）**：低照度冷青/琥珀双色光 + 案件时间线轴 + 地图路线推进 + 证据卡片高亮 + 低沉氛围铺底音。`,
  },
  {
    slug: "deep-hypit-viral-clone",
    title: "爆款视频拆镜复刻与变量模板法（Hypit 精炼）",
    category: "shared-core",
    tier: "deep",
    workflows: ["all"],
    sourceAttribution: "hypit-ai/hypit + JuneYaooo/rea-video (VIDEO.md)",
    summary: "吸收 Hypit 核心方法论：先拆参考视频切镜/鼓点生成蓝图，再复刻为带 {{变量槽}} 的可批量复用 HyperFrames 模板。",
    priority: 56,
    enabled: true,
    isBuiltin: true,
    contentMd: `### Hypit 爆款参考视频复刻四步法
1. **自动拆镜与节奏测绘**：拿到用户上传的参考视频 \`assetId\` 后，先调用 \`reference_analyze_video({ assetId })\` —— 后端 FFmpeg 会自动切出所有镜头切点时间戳（\`shots\`）、提取音频 BPM 与鼓点（\`beats\`），并拼出带编号的「参考分镜拼图」。
2. **提取结构蓝图（绝不硬抄原素材）**：观察拼图中每一幕的景别、配色对比、字号层级、转场节奏与停留时长；用简洁的中文写出分镜蓝图，明确每一幕对应的新文案与新素材。
3. **带「可替换变量槽」的 HyperFrames 模板化复刻**：
   - 在 \`composition_set\` 时，把核心文案、品牌名、主色、产品截图引用抽离成 \`variables\` 数组，并在 HTML/CSS 中使用 \`{{varKey}}\` 占位符！例如：
     \`\`\`json
     "variables": [
       { "key": "brandName", "label": "品牌名称", "type": "text", "value": "你的品牌" },
       { "key": "hookTitle", "label": "开场钩子大标题", "type": "text", "value": "3秒讲清核心价值" },
       { "key": "accentColor", "label": "主强调色", "type": "color", "value": "#38bdf8" },
       { "key": "heroImage", "label": "主视觉图片", "type": "asset", "value": "asset://xxx" }
     ]
     \`\`\`
   - 这样用户后续想批量做第 2 条、第 3 条同款爆款时，**无需再写任何代码**，只需在左侧「模板变量」卡片里改词换图即可秒出新变体！
4. **多模态睁眼对照**：复刻完调用 \`qa_visual_inspect\` 亲眼检查 4×2 抽帧图，确保节奏张力、留白与可读性对标甚至超越参考视频。`,
  },
  {
    slug: "deep-reverse-any-video",
    title: "参考视频逐帧复刻法（Reverse Any Video）",
    category: "shared-core",
    tier: "deep",
    workflows: ["all"],
    sourceAttribution: "heygen-com/reverse-any-video",
    summary: "当用户要求「照着这个视频做一个 / 复刻节奏」时的精准分层、切点计算与视觉对齐方法论。",
    priority: 58,
    enabled: true,
    isBuiltin: true,
    contentMd: `### 复刻参考视频的核心步骤
1. **严格按帧定时间**：切点时间以 \`frame / fps\` 向下取整（如 30fps 下第 83 帧 = \`2.766s\`），避免四舍五入导致晚一帧闪画面。
2. **四层拆解重建**：
   - **纯图形/文字/UI/图表/字幕**：全部用干净的 HyperFrames HTML + SVG + GSAP 重建，保证 4K 矢量锐利；
   - **局部真实图片/产品图/品牌 Logo**：通过用户上传或 \`capture_webpage\` / \`ai_generate_image\` 作为 \`asset://<id>\` 嵌入，绝不手画粗糙假 Logo；
   - **声画分离**：配音与 BGM 全部进 FFmpeg 独立音轨，先提取鼓点再对齐每个切镜与弹字帧；
   - **抽帧对照修差异**：重建完立刻调 \`qa_render_contact_sheet\` 对照关键时间点的字号、留白、配色与入场方向，微调 1–2 轮即达高度还原。`,
  },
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
