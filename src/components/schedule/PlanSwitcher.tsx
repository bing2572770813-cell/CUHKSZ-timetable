import { Check, Copy, Pencil, Plus, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { MAX_PLAN_NAME_LENGTH, MAX_PLANS } from "@/lib/schedule/plans";
import type { SavedPlan } from "@/lib/schedule/types";
import { cn } from "@/lib/utils";

interface PlanSwitcherProps {
  plans: readonly SavedPlan[];
  activePlanId: string;
  onSelect: (planId: string) => void;
  onCreate: () => void;
  onDuplicate: () => void;
  onRename: (planId: string, name: string) => void;
  onDelete: (planId: string) => void;
}

export function PlanSwitcher({
  plans,
  activePlanId,
  onSelect,
  onCreate,
  onDuplicate,
  onRename,
  onDelete,
}: PlanSwitcherProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftName, setDraftName] = useState("");
  const inputRef = useRef<HTMLInputElement | null>(null);
  const cancelledRef = useRef(false);

  const atLimit = plans.length >= MAX_PLANS;
  const canDelete = plans.length > 1;

  useEffect(() => {
    if (editingId && inputRef.current) {
      inputRef.current.focus();
      inputRef.current.select();
    }
  }, [editingId]);

  const startEditing = (plan: SavedPlan) => {
    cancelledRef.current = false;
    setEditingId(plan.id);
    setDraftName(plan.name);
  };

  const commitEditing = (planId: string) => {
    if (cancelledRef.current) {
      cancelledRef.current = false;
      return;
    }
    const trimmed = draftName.trim();
    if (trimmed) {
      onRename(planId, trimmed);
    }
    setEditingId(null);
  };

  const cancelEditing = () => {
    cancelledRef.current = true;
    setEditingId(null);
  };

  return (
    <div
      className="border-t border-border/70 bg-muted/25 px-3.5 py-2 sm:px-4"
      data-testid="plan-switcher"
    >
      <div className="mx-auto flex w-full max-w-[1500px] flex-wrap items-center justify-between gap-2 sm:flex-nowrap">
        <div
          role="tablist"
          aria-label="排课方案"
          className="flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto py-0.5"
        >
          {plans.map((plan) => {
            const isActive = plan.id === activePlanId;
            const isEditing = editingId === plan.id;
            const courseCount = plan.state.selections.length;

            if (isEditing) {
              return (
                <div
                  key={plan.id}
                  className={cn(
                    "flex h-8 shrink-0 items-center gap-1 rounded-md border px-1.5",
                    isActive
                      ? "border-primary bg-background shadow-xs"
                      : "border-border bg-background",
                  )}
                >
                  <input
                    ref={inputRef}
                    type="text"
                    value={draftName}
                    maxLength={MAX_PLAN_NAME_LENGTH}
                    aria-label={`编辑方案名称 ${plan.name}`}
                    onChange={(e) => setDraftName(e.target.value)}
                    onBlur={() => commitEditing(plan.id)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        commitEditing(plan.id);
                      } else if (e.key === "Escape") {
                        e.preventDefault();
                        cancelEditing();
                      }
                    }}
                    className="w-24 bg-transparent text-xs font-medium text-foreground outline-none sm:w-28"
                  />
                  <button
                    type="button"
                    aria-label="保存方案名称"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => commitEditing(plan.id)}
                    className="flex size-5 cursor-pointer items-center justify-center rounded text-primary hover:bg-accent"
                  >
                    <Check className="size-3.5" />
                  </button>
                </div>
              );
            }

            return (
              <div
                key={plan.id}
                className={cn(
                  "group flex h-8 shrink-0 items-center rounded-md border transition-colors",
                  isActive
                    ? "border-primary/60 bg-background text-foreground shadow-xs"
                    : "border-transparent bg-muted/60 text-muted-foreground hover:border-border hover:bg-background/80 hover:text-foreground",
                )}
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  onClick={() => onSelect(plan.id)}
                  onDoubleClick={() => startEditing(plan)}
                  title="点击切换，双击重命名"
                  className="flex h-full cursor-pointer items-center gap-1.5 pl-2.5 pr-1 text-xs font-medium"
                >
                  <span className="max-w-[120px] truncate">{plan.name}</span>
                  <span
                    className={cn(
                      "rounded-full px-1.5 py-0.2 text-[11px] tabular-nums",
                      isActive
                        ? "bg-primary/15 text-primary"
                        : "bg-background/70 text-muted-foreground",
                    )}
                  >
                    {courseCount}
                  </span>
                </button>
                <div className="flex items-center pr-1">
                  <button
                    type="button"
                    aria-label={`重命名 ${plan.name}`}
                    title={`重命名 ${plan.name}`}
                    onClick={() => startEditing(plan)}
                    className={cn(
                      "flex size-5 cursor-pointer items-center justify-center rounded transition-opacity hover:bg-accent hover:text-foreground",
                      isActive ? "opacity-80" : "opacity-50 group-hover:opacity-90",
                    )}
                  >
                    <Pencil className="size-3" />
                  </button>
                  {canDelete && (
                    <button
                      type="button"
                      aria-label={`删除 ${plan.name}`}
                      title={`删除 ${plan.name}`}
                      onClick={() => onDelete(plan.id)}
                      className={cn(
                        "flex size-5 cursor-pointer items-center justify-center rounded transition-opacity hover:bg-destructive/15 hover:text-destructive",
                        isActive ? "opacity-80" : "opacity-50 group-hover:opacity-90",
                      )}
                    >
                      <X className="size-3" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <span
            className="text-xs tabular-nums text-muted-foreground"
            data-testid="plan-count"
            title={`最多保存 ${MAX_PLANS} 个方案`}
          >
            {plans.length}/{MAX_PLANS}
          </span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={atLimit}
            onClick={onCreate}
            title={atLimit ? `最多保存 ${MAX_PLANS} 个方案` : "新建空白方案"}
            className="h-7 gap-1 px-2 text-xs"
          >
            <Plus className="size-3.5" />
            新建
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={atLimit}
            onClick={onDuplicate}
            title={atLimit ? `最多保存 ${MAX_PLANS} 个方案` : "复制当前方案为新方案"}
            className="h-7 gap-1 px-2 text-xs"
          >
            <Copy className="size-3.5" />
            复制
          </Button>
        </div>
      </div>
    </div>
  );
}
