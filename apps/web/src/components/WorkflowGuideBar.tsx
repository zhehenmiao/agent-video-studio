import React, { useState } from "react";
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Circle,
  Clapperboard,
  Play,
  Sparkles,
} from "lucide-react";
import {
  getWorkflowDefinition,
  type TimelineProject,
  type WorkflowQuickAction,
  type WorkflowStepStatus,
} from "@studio/schema";

interface WorkflowGuideBarProps {
  project: TimelineProject;
  onOpenLobby: () => void;
  onToggleStepStatus: (stepId: string, nextStatus: WorkflowStepStatus) => void;
  onQuickAction: (action: WorkflowQuickAction) => void;
}

export const WorkflowGuideBar: React.FC<WorkflowGuideBarProps> = ({
  project,
  onOpenLobby,
  onToggleStepStatus,
  onQuickAction,
}) => {
  const [collapsed, setCollapsed] = useState(false);
  const wfState = project.workflow;
  const wf = getWorkflowDefinition(wfState?.workflowId);
  const stepsMap = wfState?.steps ?? {};

  const nextActiveStep =
    wf.steps.find((s) => stepsMap[s.id] === "in_progress") ??
    wf.steps.find((s) => (stepsMap[s.id] ?? "pending") === "pending") ??
    wf.steps[wf.steps.length - 1];

  const doneCount = wf.steps.filter((s) => stepsMap[s.id] === "done").length;

  const cycleStatus = (cur?: WorkflowStepStatus): WorkflowStepStatus => {
    if (cur === "done") return "pending";
    if (cur === "in_progress") return "done";
    return "in_progress";
  };

  return (
    <div
      className="shrink-0 border-b px-3 transition-all"
      style={{
        backgroundColor: "var(--studio-panel-2)",
        borderColor: "var(--studio-border)",
      }}
    >
      <div className="h-9 flex items-center justify-between gap-2 overflow-x-auto">
        {/* Left: Workflow Badge */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            onClick={onOpenLobby}
            title="切换工作流或查看对应高星 GitHub Skill"
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-bold text-white shadow-sm cursor-pointer hover:opacity-90"
            style={{
              background: `linear-gradient(90deg, ${wf.accentFrom}, ${wf.accentTo})`,
            }}
          >
            <Clapperboard className="w-3 h-3" />
            {wf.shortName}
          </button>
          <span className="text-[10px] font-mono opacity-55 hidden lg:inline">
            {doneCount}/{wf.steps.length}
          </span>
        </div>

        {/* Center: Step pills */}
        {!collapsed && (
          <div className="flex items-center gap-1.5 min-w-0 overflow-x-auto py-1">
            {wf.steps.map((st, idx) => {
              const status: WorkflowStepStatus = stepsMap[st.id] ?? (idx === 0 ? "in_progress" : "pending");
              const isDone = status === "done";
              const isInProgress = status === "in_progress";
              return (
                <button
                  key={st.id}
                  onClick={() => onToggleStepStatus(st.id, cycleStatus(status))}
                  title={`${st.title}：${st.description}（点击切换状态：待开始 → 进行中 → 已完成）`}
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] border transition shrink-0 cursor-pointer ${
                    isDone
                      ? "bg-emerald-500/15 border-emerald-500/35 text-emerald-300"
                      : isInProgress
                        ? "bg-indigo-500/20 border-indigo-400/50 text-indigo-200 font-semibold"
                        : "bg-white/[0.03] border-white/10 opacity-60 hover:opacity-100"
                  }`}
                >
                  {isDone ? (
                    <CheckCircle2 className="w-3 h-3 text-emerald-400" />
                  ) : isInProgress ? (
                    <Play className="w-2.5 h-2.5 fill-current text-indigo-300" />
                  ) : (
                    <Circle className="w-2.5 h-2.5 opacity-60" />
                  )}
                  <span>
                    {idx + 1}. {st.title}
                  </span>
                </button>
              );
            })}
          </div>
        )}

        {/* Right: Quick Action for current active step + Collapse */}
        <div className="flex items-center gap-1.5 shrink-0">
          {nextActiveStep && (
            <button
              onClick={() => onQuickAction(nextActiveStep.quickAction)}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-cyan-500/40 bg-cyan-500/12 hover:bg-cyan-500/25 text-cyan-300 text-[11px] font-medium cursor-pointer"
              title={nextActiveStep.description}
            >
              <Sparkles className="w-3 h-3" />
              {nextActiveStep.actionLabel}
            </button>
          )}
          <button
            onClick={() => setCollapsed((v) => !v)}
            title={collapsed ? "展开工作流阶段条" : "收起阶段条"}
            className="p-1 rounded hover:bg-white/10 opacity-60 hover:opacity-100 cursor-pointer"
          >
            {collapsed ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronUp className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>
    </div>
  );
};
