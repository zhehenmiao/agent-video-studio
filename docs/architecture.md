# Agent Video Studio v2.0 — Architecture Overview

## 1. Core Architecture Decisions

| Dimension | Decision |
| :--- | :--- |
| **Rendering Engine** | **Pure HyperFrames** (deterministic HTML + CSS + paused GSAP Timeline via `window.__timelines` / `window.__hfSeek`) — zero build/compile step, Apache 2.0 |
| **Guardrail #1 (Visual QA)** | Automatic static contract lint + 3-checkpoint headless Chromium runtime audit on every `composition_set`, feeding `Fix:` hints directly back to AI for auto-repair |
| **Guardrail #2 (Audio & Beats)** | Independent **FFmpeg** multi-track audio mixer (`project.audioTracks`, `adelay`, `>=30ms afade` anti-pop, `-14 LUFS loudnorm`) + PCM onset beat extraction (`window.__beats`) |
| **Guardrail #3 (Web UI)** | Minimalist 4-pane **Director Review Console** (100% Simplified Chinese): Asset Box & AI Tools + Large HyperFrames Iframe Player + Built-In AI Director Chat + Top Export Bar |
| **Knowledge Base** | SQLite `skill_modules` auto-seeded with distilled high-star skills (`hyperframes`, `hyperframes-registry`, `style-sampling`, `reverse-any-video`, `video-shotcraft`, `video-talkcraft`, `drama-skills`, `Seedance/Kling/Veo`) with real-time deduplicated workflow compilation |
| **Agent Integration** | Built-in Web AI Director (NDJSON streaming multi-step tool loop) + External MCP (`/mcp` Streamable HTTP + `packages/mcp-stdio`) + REST API + dynamic `/skill.md` & `/skills/:workflow.md` |
| **Deployment** | Single-container Docker on 2C16G Linux VPS behind Cloudflare Tunnel + optional Local PC 4K Render Worker (`packages/render-worker`) with local `.asset-cache` proxy & 10MB chunked uploads |

## 2. Monorepo Layout

```text
agent-video-studio/
├── package.json                  # npm workspaces root (v2.0.0)
├── docker-compose.yml            # Single-container app + persistent ./server-data volume
├── Dockerfile                    # Node 24 + system Chromium + FFmpeg + Noto CJK fonts
├── packages/
│   ├── schema/                   # Zod schemas, atomic commands, HyperFrames starters, workflows, pure-TS JianYing compiler
│   ├── mcp-stdio/                # Local stdio MCP bridge
│   └── render-worker/            # Local PC 4K HyperFrames + FFmpeg render worker & JianYing direct-writer
└── apps/
    ├── server/                   # Fastify: REST + MCP + WS + SQLite + HyperFrames Engine + FFmpeg Audio + AI Director + Media Tools
    └── web/                      # Vite + React + Tailwind minimalist 4-pane Director Review Console
```
