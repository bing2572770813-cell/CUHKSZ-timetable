import { ChevronDown, ChevronUp } from "lucide-react";
import React, { useEffect, useMemo, useState } from "react";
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
  name: "Default Major",
  type: "major",
  schemeCreditsRequired: 70,
  modules: [],
  courses: [],
};

const FALLBACK_MINOR: ProgramPlan = MINOR_PLANS[0] ?? {
  id: "none",
  name: "無副修 No Minor",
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
    <div className="space-y-5 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
      <div
        role="status"
        aria-live="polite"
        aria-atomic="true"
        data-testid="degree-live-region"
        className="sr-only"
      >
        已修 {summary.completedCredits} / {summary.totalTarget} 學分
        {summary.plannedCredits > 0 ? `，本學期擬選 ${summary.plannedCredits} 學分` : ""}，還差{" "}
        {summary.remainingCredits} 學分
      </div>

      {/* 专业与副修选择器 */}
      <div className="flex flex-col gap-3 border-b border-slate-100 pb-4 lg:flex-row lg:items-end lg:justify-between">
        <div className="grid flex-1 grid-cols-1 gap-3 md:grid-cols-2">
          <label className="flex flex-col gap-1 text-sm">
            <span className="font-medium text-slate-700">
              主修方案 <span lang="en">Major Programme</span>
            </span>
            <select
              value={majorPlan.id}
              onChange={(e) => setState((prev) => ({ ...prev, majorId: e.target.value }))}
              className="rounded-lg border border-slate-500 bg-white px-3 py-2 text-sm text-slate-800 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-white"
            >
              {LISTED_MAJORS.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
          </label>

          <label className="flex flex-col gap-1 text-sm">
            <span className="font-medium text-slate-700">
              副修方案 <span lang="en">Minor Programme</span>（可選）
            </span>
            <select
              value={minorPlan.id}
              onChange={(e) => setState((prev) => ({ ...prev, minorId: e.target.value }))}
              className="rounded-lg border border-slate-500 bg-white px-3 py-2 text-sm text-slate-800 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-white"
            >
              {LISTED_MINORS.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setState({ ...DEMO_PROGRESS_PRESET })}
            className="min-h-8 cursor-pointer rounded-lg bg-indigo-600 px-3 py-2 text-xs font-medium text-white hover:bg-indigo-700 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-white"
          >
            一鍵載入示例檔案
          </button>
          <button
            type="button"
            onClick={() => setState((prev) => ({ ...prev, completedCodes: [] }))}
            className="min-h-8 cursor-pointer rounded-lg border border-slate-500 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-white"
          >
            清空已修記錄
          </button>
        </div>
      </div>

      {/* 总修读进度条 */}
      <div className="space-y-2 rounded-lg bg-slate-50 p-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div className="flex flex-wrap items-baseline gap-x-2">
            <h2 className="text-base font-semibold text-slate-900">
              方案修讀進度：{summary.completedCredits} / {summary.totalTarget} 學分
            </h2>
            {summary.plannedCredits > 0 && (
              <span className="text-xs font-medium text-amber-800">
                （本學期課表擬選 +{summary.plannedCredits} 學分 → 預計{" "}
                {summary.completedCredits + summary.plannedCredits} 學分）
              </span>
            )}
          </div>
          <span className="text-sm font-medium text-indigo-700">
            還差 {summary.remainingCredits} 學分（約 {summary.estimatedRemainingCourses} 門課）
          </span>
        </div>

        <div
          role="progressbar"
          aria-label="方案總修讀進度"
          aria-valuemin={0}
          aria-valuemax={summary.totalTarget}
          aria-valuenow={summary.completedCredits}
          aria-valuetext={`已修 ${summary.completedCredits} / ${summary.totalTarget} 學分${summary.plannedCredits > 0 ? `，擬選 ${summary.plannedCredits} 學分` : ""}`}
          className="flex h-3.5 w-full overflow-hidden rounded-full bg-slate-200"
        >
          <div
            className="bg-indigo-600 transition-all duration-300"
            style={{ width: `${summary.completedPct}%` }}
          />
          <div
            className="bg-amber-700 transition-all duration-300"
            style={{ width: `${summary.plannedPct}%` }}
          />
        </div>

        <div className="flex flex-wrap items-center gap-4 pt-1 text-xs text-slate-600">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-sm bg-indigo-600" />
            已修完成（點擊課程切換）
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-sm bg-amber-700" />
            本學期擬選（連動當前排課表）
          </span>
          <span>加入本學期課表後仍差：{summary.remainingAfterPlanned} 學分</span>
        </div>

        {summary.plannedCredits === 0 && plannedCourseCodes.length > 0 && (
          <p className="text-[11px] text-slate-600">
            當前課表沒有本方案列出的課程，所以「本學期擬選」為 0 學分。
          </p>
        )}

        <p className="text-[11px] text-slate-600">
          依所選培養方案估算，只統計方案內列出的課程，並非學校官方學位審核結果。
        </p>
      </div>

      {/* 分模块进度与课程清单：已修满的模块默认收起（渐进式披露） */}
      <div className="space-y-4">
        {moduleStats.map((mod) => {
          const open = moduleOpen[mod.id] ?? mod.needCredits > 0;
          return (
            <div key={mod.id} className="rounded-lg border border-slate-200 p-4">
              <div className="mb-2 flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-slate-800">{mod.label}</h3>
                  <p className="text-xs text-slate-600">
                    已修 {mod.doneCredits} / {mod.requiredCredits} 學分
                    {mod.planCredits > 0 ? ` · 擬選 +${mod.planCredits} 學分` : ""}
                  </p>
                  {mod.ruleHint && (
                    <p className="mt-0.5 text-[11px] text-slate-600">規則提示：{mod.ruleHint}</p>
                  )}
                </div>

                <div className="flex items-start gap-1.5">
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${
                      mod.needCredits === 0
                        ? "bg-emerald-50 text-emerald-700"
                        : "bg-amber-50 text-amber-800"
                    }`}
                  >
                    {mod.needCredits === 0
                      ? "已達學分要求"
                      : `還差 ${mod.needCredits} 學分（約 ${mod.needCourses} 門課）`}
                  </span>
                  <button
                    type="button"
                    aria-expanded={open}
                    aria-label={`${open ? "收起" : "展開"}${mod.label}`}
                    onClick={() => setModuleOpen((prev) => ({ ...prev, [mod.id]: !open }))}
                    className="grid size-8 cursor-pointer place-items-center rounded-md text-slate-600 hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-white"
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
                aria-label={`${mod.label}修讀進度`}
                aria-valuemin={0}
                aria-valuemax={mod.requiredCredits}
                aria-valuenow={mod.doneCredits}
                aria-valuetext={`已修 ${mod.doneCredits} / ${mod.requiredCredits} 學分${mod.planCredits > 0 ? `，擬選 ${mod.planCredits} 學分` : ""}`}
                className="mb-3 flex h-2 w-full overflow-hidden rounded-full bg-slate-100"
              >
                <div
                  className="bg-indigo-600 transition-all duration-300"
                  style={{ width: `${mod.donePct}%` }}
                />
                <div
                  className="bg-amber-700 transition-all duration-300"
                  style={{ width: `${mod.planPct}%` }}
                />
              </div>

              {open && (
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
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
                        className={`flex cursor-pointer items-center justify-between rounded-lg border px-3 py-2 text-left text-xs transition focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-white ${
                          isDone
                            ? "border-indigo-600 bg-indigo-50/70 text-indigo-950"
                            : isPlanned
                              ? "border-amber-700 bg-amber-50/70 text-amber-950"
                              : "border-slate-500 bg-white text-slate-700 hover:bg-slate-50"
                        }`}
                      >
                        <div className="min-w-0 pr-2">
                          <div className="font-semibold">
                            {course.code}{" "}
                            <span className="font-normal text-slate-600">
                              · {course.credits} 學分
                            </span>
                          </div>
                          <div className="truncate text-[11px] text-slate-700">{course.nameZh}</div>
                          <div className="truncate text-[10px] text-slate-600">
                            <span lang="en">{course.nameEn}</span>
                            {course.note ? `（${course.note}）` : ""}
                          </div>
                        </div>

                        <span
                          className={`shrink-0 rounded px-2 py-0.5 text-[11px] font-medium ${
                            isDone
                              ? "bg-indigo-600 text-white"
                              : isPlanned
                                ? "bg-amber-700 text-white"
                                : "bg-slate-100 text-slate-700"
                          }`}
                        >
                          {isDone ? "已修" : isPlanned ? "擬選" : "未修"}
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
    </div>
  );
};
