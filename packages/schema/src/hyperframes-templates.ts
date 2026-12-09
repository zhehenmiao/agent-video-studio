import type { HyperframesComposition, WorkflowId } from "./types.js";

/**
 * Pure HTML + CSS + GSAP HyperFrames Starter Compositions (zero React/Webpack compilation!).
 * Every template strictly follows the HyperFrames deterministic contract:
 *  - Root data-composition-id="main", .clip[data-start][data-duration]
 *  - Paused GSAP master timeline registered on window.__timelines["main"]
 *  - Live subtitle overlay reading window.__captions & beat pulse reading window.__beats
 */
export function createHyperframesStarter(workflowId: WorkflowId): HyperframesComposition {
  if (workflowId === "talking-head") {
    return {
      compositionId: "main",
      variables: [],
      themePreset: "default",
      captionStyle: "karaoke-bold",
      html: `<div class="stage">
  <div class="bg-orb orb-a"></div>
  <div class="bg-orb orb-b"></div>
  <div class="bg-grid"></div>

  <!-- 幕 1 (0-4.5s): 反常识破题金句 -->
  <section id="scene-hook" class="clip scene" data-start="0" data-duration="4.5" data-track-index="1">
    <div class="hook-card">
      <div class="eyebrow">TALKING HEAD · 七层反 PPT 法则</div>
      <h1>90% 的 AI 口播像 PPT，<br/>因为每句话都在硬塞元素。</h1>
      <p class="sub">HyperFrames 零编译直出 · 声画字级锚定 · 说完即让位</p>
    </div>
  </section>

  <!-- 幕 2 (4.5-10s): 荧光笔核心拆解 -->
  <section id="scene-highlight" class="clip scene" data-start="4.5" data-duration="5.5" data-track-index="1">
    <div class="doc-card">
      <div class="doc-tag">核心方法论 · HIGHLIGHT</div>
      <div class="doc-text">
        把剪辑的复杂性藏在后台：配音与 BGM 交由 <span class="hl hl-1">独立 FFmpeg 精准混音</span>，
        画面交由 AI 编写 <span class="hl hl-2">确定性 HTML + GSAP</span>，你只需动嘴审片。
      </div>
    </div>
  </section>

  <!-- 幕 3 (10-15s): 结尾关注引导 -->
  <section id="scene-outro" class="clip scene" data-start="10" data-duration="5" data-track-index="1">
    <div class="outro-box">
      <div class="badge-mark">HF</div>
      <h2>只管动嘴提需求，AI 负责全自动成片</h2>
      <div class="cta-pill">点赞 · 关注 · 1080p / 2K / 4K 一键导出</div>
    </div>
  </section>

  <!-- 顶层同步字幕（永不被任何画面遮挡） -->
  <div id="hf-caption-bar" class="caption-bar"></div>
</div>`,
      css: `* { box-sizing: border-box; margin: 0; padding: 0; }
.stage { position: relative; width: 100%; height: 100%; overflow: hidden; background: #090712; color: #f8fafc; font-family: 'PingFang SC', 'Microsoft YaHei', Inter, system-ui, sans-serif; }
.bg-orb { position: absolute; border-radius: 50%; filter: blur(110px); opacity: 0.45; }
.orb-a { width: 780px; height: 780px; background: #9333ea; left: -160px; top: -180px; }
.orb-b { width: 720px; height: 720px; background: #ec4899; right: -160px; bottom: -200px; }
.bg-grid { position: absolute; inset: 0; background-image: radial-gradient(rgba(255,255,255,0.08) 1px, transparent 1px); background-size: 44px 44px; opacity: 0.45; }
.scene { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; padding: 90px 120px; }
.hook-card { max-width: 1440px; text-align: center; }
.eyebrow { display: inline-block; padding: 10px 26px; border-radius: 999px; background: rgba(236,72,153,0.18); border: 1px solid rgba(236,72,153,0.5); color: #f9a8d4; font-family: monospace; font-size: 22px; font-weight: 700; letter-spacing: 3px; margin-bottom: 34px; }
.hook-card h1 { font-size: 82px; font-weight: 900; line-height: 1.22; letter-spacing: -1px; margin-bottom: 28px; }
.hook-card .sub { font-size: 32px; color: #cbd5e1; }
.doc-card { width: 1420px; padding: 72px 84px; border-radius: 34px; background: rgba(18, 15, 31, 0.88); border: 1.5px solid rgba(236,72,153,0.42); box-shadow: 0 40px 120px rgba(0,0,0,0.65); }
.doc-tag { font-family: monospace; color: #f472b6; font-size: 22px; letter-spacing: 3px; margin-bottom: 32px; font-weight: 700; }
.doc-text { font-size: 52px; font-weight: 700; line-height: 1.6; color: #f1f5f9; }
.hl { padding: 4px 16px; border-radius: 12px; background: linear-gradient(90deg, rgba(236,72,153,0.45), rgba(168,85,247,0.45)); color: #ffffff; }
.outro-box { text-align: center; display: flex; flex-direction: column; align-items: center; gap: 28px; }
.badge-mark { width: 120px; height: 120px; border-radius: 32px; background: linear-gradient(135deg, #ec4899, #8b5cf6); display: flex; align-items: center; justify-content: center; font-size: 48px; font-weight: 900; box-shadow: 0 24px 60px rgba(236,72,153,0.45); }
.outro-box h2 { font-size: 62px; font-weight: 900; }
.cta-pill { padding: 16px 42px; border-radius: 999px; background: rgba(255,255,255,0.1); border: 1.5px solid rgba(255,255,255,0.28); font-size: 28px; font-weight: 700; color: #f9a8d4; }
.caption-bar { position: absolute; left: 100px; right: 100px; bottom: 56px; z-index: 99; text-align: center; font-size: 42px; font-weight: 800; color: #ffffff; text-shadow: 0 4px 20px rgba(0,0,0,0.92); pointer-events: none; }`,
      script: `const tl = gsap.timeline({ paused: true });
tl.to(".orb-a", { x: 180, y: 120, duration: 15, ease: "none" }, 0);
tl.to(".orb-b", { x: -160, y: -100, duration: 15, ease: "none" }, 0);

// 幕 1
tl.from(".hook-card .eyebrow", { y: 28, opacity: 0, duration: 0.55, ease: "power3.out" }, 0.1);
tl.from(".hook-card h1", { y: 42, opacity: 0, duration: 0.7, ease: "power3.out" }, 0.25);
tl.from(".hook-card .sub", { y: 24, opacity: 0, duration: 0.6, ease: "power2.out" }, 0.55);

// 幕 2
tl.from(".doc-card", { y: 48, scale: 0.96, opacity: 0, duration: 0.65, ease: "power3.out" }, 4.6);
tl.from(".hl-1", { opacity: 0.2, duration: 0.45 }, 5.6);
tl.from(".hl-2", { opacity: 0.2, duration: 0.45 }, 6.8);

// 幕 3
tl.from(".outro-box .badge-mark", { scale: 0.6, opacity: 0, duration: 0.6, ease: "back.out(1.7)" }, 10.15);
tl.from(".outro-box h2", { y: 30, opacity: 0, duration: 0.6, ease: "power3.out" }, 10.45);
tl.from(".outro-box .cta-pill", { y: 24, opacity: 0, duration: 0.55, ease: "power2.out" }, 10.8);

window.__timelines["main"] = tl;`,
    };
  }

  if (workflowId === "data-story") {
    return {
      compositionId: "main",
      variables: [],
      themePreset: "finance-navy",
      captionStyle: "minimal-clean",
      html: `<div class="stage">
  <div class="grid-bg"></div>
  <div class="glow"></div>

  <!-- 幕 1 (0-5s): 3Blue1Brown 推导黑板 -->
  <section id="scene-formula" class="clip scene" data-start="0" data-duration="5" data-track-index="1">
    <div class="board">
      <div class="kicker">DATA STORY · 核心原理推导</div>
      <h1>为什么 HTML + GSAP 引擎导出 4K 更快？</h1>
      <div class="step-row s1"><span class="idx">01</span><code>DOM + GSAP Timeline(paused)</code><span class="note">零 React/Webpack 本地编译</span></div>
      <div class="step-row s2"><span class="idx">02</span><code>Headless Seek(t = frame / fps)</code><span class="note">100% 确定性逐帧拍照</span></div>
      <div class="step-row s3"><span class="idx">03</span><code>FFmpeg Mix(-14 LUFS) + Mux</code><span class="note">独立专业混音，音画零错位</span></div>
    </div>
  </section>

  <!-- 幕 2 (5-10.5s): 动态 SVG 折线增长图 -->
  <section id="scene-chart" class="clip scene" data-start="5" data-duration="5.5" data-track-index="1">
    <div class="chart-card">
      <div class="chart-head">
        <div>
          <div class="kicker">PERFORMANCE BENCHMARK</div>
          <h2>AI 迭代修改生效延迟对比（秒）</h2>
        </div>
        <div class="peak-badge">0.05s 实时生效</div>
      </div>
      <svg viewBox="0 0 1200 380" class="chart-svg">
        <defs>
          <linearGradient id="areaG" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#22d3ee" stop-opacity="0.45"/>
            <stop offset="100%" stop-color="#22d3ee" stop-opacity="0"/>
          </linearGradient>
        </defs>
        <path class="chart-area" d="M 80 310 L 300 265 L 520 215 L 740 155 L 960 95 L 1120 45 L 1120 340 L 80 340 Z" fill="url(#areaG)"/>
        <path id="trend-line" d="M 80 310 L 300 265 L 520 215 L 740 155 L 960 95 L 1120 45" fill="none" stroke="#22d3ee" stroke-width="8" stroke-linecap="round" stroke-linejoin="round" stroke-dasharray="1400" stroke-dashoffset="1400"/>
        <circle class="pt" cx="80" cy="310" r="10" fill="#0f172a" stroke="#22d3ee" stroke-width="5"/>
        <circle class="pt" cx="520" cy="215" r="10" fill="#0f172a" stroke="#22d3ee" stroke-width="5"/>
        <circle class="pt" cx="1120" cy="45" r="14" fill="#ffffff" stroke="#10b981" stroke-width="6"/>
      </svg>
    </div>
  </section>

  <!-- 幕 3 (10.5-15s): 核心大指标收尾 -->
  <section id="scene-kpi" class="clip scene" data-start="10.5" data-duration="4.5" data-track-index="1">
    <div class="kpi-box">
      <div class="kicker">NATIVE VECTOR SHARPNESS</div>
      <div class="kpi-num">3840 × 2160</div>
      <div class="kpi-label">原生 4K 锐利矢量导出 · 零编译等待</div>
    </div>
  </section>
</div>`,
      css: `* { box-sizing: border-box; margin: 0; padding: 0; }
.stage { position: relative; width: 100%; height: 100%; overflow: hidden; background: #050a10; color: #f0fdf4; font-family: 'PingFang SC', 'Microsoft YaHei', Inter, sans-serif; }
.grid-bg { position: absolute; inset: 0; background-image: linear-gradient(rgba(34,211,238,0.06) 1px, transparent 1px), linear-gradient(90deg, rgba(34,211,238,0.06) 1px, transparent 1px); background-size: 48px 48px; }
.glow { position: absolute; width: 900px; height: 900px; left: 50%; top: 50%; margin: -450px 0 0 -450px; background: radial-gradient(circle, rgba(16,185,129,0.22), transparent 65%); }
.scene { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; padding: 80px 110px; }
.board, .chart-card { width: 1500px; padding: 56px 68px; border-radius: 30px; background: rgba(10, 18, 28, 0.9); border: 1.5px solid rgba(34,211,238,0.35); box-shadow: 0 40px 120px rgba(0,0,0,0.65); }
.kicker { font-family: monospace; color: #22d3ee; font-size: 20px; font-weight: 700; letter-spacing: 3px; margin-bottom: 14px; }
.board h1 { font-size: 52px; font-weight: 900; margin-bottom: 34px; }
.step-row { display: flex; align-items: center; gap: 24px; padding: 24px 30px; border-radius: 18px; background: rgba(15, 23, 42, 0.85); border: 1px solid rgba(148,163,184,0.2); margin-bottom: 18px; }
.step-row .idx { padding: 8px 16px; border-radius: 10px; background: #10b981; color: #022c22; font-family: monospace; font-weight: 900; font-size: 22px; }
.step-row code { font-family: monospace; font-size: 30px; color: #e2e8f0; flex: 1; }
.step-row .note { font-size: 24px; color: #94a3b8; }
.chart-head { display: flex; justify-content: space-between; align-items: center; margin-bottom: 24px; }
.chart-head h2 { font-size: 46px; font-weight: 800; }
.peak-badge { padding: 12px 26px; border-radius: 999px; background: rgba(16,185,129,0.2); border: 1px solid #10b981; color: #34d399; font-family: monospace; font-size: 24px; font-weight: 800; }
.chart-svg { width: 100%; height: auto; overflow: visible; }
.kpi-box { text-align: center; }
.kpi-num { font-size: 132px; font-weight: 900; font-family: monospace; background: linear-gradient(90deg, #10b981, #22d3ee); -webkit-background-clip: text; color: transparent; letter-spacing: -2px; margin: 16px 0; }
.kpi-label { font-size: 36px; color: #cbd5e1; font-weight: 600; }`,
      script: `const tl = gsap.timeline({ paused: true });
tl.from(".board", { y: 36, opacity: 0, duration: 0.6, ease: "power3.out" }, 0.1);
tl.from(".s1", { x: -40, opacity: 0, duration: 0.55, ease: "power3.out" }, 0.6);
tl.from(".s2", { x: -40, opacity: 0, duration: 0.55, ease: "power3.out" }, 1.6);
tl.from(".s3", { x: -40, opacity: 0, duration: 0.55, ease: "power3.out" }, 2.6);

tl.from(".chart-card", { y: 40, opacity: 0, duration: 0.6, ease: "power3.out" }, 5.1);
tl.to("#trend-line", { strokeDashoffset: 0, duration: 2.2, ease: "power2.inOut" }, 5.5);
tl.from(".chart-area", { opacity: 0, duration: 1.2 }, 6.2);
tl.from(".pt", { scale: 0, transformOrigin: "center", stagger: 0.35, duration: 0.45, ease: "back.out(2)" }, 6.0);

tl.from(".kpi-num", { scale: 0.8, opacity: 0, duration: 0.75, ease: "power3.out" }, 10.7);
tl.from(".kpi-label", { y: 24, opacity: 0, duration: 0.55, ease: "power2.out" }, 11.2);
window.__timelines["main"] = tl;`,
    };
  }

  if (workflowId === "ai-drama") {
    return {
      compositionId: "main",
      variables: [],
      themePreset: "cinema-gold",
      captionStyle: "cinema-bar",
      html: `<div class="stage">
  <!-- 镜 1 (0-5s): 序幕片头 -->
  <section id="shot-0" class="clip shot" data-start="0" data-duration="5" data-track-index="1">
    <div class="film-bg bg1"></div>
    <div class="title-wrap">
      <div class="ep-tag">EPISODE 01 · AI CINEMA</div>
      <h1>《最后一盏算力灯》</h1>
      <p>HyperFrames 2.39:1 电影宽银幕 · Seedance / Kling / Veo 镜头容器</p>
    </div>
  </section>

  <!-- 镜 2 (5-10s): 2.39:1 电影推进镜头 -->
  <section id="shot-1" class="clip shot" data-start="5" data-duration="5" data-track-index="1">
    <div class="film-bg bg2"></div>
    <div class="scene-meta">SCENE 01 · EXT. RAINY SERVER TOWER · NIGHT</div>
    <div class="cinema-sub">
      <div class="cn">当整座城市的算力同时熄灭，只有第 39 号机柜的蓝灯还在呼吸。</div>
      <div class="en">When the city's compute went dark, only Rack 39 kept breathing.</div>
    </div>
  </section>

  <!-- 镜 3 (10-15s): 角色分镜对白 -->
  <section id="shot-2" class="clip shot" data-start="10" data-duration="5" data-track-index="1">
    <div class="film-bg bg3"></div>
    <div class="dialogue-box">
      <div class="speaker">林默 · 架构师</div>
      <div class="line">“别拔电源——它刚刚自己剪完了第一支 4K 电影。”</div>
    </div>
  </section>

  <!-- 2.39:1 电影上下黑边 -->
  <div class="letterbox top"></div>
  <div class="letterbox bottom"></div>
</div>`,
      css: `* { box-sizing: border-box; margin: 0; padding: 0; }
.stage { position: relative; width: 100%; height: 100%; overflow: hidden; background: #050408; color: #fef3c7; font-family: 'PingFang SC', 'Microsoft YaHei', serif; }
.shot { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; }
.film-bg { position: absolute; inset: -6%; }
.bg1 { background: radial-gradient(circle at 35% 45%, rgba(245,158,11,0.34), transparent 55%), radial-gradient(circle at 75% 65%, rgba(185,28,28,0.28), #07050a 75%); }
.bg2 { background: radial-gradient(circle at 60% 40%, rgba(34,211,238,0.28), transparent 50%), linear-gradient(135deg, #0b1224 0%, #05050a 100%); }
.bg3 { background: radial-gradient(circle at 30% 50%, rgba(239,68,68,0.32), transparent 52%), linear-gradient(160deg, #1a0f18 0%, #07060a 100%); }
.title-wrap { position: relative; z-index: 2; text-align: center; }
.ep-tag { font-family: monospace; color: #f59e0b; font-size: 22px; letter-spacing: 6px; margin-bottom: 24px; }
.title-wrap h1 { font-size: 92px; font-weight: 900; letter-spacing: 6px; margin-bottom: 22px; }
.title-wrap p { font-size: 26px; color: rgba(254,243,199,0.72); font-family: sans-serif; }
.scene-meta { position: absolute; top: 14%; left: 72px; z-index: 5; font-family: monospace; font-size: 20px; letter-spacing: 3px; color: rgba(255,255,255,0.52); }
.cinema-sub { position: absolute; bottom: 15%; left: 100px; right: 100px; z-index: 5; text-align: center; text-shadow: 0 4px 24px #000; }
.cinema-sub .cn { font-size: 44px; font-weight: 700; color: #fefce8; font-family: sans-serif; }
.cinema-sub .en { font-size: 24px; color: rgba(254,243,199,0.75); margin-top: 10px; font-style: italic; }
.dialogue-box { position: relative; z-index: 5; width: 1420px; margin-top: 260px; padding: 34px 44px; border-radius: 22px; background: rgba(10, 9, 14, 0.86); border: 1.5px solid rgba(245,158,11,0.55); font-family: sans-serif; }
.speaker { display: inline-block; padding: 6px 18px; border-radius: 8px; background: #f59e0b; color: #09080c; font-weight: 800; font-size: 22px; margin-bottom: 16px; }
.line { font-size: 40px; font-weight: 700; color: #ffffff; }
.letterbox { position: absolute; left: 0; right: 0; height: 11%; background: #000; z-index: 50; }
.letterbox.top { top: 0; }
.letterbox.bottom { bottom: 0; }`,
      script: `const tl = gsap.timeline({ paused: true });
tl.from(".title-wrap h1", { scale: 0.92, opacity: 0, duration: 1.1, ease: "power3.out" }, 0.3);
tl.from(".title-wrap p", { y: 20, opacity: 0, duration: 0.8, ease: "power2.out" }, 0.9);
tl.to(".bg2", { scale: 1.12, duration: 5, ease: "none" }, 5);
tl.from(".cinema-sub", { y: 20, opacity: 0, duration: 0.7, ease: "power2.out" }, 5.4);
tl.to(".bg3", { scale: 1.1, x: -30, duration: 5, ease: "none" }, 10);
tl.from(".dialogue-box", { y: 36, opacity: 0, duration: 0.65, ease: "power3.out" }, 10.3);
window.__timelines["main"] = tl;`,
    };
  }

  if (workflowId === "short-viral") {
    return {
      compositionId: "main",
      variables: [
        { key: "hookTop", label: "开场痛点标签", type: "text", value: "别再花 3 小时剪视频了" },
        { key: "productName", label: "核心商品 / 卖点名", type: "text", value: "AI 一键爆款剪辑台" },
        { key: "origPrice", label: "划线原价", type: "text", value: "¥299" },
        { key: "salePrice", label: "限时特惠价", type: "text", value: "¥99" },
        { key: "accentColor", label: "爆款主强调色", type: "color", value: "#f97316" },
      ],
      themePreset: "default",
      captionStyle: "neon-pop",
      html: `<div class="stage">
  <div class="bg-glow g1"></div>
  <div class="bg-glow g2"></div>
  <div class="top-progress"><div class="top-progress-fill"></div></div>

  <!-- 幕 1 (0-3.5s): 前 3 秒强钩子（严格遵守抖音/小红书安全区：顶>=150px 右>=150px 底>=380px） -->
  <section id="scene-hook" class="clip safe-zone" data-start="0" data-duration="3.5" data-track-index="1">
    <div class="hook-box">
      <div class="hot-tag">🔥 {{hookTop}}</div>
      <h1>3 秒抓住注意力<br/><span>一条视频只打一个爆点</span></h1>
      <div class="hook-sub">9:16 安全区防遮挡 · 右侧点赞栏自动避让</div>
    </div>
  </section>

  <!-- 幕 2 (3.5-8.5s): 商品核心展示 + 视觉打断卖点卡 -->
  <section id="scene-sku" class="clip safe-zone" data-start="3.5" data-duration="5" data-track-index="1">
    <div class="sku-card">
      <div class="sku-badge">爆款推荐 · SKU 01</div>
      <div class="sku-visual">
        <div class="sku-ring"></div>
        <div class="sku-title">{{productName}}</div>
      </div>
      <div class="sell-points">
        <div class="sp sp1">✦ 1080×1920 竖屏原生高清</div>
        <div class="sp sp2">✦ 左侧填表改词秒出下一款</div>
        <div class="sp sp3">✦ 自动卡点 BGM + 爆款字幕</div>
      </div>
    </div>
  </section>

  <!-- 幕 3 (8.5-15s): 原价划线 + 限时折扣倒计时收尾 -->
  <section id="scene-offer" class="clip safe-zone" data-start="8.5" data-duration="6.5" data-track-index="1">
    <div class="offer-box">
      <div class="countdown-pill">⚡ 限时福利 · 仅剩今日</div>
      <div class="price-row">
        <span class="orig-price">{{origPrice}}<i class="strike"></i></span>
        <span class="sale-price">{{salePrice}}</span>
      </div>
      <div class="offer-name">{{productName}}</div>
      <div class="cta-btn">点击下方立即体验 ↗</div>
    </div>
  </section>

  <div id="hf-caption-bar" class="caption-bar"></div>
</div>`,
      css: `* { box-sizing: border-box; margin: 0; padding: 0; }
.stage { position: relative; width: 100%; height: 100%; overflow: hidden; background: #0b0812; color: #ffffff; font-family: 'PingFang SC', 'Microsoft YaHei', Inter, system-ui, sans-serif; }
.bg-glow { position: absolute; border-radius: 50%; filter: blur(110px); opacity: 0.45; }
.g1 { width: 620px; height: 620px; background: {{accentColor}}; left: -160px; top: 120px; }
.g2 { width: 580px; height: 580px; background: #ec4899; right: -160px; bottom: 260px; }
.top-progress { position: absolute; left: 48px; right: 48px; top: 112px; height: 8px; border-radius: 99px; background: rgba(255,255,255,0.14); overflow: hidden; z-index: 30; }
.top-progress-fill { width: 100%; height: 100%; background: linear-gradient(90deg, {{accentColor}}, #f43f5e); transform-origin: left center; }
/* 严格抖音/小红书 9:16 安全区：顶部>=160px，右侧>=150px 避点赞栏，底部>=400px 避文案栏 */
.safe-zone { position: absolute; inset: 0; padding: 170px 156px 410px 64px; display: flex; align-items: center; justify-content: center; }
.hook-box { width: 100%; display: flex; flex-direction: column; align-items: flex-start; gap: 30px; }
.hot-tag { padding: 14px 28px; border-radius: 999px; background: rgba(249,115,22,0.22); border: 2px solid {{accentColor}}; color: #fed7aa; font-size: 32px; font-weight: 800; }
.hook-box h1 { font-size: 76px; font-weight: 900; line-height: 1.22; letter-spacing: -1px; }
.hook-box h1 span { color: {{accentColor}}; }
.hook-sub { font-size: 30px; color: #cbd5e1; padding: 14px 22px; border-left: 6px solid {{accentColor}}; background: rgba(255,255,255,0.06); border-radius: 0 16px 16px 0; }
.sku-card { width: 100%; border-radius: 36px; padding: 48px 40px; background: rgba(18,14,28,0.88); border: 2px solid rgba(255,255,255,0.14); box-shadow: 0 36px 100px rgba(0,0,0,0.65); display: flex; flex-direction: column; gap: 32px; }
.sku-badge { align-self: flex-start; padding: 10px 24px; border-radius: 999px; background: {{accentColor}}; color: #09090b; font-size: 26px; font-weight: 900; }
.sku-visual { position: relative; height: 340px; border-radius: 26px; background: radial-gradient(circle at 50% 40%, rgba(249,115,22,0.34), rgba(15,12,24,0.95)); border: 1.5px solid rgba(249,115,22,0.45); display: flex; align-items: center; justify-content: center; padding: 28px; text-align: center; overflow: hidden; }
.sku-ring { position: absolute; width: 280px; height: 280px; border-radius: 50%; border: 3px dashed rgba(255,255,255,0.22); }
.sku-title { position: relative; z-index: 2; font-size: 56px; font-weight: 900; line-height: 1.25; }
.sell-points { display: flex; flex-direction: column; gap: 18px; }
.sp { padding: 20px 26px; border-radius: 18px; background: rgba(255,255,255,0.06); border: 1px solid rgba(255,255,255,0.12); font-size: 30px; font-weight: 700; color: #f8fafc; }
.offer-box { width: 100%; text-align: center; display: flex; flex-direction: column; align-items: center; gap: 32px; padding: 54px 36px; border-radius: 38px; background: rgba(20,12,24,0.9); border: 2px solid {{accentColor}}; box-shadow: 0 32px 100px rgba(249,115,22,0.3); }
.countdown-pill { padding: 12px 30px; border-radius: 999px; background: rgba(244,63,94,0.22); border: 1.5px solid #fb7185; color: #fda4af; font-size: 30px; font-weight: 800; }
.price-row { display: flex; align-items: baseline; justify-content: center; gap: 28px; }
.orig-price { position: relative; font-size: 58px; font-weight: 700; color: #94a3b8; }
.strike { position: absolute; left: -6px; right: -6px; top: 52%; height: 7px; background: #ef4444; transform: rotate(-8deg); transform-origin: left center; }
.sale-price { font-size: 124px; font-weight: 900; color: {{accentColor}}; line-height: 1; text-shadow: 0 12px 40px rgba(249,115,22,0.45); }
.offer-name { font-size: 40px; font-weight: 800; color: #f8fafc; }
.cta-btn { width: 100%; padding: 26px 32px; border-radius: 22px; background: linear-gradient(135deg, {{accentColor}}, #ec4899); color: #fff; font-size: 36px; font-weight: 900; box-shadow: 0 18px 50px rgba(236,72,153,0.45); }
/* 字幕黄金区：9:16 高度 68%-76% 区域，严禁落入底部 380px 平台文案栏 */
.caption-bar { position: absolute; left: 56px; right: 156px; bottom: 420px; z-index: 99; text-align: center; font-size: 46px; font-weight: 900; color: #fde047; text-shadow: 0 4px 18px rgba(0,0,0,0.95); pointer-events: none; }`,
      script: `const tl = gsap.timeline({ paused: true });
tl.fromTo(".top-progress-fill", { scaleX: 0 }, { scaleX: 1, duration: 15, ease: "none" }, 0);
tl.to(".g1", { y: 180, duration: 15, ease: "none" }, 0);
tl.to(".g2", { y: -160, duration: 15, ease: "none" }, 0);

// 幕 1: 前 3 秒极速强钩子
tl.from(".hot-tag", { scale: 0.75, opacity: 0, duration: 0.4, ease: "back.out(1.6)" }, 0.08);
tl.from(".hook-box h1", { y: 44, opacity: 0, duration: 0.55, ease: "power3.out" }, 0.2);
tl.from(".hook-sub", { x: -32, opacity: 0, duration: 0.5, ease: "power2.out" }, 0.55);

// 幕 2: 商品展示 + 卖点视觉打断
tl.from(".sku-card", { y: 60, scale: 0.94, opacity: 0, duration: 0.55, ease: "power3.out" }, 3.6);
tl.to(".sku-ring", { rotation: 120, duration: 4.6, ease: "none" }, 3.7);
tl.from(".sp", { x: 40, opacity: 0, stagger: 0.35, duration: 0.45, ease: "power3.out" }, 4.2);

// 幕 3: 原价划线 + 折扣价弹跳定格
tl.from(".offer-box", { scale: 0.88, opacity: 0, duration: 0.5, ease: "power3.out" }, 8.6);
tl.from(".strike", { scaleX: 0, duration: 0.35, ease: "power2.out" }, 9.2);
tl.from(".sale-price", { scale: 1.5, opacity: 0, duration: 0.55, ease: "back.out(1.7)" }, 9.5);
tl.from(".cta-btn", { y: 30, opacity: 0, duration: 0.45, ease: "power3.out" }, 10.1);

window.__timelines["main"] = tl;`,
    };
  }

  if (workflowId === "video-recap") {
    return {
      compositionId: "main",
      variables: [
        { key: "filmTitle", label: "解说影片 / 主题名", type: "text", value: "《逆转最后 3 分钟》" },
        { key: "hookQuote", label: "倒叙悬念开场词", type: "text", value: "谁也没想到，真正按下按钮的人就在房间里。" },
        { key: "accentColor", label: "电影金强调色", type: "color", value: "#eab308" },
      ],
      themePreset: "cinema-gold",
      captionStyle: "cinema-bar",
      html: `<div class="stage">
  <div class="film-bg"></div>
  <!-- 电影 2.39:1 上下黑遮幅（下遮幅同步完美遮盖原片硬字幕，绝不重影） -->
  <div class="letterbox top">
    <div class="lb-left">RECAP · 影视深度解说</div>
    <div class="lb-chapter"><span class="ch-dot"></span> {{filmTitle}}</div>
    <div class="lb-progress"><div class="lb-fill"></div></div>
  </div>
  <div class="letterbox bottom"></div>

  <!-- 幕 1 (0-4.5s): 倒叙高能钩子 -->
  <section id="scene-coldopen" class="clip frame-area" data-start="0" data-duration="4.5" data-track-index="1">
    <div class="cold-wrap">
      <div class="time-stamp">倒叙高能 · 00:00:00</div>
      <h1>{{hookQuote}}</h1>
      <p class="hint">上传原片后点左侧「拆镜」，AI 自动按镜头节拍表混剪并可导出剪映草稿</p>
    </div>
  </section>

  <!-- 幕 2 (4.5-10s): 拉片拆解与原声穿插幕 -->
  <section id="scene-beat" class="clip frame-area" data-start="4.5" data-duration="5.5" data-track-index="1">
    <div class="recap-grid">
      <div class="shot-card sc1"><span class="sc-num">SHOT 01</span><strong>建置悬念</strong><em>原声留白 2 秒</em></div>
      <div class="shot-card sc2"><span class="sc-num">SHOT 02</span><strong>核心反转</strong><em>解说推进 + BGM 骤停</em></div>
      <div class="shot-card sc3"><span class="sc-num">SHOT 03</span><strong>高潮落点</strong><em>-14 LUFS / -1.0 dBTP</em></div>
    </div>
  </section>

  <!-- 幕 3 (10-15s): 悬念定格片尾 -->
  <section id="scene-cliffhanger" class="clip frame-area" data-start="10" data-duration="5" data-track-index="1">
    <div class="end-wrap">
      <div class="end-kicker">EPISODE RECAP · 待续</div>
      <h2>{{filmTitle}}</h2>
      <div class="end-sub">关注追更下一集 · 支持直出 4K 或导出剪映草稿精调</div>
    </div>
  </section>

  <!-- 解说同步字幕固定在底部黑遮幅正中，彻底避免与原片字幕打架 -->
  <div id="hf-caption-bar" class="caption-bar"></div>
</div>`,
      css: `* { box-sizing: border-box; margin: 0; padding: 0; }
.stage { position: relative; width: 100%; height: 100%; overflow: hidden; background: #070709; color: #fafaf9; font-family: 'PingFang SC', 'Microsoft YaHei', Inter, system-ui, sans-serif; }
.film-bg { position: absolute; inset: 0; background: radial-gradient(circle at 50% 42%, rgba(234,179,8,0.22), rgba(244,63,94,0.1) 45%, #060608 82%); }
.letterbox { position: absolute; left: 0; right: 0; height: 122px; background: #020203; z-index: 40; }
.letterbox.top { top: 0; display: flex; align-items: center; justify-content: space-between; padding: 0 72px; border-bottom: 1px solid rgba(234,179,8,0.24); }
.letterbox.bottom { bottom: 0; border-top: 1px solid rgba(234,179,8,0.24); }
.lb-left { font-family: monospace; font-size: 20px; letter-spacing: 3px; color: {{accentColor}}; font-weight: 800; }
.lb-chapter { display: flex; align-items: center; gap: 12px; font-size: 24px; font-weight: 800; color: #f5f5f4; }
.ch-dot { width: 10px; height: 10px; border-radius: 50%; background: #f43f5e; }
.lb-progress { width: 260px; height: 8px; border-radius: 99px; background: rgba(255,255,255,0.14); overflow: hidden; }
.lb-fill { width: 100%; height: 100%; background: linear-gradient(90deg, {{accentColor}}, #f43f5e); transform-origin: left center; }
.frame-area { position: absolute; left: 0; right: 0; top: 122px; bottom: 122px; display: flex; align-items: center; justify-content: center; padding: 48px 110px; }
.cold-wrap { max-width: 1460px; text-align: center; }
.time-stamp { display: inline-block; padding: 8px 24px; border-radius: 6px; background: rgba(244,63,94,0.2); border: 1px solid rgba(244,63,94,0.55); color: #fda4af; font-family: monospace; font-size: 22px; font-weight: 800; letter-spacing: 3px; margin-bottom: 30px; }
.cold-wrap h1 { font-size: 74px; font-weight: 900; line-height: 1.25; margin-bottom: 24px; }
.cold-wrap .hint { font-size: 28px; color: #a8a29e; }
.recap-grid { width: 1520px; display: grid; grid-template-columns: repeat(3, 1fr); gap: 28px; }
.shot-card { padding: 44px 36px; border-radius: 22px; background: rgba(18,16,15,0.88); border: 1.5px solid rgba(234,179,8,0.34); display: flex; flex-direction: column; gap: 18px; box-shadow: 0 28px 80px rgba(0,0,0,0.6); }
.sc-num { font-family: monospace; font-size: 20px; color: {{accentColor}}; letter-spacing: 3px; font-weight: 800; }
.shot-card strong { font-size: 42px; font-weight: 900; }
.shot-card em { font-style: normal; font-size: 24px; color: #d6d3d1; }
.end-wrap { text-align: center; display: flex; flex-direction: column; align-items: center; gap: 24px; }
.end-kicker { font-family: monospace; color: {{accentColor}}; font-size: 22px; letter-spacing: 5px; font-weight: 800; }
.end-wrap h2 { font-size: 84px; font-weight: 900; }
.end-sub { font-size: 28px; color: #d6d3d1; padding: 14px 34px; border-radius: 999px; background: rgba(255,255,255,0.06); border: 1px solid rgba(234,179,8,0.38); }
.caption-bar { position: absolute; left: 100px; right: 100px; bottom: 34px; z-index: 99; text-align: center; font-size: 40px; font-weight: 800; color: #fef08a; text-shadow: 0 2px 12px rgba(0,0,0,0.95); pointer-events: none; }`,
      script: `const tl = gsap.timeline({ paused: true });
tl.fromTo(".lb-fill", { scaleX: 0 }, { scaleX: 1, duration: 15, ease: "none" }, 0);
tl.to(".film-bg", { scale: 1.08, duration: 15, ease: "none" }, 0);

// 幕 1
tl.from(".time-stamp", { y: 20, opacity: 0, duration: 0.45, ease: "power3.out" }, 0.1);
tl.from(".cold-wrap h1", { y: 38, opacity: 0, duration: 0.65, ease: "power3.out" }, 0.25);
tl.from(".cold-wrap .hint", { opacity: 0, duration: 0.5 }, 0.65);

// 幕 2
tl.from(".shot-card", { y: 48, opacity: 0, stagger: 0.22, duration: 0.55, ease: "power3.out" }, 4.65);

// 幕 3
tl.from(".end-kicker", { letterSpacing: "12px", opacity: 0, duration: 0.6, ease: "power2.out" }, 10.15);
tl.from(".end-wrap h2", { scale: 0.92, opacity: 0, duration: 0.7, ease: "power3.out" }, 10.4);
tl.from(".end-sub", { y: 22, opacity: 0, duration: 0.55, ease: "power2.out" }, 10.8);

window.__timelines["main"] = tl;`,
    };
  }

  // Default: product-promo & freeform flagship HyperFrames launch film
  return {
    compositionId: "main",
    variables: [],
    themePreset: "default",
    captionStyle: "glass-pill",
    html: `<div class="stage">
  <div class="mesh-a"></div>
  <div class="mesh-b"></div>
  <div class="dot-grid"></div>

  <!-- 幕 1 (0-4s): 2 秒强钩子开场 -->
  <section id="scene-open" class="clip scene" data-start="0" data-duration="4" data-track-index="1">
    <div class="hero-wrap">
      <div class="pill">HYPERFRAMES ENGINE · ZERO COMPILE</div>
      <h1>写 HTML，直出 4K 电影级宣传片</h1>
      <p class="lead">无需懂剪辑 · 动嘴指挥 AI 导演 · 独立 FFmpeg 混音与防翻车护栏</p>
    </div>
  </section>

  <!-- 幕 2 (4-9.5s): 真实产品窗口展示 + 聚光灯焦点 -->
  <section id="scene-product" class="clip scene" data-start="4" data-duration="5.5" data-track-index="1">
    <div class="browser-win">
      <div class="browser-bar">
        <span class="dot red"></span><span class="dot yellow"></span><span class="dot green"></span>
        <div class="addr">https://studio.your-domain.com · 极简导演审片台</div>
      </div>
      <div class="browser-body">
        <div class="mock-left">
          <div class="mock-title">素材箱</div>
          <div class="mock-item">产品首页_2x.png</div>
          <div class="mock-item">AI配音_晓晓.mp3</div>
          <div class="mock-item">BGM_鼓点已提取</div>
        </div>
        <div class="mock-center">
          <div class="mock-badge">LIVE GSAP TIMELINE</div>
          <div class="mock-big">0.05 秒热更新预览</div>
          <div class="mock-bar"><div class="mock-fill"></div></div>
        </div>
        <div class="mock-right">
          <div class="mock-title">AI 导演</div>
          <div class="chat-bubble user">第 5 秒加一个聚光灯点击特效！</div>
          <div class="chat-bubble ai">已改完并通过 HyperFrames 质检 ✓</div>
        </div>
      </div>
      <div class="spotlight-ring">
        <div class="spotlight-tag">✦ 自动质检闭环 · 0 报错</div>
      </div>
    </div>
  </section>

  <!-- 幕 3 (9.5-15s): 发布会合影式收尾 -->
  <section id="scene-finale" class="clip scene" data-start="9.5" data-duration="5.5" data-track-index="1">
    <div class="finale-wrap">
      <div class="brand-logo">AV</div>
      <h2>Agent 视频导演审片台 v2.0</h2>
      <div class="chips">
        <span class="chip">HyperFrames 零编译</span>
        <span class="chip">独立 FFmpeg -14 LUFS</span>
        <span class="chip">32 核本机 4K 渲染</span>
        <span class="chip">13 大高星融合 Skill</span>
      </div>
    </div>
  </section>

  <div id="hf-caption-bar" class="caption-bar"></div>
</div>`,
    css: `* { box-sizing: border-box; margin: 0; padding: 0; }
.stage { position: relative; width: 100%; height: 100%; overflow: hidden; background: #060913; color: #f8fafc; font-family: 'PingFang SC', 'Microsoft YaHei', Inter, system-ui, sans-serif; }
.mesh-a { position: absolute; width: 880px; height: 880px; border-radius: 50%; background: radial-gradient(circle, rgba(59,130,246,0.42), transparent 65%); left: -180px; top: -200px; }
.mesh-b { position: absolute; width: 820px; height: 820px; border-radius: 50%; background: radial-gradient(circle, rgba(6,182,212,0.34), transparent 65%); right: -160px; bottom: -220px; }
.dot-grid { position: absolute; inset: 0; background-image: radial-gradient(rgba(148,163,184,0.16) 1.5px, transparent 1.5px); background-size: 42px 42px; }
.scene { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; padding: 80px 100px; }
.hero-wrap { text-align: center; max-width: 1480px; }
.pill { display: inline-block; padding: 10px 28px; border-radius: 999px; background: rgba(59,130,246,0.16); border: 1px solid rgba(56,189,248,0.5); color: #38bdf8; font-family: monospace; font-size: 22px; font-weight: 800; letter-spacing: 3px; margin-bottom: 32px; }
.hero-wrap h1 { font-size: 86px; font-weight: 900; line-height: 1.16; letter-spacing: -1.5px; margin-bottom: 26px; background: linear-gradient(135deg, #ffffff 30%, #38bdf8 100%); -webkit-background-clip: text; color: transparent; }
.hero-wrap .lead { font-size: 32px; color: #94a3b8; font-weight: 500; }
.browser-win { position: relative; width: 1520px; height: 760px; border-radius: 28px; background: rgba(12, 18, 32, 0.92); border: 1.5px solid rgba(56,189,248,0.38); box-shadow: 0 44px 130px rgba(0,0,0,0.72); overflow: hidden; display: flex; flex-direction: column; }
.browser-bar { height: 58px; padding: 0 24px; background: rgba(15, 23, 42, 0.95); border-bottom: 1px solid rgba(255,255,255,0.08); display: flex; align-items: center; gap: 10px; }
.dot { width: 14px; height: 14px; border-radius: 50%; }
.dot.red { background: #fb7185; } .dot.yellow { background: #fbbf24; } .dot.green { background: #34d399; }
.addr { margin-left: 16px; padding: 6px 18px; border-radius: 8px; background: rgba(255,255,255,0.06); font-family: monospace; font-size: 18px; color: #94a3b8; }
.browser-body { flex: 1; display: grid; grid-template-columns: 300px 1fr 380px; gap: 20px; padding: 28px; }
.mock-left, .mock-right { border-radius: 20px; background: rgba(255,255,255,0.03); border: 1px solid rgba(255,255,255,0.08); padding: 22px; display: flex; flex-direction: column; gap: 14px; }
.mock-title { font-size: 20px; font-weight: 800; color: #38bdf8; margin-bottom: 4px; }
.mock-item { padding: 14px 16px; border-radius: 12px; background: rgba(59,130,246,0.12); border: 1px solid rgba(59,130,246,0.28); font-size: 19px; font-family: monospace; }
.mock-center { border-radius: 20px; background: radial-gradient(circle at 50% 40%, rgba(59,130,246,0.24), rgba(9,13,24,0.9)); border: 1px solid rgba(56,189,248,0.3); display: flex; flex-direction: column; align-items: center; justify-content: center; padding: 36px; gap: 24px; }
.mock-badge { padding: 8px 20px; border-radius: 999px; background: rgba(16,185,129,0.2); color: #34d399; font-family: monospace; font-size: 18px; font-weight: 800; }
.mock-big { font-size: 48px; font-weight: 900; text-align: center; }
.mock-bar { width: 80%; height: 14px; border-radius: 99px; background: rgba(255,255,255,0.1); overflow: hidden; }
.mock-fill { width: 100%; height: 100%; background: linear-gradient(90deg, #3b82f6, #22d3ee); transform-origin: left center; }
.chat-bubble { padding: 16px 18px; border-radius: 16px; font-size: 20px; line-height: 1.45; }
.chat-bubble.user { background: #4f46e5; color: #fff; }
.chat-bubble.ai { background: rgba(16,185,129,0.16); border: 1px solid rgba(16,185,129,0.45); color: #a7f3d0; }
.spotlight-ring { position: absolute; right: 54px; bottom: 86px; width: 340px; height: 112px; border-radius: 20px; border: 3px solid #22d3ee; box-shadow: 0 0 40px rgba(34,211,238,0.55); pointer-events: none; }
.spotlight-tag { position: absolute; top: -42px; right: 0; padding: 6px 16px; border-radius: 8px; background: #22d3ee; color: #04131c; font-weight: 900; font-size: 18px; }
.finale-wrap { text-align: center; display: flex; flex-direction: column; align-items: center; gap: 28px; }
.brand-logo { width: 132px; height: 132px; border-radius: 34px; background: linear-gradient(135deg, #3b82f6, #06b6d4); display: flex; align-items: center; justify-content: center; font-size: 56px; font-weight: 900; color: #fff; box-shadow: 0 28px 80px rgba(59,130,246,0.5); }
.finale-wrap h2 { font-size: 68px; font-weight: 900; }
.chips { display: flex; flex-wrap: wrap; justify-content: center; gap: 16px; }
.chip { padding: 14px 26px; border-radius: 14px; background: rgba(255,255,255,0.06); border: 1px solid rgba(56,189,248,0.35); font-size: 24px; font-weight: 700; color: #e0f2fe; }
.caption-bar { position: absolute; left: 100px; right: 100px; bottom: 48px; z-index: 99; text-align: center; font-size: 40px; font-weight: 800; color: #fff; text-shadow: 0 4px 20px rgba(0,0,0,0.9); pointer-events: none; }`,
    script: `const tl = gsap.timeline({ paused: true });
tl.to(".mesh-a", { x: 220, y: 120, duration: 15, ease: "none" }, 0);
tl.to(".mesh-b", { x: -200, y: -120, duration: 15, ease: "none" }, 0);

// 幕 1: 钩子入场 + 呼吸停留
tl.from(".hero-wrap .pill", { y: 26, opacity: 0, duration: 0.55, ease: "power3.out" }, 0.1);
tl.from(".hero-wrap h1", { y: 46, opacity: 0, duration: 0.7, ease: "power3.out" }, 0.28);
tl.from(".hero-wrap .lead", { y: 24, opacity: 0, duration: 0.6, ease: "power2.out" }, 0.6);

// 幕 2: 极简审片台界面展示 + 聚光灯标注
tl.from(".browser-win", { y: 56, scale: 0.94, opacity: 0, duration: 0.7, ease: "power3.out" }, 4.1);
tl.from(".mock-fill", { scaleX: 0, duration: 2.4, ease: "power2.out" }, 4.8);
tl.from(".chat-bubble", { y: 22, opacity: 0, stagger: 0.6, duration: 0.5, ease: "power2.out" }, 5.0);
tl.from(".spotlight-ring", { scale: 1.25, opacity: 0, duration: 0.5, ease: "back.out(1.8)" }, 6.4);

// 幕 3: 发布会合影式收尾 (hold >= 1s)
tl.from(".brand-logo", { scale: 0.5, opacity: 0, duration: 0.65, ease: "back.out(1.8)" }, 9.65);
tl.from(".finale-wrap h2", { y: 32, opacity: 0, duration: 0.65, ease: "power3.out" }, 10.0);
tl.from(".chip", { y: 28, opacity: 0, stagger: 0.14, duration: 0.5, ease: "power3.out" }, 10.4);

window.__timelines["main"] = tl;`,
  };
}
