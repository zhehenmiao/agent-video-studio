import React, { useEffect, useRef, useState } from "react";
import {
  Copy,
  Crosshair,
  Download,
  Lock,
  Palette,
  Sliders,
  Trash2,
  Unlock,
  Upload,
  Volume2,
} from "lucide-react";
import {
  CARD_MAP,
  type CardFieldSpec,
  type Clip,
  type TimelineOperation,
  type TimelineProject,
  type TransitionSpec,
} from "@studio/schema";

interface InspectorPanelProps {
  project: TimelineProject;
  selectedClip: Clip | null;
  pickingCoords: boolean;
  onTogglePickCoords: () => void;
  onApplyOp: (op: TimelineOperation, toolName?: string) => void;
  onClearSelection: () => void;
  onCloneProject: () => void;
  onDeleteProject: () => void;
  onExportJson: () => void;
  onImportJson: (raw: unknown) => void;
}

const TRANSITION_TYPES: Array<{ label: string; value: TransitionSpec["type"] }> = [
  { label: "无转场", value: "none" },
  { label: "淡入淡出", value: "fade" },
  { label: "上滑入场", value: "slide-up" },
  { label: "左滑入场", value: "slide-left" },
  { label: "微距缩放", value: "zoom" },
  { label: "横向擦除", value: "wipe" },
];

const JsonFieldEditor: React.FC<{
  value: unknown;
  onCommit: (next: unknown) => void;
}> = ({ value, onCommit }) => {
  const [text, setText] = useState(() => JSON.stringify(value ?? [], null, 2));
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    setText(JSON.stringify(value ?? [], null, 2));
    setErr(null);
  }, [value]);

  return (
    <div className="space-y-1">
      <textarea
        rows={5}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onBlur={() => {
          try {
            const parsed = JSON.parse(text);
            setErr(null);
            onCommit(parsed);
          } catch (e) {
            setErr(e instanceof Error ? `JSON 格式错误：${e.message}` : "JSON 格式无效");
          }
        }}
        className="w-full rounded-md px-2 py-1.5 text-[11px] font-mono border focus:outline-none focus:border-indigo-500"
        style={{
          backgroundColor: "var(--studio-bg)",
          borderColor: err ? "#f43f5e" : "var(--studio-border)",
        }}
      />
      {err && <div className="text-[10px] text-rose-400">{err}</div>}
    </div>
  );
};

