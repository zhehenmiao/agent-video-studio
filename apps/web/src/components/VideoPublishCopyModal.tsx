import React, { useState } from "react";
import { Check, Copy, FileText, Loader2, Save, X } from "lucide-react";
import { studioApi } from "../api";

interface VideoPublishCopyModalProps {
  projectId: string;
  projectName: string;
  initialTitle: string;
  initialBody: string;
  onSaved: (next: { publishTitle: string; publishBody: string }) => Promise<void> | void;
  onToast: (text: string, tone?: "info" | "agent" | "error") => void;
  onClose: () => void;
}

export const VideoPublishCopyModal: React.FC<VideoPublishCopyModalProps> = ({
  projectId,
  projectName,
  initialTitle,
  initialBody,
  onSaved,
  onToast,
  onClose,
}) => {
  const [title, setTitle] = useState(initialTitle || "");
  const [body, setBody] = useState(initialBody || "");
  const [saving, setSaving] = useState(false);
  const [copied, setCopied] = useState<null | "title" | "body" | "both">(null);

  const copyText = async (text: string, key: "title" | "body" | "both", label: string) => {
    if (!text.trim()) {
      onToast(`${label}为空，暂无可复制内容`, "error");
      return;
    }
    try {
      await navigator.clipboard.writeText(text);
      setCopied(key);
      setTimeout(() => setCopied((cur) => (cur === key ? null : cur)), 1500);
      onToast(`已复制${label}`, "info");
    } catch {
      onToast("剪贴板复制失败，请手动选中复制", "error");
    }
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const res = await studioApi.updateProjectPublishCopy(projectId, {
        publishTitle: title.trim(),
        publishBody: body,
      });
      await onSaved({
        publishTitle: res.publishTitle,
        publishBody: res.publishBody,
      });
      onToast("已保存视频发布标题与正文", "info");
      onClose();
    } catch (err) {
      onToast(err instanceof Error ? err.message : "保存发布文案失败", "error");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-[58] bg-[var(--ba-backdrop)] backdrop-blur-xs flex items-center justify-center p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl rounded-2xl border border-[var(--ba-border)] bg-[var(--ba-panel)] ba-shadow-md flex flex-col overflow-hidden text-[var(--ba-text)] max-h-[86vh]"
      >
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-[var(--ba-border)] flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-[var(--ba-soft)] border border-[var(--ba-border)] flex items-center justify-center text-[var(--ba-blue-text)] shrink-0">
              <FileText className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 className="font-bold text-[0.9375rem] truncate">视频标题与正文 · {projectName}</h2>
              <p className="text-xs text-[var(--ba-muted)]">
                保存后在视频合集库与成片仓库直接展示，支持一键复制去 B站 / 小红书 / 抖音发布
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-[var(--ba-muted)] hover:text-[var(--ba-text)] hover:bg-[var(--ba-soft)] cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-4 overflow-y-auto bg-[var(--ba-panel-2)]">
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label className="text-xs font-bold text-[var(--ba-text)]">
                视频发布标题
              </label>
              <div className="flex items-center gap-2">
                <span className="text-xs font-mono text-[var(--ba-muted)]">
                  {title.trim().length} / 30 字
                </span>
                <button
                  type="button"
                  onClick={() => void copyText(title.trim(), "title", "视频标题")}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-[var(--ba-border)] bg-[var(--ba-panel)] hover:bg-[var(--ba-soft)] text-xs font-semibold text-[var(--ba-blue-text)] cursor-pointer"
                >
                  {copied === "title" ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                  复制标题
                </button>
              </div>
            </div>
            <input
              type="text"
              value={title}
              maxLength={30}
              onChange={(e) => setTitle(e.target.value.slice(0, 30))}
              placeholder="请输入30字以内的视频发布标题，例如：快充手机为什么发烫？3分钟讲透！"
              className="w-full rounded-xl px-3.5 py-2.5 border border-[var(--ba-border)] focus:border-[var(--ba-primary)] bg-[var(--ba-panel)] text-sm font-semibold text-[var(--ba-text)] outline-none"
            />
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label className="text-xs font-bold text-[var(--ba-text)]">
                视频正文 / 简介 / 话题标签
              </label>
              <div className="flex items-center gap-2">
                <span className="text-xs font-mono text-[var(--ba-muted)]">
                  {body.length} 字
                </span>
                <button
                  type="button"
                  onClick={() => void copyText(body, "body", "视频正文")}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-[var(--ba-border)] bg-[var(--ba-panel)] hover:bg-[var(--ba-soft)] text-xs font-semibold text-[var(--ba-blue-text)] cursor-pointer"
                >
                  {copied === "body" ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                  复制正文
                </button>
              </div>
            </div>
            <textarea
              rows={10}
              value={body}
              onChange={(e) => setBody(e.target.value)}
              placeholder={"在这里填写发布正文、内容简介、章节时间戳与 #话题标签...\n\n例如：\n本期玲纱与和纱带你搞懂快充发热背后的真正原因！\n00:00 开场\n00:45 电池内阻是什么\n\n#科普 #碧蓝档案 #数码知识"}
              className="w-full rounded-xl px-3.5 py-2.5 border border-[var(--ba-border)] focus:border-[var(--ba-primary)] bg-[var(--ba-panel)] text-sm text-[var(--ba-text)] leading-relaxed resize-y outline-none"
            />
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3 border-t border-[var(--ba-border)] bg-[var(--ba-panel)] flex flex-wrap items-center justify-between gap-2 shrink-0">
          <button
            type="button"
            onClick={() => {
              const combined = [title.trim(), body.trim()].filter(Boolean).join("\n\n");
              void copyText(combined, "both", "标题与正文");
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[var(--ba-border)] bg-[var(--ba-soft)] hover:bg-[var(--ba-soft-hover)] text-[var(--ba-blue-text)] text-xs font-bold cursor-pointer"
          >
            {copied === "both" ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
            一键复制标题 + 正文
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-1.5 rounded-xl border border-[var(--ba-border)] bg-[var(--ba-panel-2)] text-xs font-semibold text-[var(--ba-muted)] hover:text-[var(--ba-text)] cursor-pointer"
            >
              取消
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSave()}
              className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-xl bg-[var(--ba-primary)] hover:bg-[var(--ba-primary-hover)] text-white text-xs font-bold cursor-pointer disabled:opacity-50"
            >
              {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
              保存文案
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
