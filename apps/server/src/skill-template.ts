import { CARD_CATALOG, WORKFLOW_CATALOG } from "@studio/schema";
import { config } from "./config.js";

export function generateSkillMarkdown(baseUrl = config.publicBaseUrl): string {
  const cleanBase = baseUrl.replace(/\/$/, "");
  const authNote = config.apiToken
    ? `All \`/mcp\` and \`/api/v1/*\` requests require header:\n\n\`\`\`http\nAuthorization: Bearer <STUDIO_API_TOKEN>\n\`\`\``
    : `Authentication is currently disabled (local development mode).`;

  const workflowsTable = WORKFLOW_CATALOG.filter((w) => w.id !== "freeform")
    .map(
      (w) =>
        `| \`${w.id}\` | ${w.name} | \`${cleanBase}${w.skillPath}\` | ${w.curatedSkills.map((s) => s.name).join(", ")} |`,
    )
    .join("\n");

  const cardsTable = CARD_CATALOG.map(
    (c) =>
      `| \`${c.id}\` | ${c.category} | ${c.recommendedDurationSec}s | ${c.description} |`,
  ).join("\n");

  return `---
name: agent-video-studio
description: Direct, edit, visually audit, and render 1080p/2K/4K videos through Agent Video Studio v2.0 (Pure HyperFrames HTML/CSS/GSAP + Independent FFmpeg Multi-Track Audio + Automatic QA Self-Repair) via MCP or REST API.
---

# Agent Video Studio v2.0 — HyperFrames Remote Director Skill

Connected Studio instance: **${cleanBase}**

- **MCP Endpoint (Streamable HTTP)**: \`${cleanBase}/mcp\`
- **REST API Base**: \`${cleanBase}/api/v1\`
- **Live Web Workbench**: \`${cleanBase}/\`

## Authentication

${authNote}

## 4 Specialized Video Production Workflows (Pick One First!)

Before building a video, call \`workflow_list\` / \`workflow_get_guide\` (or read the corresponding specialized Skill URL below) and create the project via \`workflow_create_project\`. Update stage progress in real time via \`workflow_update_step\`.

| Workflow ID | Category | Specialized Skill URL | Curated High-Star Skills |
| :--- | :--- | :--- | :--- |
${workflowsTable}

## Golden Workflow (HyperFrames v2.0 + 3 Guardrails)

1. **Create or open a project with a workflow**: Call \`workflow_create_project\` (or \`project_list\` / \`project_get\`) and read \`workflow_get_guide\`.
2. **Prepare assets & FFmpeg audio first**: Use \`tts_synthesize\` (auto-adds to \`project.audioTracks\` + word captions), \`capture_webpage\` (2x screenshot + DOM % coordinates), \`stock_search_media\`, \`ai_generate_image\`, \`ai_generate_video\`, and \`audio_extract_beats\` (extracts BGM beat timestamps into \`window.__beats\`).
3. **Write deterministic HyperFrames HTML/CSS/GSAP**: Call \`composition_set({ projectId, html, css, script, runRuntimeAudit: true })\`.
   - Use \`.clip[data-start][data-duration]\` for scenes and \`const tl = gsap.timeline({ paused: true }); window.__timelines["main"] = tl;\` for all motion.
   - Reference project media with \`asset://<assetId>\` (auto-rewritten for both browser preview and 4K rendering).
   - **Forbidden**: \`setTimeout\`, \`setInterval\`, \`requestAnimationFrame\`, \`Date.now()\`, \`Math.random()\` (use \`window.__hfRand(seed)\`), CSS \`@keyframes\` / \`transition\`, \`repeat: -1\`.
4. **Guardrail #1 Auto Self-Repair**: If \`composition_set\` returns \`lint.ok === false\` or \`runtimeAudit.ok === false\`, read every error and \`Fix:\` hint, fix your code immediately, and re-submit until \`ok === true\`.
5. **Visual self-check before final export**: Call \`qa_render_contact_sheet\` (or \`qa_render_still\`), poll \`render_status\` until \`completed\`, and inspect the rendered frames for legibility, safe margins, and timing.
6. **Async 1080p / 2K / 4K MP4 export (with Independent FFmpeg -14 LUFS Audio Mix)**: Call \`render_mp4\` — returns \`jobId\` immediately (<50ms). Poll \`render_status\` until \`status === "completed"\`, then share \`outputUrl\`.

## Built-in Motion Cards (${CARD_CATALOG.length} Cards)

| Card ID | Category | Typical Duration | Purpose |
| :--- | :--- | :--- | :--- |
${cardsTable}

## Key MCP Tools

- **Workflows**: \`workflow_list\`, \`workflow_get_guide\`, \`workflow_create_project\`, \`workflow_update_step\`
- **SQLite Skill Knowledge Base**: \`skill_list\`, \`skill_search\`, \`skill_get\` (progressively pull deduplicated high-star rules, Seedance/Kling/Veo syntax & aesthetic cases)
- **HyperFrames Composition & Guardrail #1**: \`composition_get\`, \`composition_set\` (auto static lint + optional Playwright runtime audit with \`Fix:\` hints), \`composition_audit\`
- **Independent FFmpeg Audio & Beat Sync (Guardrail #2)**: \`audio_upsert\`, \`audio_delete\`, \`audio_extract_beats\`
- **Projects**: \`project_list\`, \`project_create\`, \`project_get\`, \`project_update_meta\`
- **Catalog**: \`catalog_list_cards\`, \`catalog_get_card_schema\`
- **Timeline**: \`track_upsert\`, \`track_update\`, \`track_delete\`, \`clip_add\`, \`clip_update\`, \`clip_delete\`, \`clip_split\`, \`clip_duplicate\`, \`timeline_batch_apply\`, \`captions_set\`, \`markers_set\`
- **History**: \`history_list\`, \`history_undo\`, \`history_redo\`
- **Assets**: \`asset_list\`, \`asset_import_url\`
- **TTS & Captions**: \`tts_synthesize\` (Edge-TTS free default / BreezeBlue Breeze TTS 2 / Fish Audio / OpenAI TTS + word-level captions), \`caption_transcribe_asset\` (Whisper word timestamps)
- **Web Capture & Stock**: \`capture_webpage\` (2x Chromium screenshot + exact CSS selector % bounding boxes), \`stock_search_media\` (Pexels / Pixabay), \`sfx_search\` (Freesound)
- **AI Generation**: \`ai_generate_image\` (Gemini / OpenAI Image), \`ai_generate_video\` (Veo / Kling / Seedance async + Webhook), \`ai_media_task_status\`
- **Visual QA & Export**: \`qa_render_still\`, \`qa_render_contact_sheet\`, \`render_mp4\` (H.264 / H.265 4K / VP9 Alpha WebM), \`export_jianying_draft\` (Web .zip or local Windows JianYing Pro folder), \`render_status\`

## Quick REST Fallback (curl)

\`\`\`bash
# List projects
curl -s ${cleanBase}/api/v1/projects

# Add a motion card clip as an agent
curl -s -X POST ${cleanBase}/api/v1/projects/<projectId>/operations \\
  -H "Content-Type: application/json" \\
  -H "X-Studio-Actor: agent" \\
  -d '{
    "toolName": "clip_add",
    "operation": {
      "type": "clip.add",
      "trackId": "track-motion",
      "clip": {
        "name": "Hero Title",
        "kind": "motion-card",
        "cardId": "chapter-title-card",
        "fromFrame": 0,
        "durationInFrames": 90,
        "props": { "eyebrow": "INTRO", "title": "Hello World" }
      }
    }
  }'
\`\`\`
`;
}
