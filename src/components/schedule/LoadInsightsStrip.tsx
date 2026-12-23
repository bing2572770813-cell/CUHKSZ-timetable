import { AlertCircle, BarChart3, CalendarCheck, Clock, Sunrise } from "lucide-react";
import { memo } from "react";

import type { ScheduleInsights } from "@/lib/schedule/analytics";
import { dayLabel, formatRange, formatTime } from "@/lib/schedule/time";

export interface LoadInsightsStripProps {
  insights: ScheduleInsights;
}

export const LoadInsightsStrip = memo(function LoadInsightsStrip({
  insights,
}: LoadInsightsStripProps) {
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
      className="mb-3 rounded-xl border border-border bg-card/85 px-3 py-2 shadow-2xs"
    >
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs">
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
