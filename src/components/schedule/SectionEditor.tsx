import { AlertCircle, Plus, RotateCcw, Trash2 } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";

import {
  DAY_END,
  DAY_START,
  DAYS,
  dayLabel,
  fromInputTime,
  toInputTime,
} from "@/lib/schedule/time";
import type { Meeting } from "@/lib/schedule/types";
import { cn } from "@/lib/utils";

const FIELD =
  "h-8 min-w-0 rounded-md border border-input bg-background px-2 text-xs text-foreground tabular-nums transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-background";
const FIELD_INVALID = "border-conflict focus-visible:ring-conflict";
const NEW_MEETING: Meeting = { day: 1, start: 12 * 60, end: 12 * 60 + 50, location: "" };

interface PeriodPreset {
  readonly id: string;
  readonly label: string;
  readonly start: number;
  readonly end: number;
}

const PERIOD_PRESETS: readonly PeriodPreset[] = [
  { id: "m1", label: "上午1", start: 8 * 60 + 30, end: 9 * 60 + 50 },
  { id: "m2", label: "上午2", start: 10 * 60 + 30, end: 11 * 60 + 50 },
  { id: "a1", label: "下午1", start: 13 * 60 + 30, end: 14 * 60 + 50 },
  { id: "a2", label: "下午2", start: 15 * 60 + 30, end: 16 * 60 + 50 },
  { id: "e1", label: "晚间", start: 18 * 60, end: 20 * 60 + 50 },
];

interface RowDraft {
  readonly start: string;
  readonly end: string;
  readonly error: string;
}

function validateTimeRange(
  startRaw: string,
  endRaw: string,
):
  | {
      start: number;
      end: number;
      error: null;
    }
  | {
      start: null;
      end: null;
      error: string;
    } {
  const start = fromInputTime(startRaw);
  const end = fromInputTime(endRaw);
  if (start === null || end === null) {
    return { start: null, end: null, error: "请输入有效的时间（HH:MM）" };
  }
  if (start >= end) {
    return { start: null, end: null, error: "开始时间必须早于结束时间" };
  }
  if (start < DAY_START || end > DAY_END) {
    return {
      start: null,
      end: null,
      error: `时间需在课表范围 ${toInputTime(DAY_START)}–${toInputTime(DAY_END)} 内`,
    };
  }
  return { start, end, error: null };
}

