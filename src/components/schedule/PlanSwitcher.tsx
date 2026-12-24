import { Check, Copy, Eraser, Pencil, Plus, Trash2, X } from "lucide-react";
import { memo, useMemo, useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useRovingTablist } from "@/components/ui/use-roving-tablist";
import {
  computePlanStats,
  MAX_PLAN_NAME_LENGTH,
  MAX_PLANS,
  type SchedulePlan,
} from "@/lib/schedule/plans";
import type { CourseLookup } from "@/lib/schedule/types";
import { cn } from "@/lib/utils";

export interface PlanSwitcherProps {
  plans: readonly SchedulePlan[];
  activeId: string;
  courses: CourseLookup;
  panelId?: string;
  tabIdPrefix?: string;
  onSelect: (id: string) => void;
  onCreate: () => void;
  onDuplicate: (id: string) => void;
  onRename: (id: string, name: string) => void;
  onClear: (id: string) => void;
  onDelete: (id: string) => void;
}

export const PlanSwitcher = memo(function PlanSwitcher({
  plans,
  activeId,
  courses,
  panelId,
  tabIdPrefix,
  onSelect,
  onCreate,
  onDuplicate,
  onRename,
  onClear,
  onDelete,
}: PlanSwitcherProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftName, setDraftName] = useState("");

  const activePlan = plans.find((p) => p.id === activeId) ?? plans[0];
  const planIds = useMemo(() => plans.map((plan) => plan.id), [plans]);
  const { getTabProps } = useRovingTablist({
    items: planIds,
    activeId,
    onSelect: (id) => {
      if (editingId) {
        setEditingId(null);
        setDraftName("");
      }
      onSelect(id);
    },
    ...(tabIdPrefix ? { idPrefix: tabIdPrefix } : {}),
    ...(panelId ? { sharedPanelId: panelId } : {}),
  });
  const statsById = useMemo(
    () => new Map(plans.map((plan) => [plan.id, computePlanStats(plan, courses)])),
    [plans, courses],
  );

  const canAddMore = plans.length < MAX_PLANS;
  const activeStats = activePlan ? statsById.get(activePlan.id) : undefined;
  const activeHasCourses = (activeStats?.courseCount ?? 0) > 0;

  const startRename = () => {
    if (!activePlan) return;
    setEditingId(activePlan.id);
    setDraftName(activePlan.name);
  };

  const commitRename = () => {
    if (editingId && draftName.trim()) {
      onRename(editingId, draftName.trim());
    }
    setEditingId(null);
    setDraftName("");
  };

  const cancelRename = () => {
    setEditingId(null);
    setDraftName("");
  };

  return (
    <div
      data-testid="plan-switcher"
      className="flex flex-wrap items-center gap-2"
      role="region"
      aria-label="备选课表方案切换"
    >
      <div className="flex max-w-full flex-wrap items-center gap-1 rounded-lg border border-border bg-muted/50 p-1">
        <div role="tablist" aria-label="课表方案" className="flex flex-wrap items-center gap-1">
          {plans.map((plan) => {
            const isActive = plan.id === activeId;
            const stats = statsById.get(plan.id) ?? { courseCount: 0, credits: 0 };

            return (
              <button
                key={plan.id}
                type="button"
                {...getTabProps(plan.id)}
                data-testid={`plan-tab-${plan.id}`}
                onClick={() => {
                  if (editingId) cancelRename();
                  onSelect(plan.id);
                }}
                onDoubleClick={() => {
                  if (isActive) startRename();
                }}
                className={cn(
                  "flex min-h-8 cursor-pointer items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-all focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-background",
                  isActive
                    ? "bg-background text-foreground shadow-xs ring-1 ring-border/80"
                    : "text-muted-foreground hover:bg-background/60 hover:text-foreground",
                )}
              >
                <span className="max-w-[110px] truncate">{plan.name}</span>
                <span
                  className={cn(
                    "rounded-full px-1.5 py-0.2 text-[10px] font-normal tabular-nums",
                    isActive ? "bg-primary/12 text-primary" : "bg-muted text-muted-foreground",
                  )}
                >
                  {stats.courseCount > 0 ? `${stats.courseCount}门·${stats.credits}分` : "空"}
                </span>
              </button>
            );
          })}
        </div>

        {canAddMore && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            data-testid="plan-create-btn"
            onClick={onCreate}
            title={`新建空白备选方案（最多 ${MAX_PLANS} 个）`}
            aria-label="新建空白方案"
            className="h-8 gap-1 px-2 text-xs text-muted-foreground hover:text-foreground"
          >
            <Plus className="size-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">新建</span>
          </Button>
        )}
      </div>

      {editingId !== null && (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            commitRename();
          }}
          className="flex items-center gap-1 rounded-md border border-border bg-background px-1.5 py-0.5 shadow-xs ring-1 ring-ring"
        >
          <Input
            value={draftName}
            onChange={(e) => setDraftName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                e.stopPropagation();
                cancelRename();
                return;
              }
              if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
                e.stopPropagation();
              }
            }}
            aria-label="重命名方案"
            maxLength={MAX_PLAN_NAME_LENGTH}
            autoFocus
            className="h-7 w-28 border-0 bg-transparent px-1.5 text-xs shadow-none"
          />
          <Button
            type="submit"
            size="icon"
            variant="ghost"
            className="size-6 shrink-0"
            aria-label="保存方案名称"
          >
            <Check className="size-3.5" aria-hidden="true" />
          </Button>
          <Button
            type="button"
            size="icon"
            variant="ghost"
            className="size-6 shrink-0"
            aria-label="取消重命名"
            onClick={cancelRename}
          >
            <X className="size-3.5" aria-hidden="true" />
          </Button>
        </form>
      )}

      {activePlan && editingId === null && (
        <div className="flex items-center gap-1">
          <Button
            type="button"
            variant="outline"
            size="sm"
            data-testid="plan-duplicate-btn"
            disabled={!canAddMore}
            onClick={() => onDuplicate(activePlan.id)}
            title={
              canAddMore ? `复制「${activePlan.name}」到新备选方案` : `已达 ${MAX_PLANS} 个方案上限`
            }
            className="h-8 gap-1 px-2 text-xs"
          >
            <Copy className="size-3.5" aria-hidden="true" />
            <span>复制备选</span>
          </Button>
          <Button
            type="button"
            variant="outline"
            size="icon"
            data-testid="plan-rename-btn"
            onClick={startRename}
            title={`重命名「${activePlan.name}」`}
            aria-label={`重命名 ${activePlan.name}`}
            className="size-8"
          >
            <Pencil className="size-3.5" aria-hidden="true" />
          </Button>
          <Button
            type="button"
            variant="outline"
            size="icon"
            data-testid="plan-clear-btn"
            disabled={!activeHasCourses}
            onClick={() => onClear(activePlan.id)}
            title={`清空「${activePlan.name}」中的课程`}
            aria-label={`清空 ${activePlan.name}`}
            className="size-8"
          >
            <Eraser className="size-3.5" aria-hidden="true" />
          </Button>
          {plans.length > 1 && (
            <Button
              type="button"
              variant="outline"
              size="icon"
              data-testid="plan-delete-btn"
              onClick={() => onDelete(activePlan.id)}
              title={`删除「${activePlan.name}」`}
              aria-label={`删除 ${activePlan.name}`}
              className="size-8 text-muted-foreground hover:text-destructive"
            >
              <Trash2 className="size-3.5" aria-hidden="true" />
            </Button>
          )}
        </div>
      )}
    </div>
  );
});
