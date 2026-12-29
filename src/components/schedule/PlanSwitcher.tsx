import { Check, ChevronDown, Copy, Eraser, Pencil, Plus, Trash2, X } from "lucide-react";
import { memo, useEffect, useMemo, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useRovingTablist } from "@/components/ui/use-roving-tablist";
import {
  computePlanStats,
  MAX_PLAN_NAME_LENGTH,
  MAX_PLANS,
  type PlanStats,
  type SchedulePlan,
} from "@/lib/schedule/plans";
import { hasPlanContent } from "@/lib/schedule/state";
import type { CourseLookup } from "@/lib/schedule/types";
import { cn } from "@/lib/utils";

function formatPlanBadge(stats: PlanStats, personalCount: number): string {
  if (stats.courseCount > 0 && personalCount > 0) {
    return `${stats.courseCount}门·${stats.credits}分·${personalCount}项个人`;
  }
  if (stats.courseCount > 0) {
    return `${stats.courseCount}门·${stats.credits}分`;
  }
  if (personalCount > 0) {
    return `${personalCount}项个人`;
  }
  return "空";
}

export interface PlanSwitcherProps {
  plans: readonly SchedulePlan[];
  activeId: string;
  courses: CourseLookup;
  termFiltered?: boolean;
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
  termFiltered = false,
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
  const [mobileOpen, setMobileOpen] = useState(false);

  const rootRef = useRef<HTMLDivElement | null>(null);
  const mobileRenameBtnRef = useRef<HTMLButtonElement | null>(null);
  const desktopRenameBtnRef = useRef<HTMLButtonElement | null>(null);
  const desktopTabRefs = useRef(new Map<string, HTMLButtonElement | null>());
  const pendingFocusRef = useRef<
    "active-tab" | "desktop-rename" | "mobile-rename" | "mobile-trigger" | null
  >(null);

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
  const activePersonalCount = activePlan?.state.personalBlocks?.length ?? 0;
  const activeHasContent = activePlan ? hasPlanContent(activePlan.state) : false;
  const statsTooltip = termFiltered ? "方案总计（全部学期）" : undefined;

  // Restore focus to a surviving control after buttons unmount/disable (rename, create, duplicate, clear, delete).
  useEffect(() => {
    const target = pendingFocusRef.current;
    if (!target) return;
    pendingFocusRef.current = null;
    if (target === "desktop-rename") {
      desktopRenameBtnRef.current?.focus();
    } else if (target === "mobile-rename") {
      mobileRenameBtnRef.current?.focus();
    } else if (target === "mobile-trigger") {
      rootRef.current
        ?.querySelector<HTMLButtonElement>('[data-testid="plan-switcher-mobile-trigger"]')
        ?.focus();
    } else if (target === "active-tab") {
      desktopTabRefs.current.get(activeId)?.focus();
    }
  }, [editingId, plans, activeId, activeHasContent, canAddMore, mobileOpen]);

  const startRename = () => {
    if (!activePlan) return;
    setEditingId(activePlan.id);
    setDraftName(activePlan.name);
  };

  const commitRename = (restoreFocus = true) => {
    if (restoreFocus) {
      pendingFocusRef.current = mobileOpen ? "mobile-rename" : "desktop-rename";
    }
    if (editingId && draftName.trim()) {
      onRename(editingId, draftName.trim());
    }
    setEditingId(null);
    setDraftName("");
  };

  const cancelRename = (restoreFocus = true) => {
    if (restoreFocus) {
      pendingFocusRef.current = mobileOpen ? "mobile-rename" : "desktop-rename";
    }
    setEditingId(null);
    setDraftName("");
  };