export function SectionEditor({
  name,
  title,
  meetings,
  overridden,
  onChange,
  onReset,
}: {
  /** Prefix for accessible names, e.g. "STA2001 LEC 01". */
  name: string;
  title: string;
  meetings: Meeting[];
  overridden: boolean;
  onChange: (meetings: Meeting[]) => void;
  onReset?: () => void;
}) {
  const baseId = useId();
  const deleteBtnRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const addBtnRef = useRef<HTMLButtonElement>(null);
  const pendingFocusRef = useRef<number | "ADD" | null>(null);
  const [drafts, setDrafts] = useState<Map<number, RowDraft>>(() => new Map());

  useEffect(() => {
    const target = pendingFocusRef.current;
    if (target === null) return;
    pendingFocusRef.current = null;
    if (target === "ADD") {
      addBtnRef.current?.focus();
    } else {
      deleteBtnRefs.current[target]?.focus();
    }
  }, [meetings]);

  const clearDraft = (index: number) => {
    setDrafts((prev) => {
      if (!prev.has(index)) return prev;
      const next = new Map(prev);
      next.delete(index);
      return next;
    });
  };

  const update = (index: number, patch: Partial<Meeting>) =>
    onChange(meetings.map((m, i) => (i === index ? { ...m, ...patch } : m)));

  const handleDelete = (index: number) => {
    if (meetings.length > 1) {
      pendingFocusRef.current = Math.min(index, meetings.length - 2);
    } else {
      pendingFocusRef.current = "ADD";
    }
    setDrafts((prev) => {
      if (prev.size === 0) return prev;
      const next = new Map<number, RowDraft>();
      for (const [key, value] of prev) {
        if (key < index) next.set(key, value);
        else if (key > index) next.set(key - 1, value);
      }
      return next;
    });
    onChange(meetings.filter((_, i) => i !== index));
  };

  const handleReset = () => {
    setDrafts(new Map());
    onReset?.();
  };

  const handleTimeChange = (
    index: number,
    meeting: Meeting,
    field: "start" | "end",
    value: string,
  ) => {
    const existing = drafts.get(index);
    const nextStartRaw =
      field === "start" ? value : (existing?.start ?? toInputTime(meeting.start));
    const nextEndRaw = field === "end" ? value : (existing?.end ?? toInputTime(meeting.end));
    const result = validateTimeRange(nextStartRaw, nextEndRaw);
    if (result.error !== null) {
      setDrafts((prev) => {
        const next = new Map(prev);
        next.set(index, { start: nextStartRaw, end: nextEndRaw, error: result.error });
        return next;
      });
      return;
    }
    clearDraft(index);
    update(index, { start: result.start, end: result.end });
  };

  const applyPreset = (index: number, preset: PeriodPreset) => {
    clearDraft(index);
    update(index, { start: preset.start, end: preset.end });
  };

  return (
    <div className="rounded-lg border border-border bg-card/70 p-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs font-semibold text-foreground">
          {title}
          {overridden && (
            <span className="ml-1.5 rounded bg-primary/12 px-1.5 py-0.5 font-medium text-primary">
              已修改
            </span>
          )}
        </p>
        {overridden && onReset && (
          <button
            type="button"
            onClick={handleReset}
            className="inline-flex min-h-8 cursor-pointer items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background sm:min-h-7"
          >
            <RotateCcw className="size-3" aria-hidden="true" />
            恢复默认
          </button>
        )}
      </div>

      <ul className="mt-2 grid gap-2.5">
        {meetings.map((meeting, index) => {
          const draft = drafts.get(index);
          const startValue = draft?.start ?? toInputTime(meeting.start);
          const endValue = draft?.end ?? toInputTime(meeting.end);
          const errorMessage =
            draft?.error ?? (meeting.start >= meeting.end ? "开始时间必须早于结束时间" : null);
          const hasError = errorMessage !== null;
          const errorId = `${baseId}-error-${index}`;

          return (
            <li
              key={index}
              className="grid gap-1.5 rounded-md border border-border/70 bg-background/80 p-2"
            >
              <div className="grid gap-1.5">
                <div className="flex items-center justify-between gap-1.5">
                  <select
                    aria-label={`${name} 时间段 ${index + 1} 星期`}
                    value={meeting.day}
                    onChange={(e) => update(index, { day: Number(e.target.value) })}
                    className={cn(FIELD, "w-24")}
                  >
                    {DAYS.map((day) => (
                      <option key={day} value={day}>
                        {dayLabel(day)}
                      </option>
                    ))}
                  </select>
                  <button
                    ref={(node) => {
                      deleteBtnRefs.current[index] = node;
                    }}
                    type="button"
                    aria-label={`删除 ${name} 时间段 ${index + 1}`}
                    onClick={() => handleDelete(index)}
                    className="grid size-8 cursor-pointer place-items-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-conflict focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
                  >
                    <Trash2 className="size-3.5" aria-hidden="true" />
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  <input
                    type="time"
                    aria-label={`${name} 时间段 ${index + 1} 开始时间`}
                    aria-invalid={hasError || undefined}
                    aria-describedby={hasError ? errorId : undefined}
                    min={toInputTime(DAY_START)}
                    max={toInputTime(DAY_END)}
                    value={startValue}
                    onChange={(e) => handleTimeChange(index, meeting, "start", e.target.value)}
                    className={cn(FIELD, "w-full", hasError && FIELD_INVALID)}
                  />
                  <input
                    type="time"
                    aria-label={`${name} 时间段 ${index + 1} 结束时间`}
                    aria-invalid={hasError || undefined}
                    aria-describedby={hasError ? errorId : undefined}
                    min={toInputTime(DAY_START)}
                    max={toInputTime(DAY_END)}
                    value={endValue}
                    onChange={(e) => handleTimeChange(index, meeting, "end", e.target.value)}
                    className={cn(FIELD, "w-full", hasError && FIELD_INVALID)}
                  />
                </div>
              </div>

              <div
                role="group"
                aria-label={`${name} 时间段 ${index + 1} 快捷节次`}
                className="flex flex-wrap items-center gap-1"
              >
                {PERIOD_PRESETS.map((preset) => {
                  const active =
                    !hasError && meeting.start === preset.start && meeting.end === preset.end;
                  const rangeLabel = `${toInputTime(preset.start)}–${toInputTime(preset.end)}`;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      aria-pressed={active}
                      title={`${preset.label} ${rangeLabel}`}
                      onClick={() => applyPreset(index, preset)}
                      className={cn(
                        "inline-flex min-h-7 cursor-pointer items-center gap-1 rounded-md border px-1.5 py-0.5 text-[11px] font-medium tabular-nums transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-background",
                        active
                          ? "border-primary bg-primary/14 text-primary"
                          : "border-border bg-background text-muted-foreground hover:bg-accent hover:text-foreground",
                      )}
                    >
                      <span>{preset.label}</span> <span>{rangeLabel}</span>
                    </button>
                  );
                })}
              </div>

              {hasError && (
                <p
                  id={errorId}
                  role="status"
                  aria-live="polite"
                  aria-atomic="true"
                  className="flex items-center gap-1.5 rounded-md border border-conflict/35 bg-conflict-soft px-2 py-1 text-xs font-medium text-conflict-foreground"
                >
                  <AlertCircle className="size-3.5 shrink-0" aria-hidden="true" />
                  <span>{errorMessage}</span>
                </p>
              )}

              <input
                type="text"
                aria-label={`${name} 时间段 ${index + 1} 地点或备注`}
                placeholder="地点 / 备注"
                maxLength={40}
                value={meeting.location}
                onChange={(e) => update(index, { location: e.target.value })}
                className={cn(FIELD, "w-full")}
              />
            </li>
          );
        })}
      </ul>

      <button
        ref={addBtnRef}
        type="button"
        onClick={() => onChange([...meetings, NEW_MEETING])}
        disabled={meetings.length >= 12}
        className="mt-2 inline-flex min-h-8 cursor-pointer items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-primary transition-colors hover:bg-accent/60 hover:underline focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:cursor-not-allowed disabled:opacity-50 sm:min-h-7"
      >
        <Plus className="size-3" aria-hidden="true" />
        添加时间段
      </button>
    </div>
  );
}
