import React, { useRef, useState } from "react";
import {
  Bot,
  Film,
  History,
  Image as ImageIcon,
  Layers,
  Link2,
  Music,
  Plus,
  Search,
  Upload,
  User,
} from "lucide-react";
import {
  CARD_CATALOG,
  type CardCategory,
  type HistoryEntry,
  type MediaAsset,
  type MotionCardDefinition,
  type TimelineOperation,
  type TimelineProject,
} from "@studio/schema";
import { studioApi } from "../api";

interface LeftLibraryPanelProps {
  project: TimelineProject;
  history: HistoryEntry[];
  currentFrame: number;
  onApplyOp: (op: TimelineOperation, toolName?: string) => void;
  onAssetUploaded: (project: TimelineProject) => void;
}

const CATEGORIES: Array<{ id: "all" | CardCategory; label: string }> = [
  { id: "all", label: "All" },
  { id: "general", label: "General" },
  { id: "talking-head", label: "Talking" },
  { id: "product", label: "Product" },
  { id: "data", label: "Data" },
];

export const LeftLibraryPanel: React.FC<LeftLibraryPanelProps> = ({
  project,
  history,
  currentFrame,
  onApplyOp,
  onAssetUploaded,
}) => {
  const [tab, setTab] = useState<"cards" | "assets" | "log">("cards");
  const [cat, setCat] = useState<"all" | CardCategory>("all");
  const [query, setQuery] = useState("");
  const [uploadPct, setUploadPct] = useState<number | null>(null);
  const [importUrl, setImportUrl] = useState("");
  const [assetErr, setAssetErr] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const filteredCards = CARD_CATALOG.filter((c) => {
    if (cat !== "all" && c.category !== cat) return false;
    if (!query.trim()) return true;
    const q = query.toLowerCase();
    return (
      c.name.toLowerCase().includes(q) ||
      c.id.toLowerCase().includes(q) ||
      c.tags.some((t) => t.toLowerCase().includes(q))
    );
  });

  const addCardToTimeline = (card: MotionCardDefinition) => {
    const preferredType =
      card.id === "ambient-backdrop"
        ? "backdrop"
        : card.id === "word-sync-subtitles"
          ? "subtitle"
          : "motion";
    const targetTrack =
      project.tracks.find((t) => t.type === preferredType && !t.locked) ??
      project.tracks.find((t) => !t.locked);
    if (!targetTrack) return;

    onApplyOp(
      {
        type: "clip.add",
        trackId: targetTrack.id,
        clip: {
          name: card.name,
          kind: "motion-card",
          cardId: card.id,
          fromFrame: card.id === "ambient-backdrop" ? 0 : currentFrame,
          durationInFrames: Math.round(card.recommendedDurationSec * project.meta.fps),
          props: { ...card.defaultProps },
          transitionIn: { type: "fade", durationInFrames: 10 },
          transitionOut: { type: "fade", durationInFrames: 10 },
        },
      },
      "library_add_card",
    );
  };

  const addAssetToTimeline = (asset: MediaAsset) => {
    const preferredType = asset.kind === "audio" ? "audio" : "video";
    const targetTrack =
      project.tracks.find((t) => t.type === preferredType && !t.locked) ??
      project.tracks.find((t) => !t.locked);
    if (!targetTrack) return;

    onApplyOp(
      {
        type: "clip.add",
        trackId: targetTrack.id,
        clip: {
          name: asset.name,
          kind: asset.kind,
          assetId: asset.id,
          fromFrame: currentFrame,
          durationInFrames: Math.round((asset.durationSec ?? 5) * project.meta.fps),
          props: {},
        },
      },
      "library_add_asset",
    );
  };

  const handleFileUpload = async (file: File) => {
    setAssetErr(null);
    setUploadPct(5);
    try {
      const res = await studioApi.uploadAsset(project.id, file, setUploadPct);
      onAssetUploaded(res.project);
    } catch (err) {
      setAssetErr(err instanceof Error ? err.message : String(err));
    } finally {
      setTimeout(() => setUploadPct(null), 500);
    }
  };

  const handleImportUrl = async () => {
    if (!importUrl.trim()) return;
    setAssetErr(null);
    try {
      await studioApi.importUrlAsset(project.id, importUrl.trim());
      setImportUrl("");
    } catch (err) {
      setAssetErr(err instanceof Error ? err.message : String(err));
    }
  };

  const assets = Object.values(project.assets);

  return (
    <aside
      className="w-72 shrink-0 border-r flex flex-col overflow-hidden"
      style={{
        backgroundColor: "var(--studio-panel)",
        borderColor: "var(--studio-border)",
      }}
    >
      {/* Tabs */}
      <div
        className="grid grid-cols-3 border-b text-[11px] font-medium"
        style={{ borderColor: "var(--studio-border)" }}
      >
        {(
          [
            ["cards", "Cards", Layers],
            ["assets", `Assets (${assets.length})`, Film],
            ["log", "Activity", History],
          ] as const
        ).map(([id, label, Icon]) => {
          const active = tab === id;
          return (
            <button
              key={id}
              onClick={() => setTab(id)}
              className={`py-2.5 flex items-center justify-center gap-1.5 border-b-2 transition cursor-pointer ${
                active
                  ? "border-indigo-500 text-indigo-400"
                  : "border-transparent opacity-60 hover:opacity-100"
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {label}
            </button>
          );
        })}
      </div>

      {/* Motion Cards tab */}
      {tab === "cards" && (
        <div className="flex-1 flex flex-col overflow-hidden">
          <div className="p-3 space-y-2 border-b" style={{ borderColor: "var(--studio-border)" }}>
            <div className="relative">
              <Search className="w-3.5 h-3.5 opacity-45 absolute left-2.5 top-2" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search 14 motion cards..."
                className="w-full pl-8 pr-2.5 py-1.5 rounded-md border text-xs"
                style={{
                  backgroundColor: "var(--studio-bg)",
                  borderColor: "var(--studio-border)",
                }}
              />
            </div>
            <div className="flex flex-wrap gap-1">
              {CATEGORIES.map((c) => (
                <button
                  key={c.id}
                  onClick={() => setCat(c.id)}
                  className={`px-2 py-0.5 rounded text-[10px] font-medium cursor-pointer transition ${
                    cat === c.id
                      ? "bg-indigo-500 text-white"
                      : "bg-white/5 opacity-65 hover:opacity-100"
                  }`}
                >
                  {c.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-2.5 space-y-2">
            {filteredCards.map((card) => (
              <div
                key={card.id}
                className="p-2.5 rounded-lg border hover:border-indigo-500/50 transition group"
                style={{
                  backgroundColor: "var(--studio-panel-2)",
                  borderColor: "var(--studio-border)",
                }}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-xs font-semibold truncate">{card.name}</div>
                    <div className="font-mono text-[10px] opacity-45 truncate">{card.id}</div>
                  </div>
                  <button
                    onClick={() => addCardToTimeline(card)}
                    className="shrink-0 inline-flex items-center gap-0.5 px-2 py-1 rounded bg-indigo-500/18 text-indigo-300 hover:bg-indigo-500 hover:text-white text-[10px] font-semibold transition cursor-pointer"
                  >
                    <Plus className="w-3 h-3" /> Add
                  </button>
                </div>
                <p className="mt-1.5 text-[11px] opacity-65 line-clamp-2 leading-snug">
                  {card.description}
                </p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Assets tab */}
      {tab === "assets" && (
        <div className="flex-1 flex flex-col overflow-hidden p-3 space-y-3">
          <input
            ref={fileRef}
            type="file"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void handleFileUpload(f);
              e.target.value = "";
            }}
          />
          <button
            onClick={() => fileRef.current?.click()}
            className="w-full py-3 px-3 rounded-lg border border-dashed border-indigo-500/45 bg-indigo-500/8 hover:bg-indigo-500/14 text-xs font-medium flex flex-col items-center gap-1 cursor-pointer transition"
          >
            <Upload className="w-4 h-4 text-indigo-400" />
            <span>Upload Video / Image / Audio</span>
            <span className="text-[10px] opacity-55">Auto-chunked for files &gt;20MB (CF safe)</span>
          </button>

          {uploadPct !== null && (
            <div className="space-y-1">
              <div className="text-[10px] font-mono opacity-70">Uploading... {uploadPct}%</div>
              <div className="h-1.5 rounded-full bg-white/10 overflow-hidden">
                <div
                  className="h-full bg-cyan-400 transition-all"
                  style={{ width: `${uploadPct}%` }}
                />
              </div>
            </div>
          )}

          <div className="flex gap-1.5">
            <input
              type="url"
              value={importUrl}
              onChange={(e) => setImportUrl(e.target.value)}
              placeholder="Import media URL..."
              className="flex-1 min-w-0 rounded-md px-2 py-1.5 border text-xs"
              style={{
                backgroundColor: "var(--studio-bg)",
                borderColor: "var(--studio-border)",
              }}
            />
            <button
              onClick={handleImportUrl}
              title="Server downloads URL directly"
              className="px-2.5 rounded-md bg-white/10 hover:bg-white/15 cursor-pointer"
            >
              <Link2 className="w-3.5 h-3.5" />
            </button>
          </div>

          {assetErr && <div className="text-[11px] text-rose-400">{assetErr}</div>}

          <div className="flex-1 overflow-y-auto space-y-2">
            {assets.length === 0 ? (
              <div className="text-center text-xs opacity-50 py-8">No uploaded assets yet.</div>
            ) : (
              assets.map((asset) => (
                <div
                  key={asset.id}
                  className="p-2.5 rounded-lg border flex items-center justify-between gap-2"
                  style={{
                    backgroundColor: "var(--studio-panel-2)",
                    borderColor: "var(--studio-border)",
                  }}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    {asset.kind === "video" ? (
                      <Film className="w-4 h-4 text-sky-400 shrink-0" />
                    ) : asset.kind === "audio" ? (
                      <Music className="w-4 h-4 text-emerald-400 shrink-0" />
                    ) : (
                      <ImageIcon className="w-4 h-4 text-purple-400 shrink-0" />
                    )}
                    <div className="min-w-0">
                      <div className="text-xs font-medium truncate">{asset.name}</div>
                      <div className="text-[10px] font-mono opacity-50">
                        {(asset.sizeBytes / (1024 * 1024)).toFixed(2)} MB
                      </div>
                    </div>
                  </div>
                  <button
                    onClick={() => addAssetToTimeline(asset)}
                    className="px-2 py-1 rounded bg-indigo-500/20 text-indigo-300 hover:bg-indigo-500 hover:text-white text-[10px] font-semibold cursor-pointer"
                  >
                    + Track
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* Activity / History log tab */}
      {tab === "log" && (
        <div className="flex-1 overflow-y-auto p-3 space-y-2">
          {history.map((item) => {
            const isAgent = item.actor === "agent";
            return (
              <div
                key={item.id}
                className="p-2.5 rounded-lg border text-xs space-y-1"
                style={{
                  backgroundColor: "var(--studio-panel-2)",
                  borderColor:
                    item.version === project.version
                      ? "rgba(34,211,238,0.5)"
                      : "var(--studio-border)",
                }}
              >
                <div className="flex items-center justify-between">
                  <span
                    className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-mono font-semibold ${
                      isAgent
                        ? "bg-cyan-500/20 text-cyan-300"
                        : "bg-indigo-500/20 text-indigo-300"
                    }`}
                  >
                    {isAgent ? <Bot className="w-2.5 h-2.5" /> : <User className="w-2.5 h-2.5" />}
                    {item.actor.toUpperCase()}
                  </span>
                  <span className="font-mono text-[10px] opacity-55">v{item.version}</span>
                </div>
                <div className="text-[11px] leading-snug opacity-90">{item.summary}</div>
                <div className="text-[10px] font-mono opacity-45">{item.toolName}</div>
              </div>
            );
          })}
        </div>
      )}
    </aside>
  );
};
