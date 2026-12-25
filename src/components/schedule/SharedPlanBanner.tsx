import { Download, Share2, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { MAX_PLANS } from "@/lib/schedule/plans";
import type { SharedPlanPayload } from "@/lib/schedule/shareLink";

export interface SharedPlanBannerProps {
  plan: SharedPlanPayload;
  willReplaceCurrent: boolean;
  onImport: () => void;
  onDismiss: () => void;
}

export function SharedPlanBanner({
  plan,
  willReplaceCurrent,
  onImport,
  onDismiss,
}: SharedPlanBannerProps) {
  const previewCodes = plan.state.selections.slice(0, 6).map((s) => s.code);
  const extraCount = Math.max(0, plan.state.selections.length - previewCodes.length);
  const personalCount = plan.state.personalBlocks?.length ?? 0;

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
            <p className="text-sm font-semibold text-foreground">分享课表：「{plan.name}」</p>
            <span className="rounded-full bg-background/80 px-2 py-0.5 text-xs font-medium tabular-nums text-muted-foreground ring-1 ring-border/70">
              {plan.courseCount} 门课程 · {plan.credits} 学分
              {personalCount > 0 ? ` · ${personalCount} 项个人时间` : ""}
            </span>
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
          {willReplaceCurrent && (
            <p className="text-xs text-muted-foreground">
              已有 {MAX_PLANS} 个非空方案，导入将替换当前选中的方案（可通过撤销恢复）。
            </p>
          )}
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <Button
            type="button"
            size="sm"
            data-testid="shared-plan-import"
            onClick={onImport}
            className="gap-1.5"
          >
            <Download className="size-3.5" aria-hidden="true" />
            {willReplaceCurrent ? "替换当前方案" : "导入为新方案"}
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            data-testid="shared-plan-dismiss"
            onClick={onDismiss}
            className="gap-1"
          >
            <X className="size-3.5" aria-hidden="true" />
            忽略
          </Button>
        </div>
      </div>
    </div>
  );
}