  return (
    <div
      ref={rootRef}
      data-testid="plan-switcher"
      className="flex shrink-0 items-center gap-2"
      role="region"
      aria-label="备选课表方案切换"
    >
      {/* Mobile (< md) compact active-plan dropdown trigger */}
      {activePlan && (
        <div className="md:hidden">
          <Popover
            open={mobileOpen}
            onOpenChange={(nextOpen) => {
              setMobileOpen(nextOpen);
              if (!nextOpen && editingId) cancelRename(false);
            }}
          >
            <PopoverTrigger
              data-testid="plan-switcher-mobile-trigger"
              title={statsTooltip}
              className="inline-flex min-h-9 max-w-[176px] cursor-pointer items-center gap-1 rounded-full border border-border bg-card px-2.5 py-1 text-xs font-medium text-foreground shadow-2xs transition-colors hover:bg-accent/60 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span className="truncate font-semibold">{activePlan.name}</span>
              {activeStats && (activeStats.courseCount > 0 || activePersonalCount > 0) && (
                <span className="hidden shrink-0 text-[10px] font-normal tabular-nums text-muted-foreground min-[410px]:inline">
                  · {formatPlanBadge(activeStats, activePersonalCount)}
                </span>
              )}
              <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
            </PopoverTrigger>
            <PopoverContent
              align="end"
              data-testid="plan-switcher-mobile-popover"
              aria-label="备选课表方案"
              className="w-72 p-3"
            >
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-semibold text-foreground">备选课表方案</p>
                  {termFiltered && (
                    <span className="text-[11px] text-muted-foreground">方案总计</span>
                  )}
                </div>

                <div role="group" aria-label="移动端课表方案列表" className="grid gap-1">
                  {plans.map((plan) => {
                    const isActive = plan.id === activeId;
                    const stats = statsById.get(plan.id) ?? { courseCount: 0, credits: 0 };
                    return (
                      <button
                        key={plan.id}
                        type="button"
                        data-testid={`plan-mobile-option-${plan.id}`}
                        aria-current={isActive ? "true" : undefined}
                        onClick={() => {
                          if (editingId) cancelRename(false);
                          pendingFocusRef.current = "mobile-trigger";
                          onSelect(plan.id);
                          setMobileOpen(false);
                        }}
                        className={cn(
                          "flex min-h-9 w-full cursor-pointer items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs font-medium transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring",
                          isActive
                            ? "bg-primary/10 text-foreground ring-1 ring-primary/30"
                            : "text-muted-foreground hover:bg-muted/70 hover:text-foreground",
                        )}
                      >
                        <span className="flex min-w-0 items-center gap-1.5">
                          <Check
                            className={cn(
                              "size-3.5 shrink-0 text-primary",
                              !isActive && "opacity-0",
                            )}
                            aria-hidden="true"
                          />
                          <span className="truncate">{plan.name}</span>
                        </span>
                        <span
                          title={statsTooltip}
                          className={cn(
                            "shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-normal tabular-nums",
                            isActive
                              ? "bg-primary/15 text-primary"
                              : "bg-muted text-muted-foreground",
                          )}
                        >
                          {formatPlanBadge(stats, plan.state.personalBlocks?.length ?? 0)}
                        </span>
                      </button>
                    );
                  })}
                </div>

                {editingId !== null ? (
                  <form
                    onSubmit={(event) => {
                      event.preventDefault();
                      commitRename();
                    }}
                    className="flex items-center gap-1 rounded-md border border-border bg-background px-1.5 py-1 shadow-xs ring-1 ring-ring"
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
                      className="h-8 flex-1 border-0 bg-transparent px-1.5 text-xs shadow-none"
                    />
                    <Button
                      type="submit"
                      size="icon"
                      variant="ghost"
                      className="size-8 shrink-0"
                      aria-label="保存方案名称"
                    >
                      <Check className="size-3.5" aria-hidden="true" />
                    </Button>
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      className="size-8 shrink-0"
                      aria-label="取消重命名"
                      onClick={() => cancelRename(true)}
                    >
                      <X className="size-3.5" aria-hidden="true" />
                    </Button>
                  </form>
                ) : (
                  <div className="grid grid-cols-2 gap-1.5 border-t border-border/70 pt-2.5">
                    {canAddMore && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        data-testid="plan-mobile-create-btn"
                        onClick={() => {
                          pendingFocusRef.current = "mobile-trigger";
                          onCreate();
                          setMobileOpen(false);
                        }}
                        className="min-h-9 justify-start gap-1.5 text-xs"
                      >
                        <Plus className="size-3.5" aria-hidden="true" />
                        新建
                      </Button>
                    )}
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      data-testid="plan-mobile-duplicate-btn"
                      disabled={!canAddMore}
                      onClick={() => {
                        pendingFocusRef.current = "mobile-trigger";
                        onDuplicate(activePlan.id);
                        setMobileOpen(false);
                      }}
                      className="min-h-9 justify-start gap-1.5 text-xs"
                    >
                      <Copy className="size-3.5" aria-hidden="true" />
                      复制备选
                    </Button>
                    <Button
                      ref={mobileRenameBtnRef}
                      type="button"
                      variant="outline"
                      size="sm"
                      data-testid="plan-mobile-rename-btn"
                      onClick={startRename}
                      className="min-h-9 justify-start gap-1.5 text-xs"
                    >
                      <Pencil className="size-3.5" aria-hidden="true" />
                      重命名
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      data-testid="plan-mobile-clear-btn"
                      disabled={!activeHasContent}
                      onClick={() => {
                        pendingFocusRef.current = "mobile-trigger";
                        onClear(activePlan.id);
                        setMobileOpen(false);
                      }}
                      className="min-h-9 justify-start gap-1.5 text-xs"
                    >
                      <Eraser className="size-3.5" aria-hidden="true" />
                      清空当前方案
                    </Button>
                    {plans.length > 1 && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        data-testid="plan-mobile-delete-btn"
                        onClick={() => {
                          pendingFocusRef.current = "mobile-trigger";
                          onDelete(activePlan.id);
                          setMobileOpen(false);
                        }}
                        className="col-span-2 min-h-9 justify-start gap-1.5 text-xs text-muted-foreground hover:text-destructive"
                      >
                        <Trash2 className="size-3.5" aria-hidden="true" />
                        删除当前方案
                      </Button>
                    )}
                  </div>
                )}
              </div>
            </PopoverContent>
          </Popover>
        </div>
      )}

      {/* Desktop (>= md) full plan tabs and toolbar */}
      <div className="hidden flex-wrap items-center gap-2 md:flex">
        <div className="flex max-w-full flex-wrap items-center gap-1 rounded-lg border border-border bg-muted/50 p-1">
          <div role="tablist" aria-label="课表方案" className="flex flex-wrap items-center gap-1">
            {plans.map((plan) => {
              const isActive = plan.id === activeId;
              const stats = statsById.get(plan.id) ?? { courseCount: 0, credits: 0 };
              const tabProps = getTabProps(plan.id);

              return (
                <button
                  key={plan.id}
                  type="button"
                  {...tabProps}
                  ref={(node) => {
                    tabProps.ref(node);
                    if (node) {
                      desktopTabRefs.current.set(plan.id, node);
                    } else {
                      desktopTabRefs.current.delete(plan.id);
                    }
                  }}
                  data-testid={`plan-tab-${plan.id}`}
                  onClick={() => {
                    if (editingId) cancelRename(false);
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
                    title={statsTooltip}
                    className={cn(
                      "rounded-full px-1.5 py-0.2 text-[10px] font-normal tabular-nums",
                      isActive ? "bg-primary/12 text-primary" : "bg-muted text-muted-foreground",
                    )}
                  >
                    {formatPlanBadge(stats, plan.state.personalBlocks?.length ?? 0)}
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
              onClick={() => {
                if (plans.length + 1 >= MAX_PLANS) {
                  pendingFocusRef.current = "active-tab";
                }
                onCreate();
              }}
              title={`新建空白备选方案（最多 ${MAX_PLANS} 个）`}
              aria-label="新建空白方案"
              className="h-8 gap-1 px-2 text-xs text-muted-foreground hover:text-foreground"
            >
              <Plus className="size-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">新建</span>
            </Button>
          )}
        </div>

        {editingId !== null && !mobileOpen && (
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
              onClick={() => cancelRename(true)}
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
              onClick={() => {
                if (plans.length + 1 >= MAX_PLANS) {
                  pendingFocusRef.current = "active-tab";
                }
                onDuplicate(activePlan.id);
              }}
              title={
                canAddMore
                  ? `复制「${activePlan.name}」到新备选方案`
                  : `已达 ${MAX_PLANS} 个方案上限`
              }
              className="h-8 gap-1 px-2 text-xs"
            >
              <Copy className="size-3.5" aria-hidden="true" />
              <span>复制备选</span>
            </Button>
            <Button
              ref={desktopRenameBtnRef}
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
              disabled={!activeHasContent}
              onClick={() => {
                pendingFocusRef.current = "active-tab";
                onClear(activePlan.id);
              }}
              title={`清空「${activePlan.name}」中的安排`}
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
                onClick={() => {
                  pendingFocusRef.current = "active-tab";
                  onDelete(activePlan.id);
                }}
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
    </div>
  );
});
