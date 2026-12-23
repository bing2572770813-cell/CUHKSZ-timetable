import { ChevronDown, X } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  MAX_PERSONAL_LOCATION_LENGTH,
  MAX_PERSONAL_TITLE_LENGTH,
  sanitizePersonalBlock,
} from "@/lib/schedule/state";
import { DAYS, DAY_END, DAY_START, dayLabel, toInputTime } from "@/lib/schedule/time";
import type { PersonalBlock } from "@/lib/schedule/types";
import { cn } from "@/lib/utils";

export type PersonalBlockDraft = Omit<PersonalBlock, "id"> & { id?: string };

export interface PersonalBlockModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Existing block when editing; null/undefined when creating a new personal block. */
  initialBlock?: PersonalBlock | null;
  onSave: (draft: PersonalBlockDraft) => void;
  onDelete?: (id: string) => void;
}

const TIME_STEP_MINUTES = 30;
const DEFAULT_START = 14 * 60; // 14:00
const DEFAULT_END = 16 * 60; // 16:00
const DEFAULT_DAYS: readonly number[] = [2, 4]; // 周二、周四

const TIME_OPTIONS: readonly number[] = (() => {
  const options: number[] = [];
  for (let m = DAY_START; m <= DAY_END; m += TIME_STEP_MINUTES) {
    options.push(m);
  }
  return options;
})();

const FOCUSABLE_SELECTOR = [
  "a[href]",
  "button:not([disabled])",
  "input:not([disabled])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  '[tabindex]:not([tabindex="-1"])',
].join(", ");

const FOCUS_RING =
  "focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background";

