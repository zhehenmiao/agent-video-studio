# Agent Video Studio

An open-source, **Agent-callable hybrid video production studio** built on **Remotion**, **MCP (Model Context Protocol)**, and **REST API** — with a live-synced dark multi-track web workbench for human fine-tuning and export.

External AI agents (Claude Code, Antigravity, Cursor, Codex, n8n, custom workflows) orchestrate videos via declarative JSON timelines and 14 built-in motion cards, while humans watch updates live in the browser over WebSocket, lock tracks/clips against agent overwrites, undo any step, and export MP4.

---

## Key Features (Phase 1)

- **14 Parameterized Motion Cards**: General (`ambient-backdrop`, `chapter-title-card`, `kinetic-headline`), Talking-Head (`host-pip-overlay`, `lower-third-badge`, `callout-quote-card`, `word-sync-subtitles`), Product Promo (`page-cam-25d`, `browser-frame-showcase`, `spotlight-focus-callout`, `feature-bento-grid`), and Data (`kpi-counter-card`, `bar-chart-animated`, `comparison-split-card`).
- **Agent-First MCP & REST API**: Stateless Streamable HTTP MCP endpoint (`/mcp`), full REST API (`/api/v1/*`), local stdio MCP proxy (`packages/mcp-stdio`), and a dynamically generated **`/skill.md`** ready for any coding agent.
- **Human-in-the-Loop Protection**: Unified atomic command history stack (Undo/Redo across both human & agent edits) plus per-track and per-clip **Human Lock** toggles that return `TRACK_LOCKED` / `CLIP_LOCKED` to external agents.
- **Cloudflare Tunnel & 2C16G Server Friendly**:
  - Async serial render queue (`RENDER_CONCURRENCY=1`) returns a `jobId` in <50ms (never hits Cloudflare's 100s timeout).
  - Automatic 10MB chunked uploads for files >20MB + server-side `asset_import_url` (never hits Cloudflare's 100MB upload limit).
  - 25s WebSocket heartbeat keep-alive + `trustProxy: true`.
  - Uses Node 24's built-in `node:sqlite` (zero native C++ build dependencies) stored in a persistent server volume.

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
npm run dev:web   # Vite workbench on :5173 (proxies /api, /mcp, /ws, /media -> :3000)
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
RENDER_CONCURRENCY=1
REMOTION_CONCURRENCY=2
```

3. Build and start the container (database, uploaded assets, and MP4 renders persist in `./server-data`):

```bash
docker compose up -d --build
```

4. Map your domain in **Cloudflare Zero Trust → Networks → Tunnels → Public Hostname**:
   - **Service**: `HTTP` → `127.0.0.1:3000`
   - Verify: `curl https://video.your-domain.com/health`

5. Connect your AI Agents:
   - Open `https://video.your-domain.com` → click **Connect Agent** to copy the Streamable HTTP MCP config JSON or fetch `https://video.your-domain.com/skill.md`.

---

## Local PC 4K Render Worker (Recommended for 2C16G Server + 4K Output)

Because `docker-compose.yml` defaults to `RENDER_MODE=remote-only`, your 2C16G server stays fast and responsive (Web UI + MCP + SQLite + asset storage), while your local PC handles heavy **4K (`3840×2160`)** MP4 and visual QA rendering at full local CPU speed — and saves every output directly to `./local-renders/<projectId>/` so your local Agent can inspect frames/MP4s right on disk!

On your local PC:

```bash
# PowerShell
$env:STUDIO_URL="https://video.your-domain.com"
$env:STUDIO_API_TOKEN="your-server-api-token"
npm run worker
```

```bash
# macOS / Linux
STUDIO_URL=https://video.your-domain.com STUDIO_API_TOKEN=your-server-api-token npm run worker
```

The worker connects outbound (no local port forwarding needed), claims queued jobs automatically, renders locally at `CRF 18`, saves locally, and uploads finished 4K MP4s back to your server in 10MB chunks (Cloudflare Tunnel 100MB safe).

---

## Architecture & Roadmap

See [docs/architecture.md](./docs/architecture.md) for the full design and Phase 2–3 roadmap (Playwright 2× capture, TTS + word-level timestamps, stock/SFX/beat sync, custom component escape hatch, and JianYing draft export).
