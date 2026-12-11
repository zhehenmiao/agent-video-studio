import { DatabaseSync } from "node:sqlite";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import {
  Actor,
  applyTimelineOperation,
  type CoverAspectRatio,
  createBlankProject,
  createShowcaseDemoProject,
  createWorkflowStarterProject,
  HistoryEntry,
  MediaAsset,
  MediaAssetSchema,
  RenderJob,
  RenderJobStatus,
  ThemeSkinPreset,
  ThemeSkinPresetSchema,
  TimelineOperation,
  TimelineProject,
  TimelineProjectSchema,
  VideoCollection,
  VideoCollectionSchema,
  type VideoCoverItem,
  type WorkflowId,
  WorkflowIdSchema,
} from "@studio/schema";
import { config } from "./config.js";
import {
  BUILTIN_SKILL_SEEDS,
  type SkillModuleCategory,
  type SkillModuleRecord,
  type SkillModuleTier,
} from "./skills-seed.js";
import {
  BUILTIN_CN_TEMPLATES,
  type TemplateCategory,
  type TemplateSource,
  type VideoTemplateRecord,
} from "./templates-seed.js";
import { buildOfficialRegistrySeedItems } from "./tools/hyperframes-registry.js";

export class StudioStore {
  private readonly db: DatabaseSync;

  constructor(dbPath = config.dbPath) {
    this.db = new DatabaseSync(dbPath);
    this.db.exec("PRAGMA journal_mode = WAL;");
    this.db.exec("PRAGMA busy_timeout = 5000;");
    this.db.exec("PRAGMA foreign_keys = ON;");
    this.migrate();
    this.seedIfEmpty();
  }