export function PersonalBlockModal({
  open,
  onOpenChange,
  initialBlock = null,
  onSave,
  onDelete,
}: PersonalBlockModalProps) {
  const titleId = useId();
  const nameInputId = useId();
  const startSelectId = useId();
  const endSelectId = useId();
  const locationInputId = useId();
  const conflictCheckboxId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const nameInputRef = useRef<HTMLInputElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  const isEditing = Boolean(initialBlock);

  const [title, setTitle] = useState("");
  const [days, setDays] = useState<number[]>([...DEFAULT_DAYS]);
  const [start, setStart] = useState<number>(DEFAULT_START);
  const [end, setEnd] = useState<number>(DEFAULT_END);
  const [location, setLocation] = useState("");
  const [blocksConflict, setBlocksConflict] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Sync form fields whenever modal opens or target block changes.
  useEffect(() => {
    if (!open) return;
    if (initialBlock) {
      setTitle(initialBlock.title);
      setDays([...initialBlock.days]);
      setStart(initialBlock.start);
      setEnd(initialBlock.end);
      setLocation(initialBlock.location ?? "");
      setBlocksConflict(initialBlock.blocksConflict !== false);
    } else {
      setTitle("");
      setDays([...DEFAULT_DAYS]);
      setStart(DEFAULT_START);
      setEnd(DEFAULT_END);
      setLocation("");
      setBlocksConflict(true);
    }
    setError(null);
  }, [open, initialBlock]);

  // Body scroll lock, Escape handler, Tab focus trap, and focus restoration.
  useEffect(() => {
    if (!open || typeof document === "undefined") return;

    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const target = nameInputRef.current ?? dialogRef.current;
    target?.focus();

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onOpenChange(false);
        return;
      }
      if (event.key === "Tab" && dialogRef.current) {
        const focusables = Array.from(
          dialogRef.current.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR),
        ).filter((el) => el.offsetParent !== null || el === document.activeElement);
        if (focusables.length === 0) return;
        const first = focusables[0]!;
        const last = focusables[focusables.length - 1]!;
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      document.body.style.overflow = prevOverflow;
      previousFocusRef.current?.focus();
    };
  }, [open, onOpenChange]);

  const startOptions = useMemo(() => {
    const base = TIME_OPTIONS.slice(0, -1); // up to 21:00
    if (base.includes(start) || start < DAY_START || start >= DAY_END) return base;
    return [...base, start].sort((a, b) => a - b);
  }, [start]);

  const endOptions = useMemo(() => {
    const base = TIME_OPTIONS.slice(1); // from 09:00
    if (base.includes(end) || end <= DAY_START || end > DAY_END) return base;
    return [...base, end].sort((a, b) => a - b);
  }, [end]);

  if (!open || typeof document === "undefined") return null;

  const toggleDay = (day: number) => {
    setError(null);
    setDays((prev) =>
      prev.includes(day) ? prev.filter((d) => d !== day) : [...prev, day].sort((a, b) => a - b),
    );
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmedTitle = title.trim();
    if (!trimmedTitle) {
      setError("请填写事项名称");
      nameInputRef.current?.focus();
      return;
    }
    if (days.length === 0) {
      setError("请至少选择一个重复日期");
      return;
    }
    if (start >= end) {
      setError("结束时间必须晚于开始时间");
      return;
    }

    const candidate: PersonalBlockDraft = {
      ...(initialBlock ? { id: initialBlock.id } : {}),
      title: trimmedTitle,
      days,
      start,
      end,
      ...(location.trim() ? { location: location.trim() } : {}),
      blocksConflict,
    };

    const validated = sanitizePersonalBlock(candidate, initialBlock?.id ?? "draft");
    if (!validated) {
      setError("请输入有效的时间段（周一至周六 8:30–21:30）");
      return;
    }

    onSave(
      initialBlock
        ? { ...validated, id: initialBlock.id }
        : {
            title: validated.title,
            days: validated.days,
            start: validated.start,
            end: validated.end,
            ...(validated.location ? { location: validated.location } : {}),
            blocksConflict: validated.blocksConflict !== false,
          },
    );
    onOpenChange(false);
  };

  const handleDelete = () => {
    if (!initialBlock || !onDelete) return;
    onDelete(initialBlock.id);
    onOpenChange(false);
  };

  return createPortal(
    <div
      data-testid="personal-block-modal-backdrop"
      className="fixed inset-0 z-50 flex items-center justify-center bg-foreground/30 p-4 backdrop-blur-[1.5px]"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          onOpenChange(false);
        }
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        data-testid="personal-block-modal"
        className="w-full max-w-[420px] overflow-hidden rounded-2xl border border-border bg-card text-card-foreground shadow-xl focus:outline-hidden"
      >
        {/* Modal Header */}
        <div className="flex items-center justify-between border-b border-border px-5 py-4">
          <h3 id={titleId} className="text-base font-semibold text-foreground">
            {isEditing ? "编辑个人时间段" : "添加个人时间段"}
          </h3>
          <button
            type="button"
            aria-label="关闭弹窗"
            onClick={() => onOpenChange(false)}
            className={cn(
              "grid size-8 cursor-pointer place-items-center rounded-lg text-muted-foreground transition-colors hover:bg-accent hover:text-foreground sm:size-7",
              FOCUS_RING,
            )}
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleSubmit} noValidate>
          {/* Modal Body */}
          <div className="space-y-4 px-5 py-4">
            {/* 事项名称 */}
            <div>
              <label
                htmlFor={nameInputId}
                className="mb-1.5 block text-xs font-medium text-muted-foreground"
              >
                事项名称
              </label>
              <Input
                ref={nameInputRef}
                id={nameInputId}
                type="text"
                maxLength={MAX_PERSONAL_TITLE_LENGTH}
                placeholder="如：实验室助教值班、社团例会"
                value={title}
                onChange={(e) => {
                  setTitle(e.target.value);
                  if (error) setError(null);
                }}
                className="h-9 bg-background text-xs"
              />
            </div>

            {/* 重复日期 */}
            <div>
              <span className="mb-1.5 block text-xs font-medium text-muted-foreground">
                重复日期
              </span>
              <div className="grid grid-cols-6 gap-1.5" role="group" aria-label="重复日期">
                {DAYS.map((day) => {
                  const active = days.includes(day);
                  return (
                    <button
                      key={day}
                      type="button"
                      aria-pressed={active}
                      onClick={() => toggleDay(day)}
                      className={cn(
                        "min-h-8 cursor-pointer rounded-lg border py-1.5 text-xs font-medium transition-colors",
                        FOCUS_RING,
                        active
                          ? "border-primary bg-primary text-primary-foreground shadow-2xs"
                          : "border-border bg-background text-muted-foreground hover:bg-accent hover:text-foreground",
                      )}
                    >
                      {dayLabel(day)}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 开始时间 & 结束时间 */}
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor={startSelectId}
                  className="mb-1.5 block text-xs font-medium text-muted-foreground"
                >
                  开始时间
                </label>
                <div className="relative">
                  <select
                    id={startSelectId}
                    value={start}
                    onChange={(e) => {
                      const nextStart = Number(e.target.value);
                      setStart(nextStart);
                      if (nextStart >= end) {
                        setEnd(Math.min(DAY_END, nextStart + 60));
                      }
                      if (error) setError(null);
                    }}
                    className={cn(
                      "h-9 w-full cursor-pointer appearance-none rounded-lg border border-input bg-background pl-3 pr-8 text-xs tabular-nums text-foreground transition-colors hover:border-ring/60",
                      FOCUS_RING,
                    )}
                  >
                    {startOptions.map((minute) => (
                      <option key={minute} value={minute}>
                        {toInputTime(minute)}
                      </option>
                    ))}
                  </select>
                  <ChevronDown
                    aria-hidden="true"
                    className="pointer-events-none absolute right-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor={endSelectId}
                  className="mb-1.5 block text-xs font-medium text-muted-foreground"
                >
                  结束时间
                </label>
                <div className="relative">
                  <select
                    id={endSelectId}
                    value={end}
                    onChange={(e) => {
                      setEnd(Number(e.target.value));
                      if (error) setError(null);
                    }}
                    className={cn(
                      "h-9 w-full cursor-pointer appearance-none rounded-lg border border-input bg-background pl-3 pr-8 text-xs tabular-nums text-foreground transition-colors hover:border-ring/60",
                      FOCUS_RING,
                    )}
                  >
                    {endOptions.map((minute) => (
                      <option key={minute} value={minute}>
                        {toInputTime(minute)}
                      </option>
                    ))}
                  </select>
                  <ChevronDown
                    aria-hidden="true"
                    className="pointer-events-none absolute right-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground"
                  />
                </div>
              </div>
            </div>

            {/* 地点（选填） */}
            <div>
              <label
                htmlFor={locationInputId}
                className="mb-1.5 block text-xs font-medium text-muted-foreground"
              >
                地点（选填）
              </label>
              <Input
                id={locationInputId}
                type="text"
                maxLength={MAX_PERSONAL_LOCATION_LENGTH}
                placeholder="如：道远楼 204"
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                className="h-9 bg-background text-xs"
              />
            </div>

            {/* 参与无冲突选课筛选 */}
            <div className="pt-0.5">
              <label
                htmlFor={conflictCheckboxId}
                className="inline-flex cursor-pointer items-center gap-2"
              >
                <input
                  id={conflictCheckboxId}
                  type="checkbox"
                  checked={blocksConflict}
                  onChange={(e) => setBlocksConflict(e.target.checked)}
                  className="size-4 cursor-pointer rounded border-input accent-primary focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
                />
                <span className="text-xs text-foreground">参与无冲突选课筛选</span>
              </label>
            </div>

            {error && (
              <p role="alert" className="text-xs font-medium text-destructive">
                {error}
              </p>
            )}
          </div>

          {/* Modal Footer */}
          <div className="flex items-center justify-between border-t border-border bg-muted/50 px-5 py-3.5">
            {isEditing && onDelete ? (
              <button
                type="button"
                data-testid="personal-block-delete"
                onClick={handleDelete}
                className={cn(
                  "cursor-pointer rounded-lg px-2.5 py-1.5 text-xs font-medium text-destructive transition-colors hover:bg-destructive/10",
                  FOCUS_RING,
                )}
              >
                删除
              </button>
            ) : (
              <span />
            )}
            <div className="flex items-center gap-2">
              <Button type="button" variant="outline" size="sm" onClick={() => onOpenChange(false)}>
                取消
              </Button>
              <Button type="submit" size="sm" data-testid="personal-block-save">
                保存
              </Button>
            </div>
          </div>
        </form>
      </div>
    </div>,
    document.body,
  );
}
