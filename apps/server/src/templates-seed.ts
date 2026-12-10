import type { CaptionStylePreset, CompositionVariable, ThemeSkinPreset } from "@studio/schema";

export type TemplateSource = "builtin-cn" | "hyperframes-registry" | "custom";

export type TemplateCategory =
  | "3d"
  | "promo"
  | "short-viral"
  | "talking-head"
  | "data-viz"
  | "cinema"
  | "code"
  | "social"
  | "transition"
  | "custom";

export interface VideoTemplateRecord {
  slug: string;
  title: string;
  source: TemplateSource;
  category: TemplateCategory;
  aspectRatio: string;
  width: number;
  height: number;
  durationSec: number;
  tags: string[];
  description: string;
  html: string;
  css: string;
  script: string;
  variables: CompositionVariable[];
  themePreset: ThemeSkinPreset;
  captionStyle: CaptionStylePreset;
  registryType: "block" | "component" | "example" | null;
  cachedAt: string | null;
  sourceUrl: string | null;
  createdAt: string;
  updatedAt: string;
}

export type BuiltinTemplateSeed = Omit<
  VideoTemplateRecord,
  "createdAt" | "updatedAt" | "cachedAt"
>;

export const BUILTIN_CN_TEMPLATES: BuiltinTemplateSeed[] = [
  {
    slug: "cn-apple-launch",
    title: "Apple 极简白发布会",
    source: "builtin-cn",
    category: "promo",
    aspectRatio: "16:9",
    width: 1920,
    height: 1080,
    durationSec: 12,
    tags: ["发布会", "极简白", "16:9", "产品宣传"],
    description: "高定苹果风浅色极简发布会模板：大留白呼吸排版 + 三大核心卖点错峰卡片 + 品牌定格收尾。",
    themePreset: "apple-light",
    captionStyle: "minimal-clean",
    registryType: null,
    sourceUrl: null,
    variables: [
      { key: "eyebrow", label: "顶部发布徽标", type: "text", value: "KEYNOTE · 2026 新品发布" },
      { key: "heroTitle", label: "主标题（≤14字）", type: "text", value: "更轻，更快，为 AI 时代重塑" },
      { key: "subTitle", label: "副标题", type: "text", value: "零编译直出 4K · 一句话指挥整套剪辑管线" },
      { key: "feat1", label: "卖点 1", type: "text", value: "0.05s 实时预览" },
      { key: "feat2", label: "卖点 2", type: "text", value: "原生 4K 矢量锐利" },
      { key: "feat3", label: "卖点 3", type: "text", value: "外部 MCP 全自动" },
      { key: "brandName", label: "片尾品牌名", type: "text", value: "Agent Video Studio" },
      { key: "accentColor", label: "主题强调色", type: "color", value: "#2563eb" },
    ],
    html: `<div class="stage">
  <div class="soft-halo"></div>
  <section id="s1" class="clip pane" data-start="0" data-duration="4" data-label="极简开场">
    <div class="center-box">
      <div class="eyebrow">{{eyebrow}}</div>
      <h1>{{heroTitle}}</h1>
      <p class="lead">{{subTitle}}</p>
    </div>
  </section>
  <section id="s2" class="clip pane" data-start="4" data-duration="4.5" data-label="三大卖点">
    <div class="grid-3">
      <div class="fcard"><span class="num">01</span><h3>{{feat1}}</h3><p>改字换图立即刷新，所见即所得</p></div>
      <div class="fcard"><span class="num">02</span><h3>{{feat2}}</h3><p>HTML + GSAP 确定性逐帧导出</p></div>
      <div class="fcard"><span class="num">03</span><h3>{{feat3}}</h3><p>Claude / Cursor / Antigravity 直连</p></div>
    </div>
  </section>
  <section id="s3" class="clip pane" data-start="8.5" data-duration="3.5" data-label="品牌定格">
    <div class="center-box">
      <div class="logo-dot"></div>
      <h2 class="brand">{{brandName}}</h2>
      <div class="url-pill">现在开始你的第一条 AI 影片</div>
    </div>
  </section>
  <div id="hf-caption-bar" class="caption-bar"></div>
</div>`,
    css: `* { box-sizing: border-box; margin: 0; padding: 0; }
.stage { position: relative; width: 100%; height: 100%; overflow: hidden; background: #f8fafc; color: #0f172a; font-family: 'PingFang SC', 'Microsoft YaHei', Inter, system-ui, sans-serif; }
.soft-halo { position: absolute; width: 1100px; height: 1100px; border-radius: 50%; background: radial-gradient(circle, rgba(37,99,235,0.14), transparent 65%); left: 50%; top: -280px; transform: translateX(-50%); }
.pane { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; padding: 90px 120px; }
.center-box { text-align: center; max-width: 1480px; display: flex; flex-direction: column; align-items: center; gap: 26px; }
.eyebrow { padding: 10px 26px; border-radius: 999px; background: rgba(15,23,42,0.06); color: {{accentColor}}; font-size: 22px; font-weight: 800; letter-spacing: 3px; }
.center-box h1 { font-size: 88px; font-weight: 900; letter-spacing: -2px; line-height: 1.15; color: #0f172a; }
.lead { font-size: 34px; color: #475569; font-weight: 500; }
.grid-3 { width: 1560px; display: grid; grid-template-columns: repeat(3, 1fr); gap: 32px; }
.fcard { background: #ffffff; border-radius: 32px; padding: 52px 42px; border: 1.5px solid rgba(15,23,42,0.08); box-shadow: 0 28px 70px rgba(15,23,42,0.08); display: flex; flex-direction: column; gap: 18px; }
.num { font-family: monospace; font-size: 24px; font-weight: 900; color: {{accentColor}}; }
.fcard h3 { font-size: 40px; font-weight: 900; color: #0f172a; }
.fcard p { font-size: 24px; color: #64748b; line-height: 1.5; }
.logo-dot { width: 96px; height: 96px; border-radius: 28px; background: {{accentColor}}; box-shadow: 0 24px 60px rgba(37,99,235,0.35); }
.brand { font-size: 76px; font-weight: 900; letter-spacing: -1.5px; }
.url-pill { padding: 14px 36px; border-radius: 999px; background: #0f172a; color: #ffffff; font-size: 26px; font-weight: 700; }
.caption-bar { position: absolute; left: 100px; right: 100px; bottom: 52px; z-index: 99; text-align: center; font-size: 38px; font-weight: 800; color: #0f172a; pointer-events: none; }`,
    script: `const tl = gsap.timeline({ paused: true });
tl.from(".eyebrow", { y: 20, opacity: 0, duration: 0.5, ease: "power3.out" }, 0.1);
tl.from(".center-box h1", { y: 42, opacity: 0, duration: 0.7, ease: "power3.out" }, 0.25);
tl.from(".lead", { y: 22, opacity: 0, duration: 0.55, ease: "power2.out" }, 0.55);
tl.from(".fcard", { y: 54, opacity: 0, stagger: 0.18, duration: 0.6, ease: "power3.out" }, 4.15);
tl.from(".logo-dot", { scale: 0.5, opacity: 0, duration: 0.55, ease: "back.out(1.7)" }, 8.65);
tl.from(".brand", { y: 28, opacity: 0, duration: 0.6, ease: "power3.out" }, 8.95);
tl.from(".url-pill", { y: 20, opacity: 0, duration: 0.5, ease: "power2.out" }, 9.25);
window.__timelines["main"] = tl;`,
  },
  {
    slug: "cn-douyin-flash-sale",
    title: "抖音 9:16 电商爆款折扣",
    source: "builtin-cn",
    category: "short-viral",
    aspectRatio: "9:16",
    width: 1080,
    height: 1920,
    durationSec: 12,
    tags: ["抖音", "9:16", "电商带货", "价格划线", "安全区"],
    description: "严格避开抖音/视频号顶部、右侧点赞栏与底部文案安全区，含前 3 秒钩子、商品卖点卡与原价划线特惠动画。",
    themePreset: "default",
    captionStyle: "neon-pop",
    registryType: null,
    sourceUrl: null,
    variables: [
      { key: "hookTag", label: "前 3 秒钩子标签", type: "text", value: "今天最后一天特惠" },
      { key: "productName", label: "商品名称", type: "text", value: "便携意式浓缩咖啡机" },
      { key: "benefit1", label: "核心卖点 1", type: "text", value: "20Bar 黄金萃取油脂" },
      { key: "benefit2", label: "核心卖点 2", type: "text", value: "无线加热 3 分钟出杯" },
      { key: "origPrice", label: "划线原价", type: "text", value: "¥599" },
      { key: "salePrice", label: "活动特惠价", type: "text", value: "¥299" },
      { key: "accentColor", label: "主促销色", type: "color", value: "#f97316" },
    ],
    html: `<div class="stage">
  <div class="glow"></div>
  <div class="bar"><div class="bar-fill"></div></div>
  <section id="sv1" class="clip safe" data-start="0" data-duration="3.5" data-label="前3秒钩子">
    <div class="col">
      <div class="tag">🔥 {{hookTag}}</div>
      <h1>{{productName}}</h1>
      <div class="sub">随时随地喝到现磨油脂浓缩</div>
    </div>
  </section>
  <section id="sv2" class="clip safe" data-start="3.5" data-duration="4" data-label="核心卖点">
    <div class="card">
      <div class="c-badge">实测硬核卖点</div>
      <div class="pt p1">✦ {{benefit1}}</div>
      <div class="pt p2">✦ {{benefit2}}</div>
      <div class="pt p3">✦ 仅重 580g 放进背包就走</div>
    </div>
  </section>
  <section id="sv3" class="clip safe" data-start="7.5" data-duration="4.5" data-label="划线特惠价">
    <div class="offer">
      <div class="o-tag">⚡ 限时直降</div>
      <div class="prices">
        <span class="old">{{origPrice}}<i class="line"></i></span>
        <span class="now">{{salePrice}}</span>
      </div>
      <div class="cta">点击左下角小黄车抢购 ↗</div>
    </div>
  </section>
  <div id="hf-caption-bar" class="caption-bar"></div>
</div>`,
    css: `* { box-sizing: border-box; margin: 0; padding: 0; }
.stage { position: relative; width: 100%; height: 100%; overflow: hidden; background: #0c0711; color: #fff; font-family: 'PingFang SC', 'Microsoft YaHei', sans-serif; }
.glow { position: absolute; width: 700px; height: 700px; border-radius: 50%; background: radial-gradient(circle, {{accentColor}}66, transparent 68%); left: -120px; top: 240px; filter: blur(60px); }
.bar { position: absolute; left: 52px; right: 52px; top: 118px; height: 8px; border-radius: 99px; background: rgba(255,255,255,0.14); overflow: hidden; }
.bar-fill { width: 100%; height: 100%; background: {{accentColor}}; transform-origin: left center; }
.safe { position: absolute; inset: 0; padding: 170px 156px 420px 58px; display: flex; align-items: center; justify-content: center; }
.col { width: 100%; display: flex; flex-direction: column; gap: 28px; }
.tag { align-self: flex-start; padding: 12px 26px; border-radius: 999px; background: {{accentColor}}33; border: 2px solid {{accentColor}}; color: #fed7aa; font-size: 32px; font-weight: 900; }
.col h1 { font-size: 76px; font-weight: 900; line-height: 1.2; }
.sub { font-size: 32px; color: #cbd5e1; border-left: 6px solid {{accentColor}}; padding-left: 20px; }
.card { width: 100%; border-radius: 34px; padding: 48px 38px; background: rgba(255,255,255,0.06); border: 2px solid rgba(255,255,255,0.14); display: flex; flex-direction: column; gap: 24px; }
.c-badge { align-self: flex-start; padding: 10px 24px; border-radius: 12px; background: {{accentColor}}; color: #09090b; font-size: 28px; font-weight: 900; }
.pt { padding: 24px 26px; border-radius: 18px; background: rgba(0,0,0,0.4); font-size: 34px; font-weight: 800; }
.offer { width: 100%; text-align: center; padding: 54px 34px; border-radius: 36px; background: rgba(22,12,24,0.92); border: 2.5px solid {{accentColor}}; display: flex; flex-direction: column; align-items: center; gap: 28px; }
.o-tag { padding: 10px 28px; border-radius: 999px; background: rgba(244,63,94,0.22); color: #fda4af; font-size: 30px; font-weight: 900; }
.prices { display: flex; align-items: baseline; gap: 24px; }
.old { position: relative; font-size: 56px; color: #94a3b8; font-weight: 700; }
.line { position: absolute; left: -6px; right: -6px; top: 52%; height: 7px; background: #ef4444; transform: rotate(-9deg); transform-origin: left center; }
.now { font-size: 122px; font-weight: 900; color: {{accentColor}}; line-height: 1; }
.cta { width: 100%; padding: 24px; border-radius: 20px; background: linear-gradient(135deg, {{accentColor}}, #ec4899); font-size: 34px; font-weight: 900; }
.caption-bar { position: absolute; left: 56px; right: 156px; bottom: 420px; z-index: 99; text-align: center; font-size: 44px; font-weight: 900; color: #fde047; text-shadow: 0 4px 16px rgba(0,0,0,0.95); pointer-events: none; }`,
    script: `const tl = gsap.timeline({ paused: true });
tl.fromTo(".bar-fill", { scaleX: 0 }, { scaleX: 1, duration: 12, ease: "none" }, 0);
tl.from(".tag", { scale: 0.75, opacity: 0, duration: 0.35, ease: "back.out(1.7)" }, 0.08);
tl.from(".col h1", { y: 40, opacity: 0, duration: 0.5, ease: "power3.out" }, 0.2);
tl.from(".sub", { x: -30, opacity: 0, duration: 0.45, ease: "power2.out" }, 0.5);
tl.from(".card", { y: 50, opacity: 0, duration: 0.5, ease: "power3.out" }, 3.6);
tl.from(".pt", { x: 36, opacity: 0, stagger: 0.25, duration: 0.4, ease: "power3.out" }, 4.0);
tl.from(".offer", { scale: 0.9, opacity: 0, duration: 0.45, ease: "power3.out" }, 7.6);
tl.from(".line", { scaleX: 0, duration: 0.3, ease: "power2.out" }, 8.1);
tl.from(".now", { scale: 1.45, opacity: 0, duration: 0.5, ease: "back.out(1.7)" }, 8.35);
tl.from(".cta", { y: 24, opacity: 0, duration: 0.4, ease: "power3.out" }, 8.9);
window.__timelines["main"] = tl;`,
  },
  {
    slug: "cn-xhs-magazine-card",
    title: "小红书 3:4 杂志感种草卡",
    source: "builtin-cn",
    category: "short-viral",
    aspectRatio: "3:4",
    width: 1080,
    height: 1440,
    durationSec: 12,
    tags: ["小红书", "3:4", "杂志风", "暖纸色", "干货种草"],
    description: "专为小红书 3:4 竖图视频打造的暖纸编辑杂志风：粗衬线大标题 + 3 条清爽要点卡 + 收藏引导收尾。",
    themePreset: "warm-paper",
    captionStyle: "minimal-clean",
    registryType: null,
    sourceUrl: null,
    variables: [
      { key: "issueTag", label: "期刊标签", type: "text", value: "NO.01 · 效率好物清单" },
      { key: "title", label: "封面大标题", type: "text", value: "普通人用 AI 做视频的 3 个偷懒技巧" },
      { key: "tip1", label: "要点 1", type: "text", value: "先定模板，再让 AI 填文案，绝不从零乱画" },
      { key: "tip2", label: "要点 2", type: "text", value: "口播先一键去气口，节奏立刻紧凑两倍" },
      { key: "tip3", label: "要点 3", type: "text", value: "字幕只高亮每句 1 组关键词，高级不廉价" },
      { key: "accentColor", label: "杂志强调色", type: "color", value: "#ea580c" },
    ],
    html: `<div class="stage">
  <div class="frame-border"></div>
  <section id="x1" class="clip pad" data-start="0" data-duration="4" data-label="杂志封面">
    <div class="cover">
      <div class="issue">{{issueTag}}</div>
      <div class="rule"></div>
      <h1>{{title}}</h1>
      <div class="cover-foot">SCROLL-STOPPING EDITORIAL · 建议收藏</div>
    </div>
  </section>
  <section id="x2" class="clip pad" data-start="4" data-duration="5" data-label="三条干货">
    <div class="tips">
      <div class="tip"><span class="idx">01</span><p>{{tip1}}</p></div>
      <div class="tip"><span class="idx">02</span><p>{{tip2}}</p></div>
      <div class="tip"><span class="idx">03</span><p>{{tip3}}</p></div>
    </div>
  </section>
  <section id="x3" class="clip pad" data-start="9" data-duration="3" data-label="收藏引导">
    <div class="end">
      <div class="stamp">★ 收藏备用</div>
      <h2>把时间留给创意<br/>剪辑交给 AI</h2>
    </div>
  </section>
  <div id="hf-caption-bar" class="caption-bar"></div>
</div>`,
    css: `* { box-sizing: border-box; margin: 0; padding: 0; }
.stage { position: relative; width: 100%; height: 100%; overflow: hidden; background: #f5efe6; color: #1c1917; font-family: 'PingFang SC', 'Microsoft YaHei', Georgia, serif; }
.frame-border { position: absolute; inset: 34px; border: 2px solid rgba(28,25,23,0.16); border-radius: 26px; pointer-events: none; }
.pad { position: absolute; inset: 0; padding: 140px 84px 280px 84px; display: flex; align-items: center; justify-content: center; }
.cover { width: 100%; display: flex; flex-direction: column; gap: 28px; }
.issue { font-family: monospace; font-size: 26px; font-weight: 800; letter-spacing: 3px; color: {{accentColor}}; }
.rule { width: 140px; height: 6px; background: #1c1917; transform-origin: left center; }
.cover h1 { font-size: 78px; font-weight: 900; line-height: 1.24; color: #1c1917; }
.cover-foot { font-size: 24px; color: #57534e; letter-spacing: 2px; font-weight: 700; }
.tips { width: 100%; display: flex; flex-direction: column; gap: 26px; }
.tip { background: #fffbf5; border: 2px solid rgba(28,25,23,0.12); border-radius: 26px; padding: 36px 34px; display: flex; align-items: flex-start; gap: 22px; box-shadow: 0 18px 46px rgba(28,25,23,0.08); }
.idx { padding: 8px 16px; border-radius: 12px; background: {{accentColor}}; color: #fff; font-family: monospace; font-size: 26px; font-weight: 900; flex-shrink: 0; }
.tip p { font-size: 34px; font-weight: 800; line-height: 1.4; color: #1c1917; }
.end { text-align: center; display: flex; flex-direction: column; align-items: center; gap: 28px; }
.stamp { padding: 14px 36px; border-radius: 999px; background: {{accentColor}}; color: #fff; font-size: 32px; font-weight: 900; }
.end h2 { font-size: 66px; font-weight: 900; line-height: 1.28; }
.caption-bar { position: absolute; left: 72px; right: 72px; bottom: 260px; z-index: 99; text-align: center; font-size: 40px; font-weight: 900; color: #1c1917; pointer-events: none; }`,
    script: `const tl = gsap.timeline({ paused: true });
tl.from(".issue", { y: 18, opacity: 0, duration: 0.45, ease: "power3.out" }, 0.1);
tl.from(".rule", { scaleX: 0, duration: 0.45, ease: "power2.out" }, 0.25);
tl.from(".cover h1", { y: 40, opacity: 0, duration: 0.65, ease: "power3.out" }, 0.35);
tl.from(".cover-foot", { opacity: 0, duration: 0.45 }, 0.75);
tl.from(".tip", { y: 46, opacity: 0, stagger: 0.26, duration: 0.55, ease: "power3.out" }, 4.15);
tl.from(".stamp", { scale: 0.7, opacity: 0, duration: 0.45, ease: "back.out(1.7)" }, 9.1);
tl.from(".end h2", { y: 30, opacity: 0, duration: 0.55, ease: "power3.out" }, 9.35);
window.__timelines["main"] = tl;`,
  },
  {
    slug: "cn-vox-collage-explainer",
    title: "Vox 拼贴风知识科普",
    source: "builtin-cn",
    category: "talking-head",
    aspectRatio: "16:9",
    width: 1920,
    height: 1080,
    durationSec: 12,
    tags: ["Vox风格", "拼贴解说", "口播科普", "荧光笔"],
    description: "经典暖米纸纹理 + 荧光笔划重点 + 对比便签卡片，专为 B站/YouTube 深度科普口播设计。",
    themePreset: "warm-paper",
    captionStyle: "karaoke-bold",
    registryType: null,
    sourceUrl: null,
    variables: [
      { key: "topic", label: "科普话题", type: "text", value: "为什么好视频看起来都不像 PPT？" },
      { key: "highlight1", label: "荧光重点词 1", type: "text", value: "单一视觉主角" },
      { key: "highlight2", label: "荧光重点词 2", type: "text", value: "说完立刻让位" },
      { key: "accentColor", label: "荧光笔高亮色", type: "color", value: "#facc15" },
    ],
    html: `<div class="stage">
  <div class="paper-grid"></div>
  <section id="v1" class="clip wrap" data-start="0" data-duration="5" data-label="破题封面">
    <div class="note-hero">
      <div class="tape"></div>
      <div class="kicker">EXPLAINER · 拼贴解说</div>
      <h1>{{topic}}</h1>
    </div>
  </section>
  <section id="v2" class="clip wrap" data-start="5" data-duration="7" data-label="荧光笔拆解">
    <div class="excerpt">
      <div class="ex-label">CORE PRINCIPLE</div>
      <p>高留存知识视频的秘密只有两条：同一时刻屏幕只留 <mark class="mk m1">{{highlight1}}</mark>，讲完当前语义拍后 <mark class="mk m2">{{highlight2}}</mark>，绝不堆砌冗余卡片。</p>
    </div>
  </section>
  <div id="hf-caption-bar" class="caption-bar"></div>
</div>`,
    css: `* { box-sizing: border-box; margin: 0; padding: 0; }
.stage { position: relative; width: 100%; height: 100%; overflow: hidden; background: #f3ede2; color: #18181b; font-family: 'PingFang SC', 'Microsoft YaHei', sans-serif; }
.paper-grid { position: absolute; inset: 0; background-image: linear-gradient(rgba(24,24,27,0.06) 1px, transparent 1px), linear-gradient(90deg, rgba(24,24,27,0.06) 1px, transparent 1px); background-size: 48px 48px; }
.wrap { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; padding: 90px 120px; }
.note-hero { position: relative; max-width: 1420px; background: #fffdf9; border: 3px solid #18181b; border-radius: 16px; padding: 72px 84px; box-shadow: 18px 18px 0 #18181b; transform: rotate(-0.8deg); }
.tape { position: absolute; top: -22px; left: 50%; transform: translateX(-50%) rotate(2deg); width: 220px; height: 42px; background: rgba(250,204,21,0.75); }
.kicker { font-family: monospace; font-size: 24px; font-weight: 900; letter-spacing: 3px; color: #ea580c; margin-bottom: 24px; }
.note-hero h1 { font-size: 84px; font-weight: 900; line-height: 1.2; }
.excerpt { max-width: 1460px; background: #fffdf9; border: 3px solid #18181b; border-radius: 18px; padding: 68px 80px; box-shadow: 16px 16px 0 #18181b; }
.ex-label { font-family: monospace; font-size: 22px; font-weight: 900; color: #52525b; letter-spacing: 3px; margin-bottom: 26px; }
.excerpt p { font-size: 54px; font-weight: 800; line-height: 1.6; }
.mk { background: {{accentColor}}; color: #18181b; padding: 4px 16px; border-radius: 8px; }
.caption-bar { position: absolute; left: 100px; right: 100px; bottom: 52px; z-index: 99; text-align: center; font-size: 42px; font-weight: 900; color: #18181b; pointer-events: none; }`,
    script: `const tl = gsap.timeline({ paused: true });
tl.from(".note-hero", { y: 60, scale: 0.94, opacity: 0, duration: 0.65, ease: "power3.out" }, 0.15);
tl.from(".excerpt", { y: 50, opacity: 0, duration: 0.6, ease: "power3.out" }, 5.15);
tl.from(".m1", { opacity: 0.25, duration: 0.45 }, 6.2);
tl.from(".m2", { opacity: 0.25, duration: 0.45 }, 7.6);
window.__timelines["main"] = tl;`,
  },
  {
    slug: "cn-finance-data-rank",
    title: "财经深度动态数据榜单",
    source: "builtin-cn",
    category: "data-viz",
    aspectRatio: "16:9",
    width: 1920,
    height: 1080,
    durationSec: 12,
    tags: ["数据故事", "柱状图", "财经科普", "4K矢量"],
    description: "单焦点高亮柱状对比榜 + 大号 KPI 滚动结论，所有数字矢量锐利、绝不幻觉错数。",
    themePreset: "finance-navy",
    captionStyle: "minimal-clean",
    registryType: null,
    sourceUrl: null,
    variables: [
      { key: "chartTitle", label: "图表主标题", type: "text", value: "2026 视频生产方案单条耗时对比（分钟）" },
      { key: "bar1Label", label: "对比项 1", type: "text", value: "传统手动 AE/PR" },
      { key: "bar2Label", label: "对比项 2", type: "text", value: "纯 AI 反复抽卡" },
      { key: "bar3Label", label: "冠军项（高亮）", type: "text", value: "HyperFrames + MCP" },
      { key: "kpiBig", label: "核心结论数字", type: "text", value: "12× 提速" },
      { key: "accentColor", label: "高亮强调色", type: "color", value: "#10b981" },
    ],
    html: `<div class="stage">
  <div class="grid"></div>
  <section id="d1" class="clip wrap" data-start="0" data-duration="7.5" data-label="柱状对比榜">
    <div class="panel">
      <div class="kicker">DATA BENCHMARK · 实测数据对比</div>
      <h1>{{chartTitle}}</h1>
      <div class="bars">
        <div class="row"><span class="lbl">{{bar1Label}}</span><div class="track"><div class="fill dim" style="width:92%"></div></div><span class="val">180 min</span></div>
        <div class="row"><span class="lbl">{{bar2Label}}</span><div class="track"><div class="fill dim" style="width:48%"></div></div><span class="val">75 min</span></div>
        <div class="row focus"><span class="lbl">{{bar3Label}}</span><div class="track"><div class="fill hi" style="width:18%"></div></div><span class="val hi-t">15 min</span></div>
      </div>
    </div>
  </section>
  <section id="d2" class="clip wrap" data-start="7.5" data-duration="4.5" data-label="核心结论定格">
    <div class="kpi-box">
      <div class="kicker">KEY TAKEAWAY</div>
      <div class="big">{{kpiBig}}</div>
      <p>代码确定性排版 × 外部 Agent 全自动流水线</p>
    </div>
  </section>
  <div id="hf-caption-bar" class="caption-bar"></div>
</div>`,
    css: `* { box-sizing: border-box; margin: 0; padding: 0; }
.stage { position: relative; width: 100%; height: 100%; overflow: hidden; background: #071324; color: #f0f9ff; font-family: 'PingFang SC', 'Microsoft YaHei', sans-serif; }
.grid { position: absolute; inset: 0; background-image: radial-gradient(rgba(56,189,248,0.14) 1px, transparent 1px); background-size: 40px 40px; }
.wrap { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; padding: 80px 120px; }
.panel { width: 1560px; background: rgba(12,30,54,0.88); border: 1.5px solid rgba(56,189,248,0.28); border-radius: 32px; padding: 62px 72px; box-shadow: 0 36px 100px rgba(0,0,0,0.6); }
.kicker { font-family: monospace; color: {{accentColor}}; font-size: 22px; font-weight: 800; letter-spacing: 3px; margin-bottom: 18px; }
.panel h1 { font-size: 56px; font-weight: 900; margin-bottom: 48px; }
.bars { display: flex; flex-direction: column; gap: 34px; }
.row { display: grid; grid-template-columns: 360px 1fr 160px; align-items: center; gap: 26px; }
.lbl { font-size: 28px; font-weight: 700; color: #94a3b8; }
.row.focus .lbl { color: #ffffff; font-weight: 900; }
.track { height: 52px; border-radius: 14px; background: rgba(255,255,255,0.07); overflow: hidden; }
.fill { height: 100%; border-radius: 14px; transform-origin: left center; }
.fill.dim { background: #475569; }
.fill.hi { background: linear-gradient(90deg, {{accentColor}}, #38bdf8); box-shadow: 0 0 30px {{accentColor}}66; }
.val { font-family: monospace; font-size: 28px; font-weight: 800; color: #94a3b8; text-align: right; }
.val.hi-t { color: {{accentColor}}; font-size: 34px; }
.kpi-box { text-align: center; display: flex; flex-direction: column; align-items: center; gap: 22px; }
.big { font-size: 148px; font-weight: 900; color: {{accentColor}}; letter-spacing: -3px; line-height: 1.05; }
.kpi-box p { font-size: 34px; color: #cbd5e1; }
.caption-bar { position: absolute; left: 100px; right: 100px; bottom: 52px; z-index: 99; text-align: center; font-size: 40px; font-weight: 800; color: #fff; pointer-events: none; }`,
    script: `const tl = gsap.timeline({ paused: true });
tl.from(".panel", { y: 40, opacity: 0, duration: 0.6, ease: "power3.out" }, 0.1);
tl.from(".fill", { scaleX: 0, stagger: 0.25, duration: 0.85, ease: "power3.out" }, 0.6);
tl.from(".val", { opacity: 0, x: -16, stagger: 0.25, duration: 0.45 }, 1.0);
tl.from(".big", { scale: 0.72, opacity: 0, duration: 0.65, ease: "back.out(1.6)" }, 7.65);
tl.from(".kpi-box p", { y: 20, opacity: 0, duration: 0.5 }, 8.1);
window.__timelines["main"] = tl;`,
  },
  {
    slug: "cn-square-quote-card",
    title: "1:1 社交金句高光卡",
    source: "builtin-cn",
    category: "social",
    aspectRatio: "1:1",
    width: 1080,
    height: 1080,
    durationSec: 10,
    tags: ["1:1方屏", "金句卡", "朋友圈", "X/Twitter"],
    description: "适合微信视频号/朋友圈/X 分享的 1:1 方屏高质感金句卡：暗色微光底 + 逐行显现金句 + 作者署名单。",
    themePreset: "midnight-indigo",
    captionStyle: "glass-pill",
    registryType: null,
    sourceUrl: null,
    variables: [
      { key: "quote", label: "核心金句内容", type: "text", value: "最好的视频工作流，不是让人学剪辑软件，而是让 AI 替你把审美和规范跑成流水线。" },
      { key: "author", label: "作者 / 品牌署名", type: "text", value: "Agent Video Studio" },
      { key: "role", label: "副署名 / 日期", type: "text", value: "AI 导演协作工作台 · 2026" },
      { key: "accentColor", label: "高光强调色", type: "color", value: "#818cf8" },
    ],
    html: `<div class="stage">
  <div class="orb"></div>
  <section id="q1" class="clip box" data-start="0" data-duration="10" data-label="金句呈现">
    <div class="card">
      <div class="mark">“</div>
      <h1>{{quote}}</h1>
      <div class="author-row">
        <div class="av">A</div>
        <div>
          <div class="name">{{author}}</div>
          <div class="role">{{role}}</div>
        </div>
      </div>
    </div>
  </section>
  <div id="hf-caption-bar" class="caption-bar"></div>
</div>`,
    css: `* { box-sizing: border-box; margin: 0; padding: 0; }
.stage { position: relative; width: 100%; height: 100%; overflow: hidden; background: #06081a; color: #eef2ff; font-family: 'PingFang SC', 'Microsoft YaHei', sans-serif; }
.orb { position: absolute; width: 760px; height: 760px; border-radius: 50%; background: radial-gradient(circle, {{accentColor}}55, transparent 65%); right: -180px; top: -180px; filter: blur(80px); }
.box { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; padding: 84px; }
.card { width: 100%; border-radius: 40px; padding: 72px 64px; background: rgba(18,22,48,0.88); border: 2px solid rgba(129,140,248,0.34); box-shadow: 0 36px 100px rgba(0,0,0,0.65); display: flex; flex-direction: column; gap: 36px; }
.mark { font-size: 112px; line-height: 0.6; color: {{accentColor}}; font-weight: 900; }
.card h1 { font-size: 54px; font-weight: 800; line-height: 1.48; }
.author-row { display: flex; align-items: center; gap: 20px; padding-top: 24px; border-top: 1px solid rgba(255,255,255,0.12); }
.av { width: 68px; height: 68px; border-radius: 20px; background: linear-gradient(135deg, {{accentColor}}, #22d3ee); display: flex; align-items: center; justify-content: center; font-size: 32px; font-weight: 900; color: #fff; }
.name { font-size: 28px; font-weight: 800; }
.role { font-size: 22px; color: #a5b4fc; margin-top: 4px; }
.caption-bar { position: absolute; left: 60px; right: 60px; bottom: 38px; z-index: 99; text-align: center; font-size: 34px; font-weight: 800; color: #fff; pointer-events: none; }`,
    script: `const tl = gsap.timeline({ paused: true });
tl.to(".orb", { x: -120, y: 120, duration: 10, ease: "none" }, 0);
tl.from(".card", { y: 40, scale: 0.94, opacity: 0, duration: 0.65, ease: "power3.out" }, 0.1);
tl.from(".card h1", { y: 24, opacity: 0, duration: 0.7, ease: "power3.out" }, 0.35);
tl.from(".author-row", { y: 20, opacity: 0, duration: 0.55, ease: "power2.out" }, 0.8);
window.__timelines["main"] = tl;`,
  },
  {
    slug: "cn-cinema-trailer-239",
    title: "2.39:1 电影感剧情预告片",
    source: "builtin-cn",
    category: "cinema",
    aspectRatio: "16:9",
    width: 1920,
    height: 1080,
    durationSec: 12,
    tags: ["电影宽银幕", "漫剧预告", "Google Flow 混剪", "2.39:1"],
    description: "带 2.39:1 上下黑遮幅的电影级预告片框架，预留 Google Flow / Seedance / Kling 视频铺底位与双语大片字卡。",
    themePreset: "cinema-gold",
    captionStyle: "cinema-bar",
    registryType: null,
    sourceUrl: null,
    variables: [
      { key: "tagline", label: "预告悬念副标", type: "text", value: "当最后一台算力核心熄灭前 60 秒" },
      { key: "movieTitle", label: "片名大字", type: "text", value: "《深 空 回 响》" },
      { key: "enTitle", label: "英文副片名", type: "text", value: "ECHOES BEYOND THE HORIZON" },
      { key: "releaseDate", label: "上线档期 / 落款", type: "text", value: "COMING SOON · 4K HDR" },
      { key: "accentColor", label: "电影金强调色", type: "color", value: "#f59e0b" },
    ],
    html: `<div class="stage">
  <div class="ambient"></div>
  <div class="lb top"></div>
  <div class="lb bot"></div>
  <section id="c1" class="clip view" data-start="0" data-duration="5" data-label="悬念导语">
    <div class="t-center">
      <p class="tag-line">{{tagline}}</p>
    </div>
  </section>
  <section id="c2" class="clip view" data-start="5" data-duration="7" data-label="片名震撼定格">
    <div class="t-center">
      <h1>{{movieTitle}}</h1>
      <div class="en">{{enTitle}}</div>
      <div class="rel">{{releaseDate}}</div>
    </div>
  </section>
  <div id="hf-caption-bar" class="caption-bar"></div>
</div>`,
    css: `* { box-sizing: border-box; margin: 0; padding: 0; }
.stage { position: relative; width: 100%; height: 100%; overflow: hidden; background: #050506; color: #fafaf9; font-family: 'PingFang SC', 'Microsoft YaHei', Georgia, serif; }
.ambient { position: absolute; inset: 0; background: radial-gradient(circle at 50% 48%, rgba(245,158,11,0.22), rgba(220,38,38,0.08) 45%, #040405 82%); }
.lb { position: absolute; left: 0; right: 0; height: 132px; background: #000; z-index: 30; }
.lb.top { top: 0; } .lb.bot { bottom: 0; }
.view { position: absolute; left: 0; right: 0; top: 132px; bottom: 132px; display: flex; align-items: center; justify-content: center; padding: 60px 120px; }
.t-center { text-align: center; display: flex; flex-direction: column; align-items: center; gap: 26px; }
.tag-line { font-size: 54px; font-weight: 600; letter-spacing: 6px; color: #e7e5e4; }
.t-center h1 { font-size: 112px; font-weight: 900; letter-spacing: 14px; color: #ffffff; text-shadow: 0 12px 50px rgba(245,158,11,0.35); }
.en { font-family: monospace; font-size: 26px; letter-spacing: 10px; color: {{accentColor}}; font-weight: 700; }
.rel { margin-top: 18px; padding: 10px 30px; border: 1px solid {{accentColor}}66; font-family: monospace; font-size: 22px; letter-spacing: 5px; color: #d6d3d1; }
.caption-bar { position: absolute; left: 100px; right: 100px; bottom: 38px; z-index: 99; text-align: center; font-size: 38px; font-weight: 700; color: #fde68a; pointer-events: none; }`,
    script: `const tl = gsap.timeline({ paused: true });
tl.to(".ambient", { scale: 1.12, duration: 12, ease: "none" }, 0);
tl.from(".tag-line", { opacity: 0, letterSpacing: "14px", duration: 1.1, ease: "power2.out" }, 0.3);
tl.to(".tag-line", { opacity: 0, duration: 0.6, ease: "power2.in" }, 4.2);
tl.from(".t-center h1", { scale: 0.9, opacity: 0, duration: 1.0, ease: "power3.out" }, 5.2);
tl.from(".en", { y: 18, opacity: 0, duration: 0.7, ease: "power2.out" }, 5.8);
tl.from(".rel", { opacity: 0, duration: 0.6 }, 6.5);
window.__timelines["main"] = tl;`,
  },
  {
    slug: "cn-3d-product-showcase",
    title: "3D 产品旋转展示（影棚三点光 + GLB 模型槽）",
    source: "builtin-cn",
    category: "3d",
    aspectRatio: "16:9",
    width: 1920,
    height: 1080,
    durationSec: 10,
    tags: ["3D", "产品展示", "影棚三点光", "GLB", "透明合成"],
    description: "Three.js 影棚三点光 360° 产品旋转舞台，支持透明层与 2D 卡片真合成，可一键切换主色、转速与任意 GLB/glTF 模型素材。",
    themePreset: "default",
    captionStyle: "glass-pill",
    registryType: null,
    sourceUrl: null,
    variables: [
      { key: "brand", label: "品牌角标", type: "text", value: "NEXT-GEN 3D HARDWARE", defaultValue: "NEXT-GEN 3D HARDWARE" },
      { key: "headline", label: "主标题", type: "text", value: "旗舰设计 · 360° 立体呈现", defaultValue: "旗舰设计 · 360° 立体呈现" },
      { key: "subtitle", label: "卖点说明", type: "text", value: "影棚三点布光 · 原生 4K 矢量与 WebGL 同帧合成", defaultValue: "影棚三点布光 · 原生 4K 矢量与 WebGL 同帧合成" },
      { key: "accentColor", label: "产品主色", type: "color", value: "#128AFA", defaultValue: "#128AFA" },
      { key: "spinSpeed", label: "旋转速度 (rad/s)", type: "text", value: "0.95", defaultValue: "0.95" },
      { key: "lightIntensity", label: "光照强度倍率", type: "text", value: "1.1", defaultValue: "1.1" },
      { key: "modelAsset", label: "自定义 GLB 模型（可选）", type: "asset", value: "", defaultValue: "" },
    ],
    html: `<div class="stage">
  <div class="bg-layer"></div>
  <div class="clip hf-scene-3d" data-start="0" data-duration="10" data-label="3D 产品旋转舞台">
    <script type="application/json" class="hf-3d-spec">
    {
      "background": "transparent",
      "camera": {
        "position": [0, 1.35, 5.4],
        "lookAt": [0, 0.1, 0],
        "fov": 40,
        "keyframes": [
          { "t": 0, "position": [0.8, 1.8, 6.2], "lookAt": [0, 0.1, 0], "fov": 42 },
          { "t": 5, "position": [0, 1.2, 4.9], "lookAt": [0, 0.1, 0], "fov": 38, "ease": "easeInOut" },
          { "t": 10, "position": [-0.7, 1.45, 5.3], "lookAt": [0, 0.1, 0], "fov": 40, "ease": "easeInOut" }
        ]
      },
      "lights": {
        "preset": "studio-3point",
        "intensityScale": "{{lightIntensity}}"
      },
      "objects": [
        {
          "id": "pedestal",
          "type": "cylinder",
          "radiusTop": 1.65,
          "radiusBottom": 1.85,
          "height": 0.24,
          "position": [0, -1.25, 0],
          "color": "#1e293b",
          "metalness": 0.72,
          "roughness": 0.25
        },
        {
          "id": "halo-ring",
          "type": "torus",
          "radius": 1.95,
          "tube": 0.04,
          "position": [0, -1.1, 0],
          "rotationDeg": [90, 0, 0],
          "color": "{{accentColor}}",
          "emissive": "{{accentColor}}",
          "emissiveIntensity": 0.65,
          "metalness": 0.4,
          "roughness": 0.2,
          "animation": { "type": "pulse", "amplitude": 0.04, "speed": 2.2 }
        },
        {
          "id": "hero-core",
          "type": "icosahedron",
          "radius": 1.05,
          "detail": 1,
          "position": [0, 0.18, 0],
          "color": "{{accentColor}}",
          "emissive": "{{accentColor}}",
          "emissiveIntensity": 0.22,
          "metalness": 0.55,
          "roughness": 0.22,
          "hideWhenNonEmpty": "{{modelAsset}}",
          "hideWhenLoaded": "custom-glb-slot",
          "animation": [
            { "type": "spin", "axis": "y", "speed": "{{spinSpeed}}" },
            { "type": "float", "amplitude": 0.14, "speed": 1.8 }
          ]
        },
        {
          "id": "hero-orbit-band",
          "type": "torus",
          "radius": 1.48,
          "tube": 0.055,
          "position": [0, 0.18, 0],
          "rotationDeg": [68, 22, 0],
          "color": "#EAF6FF",
          "metalness": 0.85,
          "roughness": 0.15,
          "hideWhenNonEmpty": "{{modelAsset}}",
          "hideWhenLoaded": "custom-glb-slot",
          "animation": { "type": "spin", "axis": "z", "speed": 1.3 }
        },
        {
          "id": "custom-glb-slot",
          "type": "gltf",
          "src": "{{modelAsset}}",
          "autoFit": true,
          "fitSize": 2.45,
          "fitAlign": "ground",
          "position": [0, -1.12, 0],
          "animation": [
            { "type": "spin", "axis": "y", "speed": "{{spinSpeed}}" }
          ]
        }
      ]
    }
    </script>
  </div>
  <div class="clip hud-layer" data-start="0" data-duration="10" data-label="2D 品牌标题叠层">
    <div class="hud-top">
      <span class="pill">{{brand}}</span>
      <span class="spec-tag">3D STUDIO · 4K READY</span>
    </div>
    <div class="hud-bottom">
      <div class="glass-card">
        <h1>{{headline}}</h1>
        <p>{{subtitle}}</p>
      </div>
    </div>
  </div>
  <div id="hf-caption-bar" class="caption-bar"></div>
</div>`,
    css: `* { box-sizing: border-box; margin: 0; padding: 0; }
.stage { position: relative; width: 100%; height: 100%; overflow: hidden; background: #070d1d; font-family: 'PingFang SC', 'Microsoft YaHei', Inter, sans-serif; }
.bg-layer { position: absolute; inset: 0; background: radial-gradient(circle at 50% 42%, {{accentColor}}38 0%, #0b142a 52%, #050914 100%); z-index: 1; }
.hf-scene-3d { z-index: 10; }
.hud-layer { position: absolute; inset: 0; z-index: 20; pointer-events: none; display: flex; flex-direction: column; justify-content: space-between; padding: 54px 72px; }
.hud-top { display: flex; align-items: center; justify-content: space-between; }
.pill { padding: 10px 24px; border-radius: 999px; background: {{accentColor}}26; border: 1.5px solid {{accentColor}}; color: #ffffff; font-size: 20px; font-weight: 800; letter-spacing: 3px; }
.spec-tag { font-family: monospace; font-size: 18px; color: #9FD8FF; opacity: 0.85; letter-spacing: 2px; }
.hud-bottom { display: flex; justify-content: flex-start; }
.glass-card { max-width: 820px; padding: 28px 36px; border-radius: 24px; background: rgba(7, 13, 29, 0.68); border: 1.5px solid {{accentColor}}88; backdrop-filter: blur(14px); }
.glass-card h1 { font-size: 56px; font-weight: 900; color: #ffffff; letter-spacing: -0.02em; }
.glass-card p { margin-top: 10px; font-size: 24px; color: #cfe9ff; }
.caption-bar { position: absolute; left: 80px; right: 80px; bottom: 28px; z-index: 99; text-align: center; pointer-events: none; }`,
    script: `const tl = gsap.timeline({ paused: true });
tl.from(".hud-top", { y: -24, opacity: 0, duration: 0.7, ease: "power3.out" }, 0.15);
tl.from(".glass-card", { y: 40, opacity: 0, duration: 0.85, ease: "power3.out" }, 0.35);
window.__timelines["main"] = tl;`,
  },
  {
    slug: "cn-3d-title-intro",
    title: "3D 立体字电影级片头（挤出文字 + 运镜推进）",
    source: "builtin-cn",
    category: "3d",
    aspectRatio: "16:9",
    width: 1920,
    height: 1080,
    durationSec: 8,
    tags: ["3D", "立体字", "片头", "运镜推进", "中文支持"],
    description: "离线原生支持中文的 3D 挤出立体大片片头：金属斜边厚度 + 环形光晕 + 相机推进运镜 + 3D 粒子景深。",
    themePreset: "default",
    captionStyle: "cinema-bar",
    registryType: null,
    sourceUrl: null,
    variables: [
      { key: "title", label: "3D 立体主标", type: "text", value: "未来视界 2026", defaultValue: "未来视界 2026" },
      { key: "subtext", label: "副标题", type: "text", value: "HYPERFRAMES · THREE.JS ENGINE", defaultValue: "HYPERFRAMES · THREE.JS ENGINE" },
      { key: "accentColor", label: "立体字正色", type: "color", value: "#FFFFFF", defaultValue: "#FFFFFF" },
      { key: "sideColor", label: "立体挤出边色", type: "color", value: "#128AFA", defaultValue: "#128AFA" },
      { key: "bgColor", label: "场景底色", type: "color", value: "#070E20", defaultValue: "#070E20" },
      { key: "spinSpeed", label: "光环转速", type: "text", value: "0.75", defaultValue: "0.75" },
    ],
    html: `<div class="stage">
  <div class="clip hf-scene-3d" data-start="0" data-duration="8" data-label="3D 立体字推镜片头">
    <script type="application/json" class="hf-3d-spec">
    {
      "background": "{{bgColor}}",
      "fog": { "color": "{{bgColor}}", "near": 7, "far": 22 },
      "camera": {
        "position": [0, 0.3, 6.2],
        "lookAt": [0, 0, 0],
        "fov": 42,
        "keyframes": [
          { "t": 0, "position": [-1.2, 0.75, 8.2], "lookAt": [0, 0, 0], "fov": 48 },
          { "t": 4.2, "position": [0, 0.1, 4.9], "lookAt": [0, 0, 0], "fov": 40, "ease": "easeOut" },
          { "t": 8, "position": [0.65, -0.05, 4.5], "lookAt": [0, 0, 0], "fov": 38, "ease": "easeInOut" }
        ]
      },
      "lights": {
        "preset": "studio-3point",
        "intensityScale": 1.25
      },
      "objects": [
        {
          "id": "stars",
          "type": "particles",
          "count": 1400,
          "spread": 16,
          "shape": "sphere",
          "size": 0.085,
          "color": "{{sideColor}}",
          "color2": "#FFFFFF",
          "seed": 2026,
          "animation": { "type": "spin", "axis": "y", "speed": 0.18 }
        },
        {
          "id": "halo-back",
          "type": "torus",
          "radius": 2.45,
          "tube": 0.045,
          "position": [0, 0, -1.2],
          "rotationDeg": [18, 0, 0],
          "color": "{{sideColor}}",
          "emissive": "{{sideColor}}",
          "emissiveIntensity": 0.85,
          "animation": { "type": "spin", "axis": "z", "speed": "{{spinSpeed}}" }
        },
        {
          "id": "hero-3d-title",
          "type": "text",
          "text": "{{title}}",
          "subtext": "{{subtext}}",
          "width": 5.8,
          "height": 2.0,
          "depth": 0.34,
          "color": "{{accentColor}}",
          "sideColor": "{{sideColor}}",
          "position": [0, 0.05, 0],
          "animation": { "type": "float", "amplitude": 0.08, "speed": 1.6 },
          "keyframes": [
            { "t": 0, "rotationDeg": [12, -24, 0], "scale": 0.86 },
            { "t": 3.5, "rotationDeg": [2, 4, 0], "scale": 1.0, "ease": "easeOut" },
            { "t": 8, "rotationDeg": [-2, 10, 0], "scale": 1.04, "ease": "easeInOut" }
          ]
        }
      ]
    }
    </script>
  </div>
  <div class="clip cine-bars" data-start="0" data-duration="8" data-label="电影遮幅">
    <div class="bar top"></div>
    <div class="bar bot"></div>
  </div>
  <div id="hf-caption-bar" class="caption-bar"></div>
</div>`,
    css: `* { box-sizing: border-box; margin: 0; padding: 0; }
.stage { position: relative; width: 100%; height: 100%; overflow: hidden; background: {{bgColor}}; }
.hf-scene-3d { z-index: 10; }
.cine-bars { position: absolute; inset: 0; z-index: 20; pointer-events: none; }
.bar { position: absolute; left: 0; right: 0; height: 84px; background: rgba(3, 6, 14, 0.88); }
.bar.top { top: 0; border-bottom: 1px solid {{sideColor}}55; }
.bar.bot { bottom: 0; border-top: 1px solid {{sideColor}}55; }
.caption-bar { position: absolute; left: 90px; right: 90px; bottom: 20px; z-index: 99; text-align: center; pointer-events: none; }`,
    script: `const tl = gsap.timeline({ paused: true });
tl.from(".bar.top", { y: -84, duration: 0.7, ease: "power3.out" }, 0);
tl.from(".bar.bot", { y: 84, duration: 0.7, ease: "power3.out" }, 0);
window.__timelines["main"] = tl;`,
  },
  {
    slug: "cn-3d-data-globe",
    title: "3D 数据地球与粒子星空（KPI 数据大屏合成）",
    source: "builtin-cn",
    category: "3d",
    aspectRatio: "16:9",
    width: 1920,
    height: 1080,
    durationSec: 12,
    tags: ["3D", "数据地球", "粒子星空", "数据故事", "科技感"],
    description: "发光斐波那契点阵 3D 数据地球 + 轨道环 + 星空粒子，右侧透明叠合 2D 关键指标大字卡，适合科技发布与全球化数据故事。",
    themePreset: "default",
    captionStyle: "glass-pill",
    registryType: null,
    sourceUrl: null,
    variables: [
      { key: "headline", label: "主标题", type: "text", value: "全球算力网络实时覆盖", defaultValue: "全球算力网络实时覆盖" },
      { key: "metricValue", label: "核心数字", type: "text", value: "180+", defaultValue: "180+" },
      { key: "metricLabel", label: "指标说明", type: "text", value: "个国家与地区毫秒级边缘节点联动", defaultValue: "个国家与地区毫秒级边缘节点联动" },
      { key: "accentColor", label: "地球发光主色", type: "color", value: "#128AFA", defaultValue: "#128AFA" },
      { key: "spinSpeed", label: "地球自转速度", type: "text", value: "0.45", defaultValue: "0.45" },
      { key: "lightIntensity", label: "光照强度", type: "text", value: "1.15", defaultValue: "1.15" },
    ],
    html: `<div class="stage">
  <div class="space-bg"></div>
  <div class="clip hf-scene-3d" data-start="0" data-duration="12" data-label="3D 数据地球星空">
    <script type="application/json" class="hf-3d-spec">
    {
      "background": "transparent",
      "camera": {
        "position": [0.4, 0.5, 5.4],
        "lookAt": [-0.3, 0, 0],
        "fov": 42,
        "keyframes": [
          { "t": 0, "position": [0.9, 1.1, 6.4], "lookAt": [-0.25, 0, 0], "fov": 44 },
          { "t": 6, "position": [0.35, 0.45, 5.1], "lookAt": [-0.3, 0, 0], "fov": 40, "ease": "easeInOut" },
          { "t": 12, "position": [0.1, 0.25, 4.8], "lookAt": [-0.35, 0, 0], "fov": 39, "ease": "easeInOut" }
        ]
      },
      "lights": {
        "preset": "studio-3point",
        "intensityScale": "{{lightIntensity}}"
      },
      "objects": [
        {
          "id": "starfield",
          "type": "particles",
          "count": 1600,
          "spread": 18,
          "shape": "sphere",
          "size": 0.075,
          "color": "{{accentColor}}",
          "color2": "#EAF6FF",
          "seed": 77,
          "animation": { "type": "spin", "axis": "y", "speed": 0.08 }
        },
        {
          "id": "earth-globe",
          "type": "globe",
          "radius": 1.62,
          "position": [-1.25, 0, 0],
          "color": "{{accentColor}}",
          "accentColor": "#4FB3FF",
          "gridColor": "#9FD8FF",
          "dotCount": 1600,
          "ringCount": 2,
          "animation": [
            { "type": "spin", "axis": "y", "speed": "{{spinSpeed}}" },
            { "type": "float", "amplitude": 0.1, "speed": 1.2 }
          ]
        }
      ]
    }
    </script>
  </div>
  <div class="clip kpi-overlay" data-start="0" data-duration="12" data-label="2D 指标浮层">
    <div class="kpi-panel">
      <div class="k-tag">GLOBAL TELEMETRY · LIVE 3D</div>
      <h1>{{headline}}</h1>
      <div class="k-num">{{metricValue}}</div>
      <div class="k-desc">{{metricLabel}}</div>
    </div>
  </div>
  <div id="hf-caption-bar" class="caption-bar"></div>
</div>`,
    css: `* { box-sizing: border-box; margin: 0; padding: 0; }
.stage { position: relative; width: 100%; height: 100%; overflow: hidden; background: #040917; font-family: 'PingFang SC', 'Microsoft YaHei', Inter, sans-serif; }
.space-bg { position: absolute; inset: 0; background: radial-gradient(circle at 32% 50%, {{accentColor}}35 0%, #07122a 48%, #030712 100%); z-index: 1; }
.hf-scene-3d { z-index: 10; }
.kpi-overlay { position: absolute; inset: 0; z-index: 20; display: flex; align-items: center; justify-content: flex-end; padding: 72px 96px; pointer-events: none; }
.kpi-panel { width: 720px; padding: 48px 52px; border-radius: 28px; background: rgba(6, 13, 30, 0.72); border: 1.5px solid {{accentColor}}88; backdrop-filter: blur(14px); display: flex; flex-direction: column; gap: 18px; }
.k-tag { font-family: monospace; font-size: 18px; font-weight: 800; letter-spacing: 3px; color: #4FB3FF; }
.kpi-panel h1 { font-size: 52px; font-weight: 900; color: #ffffff; line-height: 1.18; }
.k-num { font-size: 128px; font-weight: 900; line-height: 1; color: {{accentColor}}; text-shadow: 0 0 42px {{accentColor}}66; font-variant-numeric: tabular-nums; }
.k-desc { font-size: 26px; color: #cfe9ff; line-height: 1.45; }
.caption-bar { position: absolute; left: 80px; right: 80px; bottom: 28px; z-index: 99; text-align: center; pointer-events: none; }`,
    script: `const tl = gsap.timeline({ paused: true });
tl.from(".kpi-panel", { x: 70, opacity: 0, duration: 0.9, ease: "power3.out" }, 0.25);
tl.from(".k-num", { scale: 0.86, opacity: 0, duration: 0.75, ease: "back.out(1.6)" }, 0.65);
window.__timelines["main"] = tl;`,
  },
];
