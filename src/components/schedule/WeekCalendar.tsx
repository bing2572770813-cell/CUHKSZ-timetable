import { AlertTriangle, ChevronDown, ChevronUp } from "lucide-react";
import { useMemo, useState } from "react";

import type { Slot } from "@/lib/schedule/conflicts";
import { DAYS, DAY_END, DAY_START, dayLabel, formatRange, formatTime } from "@/lib/schedule/time";
import type { Block } from "@/lib/schedule/types";
import { cn } from "@/lib/utils";

const COLUMNS = "grid grid-cols-[3.25rem_repeat(6,minmax(0,1fr))]";
/** Grid lines and the auto-fitted window both snap to half hours. */
const SNAP = 30;
/** One pixel per minute is too cramped for a short day, so the grid keeps a minimum height. */
const MIN_HEIGHT_PX = 460;
const MAX_HEIGHT_PX = 780;

export function WeekCalendar({
  blocks,
  slots,
  conflictKeys,
  termLabel,
  hasSelections = false,
}: {
  blocks: Block[];
  slots: Map<string, Slot>;
  conflictKeys: Set<string>;
  /** 当前学期筛选的文案；有值时周历只包含该学期班别。 */
  termLabel?: string | undefined;
  /** 已选课程不为空时，空周历的原因和「还没选课」是两回事。 */
  hasSelections?: boolean;
}) {
  const [fullDay, setFullDay] = useState(false);

  // 渐进式披露：默认只展开有课的那几个小时，需要看整天才点开。
  const fitted = useMemo(() => {
    if (blocks.length === 0) return { start: DAY_START, end: DAY_END };
    const first = Math.min(...blocks.map((b) => b.start));
    const last = Math.max(...blocks.map((b) => b.end));
    const start = Math.max(DAY_START, Math.floor((first - SNAP) / SNAP) * SNAP);
    const end = Math.min(DAY_END, Math.ceil((last + SNAP) / SNAP) * SNAP);
    return { start, end: Math.max(end, start + 2 * SNAP) };
  }, [blocks]);

  const rangeStart = fullDay || blocks.length === 0 ? DAY_START : fitted.start;
  const rangeEnd = fullDay || blocks.length === 0 ? DAY_END : fitted.end;
  const span = rangeEnd - rangeStart;
  const height = Math.min(MAX_HEIGHT_PX, Math.max(MIN_HEIGHT_PX, span));

  const hourMarks = useMemo(() => {
    const marks: number[] = [];
    for (let minute = Math.ceil(rangeStart / 60) * 60; minute <= rangeEnd; minute += 60) {
      marks.push(minute);
    }
    return marks;
  }, [rangeStart, rangeEnd]);

  const halfMarks = useMemo(() => {
    const marks: number[] = [];
    for (let minute = rangeStart; minute <= rangeEnd; minute += SNAP) {
      if (minute % 60 === 30) marks.push(minute);
    }
    return marks;
  }, [rangeStart, rangeEnd]);

  const percent = (minutes: number) => `${((minutes - rangeStart) / span) * 100}%`;
  const hidden = blocks.filter((b) => b.end <= DAY_START || b.start >= DAY_END).length;

  return (
    <section
      aria-labelledby="calendar-heading"
      className="rounded-xl border border-border bg-card shadow-sm"
    >
      <h2 id="calendar-heading" className="sr-only">
        周历课程表
      </h2>
      <div className="flex items-center justify-between gap-2 px-3 pt-2.5">
        <p className="text-xs tabular-nums text-muted-foreground">
          {formatTime(rangeStart)}–{formatTime(rangeEnd)}
          {termLabel && <span className="ml-1.5">· 仅{termLabel}班别</span>}
          {!fullDay && blocks.length > 0 && <span className="ml-1.5">· 仅显示有课时段</span>}
        </p>
        {blocks.length > 0 && (
          <button
            type="button"
            aria-pressed={fullDay}
            onClick={() => setFullDay((open) => !open)}
            className="inline-flex min-h-7 cursor-pointer items-center gap-1 rounded-md px-2.5 py-1 text-xs text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
          >
            {fullDay ? (
              <>
                <ChevronUp className="size-3.5" aria-hidden="true" />
                收起到有课时间
              </>
            ) : (
              <>
                <ChevronDown className="size-3.5" aria-hidden="true" />
                显示全天
              </>
            )}
          </button>
        )}
      </div>

      <div
        tabIndex={0}
        role="region"
        aria-label="周历课程表横向滚动区域"
        className="overflow-x-auto rounded-b-xl focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
      >
        <div className="min-w-[680px] px-2 pb-4 pt-2">
          <div className={cn(COLUMNS, "border-b border-border pb-2")}>
            <div />
            {DAYS.map((day) => (
              <div key={day} className="text-center font-display text-sm font-semibold">
                {dayLabel(day)}
              </div>
            ))}
          </div>

          <div className={cn(COLUMNS, "relative mt-3")} style={{ height }}>
            <div className="relative col-start-1 row-start-1">
              {hourMarks.map((mark) => (
                <span
                  key={mark}
                  className="absolute right-2 -translate-y-1/2 text-[11px] tabular-nums text-muted-foreground"
                  style={{ top: percent(mark) }}
                >
                  {formatTime(mark)}
                </span>
              ))}
            </div>

            <div className="pointer-events-none relative col-[2/8] row-start-1">
              {hourMarks.map((mark) => (
                <div
                  key={mark}
                  className="absolute inset-x-0 border-t border-grid-line"
                  style={{ top: percent(mark) }}
                />
              ))}
              {halfMarks.map((mark) => (
                <div
                  key={mark}
                  className="absolute inset-x-0 border-t border-dashed border-grid-line/60"
                  style={{ top: percent(mark) }}
                />
              ))}
            </div>

            {DAYS.map((day) => (
              <div
                key={day}
                data-testid={`day-${day}`}
                className="relative row-start-1 border-l border-grid-line"
                style={{ gridColumnStart: day + 1 }}
              >
                {blocks
                  .filter((b) => b.day === day)
                  .map((b) => {
                    const start = Math.max(b.start, rangeStart);
                    const end = Math.min(b.end, rangeEnd);
                    if (end <= start) return null;
                    const slot = slots.get(b.key) ?? { col: 0, cols: 1 };
                    const conflict = conflictKeys.has(b.key);
                    const minutes = end - start;
                    const range = formatRange(b.start, b.end);
                    const termText = b.term === "FALL" ? "秋季" : b.term === "SPRING" ? "春季" : "";
                    const details = [
                      `${b.code} ${b.label}`,
                      `${dayLabel(b.day)} ${range}`,
                      termText,
                      b.location,
                      b.instructor,
                      conflict ? "时间冲突" : "",
                    ].filter(Boolean);
                    return (
                      <div
                        key={b.key}
                        data-testid="cal-block"
                        data-code={b.code}
                        data-conflict={conflict}
                        title={details.join("\n")}
                        role="group"
                        tabIndex={0}
                        aria-label={details.join("，")}
                        className="absolute rounded-md p-px focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
                        style={{
                          top: percent(start),
                          height: `${(minutes / span) * 100}%`,
                          left: `${(slot.col / slot.cols) * 100}%`,
                          width: `${100 / slot.cols}%`,
                        }}
                      >
                        <div
                          className={cn(
                            "h-full overflow-hidden rounded-md px-1.5 py-1 text-[11px] leading-[1.25] shadow-sm",
                            conflict
                              ? "border-[3px] border-conflict px-1 py-0.5"
                              : "border border-foreground/10",
                          )}
                          style={{ backgroundColor: b.bg, color: b.fg }}
                        >
                          {conflict && (
                            <span
                              data-testid="conflict-badge"
                              aria-hidden="true"
                              className="mb-0.5 inline-flex items-center gap-0.5 rounded bg-conflict px-1 py-0.5 text-[10px] font-semibold leading-none text-background ring-1 ring-background/85 shadow-xs"
                            >
                              <AlertTriangle className="size-2.5 shrink-0" aria-hidden="true" />
                              冲突
                            </span>
                          )}
                          <p className="truncate font-semibold">
                            {b.code} <span className="font-normal">{b.label}</span>
                          </p>
                          {minutes >= 40 && <p className="truncate tabular-nums">{range}</p>}
                          {minutes >= 60 && b.location && <p className="truncate">{b.location}</p>}
                          {minutes >= 80 && b.instructor && (
                            <p className="truncate">{b.instructor}</p>
                          )}
                        </div>
                      </div>
                    );
                  })}
              </div>
            ))}

            {blocks.length === 0 && (
              <p className="pointer-events-none col-[2/8] row-start-1 self-center text-center text-sm text-muted-foreground">
                {!hasSelections
                  ? "从左侧加入课程，课表会显示在这里"
                  : termLabel
                    ? `已选课程没有${termLabel}班别，换一个学期或改选班别后显示`
                    : "已选课程没有可显示的班别，先确认所选班别是否有上课时间"}
              </p>
            )}
          </div>
        </div>
      </div>
      {hidden > 0 && (
        <p className="border-t border-border px-4 py-2 text-xs text-muted-foreground">
          有 {hidden} 个时间段在 8:30–21:30 之外，未在周历中显示。
        </p>
      )}
    </section>
  );
}
