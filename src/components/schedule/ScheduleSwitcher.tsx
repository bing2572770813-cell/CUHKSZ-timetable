import { Check, ChevronDown, Copy, FolderKanban, Pencil, Plus, Trash2, X } from "lucide-react";
import { useMemo, useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import type { SavedSchedule } from "@/lib/schedule/storage";
import type { Course } from "@/lib/schedule/types";
import { cn } from "@/lib/utils";

export interface ScheduleSwitcherProps {
  schedules: readonly SavedSchedule[];
  activeId: string;
  courses?: readonly Course[];
  onSelect: (id: string) => void;
  onCreate: () => void;
  onRename: (id: string, name: string) => void;
  onDuplicate: (id: string) => void;
  onDelete: (id: string) => void;
}

export function ScheduleSwitcher({
  schedules,
  activeId,
  courses,
  onSelect,
  onCreate,
  onRename,
  onDuplicate,
  onDelete,
}: ScheduleSwitcherProps) {
  const [open, setOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftName, setDraftName] = useState("");

  const creditsByCode = useMemo(
    () => new Map((courses ?? []).map((course) => [course.code, course.credits])),
    [courses],
  );

  const active = schedules.find((s) => s.id === activeId) ?? schedules[0];

  const startRename = (schedule: SavedSchedule) => {
    setEditingId(schedule.id);
    setDraftName(schedule.name);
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
    <Popover
      open={open}
      onOpenChange={(nextOpen) => {
        setOpen(nextOpen);
        if (!nextOpen) cancelRename();
      }}
    >
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size="sm"
          data-testid="schedule-switcher-trigger"
          aria-label="切换或管理课表方案"
          className="max-w-[210px] gap-1.5"
        >
          <FolderKanban className="size-3.5 shrink-0 text-muted-foreground" />
          <span className="truncate">{active?.name ?? "方案 1"}</span>
          <span className="rounded bg-muted px-1.5 py-0.2 text-[11px] tabular-nums text-muted-foreground">
            {schedules.length}
          </span>
          <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-80 p-2">
        <div className="mb-1.5 flex items-center justify-between px-2 py-1">
          <span className="text-xs font-semibold text-foreground">已保存的课表方案</span>
          <span className="text-[11px] text-muted-foreground">自动保存在本地</span>
        </div>
        <ul
          className="grid max-h-64 gap-1 overflow-y-auto"
          role="listbox"
          aria-label="课表方案列表"
        >
          {schedules.map((schedule) => {
            const isActive = schedule.id === activeId;
            const isEditing = editingId === schedule.id;
            return (
              <li
                key={schedule.id}
                data-testid={`schedule-item-${schedule.id}`}
                className={cn(
                  "flex items-center gap-1 rounded-md px-1.5 py-1 transition-colors",
                  isActive ? "bg-primary/10" : "hover:bg-muted/70",
                )}
              >
                {isEditing ? (
                  <form
                    className="flex min-w-0 flex-1 items-center gap-1"
                    onSubmit={(event) => {
                      event.preventDefault();
                      commitRename();
                    }}
                  >
                    <Input
                      value={draftName}
                      onChange={(e) => setDraftName(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Escape") {
                          e.stopPropagation();
                          cancelRename();
                        }
                      }}
                      aria-label="重命名课表方案"
                      maxLength={40}
                      autoFocus
                      className="h-7 px-2 text-xs"
                    />
                    <Button
                      type="submit"
                      size="icon"
                      variant="ghost"
                      className="size-7 shrink-0"
                      aria-label="保存方案名称"
                    >
                      <Check className="size-3.5" />
                    </Button>
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      className="size-7 shrink-0"
                      aria-label="取消重命名"
                      onClick={cancelRename}
                    >
                      <X className="size-3.5" />
                    </Button>
                  </form>
                ) : (
                  <>
                    <button
                      type="button"
                      role="option"
                      aria-selected={isActive}
                      onClick={() => {
                        onSelect(schedule.id);
                        setOpen(false);
                      }}
                      className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 rounded px-1 py-1 text-left text-xs"
                    >
                      <Check
                        className={cn(
                          "size-3.5 shrink-0",
                          isActive ? "text-primary opacity-100" : "opacity-0",
                        )}
                      />
                      <span className="truncate font-medium text-foreground">{schedule.name}</span>
                      <span className="ml-auto shrink-0 tabular-nums text-[11px] text-muted-foreground">
                        {schedule.state.selections.length} 门
                        {courses && schedule.state.selections.length > 0
                          ? ` · ${schedule.state.selections.reduce(
                              (sum, sel) => sum + (creditsByCode.get(sel.code) ?? 0),
                              0,
                            )} 学分`
                          : ""}
                      </span>
                    </button>
                    <div className="flex shrink-0 items-center">
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        className="size-7 text-muted-foreground hover:text-foreground"
                        title="重命名方案"
                        aria-label={`重命名 ${schedule.name}`}
                        onClick={() => startRename(schedule)}
                      >
                        <Pencil className="size-3.5" />
                      </Button>
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        className="size-7 text-muted-foreground hover:text-foreground"
                        title="复制方案"
                        aria-label={`复制 ${schedule.name}`}
                        onClick={() => {
                          onDuplicate(schedule.id);
                          setOpen(false);
                        }}
                      >
                        <Copy className="size-3.5" />
                      </Button>
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        className="size-7 text-muted-foreground hover:text-destructive"
                        title={schedules.length > 1 ? "删除方案" : "清空并重置方案"}
                        aria-label={`删除 ${schedule.name}`}
                        onClick={() => onDelete(schedule.id)}
                      >
                        <Trash2 className="size-3.5" />
                      </Button>
                    </div>
                  </>
                )}
              </li>
            );
          })}
        </ul>
        <div className="mt-2 border-t border-border pt-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="w-full justify-center gap-1.5 text-xs"
            onClick={() => {
              onCreate();
              setOpen(false);
            }}
          >
            <Plus className="size-3.5" />
            新建课表方案
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}
