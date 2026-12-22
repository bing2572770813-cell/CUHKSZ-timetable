import { Plus, RotateCcw, Trash2 } from "lucide-react";
import { useMemo } from "react";

import { Button } from "@/components/ui/button";
import { useListFocusRestore } from "@/lib/a11y/useListFocusRestore";
import { DAYS, dayLabel, fromInputTime, toInputTime } from "@/lib/schedule/time";
import type { Meeting } from "@/lib/schedule/types";

const FIELD =
  "h-8 min-w-0 rounded-md border border-input bg-background px-1.5 text-xs tabular-nums";
const DEFAULT_LENGTH = 50;
const NEW_MEETING: Meeting = { day: 1, start: 12 * 60, end: 12 * 60 + 50, location: "" };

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
  const meetingKeys = useMemo(() => meetings.map((_, index) => index), [meetings]);
  const { getItemRef, fallbackRef, markRemoving } = useListFocusRestore(meetingKeys);

  const update = (index: number, patch: Partial<Meeting>) =>
    onChange(meetings.map((m, i) => (i === index ? { ...m, ...patch } : m)));

  // A slot always keeps start before end: moving one past the other drags the other along.
  const setStart = (index: number, meeting: Meeting, value: string) => {
    const start = fromInputTime(value);
    if (start === null || start >= 24 * 60 - 1) return;
    const end = meeting.end > start ? meeting.end : Math.min(start + DEFAULT_LENGTH, 24 * 60);
    update(index, { start, end });
  };
  const setEnd = (index: number, meeting: Meeting, value: string) => {
    const end = fromInputTime(value);
    if (end === null || end < 1) return;
    const start = meeting.start < end ? meeting.start : Math.max(end - DEFAULT_LENGTH, 0);
    update(index, { start, end });
  };

  return (
    <div className="rounded-md border border-border bg-background/60 p-2">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-semibold">
          {title}
          {overridden && <span className="ml-1.5 font-normal text-primary">已修改</span>}
        </p>
        {overridden && onReset && (
          <Button
            type="button"
            variant="ghost"
            size="xs"
            onClick={onReset}
            className="-mr-1.5 gap-1 text-muted-foreground hover:text-foreground [&_svg]:size-3"
          >
            <RotateCcw aria-hidden="true" />
            恢复默认
          </Button>
        )}
      </div>

      <ul className="mt-1.5 grid gap-2">
        {meetings.map((meeting, index) => (
          <li key={index} className="grid gap-1">
            <div className="grid grid-cols-[4.25rem_minmax(0,1fr)_minmax(0,1fr)_auto] items-center gap-1">
              <select
                aria-label={`${name} 时间段 ${index + 1} 星期`}
                value={meeting.day}
                onChange={(e) => update(index, { day: Number(e.target.value) })}
                className={FIELD}
              >
                {DAYS.map((day) => (
                  <option key={day} value={day}>
                    {dayLabel(day)}
                  </option>
                ))}
              </select>
              <input
                type="time"
                aria-label={`${name} 时间段 ${index + 1} 开始时间`}
                value={toInputTime(meeting.start)}
                onChange={(e) => setStart(index, meeting, e.target.value)}
                className={FIELD}
              />
              <input
                type="time"
                aria-label={`${name} 时间段 ${index + 1} 结束时间`}
                value={toInputTime(meeting.end)}
                onChange={(e) => setEnd(index, meeting, e.target.value)}
                className={FIELD}
              />
              <Button
                ref={getItemRef(index)}
                type="button"
                variant="ghost"
                size="xs"
                aria-label={`删除 ${name} 时间段 ${index + 1}`}
                onClick={() => {
                  markRemoving(index);
                  onChange(meetings.filter((_, i) => i !== index));
                }}
                className="size-8 p-0 text-muted-foreground hover:bg-accent hover:text-conflict"
              >
                <Trash2 aria-hidden="true" />
              </Button>
            </div>
            <input
              type="text"
              aria-label={`${name} 时间段 ${index + 1} 地点或备注`}
              placeholder="地点 / 备注"
              maxLength={40}
              value={meeting.location}
              onChange={(e) => update(index, { location: e.target.value })}
              className={`${FIELD} w-full`}
            />
          </li>
        ))}
      </ul>

      <Button
        ref={fallbackRef}
        type="button"
        variant="link"
        size="xs"
        onClick={() => onChange([...meetings, NEW_MEETING])}
        disabled={meetings.length >= 12}
        className="mt-1.5 -ml-1.5 gap-1 [&_svg]:size-3"
      >
        <Plus aria-hidden="true" />
        添加时间段
      </Button>
    </div>
  );
}
