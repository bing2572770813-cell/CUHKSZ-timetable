import { ChevronDown, ChevronUp } from "lucide-react";
import React, { useEffect, useMemo, useState } from "react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  DEMO_PROGRESS_PRESET,
  MAJOR_PLANS,
  MINOR_PLANS,
  type CourseRequirementItem,
  type ProgramPlan,
} from "../lib/degreeRequirements";

interface DegreeProgressPanelProps {
  /** 传入当前排课表已加入课表的课程代码列表，用于计算“本学期拟选”预览 */
  plannedCourseCodes?: string[];
}

const STORAGE_KEY = "cuhksz_timetable_degree_progress_v2";

interface SavedState {
  majorId: string;
  minorId: string;
  completedCodes: string[];
}

const FALLBACK_MAJOR: ProgramPlan = MAJOR_PLANS[0] ?? {
  id: "fallback-major",
  name: "默认主修方案",
  type: "major",
  schemeCreditsRequired: 70,
  modules: [],
  courses: [],
};

const FALLBACK_MINOR: ProgramPlan = MINOR_PLANS[0] ?? {
  id: "none",
  name: "无副修 No Minor",
  type: "minor",
  schemeCreditsRequired: 0,
  modules: [],
  courses: [],
};

/**
 * 骨架方案由 PDF 文件名生成，只有占位课程：显式标记为主，课程代码前缀兜底
 * （旧数据没有这个标记时，也不会把 TODO 方案放进选择器）。
 */
function isCompletePlan(plan: ProgramPlan): boolean {
  return (
    plan.placeholder !== true && !plan.courses.some((course) => course.code.startsWith("TODO-"))
  );
}

const LISTED_MAJORS = MAJOR_PLANS.filter(isCompletePlan);
const LISTED_MINORS = MINOR_PLANS.filter(isCompletePlan);

