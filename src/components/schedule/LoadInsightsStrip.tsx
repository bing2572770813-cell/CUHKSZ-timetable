import { AlertCircle, BarChart3, CalendarCheck, ChevronDown, Clock, Sunrise } from "lucide-react";
import { memo, useState } from "react";

import type { ScheduleInsights } from "@/lib/schedule/analytics";
import { dayLabel, formatRange, formatTime } from "@/lib/schedule/time";
import { cn } from "@/lib/utils";

export interface LoadInsightsStripProps {
  insights: ScheduleInsights;
}

export const LoadInsightsStrip = memo(function LoadInsightsStrip({
  insights,
}: LoadInsightsStripProps) {
  const [expanded, setExpanded] = useState(false);

  if (insights.totalMinutes === 0) return null;

  const freeDaysText =
    insights.freeDays.length > 0
      ? `${insights.freeDays.map(dayLabel).join("/")}无课`
      : "工作日全满";

  const spanText =
    insights.earliestStart !== null && insights.latestEnd !== null
      ? `${formatTime(insights.earliestStart)}–${formatTime(insights.latestEnd)}`
      : "—";

  const topWarning = insights.streakWarnings[0];

  return (
    <section
      aria-label="每周课时负荷洞察"
      data-testid="load-insights-strip"
      className="mb-2 rounded-xl border border-border bg-card/85 shadow-2xs md:mb-3 md:px-3 md:py-2"
    >
      <button
        type="button"
        data-testid="load-insights-mobile-toggle"
        aria-expanded={expanded}
        aria-controls="load-insights-details"
        onClick={() => setExpanded((prev) => !prev)}
        className="flex min-h-9 w-full cursor-pointer items-center justify-between gap-2 rounded-xl px-2.5 py-1.5 text-left text-xs transition-colors hover:bg-muted/40 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring md:hidden"
      >
        <span className="flex min-w-0 items-center gap-1.5 truncate text-foreground">
          <Clock className="size-3.5 shrink-0 text-primary" aria-hidden="true" />
          <span className="truncate">
            <span className="text-muted-foreground">周课时 </span>
            <strong className="font-semibold tabular-nums">{insights.totalHours}h</strong>
            {insights.busiestDay && (
              <>
                <span className="mx-1 text-border">·</span>
                <span className="text-muted-foreground">最忙 </span>
                <strong className="font-semibold tabular-nums">
                  {insights.busiestDay.dayLabel} {insights.busiestDay.hours}h
                </strong>
              </>
            )}
            <span className="mx-1 text-border">·</span>
            <span className="font-medium text-primary">{freeDaysText}</span>
          </span>
          {topWarning && (
            <span className="inline-flex shrink-0 items-center gap-0.5 rounded-full border border-caution/50 bg-caution-soft px-1.5 py-0.5 text-[10px] font-medium text-caution-foreground">
              <AlertCircle className="size-3 shrink-0" aria-hidden="true" />
              连堂预警
            </span>
          )}
        </span>
        <ChevronDown
          className={cn(
            "size-3.5 shrink-0 text-muted-foreground transition-transform",
            expanded && "rotate-180",
          )}
          aria-hidden="true"
        />
      </button>

      <div
        id="load-insights-details"
        className={cn(
          "flex-wrap items-center gap-x-4 gap-y-1.5 text-xs",
          expanded
            ? "flex border-t border-border/60 px-2.5 py-2 md:border-t-0 md:p-0"
            : "hidden md:flex",
        )}
      >
        <div
          className="flex items-center gap-1.5 text-foreground"
          data-testid="insight-weekly-hours"
        >
          <Clock className="size-3.5 shrink-0 text-primary" aria-hidden="true" />
          <span className="text-muted-foreground">周课时</span>
          <span className="font-semibold tabular-nums">{insights.totalHours}h</span>
        </div>

        {insights.busiestDay && (
          <div
            className="flex items-center gap-1.5 text-foreground"
            data-testid="insight-busiest-day"
          >
            <BarChart3 className="size-3.5 shrink-0 text-primary" aria-hidden="true" />
            <span className="text-muted-foreground">最忙</span>
            <span className="font-semibold tabular-nums">
              {insights.busiestDay.dayLabel} {insights.busiestDay.hours}h
            </span>
          </div>
        )}

        <div className="flex items-center gap-1.5 text-foreground" data-testid="insight-free-days">
          <CalendarCheck className="size-3.5 shrink-0 text-primary" aria-hidden="true" />
          <span className="text-muted-foreground">空课日</span>
          <span className="font-medium">{freeDaysText}</span>
        </div>

        <div className="flex items-center gap-1.5 text-foreground" data-testid="insight-time-span">
          <Sunrise className="size-3.5 shrink-0 text-primary" aria-hidden="true" />
          <span className="text-muted-foreground">作息</span>
          <span className="font-semibold tabular-nums">{spanText}</span>
        </div>

        {topWarning && (
          <div
            role="status"
            data-testid="insight-streak-warning"
            className="inline-flex items-center gap-1.5 rounded-full border border-caution/50 bg-caution-soft px-2.5 py-0.5 font-medium text-caution-foreground"
          >
            <AlertCircle className="size-3.5 shrink-0" aria-hidden="true" />
            <span>
              连堂预警：{topWarning.dayLabel} {topWarning.count} 节连上（
              <span className="tabular-nums">{formatRange(topWarning.start, topWarning.end)}</span>
              ）
              {insights.streakWarnings.length > 1 ? ` 等 ${insights.streakWarnings.length} 处` : ""}
            </span>
          </div>
        )}
      </div>
    </section>
  );
});
