# Agent Video Studio

An open-source, **Agent-callable hybrid video production studio** built on **Remotion**, **MCP (Model Context Protocol)**, and **REST API** — with a live-synced, dark-mode multi-track web workbench for human fine-tuning and export.

External AI agents (Claude Code, Antigravity, Cursor, Codex, n8n, custom workflows) orchestrate videos via structured JSON timelines and reusable motion cards, while humans watch updates live in the browser, lock tracks/clips against overwrites, undo any step, and export MP4 or JianYing drafts.

## Core Capabilities

- **Target Video Formats**: Talking-head explainers, product promo demos, and data/infographic motion videos.
- **Agent-First Interfaces**: Streamable HTTP & stdio **MCP Server**, **REST API**, and a dynamically served **`/skill.md`** ready to drop into any coding agent.
- **Declarative JSON Timeline + Motion Cards**: Strongly typed Zod schema shared across backend, Remotion renderer, and web editor — plus a Phase 3 escape hatch for custom components.
- **Live Multi-Track Web Workbench**: Real-time `@remotion/player` preview synced over WebSocket, drag/trim multi-track timeline, schema-driven property inspector, unified Undo/Redo history log, and track/clip human locks.
- **Built-in Production & QA Toolchain**: Frame stills & 4×2 contact sheets for agent self-review, FFmpeg black-frame/loudness checks, Playwright 2× webpage capture, TTS + word-level captions, royalty-free stock/SFX search, and pluggable AI media providers.
- **Server-Ready (2 vCPU / 16 GB RAM Friendly)**: Runs locally or on a single Docker host with a serial render queue (`RENDER_CONCURRENCY=1`), persistent SQLite volume, optional Bearer Token auth, and Caddy automatic HTTPS.

## Architecture & Roadmap

See [docs/architecture.md](./docs/architecture.md) for the full technical design, data model, MCP tool catalog, and Phase 1–3 implementation roadmap.

## Deployment Notes (Server + Domain)

- Runtime database (`SQLite`), uploaded assets, and rendered MP4s are stored outside Git in `DATA_DIR` (mounted as a persistent Docker volume on the server).
- Never commit `.env` or runtime database files into this public repository.
- Configure `PUBLIC_BASE_URL=https://your-domain.com` and a strong `API_TOKEN` before exposing the service publicly.
