import React, { useEffect, useState } from "react";
import { Check, Copy, ExternalLink, Link2, Loader2, Plus, Share2, Trash2, X } from "lucide-react";
import { studioApi, type ShareLinkItem } from "../api";

interface ShareReviewModalProps {
  projectId: string;
  projectName: string;
  publicBaseUrl: string;
  onClose: () => void;
  onToast: (text: string, tone?: "info" | "agent" | "error") => void;
}

export const ShareReviewModal: React.FC<ShareReviewModalProps> = ({
  projectId,
  projectName,
  publicBaseUrl,
  onClose,
  onToast,
}) => {
  const [shares, setShares] = useState<ShareLinkItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [allowComments, setAllowComments] = useState(true);
  const [copiedToken, setCopiedToken] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    try {
      const res = await studioApi.listShareLinks(projectId);
      setShares(res.shares);
    } catch (err) {
      onToast(err instanceof Error ? err.message : "加载分享链接失败", "error");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId]);

  const handleCreate = async () => {
    setCreating(true);
    try {
      const res = await studioApi.createShareLink(projectId, {
        title: projectName,
        allowComments,
      });
      setShares((prev) => [res.share, ...prev]);
      const fullUrl = `${publicBaseUrl.replace(/\/$/, "")}/share/${res.share.token}`;
      void navigator.clipboard.writeText(fullUrl).catch(() => undefined);
      setCopiedToken(res.share.token);
      onToast("已生成免登录审片链接并复制到剪贴板", "info");
    } catch (err) {
      onToast(err instanceof Error ? err.message : "创建失败", "error");
    } finally {
      setCreating(false);
    }
  };

  const handleRevoke = async (token: string) => {
    if (!window.confirm("撤销后，外部客户将立即无法打开该链接。确定撤销吗？")) return;
    try {
      await studioApi.revokeShareLink(projectId, token);
      setShares((prev) => prev.filter((s) => s.token !== token));
      onToast("已撤销该分享链接", "info");
    } catch (err) {
      onToast(err instanceof Error ? err.message : "撤销失败", "error");
    }
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 bg-[#2B3B5E]/35 backdrop-blur-xs flex items-center justify-center p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-xl rounded-2xl border border-[#9FD8FF] bg-white ba-shadow-md overflow-hidden flex flex-col max-h-[82vh] text-[#2B3B5E]"
      >
        <div className="px-5 py-3.5 border-b border-[#9FD8FF]/70 flex items-center justify-between">
          <div className="flex items-center gap-2 font-bold text-sm">
            <Share2 className="w-4 h-4 text-[#4FB3FF]" />
            免登录客户审片分享链接（独立 Token 安全隔离）
          </div>
          <button
            onClick={onClose}
            className="p-1 text-[#62789B] hover:text-[#2B3B5E] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 overflow-y-auto text-xs bg-[#F4FAFF]">
          <div className="p-3.5 rounded-2xl border border-[#9FD8FF]/80 bg-white ba-shadow-sm space-y-3">
            <p className="text-[11px] text-[#62789B] leading-relaxed">
              发给客户或同事打开即可直接播放预览、拖动进度条、下载已导出的 MP4 并留下带时间戳与坐标的修改意见（完全隔离后台管理与服务器 API 令牌，随时可撤销）。
            </p>
            <div className="flex items-center justify-between gap-3">
              <label className="inline-flex items-center gap-2 text-[11px] text-[#2B3B5E] cursor-pointer">
                <input
                  type="checkbox"
                  checked={allowComments}
                  onChange={(e) => setAllowComments(e.target.checked)}
                  className="accent-[#128AFA]"
                />
                允许对方留下带时间戳的审片意见（实时同步到左侧面板）
              </label>
              <button
                disabled={creating}
                onClick={() => void handleCreate()}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-[#128AFA] hover:bg-[#0B78E5] text-white font-bold cursor-pointer disabled:opacity-50 shrink-0 shadow-xs"
              >
                {creating ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Plus className="w-3.5 h-3.5" />
                )}
                生成新链接
              </button>
            </div>
          </div>

          <div className="space-y-2">
            <div className="text-[11px] font-bold text-[#62789B]">
              当前有效分享链接 ({shares.length})
            </div>
            {loading ? (
              <div className="py-6 text-center text-[#62789B]">加载中...</div>
            ) : shares.length === 0 ? (
              <div className="py-6 text-center text-[#62789B] bg-white rounded-2xl border border-[#9FD8FF]/70">
                暂无有效分享链接，点击上方「生成新链接」即可创建
              </div>
            ) : (
              shares.map((s) => {
                const url = `${publicBaseUrl.replace(/\/$/, "")}/share/${s.token}`;
                return (
                  <div
                    key={s.token}
                    className="p-3 rounded-2xl border border-[#9FD8FF]/80 bg-white ba-shadow-sm space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 font-mono text-[11px] text-[#128AFA] font-semibold truncate">
                        <Link2 className="w-3.5 h-3.5 shrink-0 text-[#4FB3FF]" />
                        {url}
                      </span>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          onClick={() => {
                            void navigator.clipboard.writeText(url);
                            setCopiedToken(s.token);
                            onToast("已复制分享链接", "info");
                          }}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[#EAF6FF] border border-[#9FD8FF] hover:bg-[#DFF1FF] text-[#128AFA] font-semibold text-[10px] cursor-pointer"
                        >
                          {copiedToken === s.token ? (
                            <Check className="w-3 h-3" />
                          ) : (
                            <Copy className="w-3 h-3" />
                          )}
                          复制
                        </button>
                        <a
                          href={`/share/${s.token}`}
                          target="_blank"
                          rel="noreferrer"
                          className="p-1.5 rounded-lg hover:bg-[#EAF6FF] text-[#4FB3FF] hover:text-[#128AFA]"
                          title="新标签页打开预览"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                        </a>
                        <button
                          onClick={() => void handleRevoke(s.token)}
                          className="p-1.5 rounded-lg hover:bg-[#FFF1F5] text-[#D6557A] cursor-pointer"
                          title="立即撤销"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                    <div className="text-[10px] text-[#62789B] flex items-center justify-between">
                      <span>{s.allowComments ? "已开启客户审片评论" : "仅只读观看"}</span>
                      <span>创建于 {new Date(s.createdAt).toLocaleString("zh-CN")}</span>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
