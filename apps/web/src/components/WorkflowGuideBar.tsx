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
    <div className="shrink-0 border-b border-[#9FD8FF]/70 bg-[#F4FAFF] px-3.5 transition-all">
      <div className="h-9 flex items-center justify-between gap-2 overflow-x-auto">
        {/* Left: Workflow Badge */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            onClick={onOpenLobby}
            title="切换工作流或查看对应高星 GitHub Skill"
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-bold text-white bg-gradient-to-r from-[#128AFA] to-[#4FB3FF] shadow-xs cursor-pointer hover:opacity-95"
          >
            <Clapperboard className="w-3 h-3" />
            {wf.shortName}
          </button>
          <span className="text-[10px] font-mono text-[#62789B] hidden lg:inline">
            {doneCount}/{wf.steps.length}
          </span>
        </div>

        {/* Center: Step pills */}
        {!collapsed && (
          <div className="flex items-center gap-1.5 min-w-0 overflow-x-auto py-1">
            {wf.steps.map((st, idx) => {
              const status: WorkflowStepStatus =
                stepsMap[st.id] ?? (idx === 0 ? "in_progress" : "pending");
              const isDone = status === "done";
              const isInProgress = status === "in_progress";
              return (
                <button
                  key={st.id}
                  onClick={() => onToggleStepStatus(st.id, cycleStatus(status))}
                  title={`${st.title}：${st.description}（点击切换状态：待开始 → 进行中 → 已完成）`}
                  className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] border transition shrink-0 cursor-pointer ${
                    isDone
                      ? "bg-[#EAF6FF] border-[#9FD8FF] text-[#128AFA] font-medium"
                      : isInProgress
                        ? "bg-white border-[#128AFA] text-[#2B3B5E] font-bold shadow-xs"
                        : "bg-white/70 border-[#9FD8FF]/60 text-[#62789B] hover:border-[#4FB3FF] hover:text-[#2B3B5E]"
                  }`}
                >
                  {isDone ? (
                    <CheckCircle2 className="w-3 h-3 text-[#128AFA]" />
                  ) : isInProgress ? (
                    <Play className="w-2.5 h-2.5 fill-current text-[#128AFA]" />
                  ) : (
                    <Circle className="w-2.5 h-2.5 text-[#9FD8FF]" />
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
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[#9FD8FF] bg-white hover:bg-[#EAF6FF] text-[#128AFA] text-[11px] font-semibold cursor-pointer transition"
              title={nextActiveStep.description}
            >
              <Sparkles className="w-3 h-3 text-[#4FB3FF]" />
              {nextActiveStep.actionLabel}
            </button>
          )}
          <button
            onClick={() => setCollapsed((v) => !v)}
            title={collapsed ? "展开工作流阶段条" : "收起阶段条"}
            className="p-1 rounded-lg hover:bg-[#EAF6FF] text-[#62789B] hover:text-[#2B3B5E] cursor-pointer transition"
          >
            {collapsed ? (
              <ChevronDown className="w-3.5 h-3.5" />
            ) : (
              <ChevronUp className="w-3.5 h-3.5" />
            )}
          </button>
        </div>
      </div>
    </div>
  );
};
