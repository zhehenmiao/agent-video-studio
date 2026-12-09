import {
  CARD_MAP,
  getWorkflowDefinition,
  WORKFLOW_CATALOG,
  type WorkflowId,
} from "@studio/schema";
import { config } from "./config.js";
import type { StudioStore } from "./db.js";
import type { SkillModuleRecord } from "./skills-seed.js";

export interface CompiledWorkflowSkill {
  workflowId: WorkflowId;
  workflowName: string;
  markdown: string;
  coreModules: Array<{
    slug: string;
    title: string;
    category: string;
    sourceAttribution: string;
  }>;
  deepModules: Array<{
    slug: string;
    title: string;
    category: string;
    summary: string;
    sourceAttribution: string;
  }>;
  charCount: number;
}

/**
 * Compiles a deduplicated, database-driven fused Workflow Skill from SQLite `skill_modules`.
 * - `tier === "core"` enabled modules matching the workflow (or "all") are fused inline by priority.
 * - `tier === "deep"` enabled modules are indexed at the bottom for progressive disclosure via `skill_get(slug)`.
 */
export function compileMergedWorkflowSkill(
  store: StudioStore,
  workflowId: WorkflowId,
  baseUrl = config.publicBaseUrl,
  includeDeep = false,
): CompiledWorkflowSkill {
  const wf = getWorkflowDefinition(workflowId);
  const cleanBase = baseUrl.replace(/\/$/, "");
  const authNote = config.apiToken
    ? `所有 \`/mcp\` 与 \`/api/v1/*\` 请求需携带：\n\n\`\`\`http\nAuthorization: Bearer <STUDIO_API_TOKEN>\n\`\`\``
    : `当前处于免密开发模式。`;

  const matched = store.listSkillModules({
    workflowId,
    enabledOnly: true,
  });

  // Order: vertical core modules first or shared-core + vertical by priority
  const coreModules = matched.filter((m) => m.tier === "core");
  const deepModules = matched.filter((m) => m.tier === "deep");

  const stepsMd = wf.steps
    .map((s, idx) => `${idx + 1}. **\`${s.id}\` — ${s.title}**：${s.description}`)
    .join("\n");

  const cardsMd = wf.recommendedCards
    .map((cid) => {
      const def = CARD_MAP[cid];
      if (!def) return null;
      return `| \`${def.id}\` | ${def.name} | ${def.recommendedDurationSec}s | ${def.description} |`;
    })
    .filter(Boolean)
    .join("\n");

  const inlineSections = (includeDeep ? [...coreModules, ...deepModules] : coreModules)
    .map(
      (mod: SkillModuleRecord) =>
        `## ${mod.title}\n> 模块 \`${mod.slug}\` · 融合来源：${mod.sourceAttribution || "自定义知识库"}\n\n${mod.contentMd.trim()}`,
    )
    .join("\n\n---\n\n");

  const deepIndexMd =
    !includeDeep && deepModules.length > 0
      ? `## 按需深度扩展模块（渐进式读取，需要时调 \`skill_get(slug)\` 精准拉取）\n\n| 模块 Slug | 标题 | 来源 | 何时拉取 |\n| :--- | :--- | :--- | :--- |\n${deepModules
          .map(
            (m) =>
              `| \`${m.slug}\` | ${m.title} | ${m.sourceAttribution || "自定义"} | ${m.summary} |`,
          )
          .join("\n")}`
      : "";

  const markdown = `---
name: avs-${wf.id}
description: Agent Video Studio 数据库实时融合工作流手册 — ${wf.name}（已去重融合 ${coreModules.length} 个核心高星 Skill 模块 + ${deepModules.length} 个按需深度模块）
---

# ${wf.name} — 数据库融合导演手册

工作台实例：**${cleanBase}**
- **MCP 端点**：\`${cleanBase}/mcp\`
- **总 Skill 入口**：\`${cleanBase}/skill.md\`
- **当前融合手册**：\`${cleanBase}${wf.skillPath}\`（由服务器 SQLite Skill 知识库实时去重拼装）

## 鉴权说明

${authNote}

## 标准阶段流水线（每完成一步请调用 \`workflow_update_step\` 实时点亮前端进度条）

${stepsMd}

---

${inlineSections}

---

## 本工作流核心推荐动效卡

${
  cardsMd
    ? `| Card ID | 中文名称 | 推荐时长 | 用途 |\n| :--- | :--- | :--- | :--- |\n${cardsMd}`
    : `支持全部内置动效卡，请调用 \`catalog_list_cards\` 查看完整目录。`
}

${deepIndexMd ? `\n${deepIndexMd}\n` : ""}
## 快速开工流程（HyperFrames v2.0 + MCP）

1. 调用 \`workflow_create_project({ workflowId: "${wf.id}", name: "你的工程名", brief: "核心卖点/角色视觉圣经/数据红线" })\` 用专属 HyperFrames 模板建工程。
2. 先用 \`tts_synthesize\` / \`capture_webpage\` / \`stock_search_media\` / \`ai_generate_image\` 准备素材，并用 \`audio_upsert\` + \`audio_extract_beats\` 管理多轨音频与音乐鼓点。
3. 调用 \`composition_set({ projectId, html, css, script, runRuntimeAudit: true })\` 编写或更新 HyperFrames HTML/CSS/GSAP 画面——服务端会自动执行**防翻车规范校验 + 无头浏览器运行审计**；若返回 \`lint.ok === false\`，请直接按 \`Fix:\` 提示自动修复后重新提交，切勿让用户手动改代码！
4. 每推进一个阶段调用 \`workflow_update_step({ projectId, stepId, status: "in_progress" | "done" })\`。
5. 编排完成后调用 \`qa_render_contact_sheet\` 做 4×2 视觉自检，通过后再调用 \`render_mp4\`（1080p/2K/4K + FFmpeg -14 LUFS 独立混音）或 \`export_jianying_draft\` 交付。
`;

  return {
    workflowId: wf.id,
    workflowName: wf.name,
    markdown,
    coreModules: coreModules.map((m) => ({
      slug: m.slug,
      title: m.title,
      category: m.category,
      sourceAttribution: m.sourceAttribution,
    })),
    deepModules: deepModules.map((m) => ({
      slug: m.slug,
      title: m.title,
      category: m.category,
      summary: m.summary,
      sourceAttribution: m.sourceAttribution,
    })),
    charCount: markdown.length,
  };
}

export function isValidWorkflowId(id: string): id is WorkflowId {
  return WORKFLOW_CATALOG.some((w) => w.id === id);
}
