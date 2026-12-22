import {
  CalendarDays,
  Check,
  ChevronDown,
  ChevronUp,
  ChevronsDownUp,
  ChevronsUpDown,
  GraduationCap,
  Minus,
  Plus,
  RotateCcw,
  Sparkles,
} from "lucide-react";
import React, { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { safeStorageGetJson } from "@/lib/security";
import { cn } from "@/lib/utils";
import { calculateCreditProgress } from "../lib/degreeProgress";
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
  /** 可选：从修读清单直接将课程加入当前课表 */
  onAddCourse?: (code: string) => void;
  /** 可选：从修读清单直接将课程移出当前课表 */
  onRemoveCourse?: (code: string) => void;
  /** 可选：当前课程目录中存在开课信息的课程代码集合 */
  availableCourseCodes?: ReadonlySet<string> | readonly string[];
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
  onAddCourse,
  onRemoveCourse,
  availableCourseCodes,
}) => {
  const [state, setState] = useState<SavedState>(() => {
    const parsed = safeStorageGetJson<Partial<SavedState>>(
      typeof window !== "undefined" ? window.localStorage : null,
      STORAGE_KEY,
    );
    if (parsed && typeof parsed === "object") {
      return {
        majorId: typeof parsed.majorId === "string" ? parsed.majorId : FALLBACK_MAJOR.id,
        minorId: typeof parsed.minorId === "string" ? parsed.minorId : FALLBACK_MINOR.id,
        completedCodes: Array.isArray(parsed.completedCodes)
          ? parsed.completedCodes.filter((c): c is string => typeof c === "string")
          : [],
      };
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

  const availableSet = useMemo(() => {
    if (!availableCourseCodes) return new Set<string>();
    return new Set(Array.from(availableCourseCodes, (c) => c.trim().toUpperCase()));
  }, [availableCourseCodes]);

  const showTimetableActions = Boolean(onAddCourse || onRemoveCourse);

  const activeCourses: CourseRequirementItem[] = useMemo(
    () => [...majorPlan.courses, ...minorPlan.courses],
    [majorPlan, minorPlan],
  );

  const summary = useMemo(() => {
    const totalTarget = Math.max(
      1,
      majorPlan.schemeCreditsRequired + minorPlan.schemeCreditsRequired,
    );
    const progress = calculateCreditProgress(activeCourses, completedSet, plannedSet, totalTarget);

    return {
      completedCredits: progress.completedCredits,
      plannedCredits: progress.plannedCredits,
      totalTarget: progress.targetCredits,
      remainingCredits: progress.remainingCredits,
      remainingAfterPlanned: progress.remainingAfterPlanned,
      estimatedRemainingCourses: progress.estimatedRemainingCourses,
      completedPct: progress.completedPct,
      plannedPct: progress.plannedPct,
    };
  }, [activeCourses, completedSet, plannedSet, majorPlan, minorPlan]);

  const moduleStats = useMemo(() => {
    const modules = [...majorPlan.modules, ...minorPlan.modules];
    return modules.map((mod) => {
      const modCourses = activeCourses.filter((c) => c.category === mod.id);
      const progress = calculateCreditProgress(
        modCourses,
        completedSet,
        plannedSet,
        mod.requiredCredits,
        mod.estimatedCourseCredits || 3,
      );

      return {
        ...mod,
        doneCredits: progress.completedCredits,
        planCredits: progress.plannedCredits,
        donePct: progress.completedPct,
        planPct: progress.plannedPct,
        needCredits: progress.remainingCredits,
        needCourses: progress.estimatedRemainingCourses,
        courses: modCourses,
      };
    });
  }, [majorPlan, minorPlan, activeCourses, completedSet, plannedSet]);

  const allExpanded =
    moduleStats.length > 0 && moduleStats.every((mod) => moduleOpen[mod.id] ?? mod.needCredits > 0);

  const toggleAllModules = () => {
    const nextOpen = !allExpanded;
    const next: Record<string, boolean> = {};
    for (const mod of moduleStats) next[mod.id] = nextOpen;
    setModuleOpen(next);
  };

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
      className="@container space-y-4 rounded-xl border border-border bg-card p-4 shadow-sm sm:p-5"
    >
      <div
        role="status"
        aria-live="polite"
        aria-atomic="true"
        data-testid="degree-live-region"
        className="sr-only"
      >
        已修 {summary.completedCredits} / {summary.totalTarget} 学分
        {summary.plannedCredits > 0 ? `，本学期拟选 ${summary.plannedCredits} 学分` : ""}，还差{" "}
        {summary.remainingCredits} 学分
      </div>

      {/* 顶栏标题与快捷档案操作 */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-2">
          <span
            aria-hidden="true"
            className="grid size-7 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary"
          >
            <GraduationCap className="size-4" aria-hidden="true" />
          </span>
          <h2 className="font-display text-base font-semibold tracking-tight text-foreground">
            专业修读进度
          </h2>
          <span className="rounded-full border border-primary/25 bg-primary/10 px-2 py-0.5 text-[11px] font-semibold tabular-nums text-primary">
            {Math.round(summary.completedPct)}%
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <Button
            type="button"
            size="sm"
            onClick={() => setState({ ...DEMO_PROGRESS_PRESET })}
            className="h-8 gap-1.5 text-xs"
          >
            <Sparkles className="size-3.5" aria-hidden="true" />
            一键载入示例档案
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => setState((prev) => ({ ...prev, completedCodes: [] }))}
            className="h-8 gap-1.5 text-xs"
          >
            <RotateCcw className="size-3.5" aria-hidden="true" />
            清空已修记录
          </Button>
        </div>
      </div>

      {/* 专业与副修选择器 */}
      <div className="grid grid-cols-1 items-end gap-3 border-b border-border/70 pb-4 @lg:grid-cols-2">
        <label className="flex min-w-0 flex-col gap-1.5">
          <span className="truncate text-xs font-medium text-muted-foreground">
            主修方案 <span lang="en">Major Programme</span>
          </span>
          <div className="relative">
            <select
              value={majorPlan.id}
              onChange={(e) => setState((prev) => ({ ...prev, majorId: e.target.value }))}
              className="h-9 w-full min-w-0 cursor-pointer appearance-none rounded-lg border border-input bg-background pl-3 pr-8 text-sm text-foreground shadow-2xs transition-colors hover:border-ring/60 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
            >
              {LISTED_MAJORS.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
            <ChevronDown
              aria-hidden="true"
              className="pointer-events-none absolute right-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
            />
          </div>
        </label>

        <label className="flex min-w-0 flex-col gap-1.5">
          <span className="truncate text-xs font-medium text-muted-foreground">
            副修方案 <span lang="en">Minor Programme</span>（可选）
          </span>
          <div className="relative">
            <select
              value={minorPlan.id}
              onChange={(e) => setState((prev) => ({ ...prev, minorId: e.target.value }))}
              className="h-9 w-full min-w-0 cursor-pointer appearance-none rounded-lg border border-input bg-background pl-3 pr-8 text-sm text-foreground shadow-2xs transition-colors hover:border-ring/60 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
            >
              {LISTED_MINORS.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
            <ChevronDown
              aria-hidden="true"
              className="pointer-events-none absolute right-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
            />
          </div>
        </label>
      </div>

      {/* 总修读进度条 */}
      <div className="space-y-2.5 rounded-xl border border-border/70 bg-muted/40 p-3.5 sm:p-4">
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
          <span className="font-display text-base font-semibold tabular-nums text-foreground">
            方案修读进度：{summary.completedCredits} / {summary.totalTarget} 学分
          </span>
          <span className="text-xs font-semibold tabular-nums text-primary sm:text-sm">
            还差 {summary.remainingCredits} 学分（约 {summary.estimatedRemainingCourses} 门课）
          </span>
        </div>

        {summary.plannedCredits > 0 && (
          <div>
            <span className="inline-flex items-center gap-1 rounded-md bg-caution-soft px-2 py-0.5 text-xs font-medium tabular-nums text-caution-foreground">
              <CalendarDays className="size-3" aria-hidden="true" />
              本学期课表拟选 +{summary.plannedCredits} 学分 → 预计{" "}
              {summary.completedCredits + summary.plannedCredits} 学分
            </span>
          </div>
        )}

        <div
          role="progressbar"
          aria-label="方案总修读进度"
          aria-valuemin={0}
          aria-valuemax={summary.totalTarget}
          aria-valuenow={summary.completedCredits}
          aria-valuetext={`已修 ${summary.completedCredits} / ${summary.totalTarget} 学分${summary.plannedCredits > 0 ? `，拟选 ${summary.plannedCredits} 学分` : ""}`}
          className="flex h-3 w-full overflow-hidden rounded-full bg-border/60"
        >
          <div
            className="bg-primary transition-all duration-300"
            style={{ width: `${summary.completedPct}%` }}
          />
          <div
            className="bg-caution transition-all duration-300"
            style={{ width: `${summary.plannedPct}%` }}
          />
        </div>

        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 pt-0.5 text-xs text-muted-foreground">
          <span className="inline-flex items-center gap-1.5">
            <span className="size-2.5 rounded-sm bg-primary" />
            已修完成（点击课程切换）
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="size-2.5 rounded-sm bg-caution" />
            本学期拟选（联动当前排课表）
          </span>
          <span className="tabular-nums">
            加入本学期课表后仍差：
            <strong className="font-semibold text-foreground">
              {summary.remainingAfterPlanned}
            </strong>{" "}
            学分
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
      <div className="space-y-3">
        {moduleStats.length > 1 && (
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-muted-foreground">
              培养方案模块（{moduleStats.length}）
            </span>
            <button
              type="button"
              onClick={toggleAllModules}
              className="inline-flex cursor-pointer items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-primary transition-colors hover:bg-accent"
            >
              {allExpanded ? (
                <>
                  <ChevronsDownUp className="size-3.5" />
                  全部收起
                </>
              ) : (
                <>
                  <ChevronsUpDown className="size-3.5" />
                  全部展开
                </>
              )}
            </button>
          </div>
        )}

        {moduleStats.map((mod) => {
          const open = moduleOpen[mod.id] ?? mod.needCredits > 0;
          return (
            <div
              key={mod.id}
              className="rounded-xl border border-border bg-background/45 p-3.5 transition-colors sm:p-4"
            >
              <div className="mb-2.5 flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <h3 className="font-display text-sm font-semibold text-foreground">
                    {mod.label}
                  </h3>
                  <p className="mt-0.5 text-xs tabular-nums text-muted-foreground">
                    已修 <span className="font-medium text-foreground">{mod.doneCredits}</span> /{" "}
                    {mod.requiredCredits} 学分
                    {mod.planCredits > 0 ? ` · 拟选 +${mod.planCredits} 学分` : ""}
                  </p>
                  {mod.ruleHint && (
                    <p className="mt-0.5 text-[11px] leading-relaxed text-muted-foreground">
                      规则提示：{mod.ruleHint}
                    </p>
                  )}
                </div>

                <div className="flex shrink-0 items-center gap-1.5">
                  <span
                    className={cn(
                      "rounded-full px-2.5 py-0.5 text-[11px] font-medium tabular-nums",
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
                    className="grid size-8 cursor-pointer place-items-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
                  >
                    {open ? (
                      <ChevronUp className="size-4" aria-hidden="true" />
                    ) : (
                      <ChevronDown className="size-4" aria-hidden="true" />
                    )}
                  </button>
                </div>
              </div>

              <div
                role="progressbar"
                aria-label={`${mod.label}修读进度`}
                aria-valuemin={0}
                aria-valuemax={mod.requiredCredits}
                aria-valuenow={mod.doneCredits}
                aria-valuetext={`已修 ${mod.doneCredits} / ${mod.requiredCredits} 学分${mod.planCredits > 0 ? `，拟选 ${mod.planCredits} 学分` : ""}`}
                className="mb-3 flex h-2 w-full overflow-hidden rounded-full bg-border/60"
              >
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
                    const upper = course.code.trim().toUpperCase();
                    const isDone = completedSet.has(upper);
                    const isPlanned = !isDone && plannedSet.has(upper);
                    const isAvailable = availableSet.has(upper);
                    const timetableDisabled = isDone || !isAvailable;
                    const timetableLabel = isDone
                      ? "无需排课"
                      : !isAvailable
                        ? "未开课"
                        : isPlanned
                          ? "移出课表"
                          : "加入课表";
                    const timetableTitle = isDone
                      ? "已标记为已修，无需加入课表"
                      : !isAvailable
                        ? "当前课程目录暂无该课程开课信息"
                        : isPlanned
                          ? `将 ${course.code} 移出当前课表`
                          : `将 ${course.code} 加入当前课表`;

                    return (
                      <div
                        key={course.code}
                        data-testid={`course-card-${upper}`}
                        className={cn(
                          "flex flex-col justify-between gap-2 rounded-lg border px-3 py-2.5 text-left text-xs transition-all",
                          isDone
                            ? "border-primary bg-primary/10 text-foreground shadow-2xs"
                            : isPlanned
                              ? "border-caution bg-caution-soft text-foreground shadow-2xs"
                              : "border-input bg-card text-foreground",
                        )}
                      >
                        <div className="min-w-0">
                          <div className="flex items-center justify-between gap-2">
                            <div className="min-w-0 truncate font-semibold tabular-nums">
                              {course.code}{" "}
                              <span className="font-normal text-muted-foreground">
                                · {course.credits} 学分
                              </span>
                            </div>
                            {isPlanned && (
                              <span className="inline-flex shrink-0 items-center gap-1 rounded-md bg-caution px-1.5 py-0.5 text-[10px] font-medium text-background">
                                <CalendarDays className="size-2.5" aria-hidden="true" />
                                拟选
                              </span>
                            )}
                          </div>
                          <div className="truncate text-[11px] text-foreground/90">
                            {course.nameZh}
                          </div>
                          <div className="truncate text-[10px] text-muted-foreground">
                            <span lang="en">{course.nameEn}</span>
                            {course.note ? `（${course.note}）` : ""}
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 pt-0.5">
                          <button
                            type="button"
                            aria-pressed={isDone}
                            aria-label={`${course.code} ${isDone ? "已修" : "未修"}`}
                            onClick={() => toggleCourseCompleted(course.code)}
                            className={cn(
                              "inline-flex flex-1 cursor-pointer items-center justify-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
                              isDone
                                ? "border-primary bg-primary text-primary-foreground hover:bg-primary/90"
                                : "border-input bg-secondary text-secondary-foreground hover:border-ring/60 hover:bg-accent",
                            )}
                          >
                            {isDone && <Check className="size-3 shrink-0" aria-hidden="true" />}
                            <span>{isDone ? "已修" : "未修"}</span>
                          </button>

                          {showTimetableActions && (
                            <button
                              type="button"
                              disabled={timetableDisabled}
                              title={timetableTitle}
                              aria-label={`${course.code} ${timetableLabel}`}
                              onClick={() => {
                                if (timetableDisabled) return;
                                if (isPlanned) {
                                  onRemoveCourse?.(upper);
                                } else {
                                  onAddCourse?.(upper);
                                }
                              }}
                              className={cn(
                                "inline-flex flex-1 items-center justify-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
                                timetableDisabled
                                  ? "cursor-not-allowed border-border bg-muted text-muted-foreground"
                                  : isPlanned
                                    ? "cursor-pointer border-caution bg-caution-soft text-caution-foreground hover:bg-caution/20"
                                    : "cursor-pointer border-primary/30 bg-primary/10 text-primary hover:bg-primary/20",
                              )}
                            >
                              {!timetableDisabled &&
                                (isPlanned ? (
                                  <Minus className="size-3 shrink-0" aria-hidden="true" />
                                ) : (
                                  <Plus className="size-3 shrink-0" aria-hidden="true" />
                                ))}
                              <span>{timetableLabel}</span>
                            </button>
                          )}
                        </div>
                      </div>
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