export const InspectorPanel: React.FC<InspectorPanelProps> = ({
  project,
  selectedClip,
  pickingCoords,
  onTogglePickCoords,
  onApplyOp,
  onClearSelection,
  onCloneProject,
  onDeleteProject,
  onExportJson,
  onImportJson,
}) => {
  const fps = project.meta.fps;
  const importRef = useRef<HTMLInputElement>(null);

  if (!selectedClip) {
    const theme = project.meta.theme;
    const updateMeta = (patch: {
      name?: string;
      width?: number;
      height?: number;
      fps?: number;
      durationInFrames?: number;
      theme?: Partial<typeof theme>;
    }) => {
      const { name, ...meta } = patch;
      onApplyOp(
        {
          type: "project.updateMeta",
          ...(name !== undefined ? { name } : {}),
          meta,
        },
        "inspector_project",
      );
    };

    return (
      <aside
        className="w-80 shrink-0 border-l flex flex-col overflow-hidden"
        style={{
          backgroundColor: "var(--studio-panel)",
          borderColor: "var(--studio-border)",
        }}
      >
        <div
          className="px-4 py-2.5 border-b flex items-center gap-2 text-xs font-semibold tracking-wider opacity-85"
          style={{ borderColor: "var(--studio-border)" }}
        >
          <Palette className="w-3.5 h-3.5 text-indigo-400" />
          工程全局设置
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-4 text-xs">
          <label className="block space-y-1">
            <span className="opacity-65">工程名称</span>
            <input
              type="text"
              defaultValue={project.name}
              key={`${project.id}-${project.name}`}
              onBlur={(e) => {
                if (e.target.value.trim() && e.target.value !== project.name) {
                  updateMeta({ name: e.target.value.trim() });
                }
              }}
              className="w-full rounded-md px-2.5 py-1.5 border text-xs"
              style={{
                backgroundColor: "var(--studio-bg)",
                borderColor: "var(--studio-border)",
              }}
            />
          </label>

          <div className="space-y-1.5">
            <span className="opacity-65 block">分辨率与画幅</span>
            <div className="grid grid-cols-2 gap-1.5">
              {[
                { label: "1080p 横屏", w: 1920, h: 1080 },
                { label: "4K 横屏", w: 3840, h: 2160 },
                { label: "1080p 竖屏", w: 1080, h: 1920 },
                { label: "4K 竖屏", w: 2160, h: 3840 },
              ].map((preset) => {
                const active =
                  project.meta.width === preset.w && project.meta.height === preset.h;
                return (
                  <button
                    key={preset.label}
                    onClick={() => updateMeta({ width: preset.w, height: preset.h })}
                    className={`py-1.5 rounded-md border font-mono text-[11px] cursor-pointer transition ${
                      active
                        ? "border-indigo-500 bg-indigo-500/20 text-indigo-300"
                        : "opacity-70 hover:opacity-100"
                    }`}
                    style={{ borderColor: active ? undefined : "var(--studio-border)" }}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <label className="space-y-1">
              <span className="opacity-65">总时长（秒）</span>
              <input
                type="number"
                min={2}
                max={600}
                value={Math.round(project.meta.durationInFrames / fps)}
                onChange={(e) =>
                  updateMeta({ durationInFrames: Math.max(30, Number(e.target.value) * fps) })
                }
                className="w-full rounded-md px-2.5 py-1.5 border font-mono"
                style={{
                  backgroundColor: "var(--studio-bg)",
                  borderColor: "var(--studio-border)",
                }}
              />
            </label>
            <label className="space-y-1">
              <span className="opacity-65">帧率（FPS）</span>
              <select
                value={project.meta.fps}
                onChange={(e) => updateMeta({ fps: Number(e.target.value) })}
                className="w-full rounded-md px-2 py-1.5 border font-mono"
                style={{
                  backgroundColor: "var(--studio-bg)",
                  borderColor: "var(--studio-border)",
                }}
              >
                <option value={24}>24 fps</option>
                <option value={30}>30 fps</option>
                <option value={60}>60 fps</option>
              </select>
            </label>
          </div>

          <div className="pt-2 border-t space-y-3" style={{ borderColor: "var(--studio-border)" }}>
            <div className="text-[11px] font-semibold tracking-wider opacity-65">
              全局视觉主题配色
            </div>
            {(
              [
                ["bgColor", "画布底色"],
                ["accentColor", "主强调色"],
                ["secondaryAccent", "辅助高亮色"],
                ["textColor", "主文字颜色"],
              ] as const
            ).map(([key, label]) => (
              <div key={key} className="flex items-center justify-between">
                <span className="opacity-75">{label}</span>
                <div className="flex items-center gap-2">
                  <span className="font-mono text-[10px] opacity-55">{theme[key]}</span>
                  <input
                    type="color"
                    value={theme[key]}
                    onChange={(e) => updateMeta({ theme: { [key]: e.target.value } })}
                    className="w-7 h-6 rounded border-0 bg-transparent cursor-pointer"
                  />
                </div>
              </div>
            ))}
          </div>

          <div className="pt-3 border-t space-y-2" style={{ borderColor: "var(--studio-border)" }}>
            <div className="text-[11px] font-semibold tracking-wider opacity-65">工程管理与备份</div>
            <input
              ref={importRef}
              type="file"
              accept="application/json,.json"
              className="hidden"
              onChange={async (e) => {
                const f = e.target.files?.[0];
                if (!f) return;
                try {
                  const parsed = JSON.parse(await f.text());
                  onImportJson(parsed);
                } catch {
                  // handled upstream
                }
                e.target.value = "";
              }}
            />
            <div className="grid grid-cols-2 gap-1.5">
              <button
                onClick={onCloneProject}
                className="inline-flex items-center justify-center gap-1 py-1.5 px-2 rounded-md border hover:bg-white/8 text-[11px] cursor-pointer"
                style={{ borderColor: "var(--studio-border)" }}
              >
                <Copy className="w-3 h-3" /> 克隆工程
              </button>
              <button
                onClick={onExportJson}
                className="inline-flex items-center justify-center gap-1 py-1.5 px-2 rounded-md border hover:bg-white/8 text-[11px] cursor-pointer"
                style={{ borderColor: "var(--studio-border)" }}
              >
                <Download className="w-3 h-3" /> 导出 JSON
              </button>
              <button
                onClick={() => importRef.current?.click()}
                className="inline-flex items-center justify-center gap-1 py-1.5 px-2 rounded-md border hover:bg-white/8 text-[11px] cursor-pointer"
                style={{ borderColor: "var(--studio-border)" }}
              >
                <Upload className="w-3 h-3" /> 导入 JSON
              </button>
              <button
                onClick={onDeleteProject}
                className="inline-flex items-center justify-center gap-1 py-1.5 px-2 rounded-md border border-rose-500/35 text-rose-300 hover:bg-rose-500/15 text-[11px] cursor-pointer"
              >
                <Trash2 className="w-3 h-3" /> 删除工程
              </button>
            </div>
          </div>

          <div
            className="p-3 rounded-lg border text-[11px] opacity-70 leading-relaxed"
            style={{
              backgroundColor: "var(--studio-panel-2)",
              borderColor: "var(--studio-border)",
            }}
          >
            点击下方时间轴上的任意片段，即可在此修改动效卡文案、配色、时序、转场，或开启人工防覆盖锁。
          </div>
        </div>
      </aside>
    );
  }

  const cardDef = selectedClip.cardId ? CARD_MAP[selectedClip.cardId] : undefined;
  const assets = Object.values(project.assets);

  const patchClip = (patch: Partial<Omit<Clip, "id">>, toolName = "inspector_clip") => {
    onApplyOp(
      {
        type: "clip.update",
        clipId: selectedClip.id,
        patch,
      },
      toolName,
    );
  };

  const patchProp = (key: string, value: unknown) => {
    patchClip({ props: { ...selectedClip.props, [key]: value } }, "inspector_prop");
  };

  const renderField = (field: CardFieldSpec) => {
    const val = selectedClip.props[field.key];
    return (
      <div key={field.key} className="space-y-1">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-medium opacity-80">{field.label}</span>
          {field.type === "color" && (
            <span className="font-mono text-[10px] opacity-50">{String(val ?? "")}</span>
          )}
        </div>

        {field.type === "text" && (
          <input
            type="text"
            value={String(val ?? "")}
            onChange={(e) => patchProp(field.key, e.target.value)}
            className="w-full rounded-md px-2.5 py-1.5 border text-xs"
            style={{
              backgroundColor: "var(--studio-bg)",
              borderColor: "var(--studio-border)",
            }}
          />
        )}

        {field.type === "textarea" && (
          <textarea
            rows={3}
            value={String(val ?? "")}
            onChange={(e) => patchProp(field.key, e.target.value)}
            className="w-full rounded-md px-2.5 py-1.5 border text-xs"
            style={{
              backgroundColor: "var(--studio-bg)",
              borderColor: "var(--studio-border)",
            }}
          />
        )}

        {field.type === "number" && (
          <input
            type="number"
            min={field.min}
            max={field.max}
            step={field.step ?? 1}
            value={typeof val === "number" ? val : 0}
            onChange={(e) => patchProp(field.key, Number(e.target.value))}
            className="w-full rounded-md px-2.5 py-1.5 border text-xs font-mono"
            style={{
              backgroundColor: "var(--studio-bg)",
              borderColor: "var(--studio-border)",
            }}
          />
        )}

        {field.type === "color" && (
          <div className="flex items-center gap-2">
            <input
              type="color"
              value={typeof val === "string" && val.startsWith("#") ? val : "#6366f1"}
              onChange={(e) => patchProp(field.key, e.target.value)}
              className="w-9 h-7 rounded cursor-pointer bg-transparent"
            />
            <input
              type="text"
              value={String(val ?? "")}
              onChange={(e) => patchProp(field.key, e.target.value)}
              className="flex-1 rounded-md px-2 py-1 border text-xs font-mono"
              style={{
                backgroundColor: "var(--studio-bg)",
                borderColor: "var(--studio-border)",
              }}
            />
          </div>
        )}

        {field.type === "boolean" && (
          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={Boolean(val)}
              onChange={(e) => patchProp(field.key, e.target.checked)}
              className="accent-indigo-500"
            />
            <span className="text-[11px] opacity-65">{field.description}</span>
          </label>
        )}

        {field.type === "select" && (
          <select
            value={String(val ?? "")}
            onChange={(e) => patchProp(field.key, e.target.value)}
            className="w-full rounded-md px-2 py-1.5 border text-xs"
            style={{
              backgroundColor: "var(--studio-bg)",
              borderColor: "var(--studio-border)",
            }}
          >
            {field.options?.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        )}

        {field.type === "asset" && (
          <select
            value={String(val ?? "")}
            onChange={(e) => patchProp(field.key, e.target.value)}
            className="w-full rounded-md px-2 py-1.5 border text-xs"
            style={{
              backgroundColor: "var(--studio-bg)",
              borderColor: "var(--studio-border)",
            }}
          >
            <option value="">（使用内置预览 / 无素材）</option>
            {assets.map((a) => (
              <option key={a.id} value={a.id}>
                [{a.kind === "video" ? "视频" : a.kind === "audio" ? "音频" : "图片"}] {a.name}
              </option>
            ))}
          </select>
        )}

        {field.type === "json" && (
          <JsonFieldEditor value={val} onCommit={(next) => patchProp(field.key, next)} />
        )}
      </div>
    );
  };

  return (
    <aside
      className="w-80 shrink-0 border-l flex flex-col overflow-hidden"
      style={{
        backgroundColor: "var(--studio-panel)",
        borderColor: "var(--studio-border)",
      }}
    >
      <div
        className="px-4 py-2.5 border-b flex items-center justify-between"
        style={{ borderColor: "var(--studio-border)" }}
      >
        <div className="flex items-center gap-2 text-xs font-semibold tracking-wider opacity-85">
          <Sliders className="w-3.5 h-3.5 text-cyan-400" />
          片段属性面板
        </div>
        <div className="flex items-center gap-1">
          <button
            onClick={() => patchClip({ locked: !selectedClip.locked }, "clip_toggle_lock")}
            title={
              selectedClip.locked
                ? "已锁定，防止 Agent 修改（点击解锁）"
                : "锁定此片段，防止 Agent 误覆盖"
            }
            className={`inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium cursor-pointer transition ${
              selectedClip.locked
                ? "bg-amber-500/20 text-amber-300 border border-amber-500/40"
                : "opacity-65 hover:opacity-100 border border-white/10"
            }`}
          >
            {selectedClip.locked ? <Lock className="w-3 h-3" /> : <Unlock className="w-3 h-3" />}
            {selectedClip.locked ? "已锁定" : "锁定"}
          </button>
          <button
            onClick={() => {
              onApplyOp({ type: "clip.delete", clipId: selectedClip.id }, "clip_delete");
              onClearSelection();
            }}
            title="删除片段"
            className="p-1.5 rounded text-rose-400/80 hover:text-rose-300 hover:bg-rose-500/15 cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-4 text-xs">
        {selectedClip.locked && (
          <div className="px-3 py-2 rounded-lg bg-amber-500/12 border border-amber-500/30 text-amber-200 text-[11px]">
            已开启人工锁定保护 — 外部 Agent 尝试修改此片段时会被拦截并返回 <code className="font-mono">CLIP_LOCKED</code>。
          </div>
        )}

        <label className="block space-y-1">
          <span className="opacity-65">片段名称</span>
          <input
            type="text"
            value={selectedClip.name}
            onChange={(e) => patchClip({ name: e.target.value })}
            className="w-full rounded-md px-2.5 py-1.5 border text-xs"
            style={{
              backgroundColor: "var(--studio-bg)",
              borderColor: "var(--studio-border)",
            }}
          />
        </label>

        <div className="grid grid-cols-2 gap-2.5">
          <label className="space-y-1">
            <span className="opacity-65">起始帧（{(selectedClip.fromFrame / fps).toFixed(2)}秒）</span>
            <input
              type="number"
              min={0}
              value={selectedClip.fromFrame}
              onChange={(e) => patchClip({ fromFrame: Math.max(0, Number(e.target.value)) })}
              className="w-full rounded-md px-2.5 py-1.5 border font-mono"
              style={{
                backgroundColor: "var(--studio-bg)",
                borderColor: "var(--studio-border)",
              }}
            />
          </label>
          <label className="space-y-1">
            <span className="opacity-65">
              持续帧（{(selectedClip.durationInFrames / fps).toFixed(2)}秒）
            </span>
            <input
              type="number"
              min={1}
              value={selectedClip.durationInFrames}
              onChange={(e) =>
                patchClip({ durationInFrames: Math.max(1, Number(e.target.value)) })
              }
              className="w-full rounded-md px-2.5 py-1.5 border font-mono"
              style={{
                backgroundColor: "var(--studio-bg)",
                borderColor: "var(--studio-border)",
              }}
            />
          </label>
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <label className="space-y-1">
            <span className="opacity-65">入场转场</span>
            <select
              value={selectedClip.transitionIn?.type ?? "none"}
              onChange={(e) =>
                patchClip({
                  transitionIn: {
                    type: e.target.value as TransitionSpec["type"],
                    durationInFrames: selectedClip.transitionIn?.durationInFrames ?? 12,
                  },
                })
              }
              className="w-full rounded-md px-2 py-1.5 border text-xs"
              style={{
                backgroundColor: "var(--studio-bg)",
                borderColor: "var(--studio-border)",
              }}
            >
              {TRANSITION_TYPES.map((t) => (
                <option key={t.value} value={t.value}>
                  {t.label}
                </option>
              ))}
            </select>
          </label>
          <label className="space-y-1">
            <span className="opacity-65">出场转场</span>
            <select
              value={selectedClip.transitionOut?.type ?? "none"}
              onChange={(e) =>
                patchClip({
                  transitionOut: {
                    type: e.target.value as TransitionSpec["type"],
                    durationInFrames: selectedClip.transitionOut?.durationInFrames ?? 10,
                  },
                })
              }
              className="w-full rounded-md px-2 py-1.5 border text-xs"
              style={{
                backgroundColor: "var(--studio-bg)",
                borderColor: "var(--studio-border)",
              }}
            >
              {TRANSITION_TYPES.map((t) => (
                <option key={t.value} value={t.value}>
                  {t.label}
                </option>
              ))}
            </select>
          </label>
        </div>

        {(selectedClip.kind === "audio" || selectedClip.kind === "video") && (
          <div className="pt-3 border-t space-y-2.5" style={{ borderColor: "var(--studio-border)" }}>
            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-emerald-400">
              <Volume2 className="w-3.5 h-3.5" /> 音频音量与淡入淡出
            </div>
            <label className="block space-y-1">
              <div className="flex justify-between text-[11px] opacity-75">
                <span>音量倍率</span>
                <span className="font-mono">{Math.round((selectedClip.volume ?? 1) * 100)}%</span>
              </div>
              <input
                type="range"
                min={0}
                max={2}
                step={0.05}
                value={selectedClip.volume ?? 1}
                onChange={(e) => patchClip({ volume: Number(e.target.value) })}
                className="w-full accent-emerald-500 cursor-pointer"
              />
            </label>
            <div className="grid grid-cols-2 gap-2.5">
              <label className="space-y-1">
                <span className="opacity-65">淡入（帧）</span>
                <input
                  type="number"
                  min={0}
                  max={180}
                  value={selectedClip.fadeInFrames ?? 0}
                  onChange={(e) => patchClip({ fadeInFrames: Math.max(0, Number(e.target.value)) })}
                  className="w-full rounded-md px-2 py-1 border font-mono"
                  style={{
                    backgroundColor: "var(--studio-bg)",
                    borderColor: "var(--studio-border)",
                  }}
                />
              </label>
              <label className="space-y-1">
                <span className="opacity-65">淡出（帧）</span>
                <input
                  type="number"
                  min={0}
                  max={180}
                  value={selectedClip.fadeOutFrames ?? 0}
                  onChange={(e) =>
                    patchClip({ fadeOutFrames: Math.max(0, Number(e.target.value)) })
                  }
                  className="w-full rounded-md px-2 py-1 border font-mono"
                  style={{
                    backgroundColor: "var(--studio-bg)",
                    borderColor: "var(--studio-border)",
                  }}
                />
              </label>
            </div>
          </div>
        )}

        {cardDef && (
          <div className="pt-3 border-t space-y-3" style={{ borderColor: "var(--studio-border)" }}>
            <div>
              <div className="text-[11px] font-semibold uppercase tracking-wider text-indigo-400">
                {cardDef.name}
              </div>
              <div className="text-[11px] opacity-60 mt-0.5">{cardDef.description}</div>
            </div>

            {selectedClip.cardId === "spotlight-focus-callout" && (
              <button
                onClick={onTogglePickCoords}
                className={`w-full py-2 px-3 rounded-lg border text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer transition ${
                  pickingCoords
                    ? "border-cyan-400 bg-cyan-500/25 text-cyan-200"
                    : "border-cyan-500/40 bg-cyan-500/10 text-cyan-300 hover:bg-cyan-500/20"
                }`}
              >
                <Crosshair className="w-3.5 h-3.5" />
                {pickingCoords ? "正在拾取…请点击左侧画布位置" : "在画布上点选聚光目标坐标"}
              </button>
            )}

            {cardDef.fields.map(renderField)}
          </div>
        )}
      </div>
    </aside>
  );
};