  private migrate() {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS projects (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        version INTEGER NOT NULL DEFAULT 1,
        data_json TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS history (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL,
        version INTEGER NOT NULL,
        actor TEXT NOT NULL,
        tool_name TEXT NOT NULL,
        summary TEXT NOT NULL,
        snapshot_json TEXT NOT NULL,
        created_at TEXT NOT NULL,
        FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_history_project_version
        ON history(project_id, version DESC);

      CREATE TABLE IF NOT EXISTS render_jobs (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL,
        kind TEXT NOT NULL,
        status TEXT NOT NULL,
        progress REAL NOT NULL DEFAULT 0,
        output_path TEXT,
        output_url TEXT,
        error TEXT,
        params_json TEXT NOT NULL DEFAULT '{}',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_render_jobs_project
        ON render_jobs(project_id, created_at DESC);

      CREATE TABLE IF NOT EXISTS studio_settings (
        key TEXT PRIMARY KEY,
        value_json TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS ai_media_tasks (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL,
        kind TEXT NOT NULL,
        provider TEXT NOT NULL,
        external_task_id TEXT,
        status TEXT NOT NULL,
        prompt TEXT NOT NULL DEFAULT '',
        result_asset_id TEXT,
        result_url TEXT,
        error TEXT,
        meta_json TEXT NOT NULL DEFAULT '{}',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_ai_media_tasks_project
        ON ai_media_tasks(project_id, created_at DESC);

      CREATE TABLE IF NOT EXISTS skill_modules (
        slug TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        category TEXT NOT NULL,
        tier TEXT NOT NULL DEFAULT 'core',
        workflows_json TEXT NOT NULL DEFAULT '["all"]',
        source_attribution TEXT NOT NULL DEFAULT '',
        summary TEXT NOT NULL DEFAULT '',
        content_md TEXT NOT NULL,
        priority INTEGER NOT NULL DEFAULT 50,
        enabled INTEGER NOT NULL DEFAULT 1,
        is_builtin INTEGER NOT NULL DEFAULT 0,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS director_messages (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL,
        role TEXT NOT NULL,
        content TEXT NOT NULL,
        tool_events_json TEXT NOT NULL DEFAULT '[]',
        created_at TEXT NOT NULL,
        FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_director_messages_project
        ON director_messages(project_id, created_at ASC);

      CREATE TABLE IF NOT EXISTS share_links (
        token TEXT PRIMARY KEY,
        project_id TEXT NOT NULL,
        title TEXT NOT NULL DEFAULT '',
        allow_comments INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL,
        revoked_at TEXT,
        FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_share_links_project
        ON share_links(project_id, created_at DESC);

      CREATE TABLE IF NOT EXISTS review_comments (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL,
        share_token TEXT,
        author_name TEXT NOT NULL DEFAULT '审片人',
        time_sec REAL NOT NULL DEFAULT 0,
        x_percent REAL,
        y_percent REAL,
        content TEXT NOT NULL,
        resolved INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_review_comments_project
        ON review_comments(project_id, created_at DESC);

      CREATE TABLE IF NOT EXISTS video_templates (
        slug TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        source TEXT NOT NULL,
        category TEXT NOT NULL,
        aspect_ratio TEXT NOT NULL,
        width INTEGER NOT NULL,
        height INTEGER NOT NULL,
        duration_sec REAL NOT NULL,
        tags_json TEXT NOT NULL,
        description TEXT NOT NULL,
        html TEXT NOT NULL,
        css TEXT NOT NULL,
        script TEXT NOT NULL,
        variables_json TEXT NOT NULL,
        theme_preset TEXT NOT NULL,
        caption_style TEXT NOT NULL,
        registry_type TEXT,
        cached_at TEXT,
        source_url TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS handoff_tasks (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL,
        title TEXT NOT NULL,
        instruction TEXT NOT NULL,
        priority TEXT NOT NULL DEFAULT 'normal',
        status TEXT NOT NULL DEFAULT 'open',
        created_by TEXT NOT NULL DEFAULT 'copilot',
        claimed_by TEXT,
        time_sec REAL,
        x_percent REAL,
        y_percent REAL,
        template_slug TEXT,
        asset_ids_json TEXT NOT NULL DEFAULT '[]',
        resolution_note TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_handoff_tasks_project
        ON handoff_tasks(project_id, status, created_at DESC);

      CREATE TABLE IF NOT EXISTS collections (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        color TEXT NOT NULL DEFAULT '#128AFA',
        default_width INTEGER NOT NULL DEFAULT 1920,
        default_height INTEGER NOT NULL DEFAULT 1080,
        default_fps INTEGER NOT NULL DEFAULT 30,
        default_workflow_id TEXT NOT NULL DEFAULT 'freeform',
        default_theme_preset TEXT NOT NULL DEFAULT 'default',
        shared_assets_json TEXT NOT NULL DEFAULT '{}',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
    `);

    // Lossless column migration on existing projects table
    const projectCols = this.db
      .prepare("PRAGMA table_info(projects)")
      .all() as Array<{ name: string }>;
    const colNames = new Set(projectCols.map((c) => c.name));
    if (!colNames.has("collection_id")) {
      this.db.exec("ALTER TABLE projects ADD COLUMN collection_id TEXT;");
    }
    if (!colNames.has("episode_number")) {
      this.db.exec("ALTER TABLE projects ADD COLUMN episode_number INTEGER;");
    }
    if (!colNames.has("cover_url")) {
      this.db.exec("ALTER TABLE projects ADD COLUMN cover_url TEXT;");
    }
    if (!colNames.has("publish_title")) {
      this.db.exec("ALTER TABLE projects ADD COLUMN publish_title TEXT NOT NULL DEFAULT '';");
    }
    if (!colNames.has("publish_body")) {
      this.db.exec("ALTER TABLE projects ADD COLUMN publish_body TEXT NOT NULL DEFAULT '';");
    }
    this.db.exec(
      "CREATE INDEX IF NOT EXISTS idx_projects_collection ON projects(collection_id, episode_number, updated_at DESC);",
    );

    this.seedBuiltinSkillsIfMissing();
    this.autoUpgradeSkillsForV2();
    this.seedBuiltinTemplatesIfMissing();
  }

  private seedBuiltinTemplatesIfMissing() {
    const now = new Date().toISOString();
    for (const tpl of BUILTIN_CN_TEMPLATES) {
      this.db
        .prepare(
          `INSERT INTO video_templates
           (slug, title, source, category, aspect_ratio, width, height, duration_sec, tags_json, description,
            html, css, script, variables_json, theme_preset, caption_style, registry_type, cached_at, source_url, created_at, updated_at)
           VALUES (?, ?, 'builtin-cn', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, NULL, ?, ?)
           ON CONFLICT(slug) DO UPDATE SET
             title = excluded.title,
             category = excluded.category,
             aspect_ratio = excluded.aspect_ratio,
             width = excluded.width,
             height = excluded.height,
             duration_sec = excluded.duration_sec,
             tags_json = excluded.tags_json,
             description = excluded.description,
             html = excluded.html,
             css = excluded.css,
             script = excluded.script,
             variables_json = excluded.variables_json,
             theme_preset = excluded.theme_preset,
             caption_style = excluded.caption_style,
             cached_at = excluded.cached_at,
             updated_at = excluded.updated_at`,
        )
        .run(
          tpl.slug,
          tpl.title,
          tpl.category,
          tpl.aspectRatio,
          tpl.width,
          tpl.height,
          tpl.durationSec,
          JSON.stringify(tpl.tags),
          tpl.description,
          tpl.html,
          tpl.css,
          tpl.script,
          JSON.stringify(tpl.variables),
          tpl.themePreset,
          tpl.captionStyle,
          now,
          now,
          now,
        );
    }

    // Seed full 456-item official HyperFrames registry catalog index if missing or still on old 24-item seed
    const fullOfficialItems = buildOfficialRegistrySeedItems();
    const regCountRow = this.db
      .prepare("SELECT COUNT(*) as cnt FROM video_templates WHERE source = 'hyperframes-registry'")
      .get() as { cnt: number };
    if ((regCountRow?.cnt ?? 0) < fullOfficialItems.length) {
      this.upsertRegistryIndexBatch(fullOfficialItems);
    }
  }

  private autoUpgradeSkillsForV2() {
    const targetVersion = "2.5.0-threejs-3d";
    const row = this.db
      .prepare("SELECT value_json FROM studio_settings WHERE key = 'skills_schema_version'")
      .get() as { value_json: string } | undefined;
    if (row?.value_json === JSON.stringify(targetVersion)) return;

    // Remove deprecated v1 Remotion built-in skill module while preserving user custom skills (is_builtin = 0)
    this.db
      .prepare("DELETE FROM skill_modules WHERE slug = 'core-tsx-sandbox-coding' AND is_builtin = 1")
      .run();
    this.seedBuiltinSkillsIfMissing(true);
    this.db
      .prepare(
        `INSERT INTO studio_settings (key, value_json, updated_at)
         VALUES ('skills_schema_version', ?, ?)
         ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`,
      )
      .run(JSON.stringify(targetVersion), new Date().toISOString());
  }

  seedBuiltinSkillsIfMissing(forceReset = false): number {
    const now = new Date().toISOString();
    let count = 0;
    for (const seed of BUILTIN_SKILL_SEEDS) {
      const exists = this.db
        .prepare("SELECT slug FROM skill_modules WHERE slug = ?")
        .get(seed.slug) as { slug: string } | undefined;
      if (exists && !forceReset) continue;
      this.db
        .prepare(
          `INSERT INTO skill_modules
           (slug, title, category, tier, workflows_json, source_attribution, summary, content_md, priority, enabled, is_builtin, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
           ON CONFLICT(slug) DO UPDATE SET
             title = excluded.title,
             category = excluded.category,
             tier = excluded.tier,
             workflows_json = excluded.workflows_json,
             source_attribution = excluded.source_attribution,
             summary = excluded.summary,
             content_md = excluded.content_md,
             priority = excluded.priority,
             enabled = excluded.enabled,
             is_builtin = 1,
             updated_at = excluded.updated_at`,
        )
        .run(
          seed.slug,
          seed.title,
          seed.category,
          seed.tier,
          JSON.stringify(seed.workflows),
          seed.sourceAttribution,
          seed.summary,
          seed.contentMd,
          seed.priority,
          seed.enabled ? 1 : 0,
          now,
        );
      count++;
    }
    return count;
  }

  private seedIfEmpty() {
    const row = this.db
      .prepare("SELECT COUNT(*) as count FROM projects")
      .get() as { count: number };
    if (row.count === 0) {
      const demo = createShowcaseDemoProject("demo-launch");
      this.insertProject(demo, "system", "seed", "初始化 15 秒中文演示样片");
      return;
    }

    // Auto-upgrade untouched old English demo-launch seed to Chinese on existing servers
    const existingDemo = this.db
      .prepare("SELECT name, version FROM projects WHERE id = 'demo-launch'")
      .get() as { name: string; version: number } | undefined;
    if (
      existingDemo &&
      existingDemo.version === 1 &&
      existingDemo.name === "Agent Video Studio — Launch Demo"
    ) {
      const demo = createShowcaseDemoProject("demo-launch");
      const json = JSON.stringify(demo);
      this.db
        .prepare(
          `UPDATE projects SET name = ?, description = ?, data_json = ?, updated_at = ? WHERE id = 'demo-launch'`,
        )
        .run(demo.name, demo.description, json, demo.updatedAt);
      this.db
        .prepare(
          `UPDATE history SET summary = ?, snapshot_json = ? WHERE project_id = 'demo-launch' AND version = 1`,
        )
        .run("初始化 15 秒中文演示样片", json);
    }
  }

  private insertProject(
    project: TimelineProject,
    actor: Actor,
    toolName: string,
    summary: string,
  ) {
    const json = JSON.stringify(project);
    this.db
      .prepare(
        `INSERT INTO projects (id, name, description, collection_id, episode_number, cover_url, publish_title, publish_body, version, data_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        project.id,
        project.name,
        project.description,
        project.collectionId ?? null,
        project.episodeNumber ?? null,
        project.coverUrl ?? null,
        project.publishTitle ?? "",
        project.publishBody ?? "",
        project.version,
        json,
        project.createdAt,
        project.updatedAt,
      );

    this.db
      .prepare(
        `INSERT INTO history (id, project_id, version, actor, tool_name, summary, snapshot_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        crypto.randomUUID(),
        project.id,
        project.version,
        actor,
        toolName,
        summary,
        json,
        project.createdAt,
      );
  }

  listProjects(collectionId?: string | null): Array<{
    id: string;
    name: string;
    description: string;
    collectionId: string | null;
    collectionName: string | null;
    episodeNumber: number | null;
    coverUrl: string | null;
    covers: VideoCoverItem[];
    publishTitle: string;
    publishBody: string;
    version: number;
    width: number;
    height: number;
    fps: number;
    durationInFrames: number;
    workflowId: WorkflowId;
    updatedAt: string;
  }> {
    const collectionsMap = new Map(this.listCollections().map((c) => [c.id, c.name]));
    const rows =
      collectionId === undefined
        ? (this.db
            .prepare(
              "SELECT id, name, description, collection_id, episode_number, cover_url, publish_title, publish_body, version, data_json, updated_at FROM projects ORDER BY COALESCE(episode_number, 999999) ASC, updated_at DESC",
            )
            .all() as Array<{
            id: string;
            name: string;
            description: string;
            collection_id: string | null;
            episode_number: number | null;
            cover_url: string | null;
            publish_title: string | null;
            publish_body: string | null;
            version: number;
            data_json: string;
            updated_at: string;
          }>)
        : collectionId === null || collectionId === "ungrouped"
          ? (this.db
              .prepare(
                "SELECT id, name, description, collection_id, episode_number, cover_url, publish_title, publish_body, version, data_json, updated_at FROM projects WHERE collection_id IS NULL OR collection_id = '' ORDER BY updated_at DESC",
              )
              .all() as Array<{
              id: string;
              name: string;
              description: string;
              collection_id: string | null;
              episode_number: number | null;
              cover_url: string | null;
              publish_title: string | null;
              publish_body: string | null;
              version: number;
              data_json: string;
              updated_at: string;
            }>)
          : (this.db
              .prepare(
                "SELECT id, name, description, collection_id, episode_number, cover_url, publish_title, publish_body, version, data_json, updated_at FROM projects WHERE collection_id = ? ORDER BY COALESCE(episode_number, 999999) ASC, updated_at DESC",
              )
              .all(collectionId) as Array<{
              id: string;
              name: string;
              description: string;
              collection_id: string | null;
              episode_number: number | null;
              cover_url: string | null;
              publish_title: string | null;
              publish_body: string | null;
              version: number;
              data_json: string;
              updated_at: string;
            }>);

    return rows.map((r) => {
      const parsed = JSON.parse(r.data_json) as TimelineProject;
      const cid = r.collection_id || parsed.collectionId || null;
      const normalizedCovers = this.normalizeProjectCovers(parsed.covers, r.cover_url ?? parsed.coverUrl ?? null);
      const primaryUrl = normalizedCovers.find((c) => c.isPrimary)?.url ?? normalizedCovers[0]?.url ?? null;
      return {
        id: r.id,
        name: r.name,
        description: r.description,
        collectionId: cid,
        collectionName: cid ? (collectionsMap.get(cid) ?? null) : null,
        episodeNumber: r.episode_number ?? parsed.episodeNumber ?? null,
        coverUrl: primaryUrl,
        covers: normalizedCovers,
        publishTitle: (r.publish_title ?? parsed.publishTitle ?? "").trim(),
        publishBody: r.publish_body ?? parsed.publishBody ?? "",
        version: r.version,
        width: parsed.meta.width,
        height: parsed.meta.height,
        fps: parsed.meta.fps,
        durationInFrames: parsed.meta.durationInFrames,
        workflowId: parsed.workflow?.workflowId ?? "freeform",
        updatedAt: r.updated_at,
      };
    });
  }

  private inferCoverAspect(width?: number, height?: number): CoverAspectRatio {
    if (!width || !height || width <= 0 || height <= 0) return "16:9";
    const ratio = width / height;
    const candidates: Array<{ key: CoverAspectRatio; val: number }> = [
      { key: "16:9", val: 16 / 9 },
      { key: "4:3", val: 4 / 3 },
      { key: "1:1", val: 1 },
      { key: "3:4", val: 3 / 4 },
      { key: "9:16", val: 9 / 16 },
    ];
    let best: { key: CoverAspectRatio; diff: number } = { key: "custom", diff: Infinity };
    for (const c of candidates) {
      const diff = Math.abs(ratio - c.val) / c.val;
      if (diff < best.diff) best = { key: c.key, diff };
    }
    return best.diff <= 0.08 ? best.key : "custom";
  }

  private normalizeProjectCovers(
    covers: VideoCoverItem[] | undefined,
    fallbackUrl: string | null | undefined,
  ): VideoCoverItem[] {
    const list: VideoCoverItem[] = Array.isArray(covers)
      ? covers
          .filter((c) => c && typeof c.url === "string" && c.url.trim())
          .map((c) => ({
            id: c.id || `cov_${crypto.randomBytes(4).toString("hex")}`,
            url: c.url.trim(),
            label: (c.label || "封面").trim(),
            aspect: c.aspect || this.inferCoverAspect(c.width, c.height),
            ...(c.width ? { width: c.width } : {}),
            ...(c.height ? { height: c.height } : {}),
            isPrimary: Boolean(c.isPrimary),
            createdAt: c.createdAt || new Date().toISOString(),
          }))
      : [];

    if (list.length === 0 && fallbackUrl && fallbackUrl.trim()) {
      list.push({
        id: "cov_primary",
        url: fallbackUrl.trim(),
        label: "主封面",
        aspect: "16:9",
        isPrimary: true,
        createdAt: new Date().toISOString(),
      });
    }

    if (list.length > 0) {
      let seenPrimary = false;
      for (const item of list) {
        if (item.isPrimary && !seenPrimary) {
          seenPrimary = true;
        } else {
          item.isPrimary = false;
        }
      }
      if (!seenPrimary) list[0].isPrimary = true;
    }

    return list;
  }

  getProject(id: string): TimelineProject | null {
    const row = this.db
      .prepare("SELECT data_json, collection_id, episode_number, cover_url, publish_title, publish_body FROM projects WHERE id = ?")
      .get(id) as
      | {
          data_json: string;
          collection_id: string | null;
          episode_number: number | null;
          cover_url: string | null;
          publish_title: string | null;
          publish_body: string | null;
        }
      | undefined;
    if (!row) return null;
    const parsed = TimelineProjectSchema.parse(JSON.parse(row.data_json));
    parsed.collectionId = row.collection_id ?? parsed.collectionId ?? null;
    parsed.episodeNumber = row.episode_number ?? parsed.episodeNumber ?? null;
    const covers = this.normalizeProjectCovers(parsed.covers, row.cover_url ?? parsed.coverUrl ?? null);
    parsed.covers = covers;
    parsed.coverUrl = covers.find((c) => c.isPrimary)?.url ?? covers[0]?.url ?? null;
    parsed.publishTitle = (row.publish_title ?? parsed.publishTitle ?? "").trim();
    parsed.publishBody = row.publish_body ?? parsed.publishBody ?? "";
    return parsed;
  }

  setProjectPublishCopy(
    projectId: string,
    patch: { publishTitle?: string; publishBody?: string },
  ): TimelineProject {
    const project = this.getProject(projectId);
    if (!project) throw new Error(`Project "${projectId}" not found.`);
    const nextTitle =
      patch.publishTitle !== undefined
        ? patch.publishTitle.trim().slice(0, 200)
        : (project.publishTitle ?? "");
    const nextBody =
      patch.publishBody !== undefined
        ? patch.publishBody.slice(0, 10_000)
        : (project.publishBody ?? "");
    const now = new Date().toISOString();
    const updated: TimelineProject = {
      ...project,
      publishTitle: nextTitle,
      publishBody: nextBody,
      updatedAt: now,
    };
    this.db
      .prepare(
        "UPDATE projects SET publish_title = ?, publish_body = ?, data_json = ?, updated_at = ? WHERE id = ?",
      )
      .run(nextTitle, nextBody, JSON.stringify(updated), now, projectId);
    return updated;
  }

  private saveProjectCovers(project: TimelineProject, covers: VideoCoverItem[]): TimelineProject {
    const normalized = this.normalizeProjectCovers(covers, null);
    const primaryUrl = normalized.find((c) => c.isPrimary)?.url ?? normalized[0]?.url ?? null;
    const now = new Date().toISOString();
    const updated: TimelineProject = {
      ...project,
      covers: normalized,
      coverUrl: primaryUrl,
      updatedAt: now,
    };
    this.db
      .prepare("UPDATE projects SET cover_url = ?, data_json = ?, updated_at = ? WHERE id = ?")
      .run(primaryUrl, JSON.stringify(updated), now, project.id);
    return updated;
  }

  setProjectCover(projectId: string, coverUrl: string | null): TimelineProject {
    const project = this.getProject(projectId);
    if (!project) throw new Error(`Project "${projectId}" not found.`);
    const cleaned = coverUrl && coverUrl.trim() ? coverUrl.trim() : null;
    if (!cleaned) {
      return this.saveProjectCovers(project, []);
    }
    const existing = this.normalizeProjectCovers(project.covers, project.coverUrl);
    const match = existing.find((c) => c.url === cleaned);
    if (match) {
      const next = existing.map((c) => ({ ...c, isPrimary: c.id === match.id }));
      return this.saveProjectCovers(project, next);
    }
    const newItem: VideoCoverItem = {
      id: `cov_${Date.now().toString(36)}_${crypto.randomBytes(3).toString("hex")}`,
      url: cleaned,
      label: existing.length === 0 ? "主封面" : `封面 ${existing.length + 1}`,
      aspect: this.inferCoverAspect(project.meta.width, project.meta.height),
      isPrimary: true,
      createdAt: new Date().toISOString(),
    };
    return this.saveProjectCovers(project, [
      newItem,
      ...existing.map((c) => ({ ...c, isPrimary: false })),
    ]);
  }

  addProjectCover(
    projectId: string,
    input: {
      url: string;
      label?: string;
      aspect?: CoverAspectRatio;
      width?: number;
      height?: number;
      isPrimary?: boolean;
    },
  ): { project: TimelineProject; cover: VideoCoverItem } {
    const project = this.getProject(projectId);
    if (!project) throw new Error(`Project "${projectId}" not found.`);
    const url = input.url.trim();
    if (!url) throw new Error("Cover URL is required.");

    const existing = this.normalizeProjectCovers(project.covers, project.coverUrl);
    const aspect =
      input.aspect && ["16:9", "4:3", "3:4", "9:16", "1:1", "custom"].includes(input.aspect)
        ? input.aspect
        : this.inferCoverAspect(input.width, input.height);
    const makePrimary = input.isPrimary !== undefined ? input.isPrimary : existing.length === 0;
    const defaultLabel =
      aspect === "16:9"
        ? "横屏封面 16:9"
        : aspect === "4:3"
          ? "科普封面 4:3"
          : aspect === "3:4"
            ? "小红书封面 3:4"
            : aspect === "9:16"
              ? "竖屏封面 9:16"
              : aspect === "1:1"
                ? "方形封面 1:1"
                : `封面 ${existing.length + 1}`;
    const cover: VideoCoverItem = {
      id: `cov_${Date.now().toString(36)}_${crypto.randomBytes(3).toString("hex")}`,
      url,
      label: (input.label || "").trim().slice(0, 60) || defaultLabel,
      aspect,
      ...(input.width && input.width > 0 ? { width: Math.round(input.width) } : {}),
      ...(input.height && input.height > 0 ? { height: Math.round(input.height) } : {}),
      isPrimary: makePrimary,
      createdAt: new Date().toISOString(),
    };

    const nextList = makePrimary
      ? [cover, ...existing.map((c) => ({ ...c, isPrimary: false }))]
      : [...existing, cover];
    const updated = this.saveProjectCovers(project, nextList);
    return { project: updated, cover: updated.covers.find((c) => c.id === cover.id) ?? cover };
  }

  updateProjectCover(
    projectId: string,
    coverId: string,
    patch: { label?: string; aspect?: CoverAspectRatio; isPrimary?: boolean },
  ): { project: TimelineProject; cover: VideoCoverItem } | null {
    const project = this.getProject(projectId);
    if (!project) throw new Error(`Project "${projectId}" not found.`);
    const existing = this.normalizeProjectCovers(project.covers, project.coverUrl);
    const target = existing.find((c) => c.id === coverId);
    if (!target) return null;

    const nextList = existing.map((c) => {
      if (c.id !== coverId) {
        return patch.isPrimary === true ? { ...c, isPrimary: false } : c;
      }
      return {
        ...c,
        ...(patch.label !== undefined ? { label: patch.label.trim().slice(0, 60) || c.label } : {}),
        ...(patch.aspect !== undefined ? { aspect: patch.aspect } : {}),
        ...(patch.isPrimary !== undefined ? { isPrimary: patch.isPrimary } : {}),
      };
    });
    const updated = this.saveProjectCovers(project, nextList);
    return { project: updated, cover: updated.covers.find((c) => c.id === coverId) ?? target };
  }

  deleteProjectCover(
    projectId: string,
    coverId: string,
  ): { project: TimelineProject; deleted: VideoCoverItem } | null {
    const project = this.getProject(projectId);
    if (!project) throw new Error(`Project "${projectId}" not found.`);
    const existing = this.normalizeProjectCovers(project.covers, project.coverUrl);
    const deleted = existing.find((c) => c.id === coverId);
    if (!deleted) return null;

    const remaining = existing.filter((c) => c.id !== coverId);
    const updated = this.saveProjectCovers(project, remaining);

    // Safely remove dedicated cover upload file from assetsDir if unreferenced anywhere else
    if (deleted.url.startsWith("/media/assets/cover_")) {
      const base = path.basename(deleted.url.slice("/media/assets/".length));
      const fullPath = path.join(config.assetsDir, base);
      const stillInProject = updated.covers.some((c) => c.url === deleted.url);
      if (!stillInProject && fs.existsSync(fullPath)) {
        try {
          fs.unlinkSync(fullPath);
        } catch {}
      }
    }

    return { project: updated, deleted };
  }

  /**
   * Returns a project whose `assets` map merges parent collection sharedAssets + episode assets
   * (episode assets take precedence on ID collision). Use for preview, Guardrail #1 lint,
   * server/worker rendering, FFmpeg audio mixing, and JianYing export.
   */
  getProjectForRender(id: string): TimelineProject | null {
    const project = this.getProject(id);
    if (!project) return null;
    if (!project.collectionId) return project;
    const col = this.getCollection(project.collectionId);
    if (!col || Object.keys(col.sharedAssets).length === 0) return project;
    return {
      ...project,
      assets: {
        ...col.sharedAssets,
        ...project.assets,
      },
    };
  }

  createProject(
    params: {
      name: string;
      template?: "blank" | "demo";
      workflowId?: WorkflowId;
      brief?: string;
      width?: number;
      height?: number;
      fps?: number;
      durationInFrames?: number;
      collectionId?: string | null;
      episodeNumber?: number | null;
    },
    actor: Actor = "human",
  ): TimelineProject {
    const collection = params.collectionId ? this.getCollection(params.collectionId) : null;
    const effectiveWorkflow =
      params.workflowId ?? (collection?.defaultWorkflowId as WorkflowId | undefined);
    const effectiveWidth = params.width ?? collection?.defaultWidth;
    const effectiveHeight = params.height ?? collection?.defaultHeight;
    const effectiveFps = params.fps ?? collection?.defaultFps;

    const slug = params.name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 24);
    const id = `${slug || "proj"}-${crypto.randomBytes(3).toString("hex")}`;
    let project: TimelineProject;
    if (effectiveWorkflow && effectiveWorkflow !== "freeform" && params.template !== "blank") {
      project = createWorkflowStarterProject(effectiveWorkflow, id, params.name, {
        width: effectiveWidth,
        height: effectiveHeight,
        fps: effectiveFps,
        durationInFrames: params.durationInFrames,
        brief: params.brief,
      });
    } else if (params.template === "demo") {
      project = { ...createShowcaseDemoProject(id), name: params.name };
    } else {
      project = createBlankProject(id, params.name, {
        width: effectiveWidth,
        height: effectiveHeight,
        fps: effectiveFps,
        durationInFrames: params.durationInFrames,
      });
      if (effectiveWorkflow) {
        project.workflow = {
          workflowId: effectiveWorkflow,
          brief: params.brief ?? "",
          steps: {},
        };
      }
    }

    if (collection) {
      project.collectionId = collection.id;
      project.episodeNumber =
        params.episodeNumber ?? this.getNextEpisodeNumber(collection.id);
      if (project.composition && collection.defaultThemePreset) {
        project.composition.themePreset = collection.defaultThemePreset;
      }
    } else {
      project.collectionId = null;
      project.episodeNumber = params.episodeNumber ?? null;
    }

    this.insertProject(
      project,
      actor,
      "project_create",
      collection ? `在合集「${collection.name}」创建工程「${project.name}」` : `创建工程「${project.name}」`,
    );
    return project;
  }

  // ── Collections (Video Series + Shared Assets) ──────────────────────────

  private getNextEpisodeNumber(collectionId: string): number {
    const row = this.db
      .prepare("SELECT MAX(episode_number) as maxEp, COUNT(*) as cnt FROM projects WHERE collection_id = ?")
      .get(collectionId) as { maxEp: number | null; cnt: number } | undefined;
    const base = Math.max(Number(row?.maxEp ?? 0), Number(row?.cnt ?? 0));
    return base + 1;
  }

  private mapCollectionRow(r: Record<string, unknown>): VideoCollection {
    let sharedAssets: Record<string, MediaAsset> = {};
    try {
      const raw = JSON.parse(String(r.shared_assets_json || "{}")) as Record<string, unknown>;
      for (const [k, v] of Object.entries(raw)) {
        const parsed = MediaAssetSchema.safeParse(v);
        if (parsed.success) sharedAssets[k] = parsed.data;
      }
    } catch {}
    return VideoCollectionSchema.parse({
      id: String(r.id),
      name: String(r.name),
      description: String(r.description ?? ""),
      color: String(r.color ?? "#128AFA"),
      defaultWidth: Number(r.default_width ?? 1920),
      defaultHeight: Number(r.default_height ?? 1080),
      defaultFps: Number(r.default_fps ?? 30),
      defaultWorkflowId: WorkflowIdSchema.catch("freeform").parse(r.default_workflow_id),
      defaultThemePreset: ThemeSkinPresetSchema.catch("default").parse(r.default_theme_preset),
      sharedAssets,
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    });
  }

  listCollections(): Array<VideoCollection & { projectCount: number; sharedAssetCount: number }> {
    const rows = this.db
      .prepare("SELECT * FROM collections ORDER BY updated_at DESC, created_at DESC")
      .all() as Array<Record<string, unknown>>;
    const countRows = this.db
      .prepare("SELECT collection_id, COUNT(*) as cnt FROM projects WHERE collection_id IS NOT NULL GROUP BY collection_id")
      .all() as Array<{ collection_id: string; cnt: number }>;
    const countMap = new Map(countRows.map((c) => [c.collection_id, Number(c.cnt)]));
    return rows.map((r) => {
      const col = this.mapCollectionRow(r);
      return {
        ...col,
        projectCount: countMap.get(col.id) ?? 0,
        sharedAssetCount: Object.keys(col.sharedAssets).length,
      };
    });
  }

  getCollection(id: string): VideoCollection | null {
    const row = this.db
      .prepare("SELECT * FROM collections WHERE id = ?")
      .get(id) as Record<string, unknown> | undefined;
    return row ? this.mapCollectionRow(row) : null;
  }

  createCollection(input: {
    name: string;
    description?: string;
    color?: string;
    defaultWidth?: number;
    defaultHeight?: number;
    defaultFps?: number;
    defaultWorkflowId?: WorkflowId;
    defaultThemePreset?: ThemeSkinPreset;
  }): VideoCollection {
    const now = new Date().toISOString();
    const id = `col_${Date.now().toString(36)}_${crypto.randomBytes(3).toString("hex")}`;
    const col = VideoCollectionSchema.parse({
      id,
      name: input.name.trim(),
      description: (input.description ?? "").trim(),
      color: (input.color ?? "#128AFA").trim() || "#128AFA",
      defaultWidth: input.defaultWidth ?? 1920,
      defaultHeight: input.defaultHeight ?? 1080,
      defaultFps: input.defaultFps ?? 30,
      defaultWorkflowId: input.defaultWorkflowId ?? "freeform",
      defaultThemePreset: input.defaultThemePreset ?? "default",
      sharedAssets: {},
      createdAt: now,
      updatedAt: now,
    });
    this.db
      .prepare(
        `INSERT INTO collections
         (id, name, description, color, default_width, default_height, default_fps, default_workflow_id, default_theme_preset, shared_assets_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        col.id,
        col.name,
        col.description,
        col.color,
        col.defaultWidth,
        col.defaultHeight,
        col.defaultFps,
        col.defaultWorkflowId,
        col.defaultThemePreset,
        JSON.stringify(col.sharedAssets),
        col.createdAt,
        col.updatedAt,
      );
    return col;
  }

  updateCollection(
    id: string,
    patch: {
      name?: string;
      description?: string;
      color?: string;
      defaultWidth?: number;
      defaultHeight?: number;
      defaultFps?: number;
      defaultWorkflowId?: WorkflowId;
      defaultThemePreset?: ThemeSkinPreset;
    },
  ): VideoCollection | null {
    const cur = this.getCollection(id);
    if (!cur) return null;
    const now = new Date().toISOString();
    const next = VideoCollectionSchema.parse({
      ...cur,
      name: patch.name !== undefined ? patch.name.trim() || cur.name : cur.name,
      description: patch.description !== undefined ? patch.description.trim() : cur.description,
      color: patch.color !== undefined ? patch.color.trim() || cur.color : cur.color,
      defaultWidth: patch.defaultWidth ?? cur.defaultWidth,
      defaultHeight: patch.defaultHeight ?? cur.defaultHeight,
      defaultFps: patch.defaultFps ?? cur.defaultFps,
      defaultWorkflowId: patch.defaultWorkflowId ?? cur.defaultWorkflowId,
      defaultThemePreset: patch.defaultThemePreset ?? cur.defaultThemePreset,
      updatedAt: now,
    });
    this.db
      .prepare(
        `UPDATE collections
         SET name = ?, description = ?, color = ?, default_width = ?, default_height = ?, default_fps = ?, default_workflow_id = ?, default_theme_preset = ?, updated_at = ?
         WHERE id = ?`,
      )
      .run(
        next.name,
        next.description,
        next.color,
        next.defaultWidth,
        next.defaultHeight,
        next.defaultFps,
        next.defaultWorkflowId,
        next.defaultThemePreset,
        next.updatedAt,
        id,
      );
    return next;
  }

  upsertCollectionAsset(collectionId: string, asset: MediaAsset): VideoCollection {
    const cur = this.getCollection(collectionId);
    if (!cur) throw new Error(`Collection "${collectionId}" not found.`);
    const valid = MediaAssetSchema.parse(asset);
    const nextAssets = { ...cur.sharedAssets, [valid.id]: valid };
    const now = new Date().toISOString();
    this.db
      .prepare("UPDATE collections SET shared_assets_json = ?, updated_at = ? WHERE id = ?")
      .run(JSON.stringify(nextAssets), now, collectionId);
    return { ...cur, sharedAssets: nextAssets, updatedAt: now };
  }

  deleteCollectionAsset(
    collectionId: string,
    assetId: string,
  ): { collection: VideoCollection; removed: MediaAsset } {
    const cur = this.getCollection(collectionId);
    if (!cur) throw new Error(`Collection "${collectionId}" not found.`);
    const removed = cur.sharedAssets[assetId];
    if (!removed) throw new Error(`Shared asset "${assetId}" not found in collection.`);
    const nextAssets = { ...cur.sharedAssets };
    delete nextAssets[assetId];
    const now = new Date().toISOString();
    this.db
      .prepare("UPDATE collections SET shared_assets_json = ?, updated_at = ? WHERE id = ?")
      .run(JSON.stringify(nextAssets), now, collectionId);
    return { collection: { ...cur, sharedAssets: nextAssets, updatedAt: now }, removed };
  }

  /**
   * Losslessly preserves any shared assets referenced by a project before it leaves a collection.
   */
  private preserveReferencedSharedAssets(project: TimelineProject, col: VideoCollection): TimelineProject {
    const sharedEntries = Object.entries(col.sharedAssets);
    if (sharedEntries.length === 0) return project;
    const compText = project.composition
      ? `${project.composition.html}\n${project.composition.css}\n${project.composition.script}\n${JSON.stringify(project.composition.variables ?? [])}`
      : "";
    const audioIds = new Set((project.audioTracks ?? []).map((t) => t.assetId));
    let changed = false;
    const nextAssets = { ...project.assets };
    for (const [assetId, asset] of sharedEntries) {
      if (nextAssets[assetId]) continue;
      if (audioIds.has(assetId) || compText.includes(`asset://${assetId}`)) {
        nextAssets[assetId] = asset;
        changed = true;
      }
    }
    return changed ? { ...project, assets: nextAssets } : project;
  }

  assignProjectCollection(
    projectId: string,
    targetCollectionId: string | null,
    episodeNumber?: number | null,
  ): TimelineProject {
    let project = this.getProject(projectId);
    if (!project) throw new Error(`Project "${projectId}" not found.`);
    const targetCol = targetCollectionId ? this.getCollection(targetCollectionId) : null;
    if (targetCollectionId && !targetCol) {
      throw new Error(`Collection "${targetCollectionId}" not found.`);
    }

    // If leaving an existing collection, copy any referenced shared assets into episode assets so nothing breaks
    if (project.collectionId && project.collectionId !== targetCollectionId) {
      const prevCol = this.getCollection(project.collectionId);
      if (prevCol) {
        project = this.preserveReferencedSharedAssets(project, prevCol);
      }
    }

    const nextColId = targetCol ? targetCol.id : null;
    const nextEp =
      episodeNumber !== undefined
        ? episodeNumber
        : nextColId
          ? project.collectionId === nextColId
            ? (project.episodeNumber ?? this.getNextEpisodeNumber(nextColId))
            : this.getNextEpisodeNumber(nextColId)
          : null;

    const now = new Date().toISOString();
    const updated: TimelineProject = {
      ...project,
      collectionId: nextColId,
      episodeNumber: nextEp,
      updatedAt: now,
    };
    this.db
      .prepare(
        "UPDATE projects SET collection_id = ?, episode_number = ?, data_json = ?, updated_at = ? WHERE id = ?",
      )
      .run(nextColId, nextEp, JSON.stringify(updated), now, projectId);
    if (nextColId) {
      this.db.prepare("UPDATE collections SET updated_at = ? WHERE id = ?").run(now, nextColId);
    }
    return updated;
  }

  /**
   * Moves an episode's own asset up into its parent collection's sharedAssets (keeping the exact same assetId).
   */
  promoteProjectAssetToCollection(
    projectId: string,
    assetId: string,
  ): { project: TimelineProject; collection: VideoCollection; asset: MediaAsset } {
    const project = this.getProject(projectId);
    if (!project) throw new Error(`Project "${projectId}" not found.`);
    if (!project.collectionId) {
      throw new Error("当前视频尚未加入任何合集，请先将其移入合集再升为合集共享素材。");
    }
    const asset = project.assets[assetId];
    if (!asset) throw new Error(`Asset "${assetId}" not found in project.`);

    const collection = this.upsertCollectionAsset(project.collectionId, asset);
    const nextAssets = { ...project.assets };
    delete nextAssets[assetId];
    const now = new Date().toISOString();
    const nextProject: TimelineProject = {
      ...project,
      assets: nextAssets,
      updatedAt: now,
    };
    this.db
      .prepare("UPDATE projects SET data_json = ?, updated_at = ? WHERE id = ?")
      .run(JSON.stringify(nextProject), now, projectId);
    return { project: nextProject, collection, asset };
  }

  /**
   * Losslessly dissolves a collection: preserves referenced shared assets into episodes,
   * moves all episodes back to "ungrouped" (collection_id = NULL), never deletes any video!
   */
  deleteCollection(id: string): {
    deleted: boolean;
    movedProjectIds: string[];
    removedSharedAssets: MediaAsset[];
  } {
    const col = this.getCollection(id);
    if (!col) return { deleted: false, movedProjectIds: [], removedSharedAssets: [] };

    const memberRows = this.db
      .prepare("SELECT id FROM projects WHERE collection_id = ?")
      .all(id) as Array<{ id: string }>;
    const movedProjectIds: string[] = [];
    const now = new Date().toISOString();

    for (const r of memberRows) {
      const p = this.getProject(r.id);
      if (!p) continue;
      const preserved = this.preserveReferencedSharedAssets(p, col);
      const ungrouped: TimelineProject = {
        ...preserved,
        collectionId: null,
        episodeNumber: null,
        updatedAt: now,
      };
      this.db
        .prepare(
          "UPDATE projects SET collection_id = NULL, episode_number = NULL, data_json = ?, updated_at = ? WHERE id = ?",
        )
        .run(JSON.stringify(ungrouped), now, r.id);
      movedProjectIds.push(r.id);
    }

    const removedSharedAssets = Object.values(col.sharedAssets);
    this.db.prepare("DELETE FROM collections WHERE id = ?").run(id);
    return { deleted: true, movedProjectIds, removedSharedAssets };
  }

  deleteProject(id: string): boolean {
    const res = this.db.prepare("DELETE FROM projects WHERE id = ?").run(id);
    return Number(res.changes) > 0;
  }

  cloneProject(sourceId: string, newName?: string, actor: Actor = "human"): TimelineProject | null {
    const src = this.getProject(sourceId);
    if (!src) return null;
    const now = new Date().toISOString();
    const id = `proj-${crypto.randomBytes(4).toString("hex")}`;
    const cloned: TimelineProject = {
      ...structuredClone(src),
      id,
      name: newName?.trim() || `${src.name} 副本`,
      version: 1,
      createdAt: now,
      updatedAt: now,
    };
    this.insertProject(cloned, actor, "project_clone", `克隆自「${src.name}」`);
    return cloned;
  }

  importProject(raw: unknown, actor: Actor = "human"): TimelineProject {
    const parsed = TimelineProjectSchema.parse(raw);
    const now = new Date().toISOString();
    const id = `import-${crypto.randomBytes(4).toString("hex")}`;
    const imported: TimelineProject = {
      ...parsed,
      id,
      version: 1,
      createdAt: now,
      updatedAt: now,
    };
    this.insertProject(imported, actor, "project_import", `导入工程「${imported.name}」`);
    return imported;
  }

  applyOperation(
    projectId: string,
    op: TimelineOperation,
    actor: Actor,
    toolName: string,
  ): { project: TimelineProject; entry: HistoryEntry } {
    const current = this.getProject(projectId);
    if (!current) {
      throw new Error(`Project "${projectId}" not found.`);
    }

    const { project: next, summary } = applyTimelineOperation(current, op, actor);
    const json = JSON.stringify(next);

    // Discard any forward redo snapshots beyond current version when branching
    this.db
      .prepare("DELETE FROM history WHERE project_id = ? AND version > ?")
      .run(projectId, current.version);

    this.db
      .prepare(
        `UPDATE projects
         SET name = ?, description = ?, version = ?, data_json = ?, updated_at = ?
         WHERE id = ?`,
      )
      .run(next.name, next.description, next.version, json, next.updatedAt, projectId);

    const entry: HistoryEntry = {
      id: crypto.randomUUID(),
      projectId,
      version: next.version,
      actor,
      toolName,
      summary,
      createdAt: next.updatedAt,
    };

    this.db
      .prepare(
        `INSERT INTO history (id, project_id, version, actor, tool_name, summary, snapshot_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        entry.id,
        entry.projectId,
        entry.version,
        entry.actor,
        entry.toolName,
        entry.summary,
        json,
        entry.createdAt,
      );

    return { project: next, entry };
  }

  listHistory(projectId: string, limit = 50): HistoryEntry[] {
    const rows = this.db
      .prepare(
        `SELECT id, project_id, version, actor, tool_name, summary, created_at
         FROM history WHERE project_id = ?
         ORDER BY version DESC LIMIT ?`,
      )
      .all(projectId, limit) as Array<{
      id: string;
      project_id: string;
      version: number;
      actor: Actor;
      tool_name: string;
      summary: string;
      created_at: string;
    }>;

    return rows.map((r) => ({
      id: r.id,
      projectId: r.project_id,
      version: r.version,
      actor: r.actor,
      toolName: r.tool_name,
      summary: r.summary,
      createdAt: r.created_at,
    }));
  }

  stepHistory(projectId: string, direction: "undo" | "redo"): TimelineProject | null {
    const current = this.getProject(projectId);
    if (!current) return null;

    const targetRow =
      direction === "undo"
        ? (this.db
            .prepare(
              `SELECT snapshot_json, version FROM history
               WHERE project_id = ? AND version < ?
               ORDER BY version DESC LIMIT 1`,
            )
            .get(projectId, current.version) as
            | { snapshot_json: string; version: number }
            | undefined)
        : (this.db
            .prepare(
              `SELECT snapshot_json, version FROM history
               WHERE project_id = ? AND version > ?
               ORDER BY version ASC LIMIT 1`,
            )
            .get(projectId, current.version) as
            | { snapshot_json: string; version: number }
            | undefined);

    if (!targetRow) return current;

    const restored = TimelineProjectSchema.parse(JSON.parse(targetRow.snapshot_json));
    restored.version = targetRow.version;
    restored.updatedAt = new Date().toISOString();

    this.db
      .prepare(
        `UPDATE projects
         SET name = ?, description = ?, version = ?, data_json = ?, updated_at = ?
         WHERE id = ?`,
      )
      .run(
        restored.name,
        restored.description,
        restored.version,
        JSON.stringify(restored),
        restored.updatedAt,
        projectId,
      );

    return restored;
  }

  restoreHistoryVersion(projectId: string, targetVersion: number): { project: TimelineProject; entry: HistoryEntry } | null {
    const current = this.getProject(projectId);
    if (!current) return null;
    const row = this.db
      .prepare("SELECT snapshot_json FROM history WHERE project_id = ? AND version = ?")
      .get(projectId, targetVersion) as { snapshot_json: string } | undefined;
    if (!row) return null;

    const snapshot = TimelineProjectSchema.parse(JSON.parse(row.snapshot_json));
    const nextVersion = current.version + 1;
    const now = new Date().toISOString();
    const restored: TimelineProject = {
      ...snapshot,
      id: projectId,
      version: nextVersion,
      updatedAt: now,
    };

    const entry: HistoryEntry = {
      id: `hist_${Date.now().toString(36)}_${crypto.randomBytes(3).toString("hex")}`,
      projectId,
      version: nextVersion,
      actor: "human",
      toolName: "history_restore",
      summary: `一键恢复到历史版本 v${targetVersion}`,
      createdAt: now,
    };

    this.db
      .prepare(
        `UPDATE projects SET name = ?, description = ?, version = ?, data_json = ?, updated_at = ? WHERE id = ?`,
      )
      .run(restored.name, restored.description, restored.version, JSON.stringify(restored), now, projectId);

    this.db
      .prepare(
        `INSERT INTO history (id, project_id, version, actor, tool_name, summary, snapshot_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        entry.id,
        entry.projectId,
        entry.version,
        entry.actor,
        entry.toolName,
        entry.summary,
        JSON.stringify(restored),
        entry.createdAt,
      );

    return { project: restored, entry };
  }

  // ── Render Jobs ─────────────────────────────────────────────────────────

  createRenderJob(
    projectId: string,
    kind: RenderJob["kind"],
    params: Record<string, unknown> = {},
  ): RenderJob {
    const now = new Date().toISOString();
    const job: RenderJob = {
      id: `job_${Date.now().toString(36)}_${crypto.randomBytes(3).toString("hex")}`,
      projectId,
      kind,
      status: "queued",
      progress: 0,
      outputPath: null,
      outputUrl: null,
      error: null,
      params,
      createdAt: now,
      updatedAt: now,
    };

    this.db
      .prepare(
        `INSERT INTO render_jobs
         (id, project_id, kind, status, progress, output_path, output_url, error, params_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        job.id,
        job.projectId,
        job.kind,
        job.status,
        job.progress,
        job.outputPath,
        job.outputUrl,
        job.error,
        JSON.stringify(job.params),
        job.createdAt,
        job.updatedAt,
      );

    return job;
  }

  updateRenderJob(
    id: string,
    patch: Partial<{
      status: RenderJobStatus;
      progress: number;
      outputPath: string | null;
      outputUrl: string | null;
      error: string | null;
      params: Record<string, unknown>;
    }>,
  ): RenderJob | null {
    const existing = this.getRenderJob(id);
    if (!existing) return null;
    const mergedParams = patch.params
      ? { ...(existing.params ?? {}), ...patch.params }
      : existing.params;
    const next: RenderJob = {
      ...existing,
      ...patch,
      params: mergedParams,
      updatedAt: new Date().toISOString(),
    };
    this.db
      .prepare(
        `UPDATE render_jobs
         SET status = ?, progress = ?, output_path = ?, output_url = ?, error = ?, params_json = ?, updated_at = ?
         WHERE id = ?`,
      )
      .run(
        next.status,
        next.progress,
        next.outputPath,
        next.outputUrl,
        next.error,
        JSON.stringify(next.params ?? {}),
        next.updatedAt,
        id,
      );
    return next;
  }

  getRenderJob(id: string): RenderJob | null {
    const row = this.db
      .prepare("SELECT * FROM render_jobs WHERE id = ?")
      .get(id) as Record<string, unknown> | undefined;
    if (!row) return null;
    return this.mapJobRow(row);
  }

  listRenderJobs(projectId?: string, limit = 25): RenderJob[] {
    const rows = projectId
      ? (this.db
          .prepare(
            "SELECT * FROM render_jobs WHERE project_id = ? ORDER BY created_at DESC LIMIT ?",
          )
          .all(projectId, limit) as Array<Record<string, unknown>>)
      : (this.db
          .prepare("SELECT * FROM render_jobs ORDER BY created_at DESC LIMIT ?")
          .all(limit) as Array<Record<string, unknown>>);
    return rows.map((r) => this.mapJobRow(r));
  }

  listQueuedJobs(): RenderJob[] {
    const rows = this.db
      .prepare("SELECT * FROM render_jobs WHERE status = 'queued' ORDER BY created_at ASC")
      .all() as Array<Record<string, unknown>>;
    return rows.map((r) => this.mapJobRow(r));
  }

  claimNextQueuedJob(): RenderJob | null {
    const row = this.db
      .prepare("SELECT * FROM render_jobs WHERE status = 'queued' ORDER BY created_at ASC LIMIT 1")
      .get() as Record<string, unknown> | undefined;
    if (!row) return null;
    const job = this.mapJobRow(row);
    return this.updateRenderJob(job.id, { status: "running", progress: 2 });
  }

  touchRenderJob(jobId: string): void {
    this.db
      .prepare("UPDATE render_jobs SET updated_at = ? WHERE id = ?")
      .run(new Date().toISOString(), jobId);
  }

  recoverStaleRunningJobs(maxIdleMs = 0): RenderJob[] {
    const rows = this.db
      .prepare("SELECT * FROM render_jobs WHERE status = 'running'")
      .all() as Array<Record<string, unknown>>;
    const now = Date.now();
    const recovered: RenderJob[] = [];
    for (const r of rows) {
      const updatedMs = Date.parse(String(r.updated_at ?? "")) || 0;
      if (maxIdleMs > 0 && now - updatedMs < maxIdleMs) continue;
      const errMsg =
        maxIdleMs === 0
          ? "渲染任务因服务重启或节点中断而终止，请重新发起导出"
          : "渲染节点长时间无进度响应，已自动释放僵尸任务，请重试";
      const updated = this.updateRenderJob(String(r.id), {
        status: "failed",
        error: errMsg,
      });
      if (updated) recovered.push(updated);
    }
    return recovered;
  }

  private resolveSafeRenderFilePath(job: Pick<RenderJob, "outputPath" | "outputUrl">): string | null {
    const allowedRoots = [path.resolve(config.rendersDir), path.resolve(config.qaDir)];
    const isInsideAllowed = (candidate: string): boolean => {
      const resolved = path.resolve(candidate);
      return allowedRoots.some(
        (root) => resolved === root || resolved.startsWith(root + path.sep),
      );
    };

    if (job.outputUrl) {
      if (job.outputUrl.startsWith("/media/renders/")) {
        const base = path.basename(job.outputUrl.slice("/media/renders/".length));
        if (base && base !== "." && base !== "..") {
          const p = path.join(config.rendersDir, base);
          if (isInsideAllowed(p) && fs.existsSync(p)) return p;
        }
      } else if (job.outputUrl.startsWith("/media/qa/")) {
        const base = path.basename(job.outputUrl.slice("/media/qa/".length));
        if (base && base !== "." && base !== "..") {
          const p = path.join(config.qaDir, base);
          if (isInsideAllowed(p) && fs.existsSync(p)) return p;
        }
      }
    }

    if (job.outputPath && isInsideAllowed(job.outputPath) && fs.existsSync(job.outputPath)) {
      return path.resolve(job.outputPath);
    }

    return null;
  }

  listRenderVault(opts?: {
    projectId?: string;
    collectionId?: string;
    kind?: string;
    includeIncomplete?: boolean;
    limit?: number;
  }): {
    items: RenderVaultItem[];
    totalBytes: number;
    counts: { all: number; video: number; image: number };
  } {
    const limit = Math.max(1, Math.min(300, opts?.limit ?? 150));
    const where: string[] = [];
    const args: Array<string | number> = [];

    if (opts?.projectId) {
      where.push("r.project_id = ?");
      args.push(opts.projectId);
    }
    if (opts?.collectionId) {
      if (opts.collectionId === "__ungrouped__") {
        where.push("(p.collection_id IS NULL OR p.collection_id = '')");
      } else {
        where.push("p.collection_id = ?");
        args.push(opts.collectionId);
      }
    }
    if (!opts?.includeIncomplete) {
      where.push("r.status = 'completed' AND r.output_url IS NOT NULL AND r.output_url != ''");
    }

    const whereSql = where.length > 0 ? `WHERE ${where.join(" AND ")}` : "";
    const rows = this.db
      .prepare(
        `SELECT r.*,
                p.name AS project_name,
                p.collection_id AS project_collection_id,
                p.cover_url AS project_cover_url,
                p.publish_title AS project_publish_title,
                p.publish_body AS project_publish_body,
                p.data_json AS project_data_json,
                c.name AS collection_name,
                c.color AS collection_color
         FROM render_jobs r
         LEFT JOIN projects p ON p.id = r.project_id
         LEFT JOIN collections c ON c.id = p.collection_id
         ${whereSql}
         ORDER BY r.created_at DESC
         LIMIT ?`,
      )
      .all(...args, limit) as Array<Record<string, unknown>>;

    const allMapped: RenderVaultItem[] = rows.map((row) => {
      const job = this.mapJobRow(row);
      const safePath = this.resolveSafeRenderFilePath(job);
      let fileSizeBytes = 0;
      let fileExists = false;
      if (safePath) {
        try {
          const st = fs.statSync(safePath);
          if (st.isFile()) {
            fileSizeBytes = st.size;
            fileExists = true;
          }
        } catch {}
      }
      const filename = job.outputUrl
        ? path.basename(job.outputUrl)
        : job.outputPath
          ? path.basename(job.outputPath)
          : job.id;
      const projectName = String(row.project_name || "已删除工程");
      const rawTitle = typeof job.params?.title === "string" ? job.params.title.trim() : "";
      const rawNote = typeof job.params?.note === "string" ? job.params.note.trim() : "";
      const jobCover = typeof job.params?.coverUrl === "string" ? job.params.coverUrl.trim() : "";
      const projCover = typeof row.project_cover_url === "string" ? row.project_cover_url.trim() : "";
      let projCovers: VideoCoverItem[] = [];
      if (typeof row.project_data_json === "string" && row.project_data_json) {
        try {
          const pd = JSON.parse(row.project_data_json) as { covers?: VideoCoverItem[]; coverUrl?: string | null };
          projCovers = this.normalizeProjectCovers(pd.covers, projCover || pd.coverUrl || null);
        } catch {
          projCovers = this.normalizeProjectCovers(undefined, projCover || null);
        }
      } else {
        projCovers = this.normalizeProjectCovers(undefined, projCover || null);
      }
      const coverUrl = jobCover || projCovers.find((c) => c.isPrimary)?.url || projCover || null;
      const defaultTitle =
        rawTitle ||
        `${projectName} · ${
          job.kind === "mp4"
            ? `${String(job.params?.codec || "h264").toUpperCase()}${job.params?.tenBit ? " 10-bit" : ""} 成片`
            : job.kind === "still"
              ? `单帧 #${job.params?.frame ?? 0}`
              : job.kind === "contact-sheet"
                ? "4×2 抽帧拼图"
                : "剪映草稿"
        }`;

      return {
        ...job,
        title: defaultTitle,
        note: rawNote,
        coverUrl,
        covers: projCovers,
        publishTitle: String(row.project_publish_title || "").trim(),
        publishBody: String(row.project_publish_body || ""),
        projectName,
        collectionId: (row.project_collection_id as string | null) ?? null,
        collectionName: (row.collection_name as string | null) ?? null,
        collectionColor: (row.collection_color as string | null) ?? null,
        fileSizeBytes,
        fileExists,
        filename,
      };
    });

    const isVideoItem = (it: RenderVaultItem) => it.kind === "mp4";
    const isImageItem = (it: RenderVaultItem) => it.kind === "still" || it.kind === "contact-sheet";

    const counts = {
      all: allMapped.length,
      video: allMapped.filter(isVideoItem).length,
      image: allMapped.filter(isImageItem).length,
    };

    const kindFilter = opts?.kind || "all";
    const items =
      kindFilter === "video"
        ? allMapped.filter(isVideoItem)
        : kindFilter === "image"
          ? allMapped.filter(isImageItem)
          : kindFilter !== "all"
            ? allMapped.filter((it) => it.kind === kindFilter)
            : allMapped;

    const totalBytes = items.reduce((sum, it) => sum + it.fileSizeBytes, 0);
    return { items, totalBytes, counts };
  }

  updateRenderJobMeta(
    id: string,
    patch: { title?: string; note?: string; coverUrl?: string | null },
  ): RenderJob | null {
    const existing = this.getRenderJob(id);
    if (!existing) return null;
    const nextParams: Record<string, unknown> = { ...(existing.params ?? {}) };
    if (patch.title !== undefined) {
      const cleaned = patch.title.trim().slice(0, 120);
      if (cleaned) nextParams.title = cleaned;
      else delete nextParams.title;
    }
    if (patch.note !== undefined) {
      const cleaned = patch.note.trim().slice(0, 400);
      if (cleaned) nextParams.note = cleaned;
      else delete nextParams.note;
    }
    if (patch.coverUrl !== undefined) {
      const cleaned = patch.coverUrl ? patch.coverUrl.trim() : "";
      if (cleaned) nextParams.coverUrl = cleaned;
      else delete nextParams.coverUrl;
    }
    return this.updateRenderJob(id, { params: nextParams });
  }

  deleteRenderJob(id: string): { deleted: RenderJob; freedBytes: number } | null {
    const existing = this.getRenderJob(id);
    if (!existing) return null;

    const safeFile = this.resolveSafeRenderFilePath(existing);
    this.db.prepare("DELETE FROM render_jobs WHERE id = ?").run(id);

    let freedBytes = 0;
    if (safeFile) {
      const otherRef = this.db
        .prepare("SELECT id FROM render_jobs WHERE output_path = ? OR output_url = ? LIMIT 1")
        .get(existing.outputPath ?? "", existing.outputUrl ?? "") as { id: string } | undefined;
      if (!otherRef) {
        try {
          const st = fs.statSync(safeFile);
          if (st.isFile()) {
            freedBytes = st.size;
            fs.unlinkSync(safeFile);
          }
        } catch {}
      }
    }

    const safeChunkId = id.replace(/[^a-zA-Z0-9._-]/g, "_");
    const chunkDir = path.join(config.chunksDir, `render_${safeChunkId}`);
    if (fs.existsSync(chunkDir)) {
      try {
        fs.rmSync(chunkDir, { recursive: true, force: true });
      } catch {}
    }

    return { deleted: existing, freedBytes };
  }

  private mapJobRow(r: Record<string, unknown>): RenderJob {
    return {
      id: String(r.id),
      projectId: String(r.project_id),
      kind: r.kind as RenderJob["kind"],
      status: r.status as RenderJobStatus,
      progress: Number(r.progress ?? 0),
      outputPath: (r.output_path as string | null) ?? null,
      outputUrl: (r.output_url as string | null) ?? null,
      error: (r.error as string | null) ?? null,
      params: JSON.parse(String(r.params_json ?? "{}")),
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    };
  }

  // ── Settings Key-Value Storage ──────────────────────────────────────────

  getSettingRaw(key: string): unknown | null {
    const row = this.db
      .prepare("SELECT value_json FROM studio_settings WHERE key = ?")
      .get(key) as { value_json: string } | undefined;
    if (!row) return null;
    try {
      return JSON.parse(row.value_json);
    } catch {
      return null;
    }
  }

  setSettingRaw(key: string, value: unknown): void {
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO studio_settings (key, value_json, updated_at)
         VALUES (?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`,
      )
      .run(key, JSON.stringify(value), now);
  }

  // ── Async AI Media Task Tracking (Image / Video + Webhooks) ─────────────

  createAiMediaTask(input: {
    id?: string;
    projectId: string;
    kind: "image" | "video";
    provider: string;
    externalTaskId?: string | null;
    status: "queued" | "running" | "completed" | "failed";
    prompt: string;
    resultAssetId?: string | null;
    resultUrl?: string | null;
    error?: string | null;
    meta?: Record<string, unknown>;
  }): AiMediaTaskRecord {
    const id = input.id ?? `aim_${Date.now().toString(36)}_${crypto.randomBytes(3).toString("hex")}`;
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO ai_media_tasks
         (id, project_id, kind, provider, external_task_id, status, prompt, result_asset_id, result_url, error, meta_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.projectId,
        input.kind,
        input.provider,
        input.externalTaskId ?? null,
        input.status,
        input.prompt,
        input.resultAssetId ?? null,
        input.resultUrl ?? null,
        input.error ?? null,
        JSON.stringify(input.meta ?? {}),
        now,
        now,
      );
    return this.getAiMediaTask(id)!;
  }

  updateAiMediaTask(
    id: string,
    patch: Partial<{
      externalTaskId: string | null;
      status: "queued" | "running" | "completed" | "failed";
      resultAssetId: string | null;
      resultUrl: string | null;
      error: string | null;
      meta: Record<string, unknown>;
    }>,
  ): AiMediaTaskRecord | null {
    const existing = this.getAiMediaTask(id);
    if (!existing) return null;
    const now = new Date().toISOString();
    const nextMeta = patch.meta ? { ...existing.meta, ...patch.meta } : existing.meta;
    this.db
      .prepare(
        `UPDATE ai_media_tasks
         SET external_task_id = ?, status = ?, result_asset_id = ?, result_url = ?, error = ?, meta_json = ?, updated_at = ?
         WHERE id = ?`,
      )
      .run(
        patch.externalTaskId !== undefined ? patch.externalTaskId : existing.externalTaskId,
        patch.status ?? existing.status,
        patch.resultAssetId !== undefined ? patch.resultAssetId : existing.resultAssetId,
        patch.resultUrl !== undefined ? patch.resultUrl : existing.resultUrl,
        patch.error !== undefined ? patch.error : existing.error,
        JSON.stringify(nextMeta),
        now,
        id,
      );
    return this.getAiMediaTask(id);
  }

  getAiMediaTask(id: string): AiMediaTaskRecord | null {
    const row = this.db
      .prepare("SELECT * FROM ai_media_tasks WHERE id = ?")
      .get(id) as Record<string, unknown> | undefined;
    return row ? this.mapAiTaskRow(row) : null;
  }

  listAiMediaTasks(projectId: string, limit = 30): AiMediaTaskRecord[] {
    const rows = this.db
      .prepare("SELECT * FROM ai_media_tasks WHERE project_id = ? ORDER BY created_at DESC LIMIT ?")
      .all(projectId, limit) as Array<Record<string, unknown>>;
    return rows.map((r) => this.mapAiTaskRow(r));
  }

  private mapAiTaskRow(r: Record<string, unknown>): AiMediaTaskRecord {
    return {
      id: String(r.id),
      projectId: String(r.project_id),
      kind: r.kind as "image" | "video",
      provider: String(r.provider),
      externalTaskId: (r.external_task_id as string | null) ?? null,
      status: r.status as "queued" | "running" | "completed" | "failed",
      prompt: String(r.prompt ?? ""),
      resultAssetId: (r.result_asset_id as string | null) ?? null,
      resultUrl: (r.result_url as string | null) ?? null,
      error: (r.error as string | null) ?? null,
      meta: JSON.parse(String(r.meta_json ?? "{}")),
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    };
  }

  // ── Skill Knowledge Base CRUD (SQLite) ──────────────────────────────────

  listSkillModules(filter?: {
    category?: string;
    workflowId?: string;
    enabledOnly?: boolean;
    query?: string;
  }): SkillModuleRecord[] {
    const rows = this.db
      .prepare("SELECT * FROM skill_modules ORDER BY priority ASC, slug ASC")
      .all() as Array<Record<string, unknown>>;
    let items = rows.map((r) => this.mapSkillRow(r));
    if (filter?.enabledOnly) {
      items = items.filter((m) => m.enabled);
    }
    if (filter?.category && filter.category !== "all") {
      items = items.filter((m) => m.category === filter.category);
    }
    if (filter?.workflowId) {
      const wf = filter.workflowId;
      items = items.filter(
        (m) => m.workflows.includes("all") || m.workflows.includes(wf),
      );
    }
    if (filter?.query?.trim()) {
      const q = filter.query.trim().toLowerCase();
      items = items.filter(
        (m) =>
          m.slug.toLowerCase().includes(q) ||
          m.title.toLowerCase().includes(q) ||
          m.summary.toLowerCase().includes(q) ||
          m.sourceAttribution.toLowerCase().includes(q) ||
          m.contentMd.toLowerCase().includes(q),
      );
    }
    return items;
  }

  getSkillModule(slug: string): SkillModuleRecord | null {
    const row = this.db
      .prepare("SELECT * FROM skill_modules WHERE slug = ?")
      .get(slug) as Record<string, unknown> | undefined;
    return row ? this.mapSkillRow(row) : null;
  }

  upsertSkillModule(input: {
    slug: string;
    title: string;
    category: SkillModuleCategory;
    tier: SkillModuleTier;
    workflows: string[];
    sourceAttribution?: string;
    summary?: string;
    contentMd: string;
    priority?: number;
    enabled?: boolean;
    isBuiltin?: boolean;
  }): SkillModuleRecord {
    const cleanSlug = input.slug
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9-_]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 64);
    if (!cleanSlug) throw new Error("Skill 模块 slug 不能为空");
    const existing = this.getSkillModule(cleanSlug);
    const now = new Date().toISOString();
    const isBuiltin = existing ? existing.isBuiltin : Boolean(input.isBuiltin);

    this.db
      .prepare(
        `INSERT INTO skill_modules
         (slug, title, category, tier, workflows_json, source_attribution, summary, content_md, priority, enabled, is_builtin, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(slug) DO UPDATE SET
           title = excluded.title,
           category = excluded.category,
           tier = excluded.tier,
           workflows_json = excluded.workflows_json,
           source_attribution = excluded.source_attribution,
           summary = excluded.summary,
           content_md = excluded.content_md,
           priority = excluded.priority,
           enabled = excluded.enabled,
           updated_at = excluded.updated_at`,
      )
      .run(
        cleanSlug,
        input.title.trim() || cleanSlug,
        input.category,
        input.tier,
        JSON.stringify(input.workflows.length > 0 ? input.workflows : ["all"]),
        (input.sourceAttribution ?? "").trim(),
        (input.summary ?? "").trim(),
        input.contentMd,
        Number.isFinite(input.priority) ? Number(input.priority) : existing?.priority ?? 50,
        input.enabled === false ? 0 : 1,
        isBuiltin ? 1 : 0,
        now,
      );
    return this.getSkillModule(cleanSlug)!;
  }

  deleteSkillModule(slug: string): boolean {
    const res = this.db.prepare("DELETE FROM skill_modules WHERE slug = ?").run(slug);
    return Number(res.changes) > 0;
  }

  private mapSkillRow(r: Record<string, unknown>): SkillModuleRecord {
    let workflows: string[] = ["all"];
    try {
      const parsed = JSON.parse(String(r.workflows_json ?? '["all"]'));
      if (Array.isArray(parsed)) workflows = parsed.map(String);
    } catch {}
    return {
      slug: String(r.slug),
      title: String(r.title),
      category: String(r.category) as SkillModuleCategory,
      tier: (String(r.tier) === "deep" ? "deep" : "core") as SkillModuleTier,
      workflows,
      sourceAttribution: String(r.source_attribution ?? ""),
      summary: String(r.summary ?? ""),
      contentMd: String(r.content_md ?? ""),
      priority: Number(r.priority ?? 50),
      enabled: Number(r.enabled ?? 1) !== 0,
      isBuiltin: Number(r.is_builtin ?? 0) !== 0,
      updatedAt: String(r.updated_at ?? ""),
    };
  }

  // ── Built-in AI Director Chat Persistence ───────────────────────────────

  listDirectorMessages(projectId: string, limit = 60): DirectorMessageRecord[] {
    const rows = this.db
      .prepare(
        "SELECT * FROM director_messages WHERE project_id = ? ORDER BY created_at ASC LIMIT ?",
      )
      .all(projectId, limit) as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: String(r.id),
      projectId: String(r.project_id),
      role: String(r.role) as "user" | "assistant",
      content: String(r.content ?? ""),
      toolEvents: JSON.parse(String(r.tool_events_json ?? "[]")),
      createdAt: String(r.created_at),
    }));
  }

  appendDirectorMessage(input: {
    projectId: string;
    role: "user" | "assistant";
    content: string;
    toolEvents?: DirectorToolEvent[];
  }): DirectorMessageRecord {
    const id = `dm_${Date.now().toString(36)}_${crypto.randomBytes(3).toString("hex")}`;
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO director_messages (id, project_id, role, content, tool_events_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.projectId,
        input.role,
        input.content,
        JSON.stringify(input.toolEvents ?? []),
        now,
      );
    return {
      id,
      projectId: input.projectId,
      role: input.role,
      content: input.content,
      toolEvents: input.toolEvents ?? [],
      createdAt: now,
    };
  }

  clearDirectorMessages(projectId: string): void {
    this.db.prepare("DELETE FROM director_messages WHERE project_id = ?").run(projectId);
  }

  // ── Client Read-Only Share Links & Timestamped Review Comments ──────────

  createShareLink(projectId: string, opts?: { title?: string; allowComments?: boolean }): ShareLinkRecord {
    const token = crypto.randomBytes(16).toString("base64url");
    const now = new Date().toISOString();
    const title = (opts?.title || "").trim();
    const allowComments = opts?.allowComments !== false;
    this.db
      .prepare(
        `INSERT INTO share_links (token, project_id, title, allow_comments, created_at, revoked_at)
         VALUES (?, ?, ?, ?, ?, NULL)`,
      )
      .run(token, projectId, title, allowComments ? 1 : 0, now);
    return { token, projectId, title, allowComments, createdAt: now, revokedAt: null };
  }

  listShareLinks(projectId: string): ShareLinkRecord[] {
    const rows = this.db
      .prepare(
        "SELECT * FROM share_links WHERE project_id = ? AND revoked_at IS NULL ORDER BY created_at DESC",
      )
      .all(projectId) as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      token: String(r.token),
      projectId: String(r.project_id),
      title: String(r.title ?? ""),
      allowComments: Number(r.allow_comments ?? 1) === 1,
      createdAt: String(r.created_at),
      revokedAt: r.revoked_at ? String(r.revoked_at) : null,
    }));
  }

  getActiveShareLink(token: string): ShareLinkRecord | null {
    const r = this.db
      .prepare("SELECT * FROM share_links WHERE token = ? AND revoked_at IS NULL")
      .get(token) as Record<string, unknown> | undefined;
    if (!r) return null;
    return {
      token: String(r.token),
      projectId: String(r.project_id),
      title: String(r.title ?? ""),
      allowComments: Number(r.allow_comments ?? 1) === 1,
      createdAt: String(r.created_at),
      revokedAt: null,
    };
  }

  revokeShareLink(projectId: string, token: string): boolean {
    const res = this.db
      .prepare("UPDATE share_links SET revoked_at = ? WHERE project_id = ? AND token = ?")
      .run(new Date().toISOString(), projectId, token);
    return Number(res.changes ?? 0) > 0;
  }

  listReviewComments(projectId: string): ReviewCommentRecord[] {
    const rows = this.db
      .prepare("SELECT * FROM review_comments WHERE project_id = ? ORDER BY created_at DESC LIMIT 100")
      .all(projectId) as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: String(r.id),
      projectId: String(r.project_id),
      shareToken: r.share_token ? String(r.share_token) : null,
      authorName: String(r.author_name ?? "审片人"),
      timeSec: Number(r.time_sec ?? 0),
      xPercent: r.x_percent !== null && r.x_percent !== undefined ? Number(r.x_percent) : null,
      yPercent: r.y_percent !== null && r.y_percent !== undefined ? Number(r.y_percent) : null,
      content: String(r.content ?? ""),
      resolved: Number(r.resolved ?? 0) === 1,
      createdAt: String(r.created_at),
    }));
  }

  addReviewComment(input: {
    projectId: string;
    shareToken?: string | null;
    authorName?: string;
    timeSec: number;
    xPercent?: number | null;
    yPercent?: number | null;
    content: string;
  }): ReviewCommentRecord {
    const id = `rc_${Date.now().toString(36)}_${crypto.randomBytes(3).toString("hex")}`;
    const now = new Date().toISOString();
    const authorName = (input.authorName || "客户审片").trim().slice(0, 32) || "客户审片";
    const timeSec = Number(Math.max(0, input.timeSec || 0).toFixed(2));
    const xPercent = typeof input.xPercent === "number" ? Number(input.xPercent.toFixed(1)) : null;
    const yPercent = typeof input.yPercent === "number" ? Number(input.yPercent.toFixed(1)) : null;
    const content = input.content.trim().slice(0, 600);
    this.db
      .prepare(
        `INSERT INTO review_comments (id, project_id, share_token, author_name, time_sec, x_percent, y_percent, content, resolved, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?)`,
      )
      .run(id, input.projectId, input.shareToken ?? null, authorName, timeSec, xPercent, yPercent, content, now);
    return {
      id,
      projectId: input.projectId,
      shareToken: input.shareToken ?? null,
      authorName,
      timeSec,
      xPercent,
      yPercent,
      content,
      resolved: false,
      createdAt: now,
    };
  }

  setReviewCommentResolved(projectId: string, commentId: string, resolved: boolean): boolean {
    const res = this.db
      .prepare("UPDATE review_comments SET resolved = ? WHERE project_id = ? AND id = ?")
      .run(resolved ? 1 : 0, projectId, commentId);
    return Number(res.changes ?? 0) > 0;
  }

  deleteReviewComment(projectId: string, commentId: string): boolean {
    const res = this.db
      .prepare("DELETE FROM review_comments WHERE project_id = ? AND id = ?")
      .run(projectId, commentId);
    return Number(res.changes ?? 0) > 0;
  }

  // ── Video Templates Library (Chinese Curated + 450+ Official GitHub Registry + Custom) ──

  private mapTemplateRow(r: Record<string, unknown>): VideoTemplateRecord {
    return {
      slug: String(r.slug),
      title: String(r.title),
      source: String(r.source) as TemplateSource,
      category: String(r.category) as TemplateCategory,
      aspectRatio: String(r.aspect_ratio),
      width: Number(r.width),
      height: Number(r.height),
      durationSec: Number(r.duration_sec),
      tags: JSON.parse(String(r.tags_json || "[]")) as string[],
      description: String(r.description || ""),
      html: String(r.html || ""),
      css: String(r.css || ""),
      script: String(r.script || ""),
      variables: JSON.parse(String(r.variables_json || "[]")),
      themePreset: String(r.theme_preset || "default") as VideoTemplateRecord["themePreset"],
      captionStyle: String(r.caption_style || "glass-pill") as VideoTemplateRecord["captionStyle"],
      registryType: r.registry_type ? (String(r.registry_type) as VideoTemplateRecord["registryType"]) : null,
      cachedAt: r.cached_at ? String(r.cached_at) : null,
      sourceUrl: r.source_url ? String(r.source_url) : null,
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    };
  }

  listVideoTemplates(filter?: {
    source?: TemplateSource | "all";
    category?: TemplateCategory | "all";
    query?: string;
    includeCode?: boolean;
  }): VideoTemplateRecord[] {
    const rows = this.db
      .prepare("SELECT * FROM video_templates ORDER BY CASE source WHEN 'custom' THEN 0 WHEN 'builtin-cn' THEN 1 ELSE 2 END, CASE WHEN cached_at IS NOT NULL THEN 0 ELSE 1 END, updated_at DESC")
      .all() as Array<Record<string, unknown>>;
    let items = rows.map((r) => this.mapTemplateRow(r));
    if (filter?.source && filter.source !== "all") {
      items = items.filter((t) => t.source === filter.source);
    }
    if (filter?.category && filter.category !== "all") {
      items = items.filter((t) => t.category === filter.category);
    }
    if (filter?.query?.trim()) {
      const q = filter.query.trim().toLowerCase();
      items = items.filter(
        (t) =>
          t.slug.toLowerCase().includes(q) ||
          t.title.toLowerCase().includes(q) ||
          t.description.toLowerCase().includes(q) ||
          t.aspectRatio.toLowerCase().includes(q) ||
          t.tags.some((tag) => tag.toLowerCase().includes(q)),
      );
    }
    if (filter?.includeCode === false) {
      return items.map((t) => ({ ...t, html: "", css: "", script: "" }));
    }
    return items;
  }

  getVideoTemplate(slug: string): VideoTemplateRecord | null {
    const row = this.db
      .prepare("SELECT * FROM video_templates WHERE slug = ?")
      .get(slug) as Record<string, unknown> | undefined;
    return row ? this.mapTemplateRow(row) : null;
  }

  upsertRegistryIndexBatch(
    items: Array<Parameters<StudioStore["upsertRegistryIndexItem"]>[0]>,
  ) {
    if (items.length === 0) return;
    this.db.exec("BEGIN");
    try {
      for (const item of items) {
        this.upsertRegistryIndexItem(item);
      }
      this.db.exec("COMMIT");
    } catch (err) {
      this.db.exec("ROLLBACK");
      throw err;
    }
  }

  upsertRegistryIndexItem(input: {
    slug: string;
    title: string;
    category: TemplateCategory;
    aspectRatio: string;
    width: number;
    height: number;
    durationSec: number;
    tags: string[];
    description: string;
    registryType: "block" | "component" | "example";
    sourceUrl: string;
  }) {
    const now = new Date().toISOString();
    // Preserve already-cached html/css/script/cached_at when refreshing index metadata!
    this.db
      .prepare(
        `INSERT INTO video_templates
         (slug, title, source, category, aspect_ratio, width, height, duration_sec, tags_json, description,
          html, css, script, variables_json, theme_preset, caption_style, registry_type, cached_at, source_url, created_at, updated_at)
         VALUES (?, ?, 'hyperframes-registry', ?, ?, ?, ?, ?, ?, ?, '', '', '', '[]', 'default', 'glass-pill', ?, NULL, ?, ?, ?)
         ON CONFLICT(slug) DO UPDATE SET
           title = excluded.title,
           category = excluded.category,
           aspect_ratio = excluded.aspect_ratio,
           width = excluded.width,
           height = excluded.height,
           duration_sec = excluded.duration_sec,
           tags_json = excluded.tags_json,
           description = excluded.description,
           registry_type = excluded.registry_type,
           source_url = excluded.source_url,
           updated_at = excluded.updated_at`,
      )
      .run(
        input.slug,
        input.title,
        input.category,
        input.aspectRatio,
        input.width,
        input.height,
        input.durationSec,
        JSON.stringify(input.tags),
        input.description,
        input.registryType,
        input.sourceUrl,
        now,
        now,
      );
  }

  cacheRegistryTemplateSource(
    slug: string,
    payload: {
      title: string;
      description: string;
      tags: string[];
      width: number;
      height: number;
      aspectRatio: string;
      durationSec: number;
      html: string;
      css: string;
      script: string;
    },
  ): VideoTemplateRecord {
    const now = new Date().toISOString();
    this.db
      .prepare(
        `UPDATE video_templates
         SET title = ?, description = ?, tags_json = ?, width = ?, height = ?, aspect_ratio = ?,
             duration_sec = ?, html = ?, css = ?, script = ?, cached_at = ?, updated_at = ?
         WHERE slug = ?`,
      )
      .run(
        payload.title,
        payload.description,
        JSON.stringify(payload.tags),
        payload.width,
        payload.height,
        payload.aspectRatio,
        payload.durationSec,
        payload.html,
        payload.css,
        payload.script,
        now,
        now,
        slug,
      );
    return this.getVideoTemplate(slug)!;
  }

  saveCustomVideoTemplate(input: {
    slug?: string;
    title: string;
    category: TemplateCategory;
    aspectRatio: string;
    width: number;
    height: number;
    durationSec: number;
    tags?: string[];
    description?: string;
    html: string;
    css: string;
    script: string;
    variables?: VideoTemplateRecord["variables"];
    themePreset?: VideoTemplateRecord["themePreset"];
    captionStyle?: VideoTemplateRecord["captionStyle"];
  }): VideoTemplateRecord {
    const now = new Date().toISOString();
    const baseSlug = (input.slug || `my-${Date.now().toString(36)}-${crypto.randomBytes(2).toString("hex")}`)
      .toLowerCase()
      .replace(/[^a-z0-9-_]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 60);
    const slug = baseSlug || `my-${Date.now().toString(36)}`;
    this.db
      .prepare(
        `INSERT INTO video_templates
         (slug, title, source, category, aspect_ratio, width, height, duration_sec, tags_json, description,
          html, css, script, variables_json, theme_preset, caption_style, registry_type, cached_at, source_url, created_at, updated_at)
         VALUES (?, ?, 'custom', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, NULL, ?, ?)
         ON CONFLICT(slug) DO UPDATE SET
           title = excluded.title,
           category = excluded.category,
           aspect_ratio = excluded.aspect_ratio,
           width = excluded.width,
           height = excluded.height,
           duration_sec = excluded.duration_sec,
           tags_json = excluded.tags_json,
           description = excluded.description,
           html = excluded.html,
           css = excluded.css,
           script = excluded.script,
           variables_json = excluded.variables_json,
           theme_preset = excluded.theme_preset,
           caption_style = excluded.caption_style,
           cached_at = excluded.cached_at,
           updated_at = excluded.updated_at`,
      )
      .run(
        slug,
        input.title.trim().slice(0, 80) || "我的自定义模板",
        input.category || "custom",
        input.aspectRatio || "16:9",
        input.width || 1920,
        input.height || 1080,
        input.durationSec || 12,
        JSON.stringify(input.tags ?? ["我的模板"]),
        (input.description || "").trim().slice(0, 300),
        input.html,
        input.css,
        input.script,
        JSON.stringify(input.variables ?? []),
        input.themePreset ?? "default",
        input.captionStyle ?? "glass-pill",
        now,
        now,
        now,
      );
    return this.getVideoTemplate(slug)!;
  }

  deleteCustomVideoTemplate(slug: string): boolean {
    const res = this.db
      .prepare("DELETE FROM video_templates WHERE slug = ? AND source = 'custom'")
      .run(slug);
    return Number(res.changes ?? 0) > 0;
  }

  // ── Shared Copilot <-> External MCP Agent Handoff Task Board ─────────────

  private mapHandoffRow(r: Record<string, unknown>): HandoffTaskRecord {
    return {
      id: String(r.id),
      projectId: String(r.project_id),
      title: String(r.title),
      instruction: String(r.instruction),
      priority: String(r.priority || "normal") as HandoffTaskRecord["priority"],
      status: String(r.status || "open") as HandoffTaskRecord["status"],
      createdBy: String(r.created_by || "copilot") as HandoffTaskRecord["createdBy"],
      claimedBy: r.claimed_by ? String(r.claimed_by) : null,
      timeSec: r.time_sec === null || r.time_sec === undefined ? null : Number(r.time_sec),
      xPercent: r.x_percent === null || r.x_percent === undefined ? null : Number(r.x_percent),
      yPercent: r.y_percent === null || r.y_percent === undefined ? null : Number(r.y_percent),
      templateSlug: r.template_slug ? String(r.template_slug) : null,
      assetIds: JSON.parse(String(r.asset_ids_json || "[]")) as string[],
      resolutionNote: r.resolution_note ? String(r.resolution_note) : null,
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    };
  }

  listHandoffTasks(
    projectId: string,
    status?: "open" | "in_progress" | "done" | "all",
  ): HandoffTaskRecord[] {
    const rows = (
      status && status !== "all"
        ? this.db
            .prepare(
              `SELECT * FROM handoff_tasks WHERE project_id = ? AND status = ?
               ORDER BY CASE priority WHEN 'high' THEN 0 WHEN 'normal' THEN 1 ELSE 2 END, created_at DESC`,
            )
            .all(projectId, status)
        : this.db
            .prepare(
              `SELECT * FROM handoff_tasks WHERE project_id = ?
               ORDER BY CASE status WHEN 'open' THEN 0 WHEN 'in_progress' THEN 1 ELSE 2 END,
                        CASE priority WHEN 'high' THEN 0 WHEN 'normal' THEN 1 ELSE 2 END,
                        created_at DESC`,
            )
            .all(projectId)
    ) as Array<Record<string, unknown>>;
    return rows.map((r) => this.mapHandoffRow(r));
  }

  createHandoffTask(input: {
    projectId: string;
    title: string;
    instruction: string;
    priority?: "high" | "normal" | "low";
    createdBy?: "copilot" | "human" | "client-review";
    timeSec?: number | null;
    xPercent?: number | null;
    yPercent?: number | null;
    templateSlug?: string | null;
    assetIds?: string[];
  }): HandoffTaskRecord {
    const id = `ht_${Date.now().toString(36)}_${crypto.randomBytes(3).toString("hex")}`;
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO handoff_tasks
         (id, project_id, title, instruction, priority, status, created_by, claimed_by, time_sec, x_percent, y_percent, template_slug, asset_ids_json, resolution_note, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 'open', ?, NULL, ?, ?, ?, ?, ?, NULL, ?, ?)`,
      )
      .run(
        id,
        input.projectId,
        input.title.trim().slice(0, 100) || "待处理视频修改任务",
        input.instruction.trim().slice(0, 4000),
        input.priority ?? "normal",
        input.createdBy ?? "copilot",
        typeof input.timeSec === "number" ? Number(input.timeSec.toFixed(2)) : null,
        typeof input.xPercent === "number" ? Number(input.xPercent.toFixed(1)) : null,
        typeof input.yPercent === "number" ? Number(input.yPercent.toFixed(1)) : null,
        input.templateSlug?.trim() || null,
        JSON.stringify(input.assetIds ?? []),
        now,
        now,
      );
    const row = this.db.prepare("SELECT * FROM handoff_tasks WHERE id = ?").get(id) as Record<
      string,
      unknown
    >;
    return this.mapHandoffRow(row);
  }

  updateHandoffTask(
    projectId: string,
    taskId: string,
    patch: {
      status?: "open" | "in_progress" | "done";
      claimedBy?: string | null;
      resolutionNote?: string | null;
      priority?: "high" | "normal" | "low";
    },
  ): HandoffTaskRecord | null {
    const existing = this.db
      .prepare("SELECT * FROM handoff_tasks WHERE project_id = ? AND id = ?")
      .get(projectId, taskId) as Record<string, unknown> | undefined;
    if (!existing) return null;
    const cur = this.mapHandoffRow(existing);
    const now = new Date().toISOString();
    this.db
      .prepare(
        `UPDATE handoff_tasks
         SET status = ?, claimed_by = ?, resolution_note = ?, priority = ?, updated_at = ?
         WHERE project_id = ? AND id = ?`,
      )
      .run(
        patch.status ?? cur.status,
        patch.claimedBy !== undefined ? patch.claimedBy : cur.claimedBy,
        patch.resolutionNote !== undefined ? patch.resolutionNote : cur.resolutionNote,
        patch.priority ?? cur.priority,
        now,
        projectId,
        taskId,
      );
    const updated = this.db
      .prepare("SELECT * FROM handoff_tasks WHERE project_id = ? AND id = ?")
      .get(projectId, taskId) as Record<string, unknown>;
    return this.mapHandoffRow(updated);
  }

  deleteHandoffTask(projectId: string, taskId: string): boolean {
    const res = this.db
      .prepare("DELETE FROM handoff_tasks WHERE project_id = ? AND id = ?")
      .run(projectId, taskId);
    return Number(res.changes ?? 0) > 0;
  }
}

export interface RenderVaultItem extends RenderJob {
  title: string;
  note: string;
  coverUrl: string | null;
  covers: VideoCoverItem[];
  publishTitle: string;
  publishBody: string;
  projectName: string;
  collectionId: string | null;
  collectionName: string | null;
  collectionColor: string | null;
  fileSizeBytes: number;
  fileExists: boolean;
  filename: string;
}

export interface HandoffTaskRecord {
  id: string;
  projectId: string;
  title: string;
  instruction: string;
  priority: "high" | "normal" | "low";
  status: "open" | "in_progress" | "done";
  createdBy: "copilot" | "human" | "client-review";
  claimedBy: string | null;
  timeSec: number | null;
  xPercent: number | null;
  yPercent: number | null;
  templateSlug: string | null;
  assetIds: string[];
  resolutionNote: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ShareLinkRecord {
  token: string;
  projectId: string;
  title: string;
  allowComments: boolean;
  createdAt: string;
  revokedAt: string | null;
}

export interface ReviewCommentRecord {
  id: string;
  projectId: string;
  shareToken: string | null;
  authorName: string;
  timeSec: number;
  xPercent: number | null;
  yPercent: number | null;
  content: string;
  resolved: boolean;
  createdAt: string;
}

export interface DirectorToolEvent {
  id: string;
  toolName: string;
  status: "running" | "done" | "error";
  argsPreview?: string;
  resultPreview?: string;
}

export interface DirectorMessageRecord {
  id: string;
  projectId: string;
  role: "user" | "assistant";
  content: string;
  toolEvents: DirectorToolEvent[];
  createdAt: string;
}

export interface AiMediaTaskRecord {
  id: string;
  projectId: string;
  kind: "image" | "video";
  provider: string;
  externalTaskId: string | null;
  status: "queued" | "running" | "completed" | "failed";
  prompt: string;
  resultAssetId: string | null;
  resultUrl: string | null;
  error: string | null;
  meta: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
}
