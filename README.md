# Agent Video Studio v2.0

An open-source, **Agent-callable video director studio** powered by **HyperFrames (HTML + CSS + paused GSAP)**, **Independent FFmpeg Multi-Track Audio Mixing**, **MCP (Model Context Protocol)**, and a **minimalist 4-pane Chinese Director Review Console** — zero compilation, zero Remotion commercial license constraints, and 100% deterministic 1080p / 2K / 4K export.

Built for non-editors who want AI agents (built-in Web AI Director OR external Claude Code / Antigravity / Cursor / Codex via MCP) to write, audit, fix, voice, score, and render videos autonomously.

---

## Core Architecture & 3 Built-In Anti-Breakage Guardrails

1. **Pure HyperFrames Engine (Zero Compilation, Apache 2.0)**:
   - AI writes deterministic HTML + CSS + paused GSAP Timeline (`window.__timelines["main"]`), referencing uploaded/generated media via `asset://<assetId>`.
   - Instant live iframe preview in the browser; frame-accurate headless Chromium piping to FFmpeg for crisp 1080p / 2K / 4K H.264, H.265 (HEVC), or VP9 Alpha WebM.
2. **Guardrail #1 — Automated Contract Lint + Headless Runtime Audit + AI Self-Repair Loop**:
   - Every `composition_set` automatically runs static contract validation (blocking `setTimeout`/`setInterval`/`requestAnimationFrame`/`Date.now()`/`Math.random()`/CSS `@keyframes`/`transition`/`animation`/`repeat: -1`) + 3-checkpoint headless Chromium runtime verification.
   - Any violation returns actionable `Fix:` hints directly back to the AI so it repairs itself before the user ever sees an error.
3. **Guardrail #2 — Independent FFmpeg Multi-Track Audio & Beat Extraction**:
   - Voiceover (free Edge-TTS v2 DRM, BreezeBlue Breeze TTS 2, Fish Audio, OpenAI TTS), BGM, and SFX are managed independently in `project.audioTracks`, mixed by FFmpeg with precise `adelay`, mandatory `>=30ms` anti-pop `afade`, and `-14 LUFS` loudness normalization.
   - One-click **FFmpeg PCM Beat Extraction** (`audio_extract_beats`) feeds beat timestamps into `window.__beats` and renders beat markers directly on the player scrubber.
4. **Guardrail #3 — Minimalist 4-Pane "Director Review Console" (100% Simplified Chinese)**:
   - **Left Asset Box & AI Tools**: Drag/drop upload, one-click "交给 AI 编进画面", BGM track & beat extraction, built-in TTS / 2× Webpage Capture / Stock / AI Image & Video tools.
   - **Center Review Player**: Clean scrubbable cinema frame with beat ticks, arrow-key frame stepping, synced audio preview, live Guardrail status pill, and quick 1080p / 2K / 4K / 9:16 switcher.
   - **Right Built-In AI Director / MCP Entry**: Open by default, automatically reads SQLite-fused high-star workflow Skills (including distilled `hyperframes`, `hyperframes-registry`, `style-sampling`, `reverse-any-video`, `video-shotcraft`, `video-talkcraft`, `drama-skills`, `Seedance/Kling/Veo`).
   - **Top Compact Bar**: Workflows Lobby, SQLite Skill Knowledge Base, Settings Center, External MCP Connect, and One-Click Export (1080p/2K/4K MP4 + 4×2 QA Contact Sheet + Dual-Mode JianYing Pro Draft).

---

## Quick Start (Local Development)

Requires **Node.js >= 22.12** (tested on Node 24).

```bash
npm install
npm run build
npm start
# Open http://localhost:3000
```

For hot-reload development (two terminals):

```bash
npm run dev       # Fastify API + MCP + WS on :3000
npm run dev:web   # Vite workbench on :5173 (proxies /api, /mcp, /ws, /media, /vendor -> :3000)
```

---

## One-Command Server Deployment (2C16G + Cloudflare Tunnel)

1. Clone this repository on your server and create `.env`:

```bash
git clone https://github.com/zhehenmiao/agent-video-studio.git
cd agent-video-studio
cp .env.example .env
```

2. Edit `.env` with your domain and a strong secret token:

```dotenv
PUBLIC_BASE_URL=https://video.your-domain.com
API_TOKEN=replace-with-a-long-random-secret
RENDER_MODE=remote-only
RENDER_CONCURRENCY=1
```

3. Build and start the container (SQLite database, uploaded assets, and renders persist in `./server-data`):

```bash
docker compose up -d --build
```

4. Map your domain in **Cloudflare Zero Trust → Networks → Tunnels → Public Hostname**:
   - **Service**: `HTTP` → `127.0.0.1:3000`
   - Verify: `curl https://video.your-domain.com/health` (`version: "2.0.0", engine: "hyperframes"`)

---

## Local PC 4K Render Worker (Recommended for 2C16G Server + 4K Output)

Because `docker-compose.yml` defaults to `RENDER_MODE=remote-only`, your 2C16G server stays fast and responsive while your local PC handles heavy **2K / 4K (`3840×2160`)** HyperFrames MP4, 4×2 contact sheets, and direct Windows JianYing Pro draft export — saving outputs to `./local-renders/<projectId>/` and uploading in 10MB chunks.

```powershell
# PowerShell
$env:STUDIO_URL="https://video.your-domain.com"
$env:STUDIO_API_TOKEN="your-server-api-token"
npm run worker
```

```bash
# macOS / Linux
STUDIO_URL=https://video.your-domain.com STUDIO_API_TOKEN=your-server-api-token npm run worker
```
