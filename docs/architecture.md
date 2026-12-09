# Agent Video Studio — Architecture & Implementation Plan

## 1. Product Decisions

| Dimension | Decision |
| :--- | :--- |
| **Core Paradigm** | Hybrid Agent Video Studio (Declarative JSON Timeline + Remotion Motion Cards + External Media/AI Tools + Live Web Workbench) |
| **MVP Video Types** | 1) Talking-head / Explainer 2) Product Promo / UI Demo 3) Infographic / Data Motion |
| **Agent Integration** | External Agents via **MCP (Streamable HTTP + stdio) + REST API + dynamic `/skill.md`**, live-synced to Web UI over WebSocket |
| **Data Model** | Strongly typed Zod JSON Timeline + built-in Motion Card Library (with Phase 3 custom component escape hatch) |
| **Deployment** | Local-first / Single-host Docker (optimized for 2C16G VPS + Domain + Caddy HTTPS + persistent SQLite volume + serial render queue) |
| **Built-in Agent Tools** | Visual QA (stills / 4×2 contact sheet / black-frame & LUFS), Playwright 2× capture + DOM coords, TTS + word timestamps, Stock/SFX/Beats, Pluggable AI Image/Video APIs |
| **Web Workbench** | Dark studio NLE aesthetic (light toggle), live `<Player>`, multi-track drag/trim, schema-driven inspector, unified Agent/Human Undo/Redo log, track/clip lock, MP4 / Still / JianYing draft export |
| **Tech Stack** | TypeScript Monorepo (`npm` workspaces: `apps/web` Vite+React + `apps/server` Fastify + `packages/schema` Zod + `packages/remotion` + SQLite + optional lightweight Python helpers) |

## 2. 2C16G Server & Domain Deployment Design

- **Memory budget (16 GB)**: Ample headroom for Node server, Remotion headless Chromium, Playwright 2× captures, and FFmpeg buffers without OOM.
- **CPU protection (2 vCPU)**: Built-in persistent SQLite render queue with `RENDER_CONCURRENCY=1` and `REMOTION_CONCURRENCY=2` so exports never starve the web UI or MCP endpoints. Live preview uses `@remotion/player` in the user's browser (zero server CPU).
- **Security & Domain**: Caddy reverse proxy with automatic HTTPS, WebSocket & Streamable HTTP MCP passthrough, Bearer `API_TOKEN` middleware on `/api/*` and `/mcp`, and `PUBLIC_BASE_URL` automatically injected into `/skill.md` and preview/download links.
- **Persistence**: SQLite DB + assets + renders stored under mounted `DATA_DIR` volume on the server (never committed to Git).

## 3. Monorepo Layout

```text
agent-video-studio/
├── package.json                  # npm workspaces root
├── docker-compose.yml            # App + Caddy (auto HTTPS) + persistent data volume
├── Dockerfile                    # Node 24 + FFmpeg + Chromium/Playwright runtime
├── Caddyfile                     # Reverse proxy template for custom domain
├── packages/
│   ├── schema/                   # Zod TimelineProject AST, Command ops, Card metadata
│   ├── remotion/                 # Root Composition, transitions, built-in motion cards
│   └── mcp-stdio/                # Local stdio MCP bridge
├── apps/
│   ├── server/                   # Fastify: REST + MCP + WS + SQLite + Render Queue + QA/Tools
│   └── web/                      # Vite + React + Tailwind dark multi-track workbench
└── python-tools/                 # Phase 2–3 optional scripts (beat sync, local ASR, JianYing draft)
```

## 4. Phased Implementation Plan

### Phase 1 — Core Foundation & Public Deployable MVP
1. Monorepo scaffold (`npm` workspaces), `packages/schema` (Zod timeline + atomic command patches + lock checks), SQLite storage & persistent render queue.
2. `packages/remotion` engine + initial 14 parameterized motion cards (Backdrop/Title/Kinetic, Talking-head/PIP/Lower-third/Word-sync Subtitles, Product 2.5D PageCam/BrowserFrame/Spotlight/Bento, Data KPI/BarChart/Comparison).
3. `apps/server`: Fastify REST + Streamable HTTP MCP + WebSocket live sync + dynamic `/skill.md` + Bearer Token auth + `@remotion/renderer` (MP4 export, frame stills, 4×2 contact sheets, FFmpeg loudness/black-frame check).
4. `apps/web`: Dark studio multi-track workbench (live `<Player>`, drag/trim timeline, track/clip locks, schema-driven inspector, card gallery, Agent op log & Undo/Redo, export modal, MCP/Skill quick-copy modal).
5. `Dockerfile`, `docker-compose.yml`, and `Caddyfile` for one-command deployment on a 2C16G server with domain mapping.

### Phase 2 — Full Media & AI Toolchain
- Playwright 2× webpage capture + DOM bounding box extraction
- Edge-TTS (zero-key default) + pluggable TTS APIs + word-level caption alignment
- Pexels / Pixabay / Freesound media & SFX search + BGM beat detection
- Settings UI & pluggable AI Image / Video provider adapters

### Phase 3 — Extensibility & JianYing Export
- Sandboxed custom HTML/SVG/Remotion component escape hatch
- JianYing draft export (`pyJianYingDraft`)
- Optional remote render worker protocol (offload heavy renders to a local desktop GPU/CPU)
