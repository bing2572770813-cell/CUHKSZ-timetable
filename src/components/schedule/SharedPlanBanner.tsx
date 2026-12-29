import { AlertTriangle, ArrowLeft, Download, RefreshCw, Share2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { MAX_PLANS } from "@/lib/schedule/plans";
import type { SharedPlanPayload } from "@/lib/schedule/shareLink";

export interface SharedPlanBannerProps {
  plan: SharedPlanPayload;
  willReplaceCurrent: boolean;
  /** Name of the currently active saved plan (shown when replacing). */
  activePlanName?: string;
  /** Number of time conflicts detected in the previewed shared timetable. */
  conflictCount?: number;
  onImport: () => void;
  /** Explicitly replaces the active plan even when spare slots exist. */
  onReplaceActive?: () => void;
  onDismiss: () => void;
}

export function SharedPlanBanner({
  plan,
  willReplaceCurrent,
  activePlanName,
  conflictCount = 0,
  onImport,
  onReplaceActive,
  onDismiss,
}: SharedPlanBannerProps) {
  const previewCodes = plan.state.selections.slice(0, 6).map((s) => s.code);
  const extraCount = Math.max(0, plan.state.selections.length - previewCodes.length);
  const personalCount = plan.state.personalBlocks?.length ?? 0;
  const replaceLabel = activePlanName ? `替换「${activePlanName}」` : "替换当前方案";

  return (
    <div
      role="region"
      aria-label="分享课表预览"
      data-testid="shared-plan-banner"
      className="animate-in fade-in slide-in-from-top-2 mb-4 rounded-xl border border-primary/35 bg-primary/8 px-4 py-3 text-foreground shadow-2xs"
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0 space-y-1.5">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <Share2 className="size-4 shrink-0 text-primary" aria-hidden="true" />
            <p className="text-sm font-semibold text-foreground">
              正在预览分享课表：「{plan.name}」
            </p>
            <span className="rounded-full bg-background/80 px-2 py-0.5 text-xs font-medium tabular-nums text-muted-foreground ring-1 ring-border/70">
              {plan.courseCount} 门课程 · {plan.credits} 学分
              {personalCount > 0 ? ` · ${personalCount} 项个人时间` : ""}
            </span>
            {conflictCount > 0 && (
              <span
                data-testid="shared-plan-conflict-badge"
                className="inline-flex items-center gap-1 rounded-full bg-conflict-soft px-2 py-0.5 text-xs font-medium tabular-nums text-conflict-foreground ring-1 ring-conflict/35"
              >
                <AlertTriangle className="size-3 shrink-0" aria-hidden="true" />含 {conflictCount}{" "}
                处冲突
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {previewCodes.map((code) => (
              <span
                key={code}
                className="rounded-md border border-border/80 bg-card px-1.5 py-0.5 font-mono text-[11px] text-foreground"
              >
                {code}
              </span>
            ))}
            {extraCount > 0 && (
              <span className="text-xs text-muted-foreground">+{extraCount} 门</span>
            )}
          </div>
          <p className="text-xs text-muted-foreground">
            {willReplaceCurrent
              ? `已有 ${MAX_PLANS} 个非空方案，请确认替换当前选中方案（可通过撤销恢复），或先在上方切换目标方案槽位。`
              : "下方周课表正在只读预览此分享方案的时段与冲突，你的本地课表尚未被修改。"}
          </p>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {willReplaceCurrent ? (
            <Button
              type="button"
              size="sm"
              data-testid="shared-plan-import"
              onClick={onReplaceActive ?? onImport}
              className="gap-1.5"
            >
              <RefreshCw className="size-3.5" aria-hidden="true" />
              {replaceLabel}
            </Button>
          ) : (
            <>
              <Button
                type="button"
                size="sm"
                data-testid="shared-plan-import"
                onClick={onImport}
                className="gap-1.5"
              >
                <Download className="size-3.5" aria-hidden="true" />
                导入为新方案
              </Button>
              {onReplaceActive && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  data-testid="shared-plan-replace"
                  onClick={onReplaceActive}
                  className="gap-1.5"
                >
                  <RefreshCw className="size-3.5" aria-hidden="true" />
                  {replaceLabel}
                </Button>
              )}
            </>
          )}
          <Button
            type="button"
            variant="outline"
            size="sm"
            data-testid="shared-plan-dismiss"
            onClick={onDismiss}
            className="gap-1"
          >
            <ArrowLeft className="size-3.5" aria-hidden="true" />
            返回我的课表
          </Button>
        </div>
      </div>
    </div>
  );
}