export const DegreeProgressPanel: React.FC<DegreeProgressPanelProps> = ({
  plannedCourseCodes = [],
}) => {
  const [state, setState] = useState<SavedState>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<SavedState>;
        return {
          majorId: typeof parsed.majorId === "string" ? parsed.majorId : FALLBACK_MAJOR.id,
          minorId: typeof parsed.minorId === "string" ? parsed.minorId : FALLBACK_MINOR.id,
          completedCodes: Array.isArray(parsed.completedCodes)
            ? parsed.completedCodes.filter((c): c is string => typeof c === "string")
            : [],
        };
      }
    } catch {
      // ignore storage errors
    }
    return {
      majorId: FALLBACK_MAJOR.id,
      minorId: FALLBACK_MINOR.id,
      completedCodes: [],
    };
  });

  const [moduleOpen, setModuleOpen] = useState<Record<string, boolean>>({});

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // ignore storage errors
    }
  }, [state]);

  const majorPlan: ProgramPlan = useMemo(
    () => LISTED_MAJORS.find((p) => p.id === state.majorId) ?? LISTED_MAJORS[0] ?? FALLBACK_MAJOR,
    [state.majorId],
  );

  const minorPlan: ProgramPlan = useMemo(
    () => LISTED_MINORS.find((p) => p.id === state.minorId) ?? LISTED_MINORS[0] ?? FALLBACK_MINOR,
    [state.minorId],
  );

  const completedSet = useMemo(
    () => new Set(state.completedCodes.map((c) => c.trim().toUpperCase())),
    [state.completedCodes],
  );

  const plannedSet = useMemo(() => {
    const codes = new Set(plannedCourseCodes.map((c) => c.trim().toUpperCase()));
    for (const c of completedSet) {
      codes.delete(c);
    }
    return codes;
  }, [plannedCourseCodes, completedSet]);

  const activeCourses: CourseRequirementItem[] = useMemo(
    () => [...majorPlan.courses, ...minorPlan.courses],
    [majorPlan, minorPlan],
  );

  const summary = useMemo(() => {
    const completedCredits = activeCourses
      .filter((c) => completedSet.has(c.code.toUpperCase()))
      .reduce((sum, c) => sum + c.credits, 0);

    const plannedCredits = activeCourses
      .filter((c) => plannedSet.has(c.code.toUpperCase()))
      .reduce((sum, c) => sum + c.credits, 0);

    const totalTarget = Math.max(
      1,
      majorPlan.schemeCreditsRequired + minorPlan.schemeCreditsRequired,
    );
    const remainingCredits = Math.max(0, totalTarget - completedCredits);
    const remainingAfterPlanned = Math.max(0, totalTarget - completedCredits - plannedCredits);
    const estimatedRemainingCourses = Math.ceil(remainingCredits / 3);

    const completedPct = Math.min(100, (completedCredits / totalTarget) * 100);
    const plannedPct = Math.min(100 - completedPct, (plannedCredits / totalTarget) * 100);

    return {
      completedCredits,
      plannedCredits,
      totalTarget,
      remainingCredits,
      remainingAfterPlanned,
      estimatedRemainingCourses,
      completedPct,
      plannedPct,
    };
  }, [activeCourses, completedSet, plannedSet, majorPlan, minorPlan]);

  const moduleStats = useMemo(() => {
    const modules = [...majorPlan.modules, ...minorPlan.modules];
    return modules.map((mod) => {
      const modCourses = activeCourses.filter((c) => c.category === mod.id);
      const doneCredits = modCourses
        .filter((c) => completedSet.has(c.code.toUpperCase()))
        .reduce((sum, c) => sum + c.credits, 0);
      const planCredits = modCourses
        .filter((c) => plannedSet.has(c.code.toUpperCase()))
        .reduce((sum, c) => sum + c.credits, 0);

      const req = Math.max(1, mod.requiredCredits);
      const donePct = Math.min(100, (doneCredits / req) * 100);
      const planPct = Math.min(100 - donePct, (planCredits / req) * 100);

      const needCredits = Math.max(0, mod.requiredCredits - doneCredits);
      const perCourse = mod.estimatedCourseCredits || 3;
      const needCourses = Math.ceil(needCredits / perCourse);

      return {
        ...mod,
        doneCredits,
        planCredits,
        donePct,
        planPct,
        needCredits,
        needCourses,
        courses: modCourses,
      };
    });
  }, [majorPlan, minorPlan, activeCourses, completedSet, plannedSet]);

  const toggleCourseCompleted = (code: string) => {
    const upper = code.trim().toUpperCase();
    setState((prev) => {
      const exists = prev.completedCodes.some((c) => c.trim().toUpperCase() === upper);
      return {
        ...prev,
        completedCodes: exists
          ? prev.completedCodes.filter((c) => c.trim().toUpperCase() !== upper)
          : [...prev.completedCodes, upper],
      };
    });
  };

  return (
    <section
      aria-label="专业修读进度"
      className="@container space-y-5 rounded-xl border border-border bg-card p-4 shadow-sm sm:p-5"
    >
      {/* 专业与副修选择器 */}
      <div className="flex flex-col gap-3 border-b border-border/70 pb-4 @2xl:flex-row @2xl:items-end @2xl:justify-between">
        <div className="grid min-w-0 flex-1 grid-cols-1 gap-3 @lg:grid-cols-2">
          <label className="flex min-w-0 flex-col gap-1.5 text-sm">
            <span className="truncate text-xs font-medium text-muted-foreground">
              主修方案 Major Programme
            </span>
            <select
              value={majorPlan.id}
              onChange={(e) => setState((prev) => ({ ...prev, majorId: e.target.value }))}
              className="h-9 w-full min-w-0 cursor-pointer rounded-lg border border-input bg-background px-2.5 text-sm text-foreground focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-ring"
            >
              {LISTED_MAJORS.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
          </label>

          <label className="flex min-w-0 flex-col gap-1.5 text-sm">
            <span className="truncate text-xs font-medium text-muted-foreground">
              副修方案 Minor Programme（可选）
            </span>
            <select
              value={minorPlan.id}
              onChange={(e) => setState((prev) => ({ ...prev, minorId: e.target.value }))}
              className="h-9 w-full min-w-0 cursor-pointer rounded-lg border border-input bg-background px-2.5 text-sm text-foreground focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-ring"
            >
              {LISTED_MINORS.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <Button type="button" size="sm" onClick={() => setState({ ...DEMO_PROGRESS_PRESET })}>
            一键载入示例档案
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => setState((prev) => ({ ...prev, completedCodes: [] }))}
          >
            清空已修记录
          </Button>
        </div>
      </div>

      {/* 总修读进度条 */}
      <div className="space-y-2 rounded-lg border border-border/60 bg-muted/50 p-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <span className="font-display text-base font-semibold tabular-nums text-foreground">
              方案修读进度：{summary.completedCredits} / {summary.totalTarget} 学分
            </span>
            {summary.plannedCredits > 0 && (
              <span className="ml-2 text-xs font-medium tabular-nums text-caution-foreground">
                （本学期课表拟选 +{summary.plannedCredits} 学分 → 预计{" "}
                {summary.completedCredits + summary.plannedCredits} 学分）
              </span>
            )}
          </div>
          <span className="text-sm font-medium tabular-nums text-primary">
            还差 {summary.remainingCredits} 学分（约 {summary.estimatedRemainingCourses} 门课）
          </span>
        </div>

        <div className="flex h-3 w-full overflow-hidden rounded-full bg-muted">
          <div
            className="bg-primary transition-all duration-300"
            style={{ width: `${summary.completedPct}%` }}
          />
          <div
            className="bg-caution transition-all duration-300"
            style={{ width: `${summary.plannedPct}%` }}
          />
        </div>

        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 pt-1 text-xs text-muted-foreground">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-sm bg-primary" />
            已修完成（点击课程切换）
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-sm bg-caution" />
            本学期拟选（联动当前排课表）
          </span>
          <span className="tabular-nums">
            加入本学期课表后仍差：{summary.remainingAfterPlanned} 学分
          </span>
        </div>

        {summary.plannedCredits === 0 && plannedCourseCodes.length > 0 && (
          <p className="text-[11px] text-muted-foreground">
            当前课表没有本方案列出的课程，所以「本学期拟选」为 0 学分。
          </p>
        )}

        <p className="text-[11px] text-muted-foreground">
          依所选培养方案估算，只统计方案内列出的课程，并非学校官方学位审核结果。
        </p>
      </div>

      {/* 分模块进度与课程清单：已修满的模块默认收起（渐进式披露） */}
      <div className="space-y-3.5">
        {moduleStats.map((mod) => {
          const open = moduleOpen[mod.id] ?? mod.needCredits > 0;
          return (
            <div
              key={mod.id}
              className="rounded-lg border border-border bg-background/40 p-3.5 sm:p-4"
            >
              <div className="mb-2 flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <h3 className="font-display text-sm font-semibold text-foreground">
                    {mod.label}
                  </h3>
                  <p className="text-xs tabular-nums text-muted-foreground">
                    已修 {mod.doneCredits} / {mod.requiredCredits} 学分
                    {mod.planCredits > 0 ? ` · 拟选 +${mod.planCredits} 学分` : ""}
                  </p>
                  {mod.ruleHint && (
                    <p className="mt-0.5 text-[11px] text-muted-foreground">
                      规则提示：{mod.ruleHint}
                    </p>
                  )}
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <span
                    className={cn(
                      "rounded-full px-2.5 py-0.5 text-xs font-medium tabular-nums",
                      mod.needCredits === 0
                        ? "border border-primary/25 bg-primary/10 text-primary"
                        : "bg-caution-soft text-caution-foreground",
                    )}
                  >
                    {mod.needCredits === 0
                      ? "已达学分要求"
                      : `还差 ${mod.needCredits} 学分（约 ${mod.needCourses} 门课）`}
                  </span>
                  <button
                    type="button"
                    aria-expanded={open}
                    aria-label={`${open ? "收起" : "展开"}${mod.label}`}
                    onClick={() => setModuleOpen((prev) => ({ ...prev, [mod.id]: !open }))}
                    className="grid size-6 cursor-pointer place-items-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                  >
                    {open ? <ChevronUp className="size-4" /> : <ChevronDown className="size-4" />}
                  </button>
                </div>
              </div>

              <div className="mb-3 flex h-2 w-full overflow-hidden rounded-full bg-muted">
                <div
                  className="bg-primary transition-all duration-300"
                  style={{ width: `${mod.donePct}%` }}
                />
                <div
                  className="bg-caution transition-all duration-300"
                  style={{ width: `${mod.planPct}%` }}
                />
              </div>

              {open && (
                <div className="grid grid-cols-1 gap-2 @md:grid-cols-2">
                  {mod.courses.map((course) => {
                    const upper = course.code.toUpperCase();
                    const isDone = completedSet.has(upper);
                    const isPlanned = !isDone && plannedSet.has(upper);

                    return (
                      <button
                        key={course.code}
                        type="button"
                        aria-pressed={isDone}
                        onClick={() => toggleCourseCompleted(course.code)}
                        className={cn(
                          "flex cursor-pointer items-center justify-between rounded-lg border px-3 py-2 text-left text-xs transition-colors",
                          isDone
                            ? "border-primary/35 bg-primary/10 text-foreground"
                            : isPlanned
                              ? "border-caution/60 bg-caution-soft text-foreground"
                              : "border-border bg-card text-foreground hover:bg-accent/50",
                        )}
                      >
                        <div className="min-w-0 pr-2">
                          <div className="font-semibold tabular-nums">
                            {course.code}{" "}
                            <span className="font-normal text-muted-foreground">
                              · {course.credits} 学分
                            </span>
                          </div>
                          <div className="truncate text-[11px] text-foreground/90">
                            {course.nameZh}
                          </div>
                          <div className="truncate text-[10px] text-muted-foreground">
                            {course.nameEn}
                            {course.note ? `（${course.note}）` : ""}
                          </div>
                        </div>

                        <span
                          className={cn(
                            "shrink-0 rounded px-2 py-0.5 text-[11px] font-medium",
                            isDone
                              ? "bg-primary text-primary-foreground"
                              : isPlanned
                                ? "bg-caution text-caution-foreground"
                                : "bg-secondary text-secondary-foreground",
                          )}
                        >
                          {isDone ? "已修" : isPlanned ? "拟选" : "未修"}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
};
