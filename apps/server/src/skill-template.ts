import { WORKFLOW_CATALOG } from "@studio/schema";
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

## 6 Specialized Video Production Workflows (Pick One First!)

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

## Key MCP Tools (Pure HyperFrames v2.0)

- **Workflows**: \`workflow_list\`, \`workflow_get_guide\`, \`workflow_create_project\`, \`workflow_update_step\`
- **SQLite Skill Knowledge Base**: \`skill_list\`, \`skill_search\`, \`skill_get\` (progressively pull distilled HyperFrames registry recipes, style-sampling grammars, reverse-any-video rules, Seedance/Kling/Veo syntax & aesthetic cases)
- **HyperFrames Composition & Guardrail #1**: \`composition_get\`, \`composition_set\` (auto static lint + Playwright runtime audit with \`Fix:\` hints), \`composition_audit\`, \`composition_patch_vars\` (Hypit \`{{varKey}}\` instant variant swap), \`reference_analyze_video\` (FFmpeg shot-cut + beat breakdown)
- **Independent FFmpeg Audio & Beat Sync (Guardrail #2)**: \`audio_upsert\`, \`audio_delete\`, \`audio_extract_beats\`, \`audio_trim_silences\` (smart dead-air removal with 0.18s breathing margin)
- **Collections (Series & Shared Assets)**: \`collection_list\`, \`collection_create\`, \`collection_update\`, \`collection_delete\`, \`project_set_collection\`, \`collection_asset_promote\` (upload sprites/BGM once to a collection and reuse across every episode via \`asset://<id>\`)
- **Projects & Subtitles**: \`project_list\`, \`project_create\` (supports \`collectionId\` to inherit series defaults), \`project_get\`, \`project_update_meta\`, \`captions_set\`, \`markers_set\`
- **History**: \`history_list\`, \`history_undo\`, \`history_redo\`
- **Assets**: \`asset_list\`, \`asset_import_url\`, \`asset_delete\` (removes from project & frees server disk), \`asset_upload_local_file\` (when connected via local \`@studio/mcp-stdio\` bridge — streams local disk files directly via \`multipart/form-data\` or 10MB chunks with zero LLM context overhead)
- **TTS & Captions**: \`tts_synthesize\` (Edge-TTS free default / BreezeBlue Breeze TTS 2 / Fish Audio / OpenAI TTS + word-level captions + auto FFmpeg voice track), \`caption_transcribe_asset\` (Whisper word timestamps)
- **Web Capture & Stock**: \`capture_webpage\` (2x Chromium screenshot + exact CSS selector % bounding boxes), \`stock_search_media\` (Pexels / Pixabay), \`sfx_search\` (Freesound)
- **AI Generation**: \`ai_generate_image\` (Gemini / OpenAI Image), \`ai_generate_video\` (Veo / Kling / Seedance async + Webhook), \`ai_media_task_status\`
- **Visual QA & Export**: \`qa_render_still\`, \`qa_render_contact_sheet\`, \`render_mp4\` (1080p / 2K / 4K H.264 / H.265 / VP9 Alpha WebM with independent FFmpeg -14 LUFS mix), \`export_jianying_draft\` (Web .zip or local Windows JianYing Pro folder), \`render_status\`

## Quick REST Fallback (curl)

\`\`\`bash
# List projects
curl -s ${cleanBase}/api/v1/projects

# Write HyperFrames HTML/CSS/GSAP with automatic Guardrail #1 lint & runtime audit
curl -s -X POST ${cleanBase}/api/v1/projects/<projectId>/composition \\
  -H "Content-Type: application/json" \\
  -H "X-Studio-Actor: agent" \\
  -d '{
    "html": "<section class=\\"clip stage\\" data-start=\\"0\\" data-duration=\\"5\\"><h1 id=\\"title\\">Hello HyperFrames</h1></section>",
    "css": ".stage { position:absolute; inset:0; display:flex; align-items:center; justify-content:center; background:#050914; color:#fff; font-size:72px; }",
    "script": "const tl = gsap.timeline({ paused: true }); tl.fromTo(\\"#title\\", { opacity: 0, y: 40 }, { opacity: 1, y: 0, duration: 0.7, ease: \\"power3.out\\" }, 0.1); window.__timelines[\\"main\\"] = tl;",
    "runRuntimeAudit": true
  }'
\`\`\`
`;
}
