import React, { useState } from "react";
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  Film,
  Grid2x2,
  Image as ImageIcon,
  KeyRound,
  Loader2,
  Terminal,
  X,
} from "lucide-react";
import type { RenderJob } from "@studio/schema";
import { getSavedToken, setSavedToken, type ServerInfo } from "../api";

export const ConnectAgentModal: React.FC<{
  info: ServerInfo | null;
  onClose: () => void;
  onTokenSaved: () => void;
}> = ({ info, onClose, onTokenSaved }) => {
  const [copied, setCopied] = useState<string | null>(null);
  const [token, setToken] = useState(getSavedToken());

  const mcpUrl = info?.mcpUrl || `${window.location.origin}/mcp`;
  const skillUrl = info?.skillUrl || `${window.location.origin}/skill.md`;

  const mcpConfigJson = JSON.stringify(
    {
      mcpServers: {
        "agent-video-studio": {
          type: "http",
          url: mcpUrl,
          ...(info?.authEnabled
            ? { headers: { Authorization: "Bearer <YOUR_API_TOKEN>" } }
            : {}),
        },
      },
    },
    null,
    2,
  );

  const copyText = (key: string, text: string) => {
    void navigator.clipboard.writeText(text);
    setCopied(key);
    setTimeout(() => setCopied(null), 1500);
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
      <div
        className="w-full max-w-2xl rounded-2xl border shadow-2xl overflow-hidden"
        style={{
          backgroundColor: "var(--studio-panel)",
          borderColor: "var(--studio-border)",
        }}
      >
        <div
          className="px-5 py-3.5 border-b flex items-center justify-between"
          style={{ borderColor: "var(--studio-border)" }}
        >
          <div className="flex items-center gap-2 font-semibold text-sm">
            <Terminal className="w-4 h-4 text-cyan-400" />
            Connect External AI Agents (MCP + SKILL.md)
          </div>
          <button onClick={onClose} className="p-1 opacity-60 hover:opacity-100 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-5 text-xs">
          {/* MCP JSON */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-slate-200">
                1. Streamable HTTP MCP Config (Claude Code / Cursor / Antigravity)
              </span>
              <button
                onClick={() => copyText("mcp", mcpConfigJson)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-indigo-500/20 text-indigo-300 hover:bg-indigo-500/30 cursor-pointer"
              >
                {copied === "mcp" ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                {copied === "mcp" ? "Copied" : "Copy JSON"}
              </button>
            </div>
            <pre
              className="p-3.5 rounded-xl border font-mono text-[11px] overflow-x-auto leading-relaxed"
              style={{
                backgroundColor: "var(--studio-bg)",
                borderColor: "var(--studio-border)",
              }}
            >
              {mcpConfigJson}
            </pre>
          </div>

          {/* Skill URL */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-slate-200">
                2. Dynamic Agent Skill File (Always synced with server URL & card catalog)
              </span>
              <div className="flex items-center gap-2">
                <a
                  href={skillUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 px-2 py-1 rounded bg-white/8 hover:bg-white/15"
                >
                  Open <ExternalLink className="w-3 h-3" />
                </a>
                <button
                  onClick={() => copyText("skill", skillUrl)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-cyan-500/20 text-cyan-300 hover:bg-cyan-500/30 cursor-pointer"
                >
                  {copied === "skill" ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                  Copy URL
                </button>
              </div>
            </div>
            <div
              className="px-3 py-2 rounded-lg border font-mono text-[11px] truncate"
              style={{
                backgroundColor: "var(--studio-bg)",
                borderColor: "var(--studio-border)",
              }}
            >
              {skillUrl}
            </div>
          </div>

          {/* Browser API Token */}
          <div
            className="pt-4 border-t space-y-2"
            style={{ borderColor: "var(--studio-border)" }}
          >
            <div className="flex items-center gap-1.5 font-semibold">
              <KeyRound className="w-3.5 h-3.5 text-amber-400" />
              Browser API Token {info?.authEnabled ? "(Required on this server)" : "(Optional)"}
            </div>
            <div className="flex gap-2">
              <input
                type="password"
                value={token}
                onChange={(e) => setToken(e.target.value)}
                placeholder="Paste server API_TOKEN for public Cloudflare Tunnel deployments"
                className="flex-1 rounded-lg px-3 py-2 border text-xs font-mono"
                style={{
                  backgroundColor: "var(--studio-bg)",
                  borderColor: "var(--studio-border)",
                }}
              />
              <button
                onClick={() => {
                  setSavedToken(token);
                  onTokenSaved();
                  onClose();
                }}
                className="px-4 py-2 rounded-lg bg-indigo-500 hover:bg-indigo-400 text-white font-semibold cursor-pointer"
              >
                Save Token
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export const ExportAndQaModal: React.FC<{
  jobs: RenderJob[];
  currentFrame: number;
  serverInfo: ServerInfo | null;
  resolutionLabel: string;
  onStartRender: (kind: "mp4" | "still" | "contact-sheet") => void;
  onClose: () => void;
}> = ({ jobs, currentFrame, serverInfo, resolutionLabel, onStartRender, onClose }) => {
  const isRemoteOnly = serverInfo?.renderMode === "remote-only";
  const workerOnline = Boolean(serverInfo?.worker?.online);

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
      <div
        className="w-full max-w-2xl rounded-2xl border shadow-2xl overflow-hidden flex flex-col max-h-[85vh]"
        style={{
          backgroundColor: "var(--studio-panel)",
          borderColor: "var(--studio-border)",
        }}
      >
        <div
          className="px-5 py-3.5 border-b flex items-center justify-between"
          style={{ borderColor: "var(--studio-border)" }}
        >
          <div className="flex items-center gap-2 font-semibold text-sm">
            <Film className="w-4 h-4 text-indigo-400" />
            Render Queue & Visual QA ({resolutionLabel})
          </div>
          <button onClick={onClose} className="p-1 opacity-60 hover:opacity-100 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-5 overflow-y-auto text-xs">
          {isRemoteOnly && (
            <div
              className={`px-3.5 py-2.5 rounded-xl border flex items-center justify-between gap-3 ${
                workerOnline
                  ? "bg-emerald-500/12 border-emerald-500/35 text-emerald-200"
                  : "bg-amber-500/12 border-amber-500/35 text-amber-200"
              }`}
            >
              <div>
                <div className="font-semibold">
                  {workerOnline
                    ? `Local PC Render Worker Online (${serverInfo?.worker?.workerName})`
                    : "Waiting for Local PC Render Worker (RENDER_MODE=remote-only)"}
                </div>
                <div className="text-[11px] opacity-80 mt-0.5">
                  {workerOnline
                    ? "4K / 1080p renders execute at full speed on your local PC and save directly to ./local-renders/."
                    : "Run `npm run worker` on your local PC to claim & render queued 4K jobs."}
                </div>
              </div>
            </div>
          )}

          <div className="grid grid-cols-3 gap-3">
            <button
              onClick={() => onStartRender("mp4")}
              className="p-3.5 rounded-xl border border-indigo-500/45 bg-indigo-500/15 hover:bg-indigo-500/25 text-left space-y-1.5 transition cursor-pointer"
            >
              <Film className="w-5 h-5 text-indigo-400" />
              <div className="font-semibold text-slate-100">Export MP4 ({resolutionLabel})</div>
              <div className="text-[11px] opacity-65">H.264 CRF 18 high-bitrate render</div>
            </button>

            <button
              onClick={() => onStartRender("contact-sheet")}
              className="p-3.5 rounded-xl border border-cyan-500/35 bg-cyan-500/10 hover:bg-cyan-500/20 text-left space-y-1.5 transition cursor-pointer"
            >
              <Grid2x2 className="w-5 h-5 text-cyan-400" />
              <div className="font-semibold text-slate-100">4×2 Contact Sheet</div>
              <div className="text-[11px] opacity-65">Sample 8 frames for fast visual QA</div>
            </button>

            <button
              onClick={() => onStartRender("still")}
              className="p-3.5 rounded-xl border border-white/12 bg-white/5 hover:bg-white/10 text-left space-y-1.5 transition cursor-pointer"
            >
              <ImageIcon className="w-5 h-5 text-purple-400" />
              <div className="font-semibold text-slate-100">Current Frame PNG</div>
              <div className="text-[11px] opacity-65">Snapshot frame #{currentFrame}</div>
            </button>
          </div>

          <div className="space-y-2.5">
            <div className="text-[11px] font-semibold uppercase tracking-wider opacity-65">
              Recent Render Jobs ({jobs.length})
            </div>

            {jobs.length === 0 ? (
              <div className="py-8 text-center opacity-50">
                No render jobs yet. Start an MP4 export or QA contact sheet above.
              </div>
            ) : (
              jobs.map((job) => (
                <div
                  key={job.id}
                  className="p-3.5 rounded-xl border space-y-2"
                  style={{
                    backgroundColor: "var(--studio-panel-2)",
                    borderColor: "var(--studio-border)",
                  }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="font-mono uppercase px-1.5 py-0.5 rounded bg-white/10 text-[10px]">
                        {job.kind}
                      </span>
                      <span className="font-mono text-[11px] opacity-70">{job.id}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      {job.status === "running" && (
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-cyan-400" />
                      )}
                      <span
                        className={`text-[11px] font-semibold uppercase ${
                          job.status === "completed"
                            ? "text-emerald-400"
                            : job.status === "failed"
                              ? "text-rose-400"
                              : "text-cyan-300"
                        }`}
                      >
                        {job.status} {job.status === "running" ? `${job.progress}%` : ""}
                      </span>
                      {job.status === "completed" && job.outputUrl && (
                        <a
                          href={job.outputUrl}
                          target="_blank"
                          rel="noreferrer"
                          download
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-emerald-500/20 text-emerald-300 hover:bg-emerald-500/30 font-semibold"
                        >
                          <Download className="w-3 h-3" /> Open / Save
                        </a>
                      )}
                    </div>
                  </div>

                  {(job.status === "running" || job.status === "queued") && (
                    <div className="h-1.5 rounded-full bg-white/10 overflow-hidden">
                      <div
                        className="h-full bg-gradient-to-r from-indigo-500 to-cyan-400 transition-all"
                        style={{ width: `${Math.max(4, job.progress)}%` }}
                      />
                    </div>
                  )}

                  {job.error && <div className="text-rose-400 font-mono text-[11px]">{job.error}</div>}

                  {job.status === "completed" &&
                    job.outputUrl &&
                    job.outputUrl.endsWith(".png") && (
                      <img
                        src={job.outputUrl}
                        alt={job.id}
                        className="w-full rounded-lg border border-white/10 mt-1"
                      />
                    )}
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export const NewProjectModal: React.FC<{
  onCreate: (opts: {
    name: string;
    template: "blank" | "demo";
    width: number;
    height: number;
  }) => void;
  onClose: () => void;
}> = ({ onCreate, onClose }) => {
  const [name, setName] = useState("New Agent Video");
  const [template, setTemplate] = useState<"blank" | "demo">("demo");
  const [aspect, setAspect] = useState<"1080p-16:9" | "4k-16:9" | "1080p-9:16" | "4k-9:16">(
    "1080p-16:9",
  );

  const dims =
    aspect === "4k-16:9"
      ? { width: 3840, height: 2160 }
      : aspect === "4k-9:16"
        ? { width: 2160, height: 3840 }
        : aspect === "1080p-9:16"
          ? { width: 1080, height: 1920 }
          : { width: 1920, height: 1080 };

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
      <div
        className="w-full max-w-md rounded-2xl border shadow-2xl overflow-hidden"
        style={{
          backgroundColor: "var(--studio-panel)",
          borderColor: "var(--studio-border)",
        }}
      >
        <div
          className="px-5 py-3.5 border-b flex items-center justify-between"
          style={{ borderColor: "var(--studio-border)" }}
        >
          <span className="font-semibold text-sm">New Video Project</span>
          <button onClick={onClose} className="p-1 opacity-60 hover:opacity-100 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-5 space-y-4 text-xs">
          <label className="block space-y-1">
            <span className="opacity-70">Project Name</span>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full rounded-lg px-3 py-2 border text-xs"
              style={{
                backgroundColor: "var(--studio-bg)",
                borderColor: "var(--studio-border)",
              }}
            />
          </label>

          <div className="space-y-1.5">
            <span className="opacity-70 block">Starter Template</span>
            <div className="grid grid-cols-2 gap-2">
              {(
                [
                  ["demo", "Launch Demo (15s)"],
                  ["blank", "Blank Timeline"],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  onClick={() => setTemplate(id)}
                  className={`py-2 px-3 rounded-lg border font-medium cursor-pointer ${
                    template === id
                      ? "border-indigo-500 bg-indigo-500/20 text-indigo-300"
                      : "opacity-70 hover:opacity-100"
                  }`}
                  style={{ borderColor: template === id ? undefined : "var(--studio-border)" }}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <span className="opacity-70 block">Resolution & Aspect Ratio</span>
            <div className="grid grid-cols-2 gap-2">
              {(
                [
                  ["1080p-16:9", "1080p 16:9"],
                  ["4k-16:9", "4K 16:9 (3840×2160)"],
                  ["1080p-9:16", "1080p 9:16"],
                  ["4k-9:16", "4K 9:16 (2160×3840)"],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  onClick={() => setAspect(id)}
                  className={`py-2 rounded-lg border font-mono text-[11px] cursor-pointer ${
                    aspect === id
                      ? "border-cyan-500 bg-cyan-500/20 text-cyan-300"
                      : "opacity-70 hover:opacity-100"
                  }`}
                  style={{ borderColor: aspect === id ? undefined : "var(--studio-border)" }}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              onClick={onClose}
              className="px-4 py-2 rounded-lg border opacity-75 hover:opacity-100 cursor-pointer"
              style={{ borderColor: "var(--studio-border)" }}
            >
              Cancel
            </button>
            <button
              onClick={() => {
                onCreate({ name: name.trim() || "Untitled Video", template, ...dims });
                onClose();
              }}
              className="px-4 py-2 rounded-lg bg-indigo-500 hover:bg-indigo-400 text-white font-semibold cursor-pointer"
            >
              Create Project
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
