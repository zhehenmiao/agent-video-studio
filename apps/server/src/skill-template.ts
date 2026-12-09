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
description: Direct, edit, visually inspect, and render videos through Agent Video Studio via MCP or REST API. Use when asked to create talking-head explainers, product promo demos, or data/infographic motion videos on the Studio server.
---

# Agent Video Studio — Remote Director Skill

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

## Golden Workflow (Always Follow)

1. **Discover cards first**: Call \`catalog_list_cards\` (or \`catalog_get_card_schema\`) before creating clips so every \`props\` field matches the exact schema.
2. **Create or open a project**: Call \`project_create\` (or \`project_list\` / \`project_get\`).
3. **Assemble in batches**: Prefer \`timeline_batch_apply\` to add backdrop, main motion scenes, overlays, and subtitles atomically so the user sees a clean single history entry in the browser.
4. **Respect human locks**: If any tool returns \`TRACK_LOCKED\` or \`CLIP_LOCKED\`, the human editor locked that element in the browser. **Never attempt to unlock or bypass it** — work around locked clips or ask the human.
5. **Visual self-check before final export**: Call \`qa_render_contact_sheet\` (or \`qa_render_still\`), poll \`render_status\` until \`completed\`, and inspect the rendered frames for legibility, safe margins, and timing.
6. **Async MP4 export (Cloudflare-safe)**: Call \`render_mp4\` — it returns a \`jobId\` immediately (<50ms) and renders in the server's serial queue. Poll \`render_status\` until \`status === "completed"\`, then share \`outputUrl\`.

## Built-in Motion Cards (${CARD_CATALOG.length} Cards)

| Card ID | Category | Typical Duration | Purpose |
| :--- | :--- | :--- | :--- |
${cardsTable}

## Key MCP Tools

- **Workflows**: \`workflow_list\`, \`workflow_get_guide\`, \`workflow_create_project\`, \`workflow_update_step\`
- **SQLite Skill Knowledge Base**: \`skill_list\`, \`skill_search\`, \`skill_get\` (progressively pull deduplicated high-star rules, Seedance/Kling/Veo syntax & aesthetic cases)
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
