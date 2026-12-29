import {
  AlertTriangle,
  CalendarDays,
  Check,
  ChevronDown,
  ChevronUp,
  ChevronsDownUp,
  ChevronsUpDown,
  ClipboardCheck,
  ClipboardCopy,
  GraduationCap,
  Info,
  RotateCcw,
  Sparkles,
} from "lucide-react";
import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/sonner";
import { safeStorageGetJson } from "@/lib/security";
import { cn } from "@/lib/utils";
import {
  buildRemainingPlanSummary,
  calculateProgramProgress,
  enrichModuleStats,
  filterModuleProgress,
  formatRemainingSummaryText,
  getRequirementFilterCounts,
  normalizeCourseCode,
  type RequirementFilter,
} from "../lib/degreeProgress";
import {
  DEMO_PROGRESS_PRESET,
  MAJOR_PLANS,
  MINOR_PLANS,
  evaluateModuleConstraints,
  partitionPlannedCourses,
  type CourseRequirementItem,
  type ModuleRuleEvaluation,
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

const FILTER_OPTIONS: ReadonlyArray<{ id: RequirementFilter; label: string }> = [
  { id: "all", label: "全部" },
  { id: "remaining", label: "待修" },
  { id: "completed", label: "已修" },
];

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

const CURATED_MINOR_COUNT = MINOR_PLANS.filter((plan) => plan.id !== "none").length;

const DEFAULT_RULE_EVALUATION: ModuleRuleEvaluation = {
  satisfied: true,
  needsManualVerification: false,
  checks: [],
  unmetChecks: [],
};

export const DegreeProgressPanel: React.FC<DegreeProgressPanelProps> = memo(
  function DegreeProgressPanel({ plannedCourseCodes = [] }) {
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

    const [requirementFilter, setRequirementFilter] = useState<RequirementFilter>("all");
    const [moduleOpen, setModuleOpen] = useState<Record<string, boolean>>({});
    const [copyStatus, setCopyStatus] = useState<"idle" | "copied" | "error">("idle");
    const [actionAnnouncement, setActionAnnouncement] = useState("");
    const [pendingConfirm, setPendingConfirm] = useState<"clear" | "demo" | null>(null);
    const didMountRef = useRef(false);
    const copyTimerRef = useRef<number | null>(null);
    const filterButtonRefs = useRef<Array<HTMLButtonElement | null>>([]);

    useEffect(() => {
      if (!didMountRef.current) {
        didMountRef.current = true;
        return;
      }
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      } catch {
        // ignore storage errors
      }
    }, [state]);

    useEffect(() => {
      return () => {
        if (copyTimerRef.current !== null) {
          window.clearTimeout(copyTimerRef.current);
        }
      };
    }, []);

    const majorPlan: ProgramPlan = useMemo(
      () => MAJOR_PLANS.find((p) => p.id === state.majorId) ?? MAJOR_PLANS[0] ?? FALLBACK_MAJOR,
      [state.majorId],
    );

    const minorPlan: ProgramPlan = useMemo(
      () => MINOR_PLANS.find((p) => p.id === state.minorId) ?? MINOR_PLANS[0] ?? FALLBACK_MINOR,
      [state.minorId],
    );

    const completedSet = useMemo(
      () => new Set(state.completedCodes.map(normalizeCourseCode).filter(Boolean)),
      [state.completedCodes],
    );

    const plannedSet = useMemo(() => {
      const codes = new Set(plannedCourseCodes.map(normalizeCourseCode).filter(Boolean));
      for (const c of completedSet) {
        codes.delete(c);
      }
      return codes;
    }, [plannedCourseCodes, completedSet]);

    const { summary: progressSummary, moduleStats } = useMemo(
      () => calculateProgramProgress([majorPlan, minorPlan], completedSet, plannedSet),
      [majorPlan, minorPlan, completedSet, plannedSet],
    );

    const summary = useMemo(
      () => ({
        completedCredits: progressSummary.completedCredits,
        plannedCredits: progressSummary.plannedCredits,
        totalTarget: progressSummary.targetCredits,
        remainingCredits: progressSummary.remainingCredits,
        remainingAfterPlanned: progressSummary.remainingAfterPlanned,
        estimatedRemainingCourses: progressSummary.estimatedRemainingCourses,
        completedPct: progressSummary.completedPct,
        plannedPct: progressSummary.plannedPct,
      }),
      [progressSummary],
    );

    const enrichedModules = useMemo(
      () => enrichModuleStats(moduleStats, completedSet, plannedSet),
      [moduleStats, completedSet, plannedSet],
    );

    const ruleEvaluationsByModuleId = useMemo(() => {
      const map = new Map<string, ModuleRuleEvaluation>();
      for (const mod of enrichedModules) {
        map.set(mod.id, evaluateModuleConstraints(mod, mod.courses, completedSet));
      }
      return map;
    }, [enrichedModules, completedSet]);

    const plannedCourseMatch = useMemo(
      () => partitionPlannedCourses([majorPlan, minorPlan], plannedCourseCodes, completedSet),
      [majorPlan, minorPlan, plannedCourseCodes, completedSet],
    );

    const ruleUnmetOnlyModules = useMemo(
      () =>
        enrichedModules.filter((mod) => {
          if (mod.needCredits > 0) return false;
          const evaluation = ruleEvaluationsByModuleId.get(mod.id) ?? DEFAULT_RULE_EVALUATION;
          return !evaluation.satisfied || evaluation.needsManualVerification;
        }),
      [enrichedModules, ruleEvaluationsByModuleId],
    );

    const filterCounts = useMemo(() => {
      const base = getRequirementFilterCounts(enrichedModules);
      let extraRemaining = 0;
      let extraRemainingModules = 0;
      for (const mod of ruleUnmetOnlyModules) {
        extraRemainingModules += 1;
        extraRemaining += mod.plannedCount + mod.unmetCount;
      }
      return {
        ...base,
        remaining: base.remaining + extraRemaining,
        remainingModules: base.remainingModules + extraRemainingModules,
      };
    }, [enrichedModules, ruleUnmetOnlyModules]);

    const filteredModules = useMemo(() => {
      if (requirementFilter !== "remaining") {
        return filterModuleProgress(enrichedModules, requirementFilter);
      }

      const result = [];
      for (const mod of enrichedModules) {
        const evaluation = ruleEvaluationsByModuleId.get(mod.id) ?? DEFAULT_RULE_EVALUATION;
        const ruleBlocked = !evaluation.satisfied || evaluation.needsManualVerification;
        if (mod.needCredits <= 0 && !ruleBlocked) continue;
        const visibleCourses = mod.courseEntries.filter((entry) => entry.status !== "completed");
        if (visibleCourses.length > 0) {
          result.push({ ...mod, visibleCourses });
        } else if (ruleBlocked) {
          // Even if every listed course is marked completed, keep the module visible so the rule gap is shown.
          result.push({ ...mod, visibleCourses: mod.courseEntries });
        }
      }
      return result;
    }, [enrichedModules, requirementFilter, ruleEvaluationsByModuleId]);

    const remainingBreakdown = useMemo(
      () => buildRemainingPlanSummary([majorPlan, minorPlan], progressSummary, enrichedModules),
      [majorPlan, minorPlan, progressSummary, enrichedModules],
    );

    const isModuleExpanded = useCallback(
      (modId: string, needCredits: number) => {
        const explicit = moduleOpen[modId];
        if (explicit !== undefined) return explicit;
        const evaluation = ruleEvaluationsByModuleId.get(modId) ?? DEFAULT_RULE_EVALUATION;
        const ruleBlocked = !evaluation.satisfied || evaluation.needsManualVerification;
        return requirementFilter === "all" ? needCredits > 0 || ruleBlocked : true;
      },
      [moduleOpen, requirementFilter, ruleEvaluationsByModuleId],
    );

    const allExpanded = useMemo(
      () =>
        filteredModules.length > 0 &&
        filteredModules.every((mod) => isModuleExpanded(mod.id, mod.needCredits)),
      [filteredModules, isModuleExpanded],
    );

    const toggleAllModules = useCallback(() => {
      const nextOpen = !allExpanded;
      setModuleOpen((prev) => {
        const next: Record<string, boolean> = { ...prev };
        for (const mod of filteredModules) next[mod.id] = nextOpen;
        return next;
      });
    }, [allExpanded, filteredModules]);

    const toggleCourseCompleted = useCallback(
      (course: CourseRequirementItem, listedCodesInModule: ReadonlySet<string>) => {
        const upper = normalizeCourseCode(course.code);
        const unlistedEquivalents = (course.equivalentCodes ?? [])
          .map(normalizeCourseCode)
          .filter((code) => code && code !== upper && !listedCodesInModule.has(code));
        const codesToClear = new Set([upper, ...unlistedEquivalents]);

        setPendingConfirm(null);
        setState((prev) => {
          const exists = prev.completedCodes.some((c) => codesToClear.has(normalizeCourseCode(c)));
          return {
            ...prev,
            completedCodes: exists
              ? prev.completedCodes.filter((c) => !codesToClear.has(normalizeCourseCode(c)))
              : [...prev.completedCodes, upper],
          };
        });
      },
      [],
    );

    const hasCompletedCourses = state.completedCodes.length > 0;

    const applyDemoPreset = useCallback(() => {
      const previousState: SavedState = {
        majorId: state.majorId,
        minorId: state.minorId,
        completedCodes: [...state.completedCodes],
      };
      setPendingConfirm(null);
      setState({
        majorId: DEMO_PROGRESS_PRESET.majorId,
        minorId: DEMO_PROGRESS_PRESET.minorId,
        completedCodes: [...DEMO_PROGRESS_PRESET.completedCodes],
      });
      setActionAnnouncement("已载入示例档案");
      toast("已载入示例档案", {
        description: "经济学（商务）+ 城市管理副修示例，误操作可点击撤销恢复原进度",
        duration: 8000,
        action: {
          label: "撤销",
          onClick: () => {
            setState(previousState);
            setActionAnnouncement("已撤销示例档案，恢复此前修读进度");
          },
        },
      });
    }, [state]);

    const handleRequestDemoPreset = useCallback(() => {
      if (!hasCompletedCourses) {
        applyDemoPreset();
        return;
      }
      setPendingConfirm("demo");
      setActionAnnouncement("请确认是否载入示例档案并覆盖当前修读记录");
    }, [hasCompletedCourses, applyDemoPreset]);

    const handleRequestClearCompleted = useCallback(() => {
      if (!hasCompletedCourses) return;
      setPendingConfirm("clear");
      setActionAnnouncement("请确认是否清空当前已修记录");
    }, [hasCompletedCourses]);

    const applyClearCompleted = useCallback(() => {
      if (state.completedCodes.length === 0) {
        setPendingConfirm(null);
        return;
      }
      const previousState: SavedState = {
        majorId: state.majorId,
        minorId: state.minorId,
        completedCodes: [...state.completedCodes],
      };
      const clearedCount = previousState.completedCodes.length;
      setPendingConfirm(null);
      setState((prev) => ({ ...prev, completedCodes: [] }));
      setActionAnnouncement(`已清空 ${clearedCount} 门已修记录`);
      toast(`已清空 ${clearedCount} 门已修记录`, {
        description: "误操作可点击撤销恢复此前修读进度",
        duration: 8000,
        action: {
          label: "撤销",
          onClick: () => {
            setState(previousState);
            setActionAnnouncement(`已恢复 ${clearedCount} 门已修记录`);
          },
        },
      });
    }, [state]);

    const handleFilterSelect = useCallback((nextFilter: RequirementFilter) => {
      setRequirementFilter(nextFilter);
      const label =
        nextFilter === "remaining" ? "待修" : nextFilter === "completed" ? "已修" : "全部";
      setActionAnnouncement(`已切换至「${label}」筛选视图`);
    }, []);

    const handleFilterKeyDown = useCallback(
      (event: React.KeyboardEvent<HTMLButtonElement>, index: number) => {
        const lastIndex = FILTER_OPTIONS.length - 1;
        let targetIndex: number | null = null;
        if (event.key === "ArrowRight") {
          targetIndex = index === lastIndex ? 0 : index + 1;
        } else if (event.key === "ArrowLeft") {
          targetIndex = index === 0 ? lastIndex : index - 1;
        } else if (event.key === "Home") {
          targetIndex = 0;
        } else if (event.key === "End") {
          targetIndex = lastIndex;
        }
        if (targetIndex === null) return;
        event.preventDefault();
        const option = FILTER_OPTIONS[targetIndex];
        if (!option) return;
        handleFilterSelect(option.id);
        filterButtonRefs.current[targetIndex]?.focus();
      },
      [handleFilterSelect],
    );

    const handleCopyRemainingSummary = useCallback(async () => {
      let text = formatRemainingSummaryText(remainingBreakdown);
      if (ruleUnmetOnlyModules.length > 0) {
        const ruleLines = ruleUnmetOnlyModules.map((mod) => {
          const evaluation = ruleEvaluationsByModuleId.get(mod.id) ?? DEFAULT_RULE_EVALUATION;
          const details =
            evaluation.unmetChecks.length > 0
              ? evaluation.unmetChecks.map((c) => `${c.label}（${c.detail}）`).join("；")
              : (mod.ruleHint ?? "请核对模块细则");
          return `- ${mod.label}：学分已满但规则待核实/未满足（${details}）`;
        });
        text = `${text}\n\n待核实/未满足规则模块：\n${ruleLines.join("\n")}`;
      }
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }

      try {
        if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
          await navigator.clipboard.writeText(text);
          setCopyStatus("copied");
          setActionAnnouncement("已复制待修学分清单到剪贴板");
        } else {
          setCopyStatus("error");
          setActionAnnouncement("当前浏览器不支持一键复制，请手动记录");
        }
      } catch {
        setCopyStatus("error");
        setActionAnnouncement("复制待修清单失败，请检查剪贴板权限");
      }

      copyTimerRef.current = window.setTimeout(() => {
        setCopyStatus("idle");
        copyTimerRef.current = null;
      }, 2400);
    }, [remainingBreakdown, ruleUnmetOnlyModules, ruleEvaluationsByModuleId]);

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
          {summary.plannedCredits > 0
            ? `，本学期拟选 ${summary.plannedCredits} 学分`
            : ""}，还差 {summary.remainingCredits} 学分
        </div>

        <div
          role="status"
          aria-live="polite"
          aria-atomic="true"
          data-testid="degree-action-live-region"
          className="sr-only"
        >
          {actionAnnouncement}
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
            <span className="rounded-full border border-primary/25 bg-primary/10 px-2 py-0.5 text-xs font-semibold tabular-nums text-primary">
              {Math.round(summary.completedPct)}%
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <Button
              type="button"
              size="sm"
              onClick={handleRequestDemoPreset}
              className="h-8 gap-1.5 text-xs"
            >
              <Sparkles className="size-3.5" aria-hidden="true" />
              一键载入示例档案
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={!hasCompletedCourses}
              onClick={handleRequestClearCompleted}
              title={hasCompletedCourses ? "清空当前已勾选的已修课程" : "暂无可清空的已修记录"}
              className="h-8 gap-1.5 text-xs"
            >
              <RotateCcw className="size-3.5" aria-hidden="true" />
              清空已修记录
            </Button>
          </div>
        </div>

        {pendingConfirm && (
          <div
            role="region"
            aria-label="操作确认"
            data-testid="degree-confirm-bar"
            className="flex flex-wrap items-center justify-between gap-2.5 rounded-lg border border-caution/60 bg-caution-soft/70 px-3 py-2.5 text-xs text-foreground"
          >
            <div className="flex min-w-0 flex-1 items-start gap-2">
              <AlertTriangle
                className="mt-0.5 size-4 shrink-0 text-caution-foreground"
                aria-hidden="true"
              />
              <p className="leading-relaxed">
                {pendingConfirm === "clear"
                  ? `确认清空当前已勾选的 ${state.completedCodes.length} 门已修记录？清空后仍可通过提示条撤销。`
                  : `当前已有 ${state.completedCodes.length} 门已修记录，载入示例档案将替换当前主修/副修及已修课程（可撤销）。`}
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => setPendingConfirm(null)}
                className="h-7 px-2.5 text-xs"
              >
                取消
              </Button>
              <Button
                type="button"
                size="sm"
                onClick={pendingConfirm === "clear" ? applyClearCompleted : applyDemoPreset}
                className="h-7 px-2.5 text-xs"
              >
                {pendingConfirm === "clear" ? "确认清空" : "确认载入示例"}
              </Button>
            </div>
          </div>
        )}

        {/* 专业与副修选择器 */}
        <div className="space-y-2.5 border-b border-border/70 pb-4">
          <div className="grid grid-cols-1 gap-3 @lg:grid-cols-2">
            <label className="flex min-w-0 flex-col gap-1.5">
              <span className="truncate text-xs font-medium text-muted-foreground">
                主修方案 <span lang="en">Major Programme</span>
              </span>
              <div className="relative">
                <select
                  value={majorPlan.id}
                  onChange={(e) => {
                    setPendingConfirm(null);
                    setState((prev) => ({ ...prev, majorId: e.target.value }));
                  }}
                  className="h-9 w-full min-w-0 cursor-pointer appearance-none rounded-lg border border-input bg-background pl-3 pr-8 text-sm text-foreground shadow-2xs transition-colors hover:border-ring/60 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
                >
                  {MAJOR_PLANS.map((m) => (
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
                  onChange={(e) => {
                    setPendingConfirm(null);
                    setState((prev) => ({ ...prev, minorId: e.target.value }));
                  }}
                  className="h-9 w-full min-w-0 cursor-pointer appearance-none rounded-lg border border-input bg-background pl-3 pr-8 text-sm text-foreground shadow-2xs transition-colors hover:border-ring/60 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
                >
                  {MINOR_PLANS.map((m) => (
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

          <p
            data-testid="degree-coverage-scope"
            className="flex items-start gap-1.5 text-xs leading-relaxed text-muted-foreground"
          >
            <Info className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
            <span>
              方案收录范围：当前已录入 {MAJOR_PLANS.length} 个主修方案与 {CURATED_MINOR_COUNT}{" "}
              个副修方案（CSE、经济学-商务、经济学-科学荣誉；城市管理副修），其余学院专业暂未收录。
            </span>
          </p>
        </div>

        {/* 总修读进度条与待修规划摘要 */}
        <div className="space-y-3 rounded-xl border border-border/70 bg-muted/40 p-3.5 sm:p-4">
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
              <span aria-hidden="true" className="size-2.5 rounded-sm bg-primary" />
              已修完成（点击课程切换）
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span aria-hidden="true" className="size-2.5 rounded-sm bg-caution" />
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

          {/* 待修规划摘要与一键复制 */}
          <div
            data-testid="remaining-plan-summary"
            className="space-y-2 rounded-lg border border-border/80 bg-card/85 p-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-foreground">
                  {remainingBreakdown.remainingModules.length > 0
                    ? `待修规划摘要（${remainingBreakdown.remainingModules.length + ruleUnmetOnlyModules.length} 个待完成模块）`
                    : ruleUnmetOnlyModules.length > 0
                      ? `待修规划摘要（${ruleUnmetOnlyModules.length} 个模块规则未满足）`
                      : "待修规划摘要（已达全部修读要求）"}
                </p>
                <p className="text-xs text-muted-foreground">
                  {remainingBreakdown.remainingModules.length > 0
                    ? "按模块汇总剩余学分、规则要求与待选课程，便于下学期选课规划。"
                    : ruleUnmetOnlyModules.length > 0
                      ? "以下模块学分已达标，但仍须补齐或核对组合/程度要求。"
                      : "所选方案各模块学分与规则要求均已满足，可复制摘要留存。"}
                </p>
              </div>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => void handleCopyRemainingSummary()}
                className="h-8 shrink-0 gap-1.5 text-xs"
              >
                {copyStatus === "copied" ? (
                  <>
                    <ClipboardCheck className="size-3.5 text-primary" aria-hidden="true" />
                    已复制清单
                  </>
                ) : (
                  <>
                    <ClipboardCopy className="size-3.5" aria-hidden="true" />
                    {copyStatus === "error" ? "复制失败，重试" : "复制待修清单"}
                  </>
                )}
              </Button>
            </div>

            {(remainingBreakdown.remainingModules.length > 0 ||
              ruleUnmetOnlyModules.length > 0) && (
              <ul className="grid grid-cols-1 gap-2 @md:grid-cols-2">
                {remainingBreakdown.remainingModules.map((item) => (
                  <li
                    key={item.id}
                    className="rounded-lg border border-border/70 bg-background/70 px-2.5 py-2 text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <span className="font-medium text-foreground">{item.label}</span>
                      <span className="rounded-full bg-caution-soft px-2 py-0.5 text-[11px] font-medium tabular-nums text-caution-foreground">
                        还差 {item.needCredits} 学分 · 约 {item.needCourses} 门
                      </span>
                    </div>
                    {item.planCredits > 0 && (
                      <p className="mt-1 text-[11px] tabular-nums text-muted-foreground">
                        本学期已拟选 +{item.planCredits} 学分，拟选后仍差{" "}
                        <span className="font-medium text-foreground">
                          {item.remainingAfterPlanned}
                        </span>{" "}
                        学分
                      </p>
                    )}
                    {item.suggestedCourses.length > 0 && (
                      <p className="mt-1 text-[11px] text-muted-foreground">
                        待选参考：
                        <span className="font-medium text-foreground/90">
                          {item.suggestedCourses.join(" · ")}
                        </span>
                      </p>
                    )}
                  </li>
                ))}
                {ruleUnmetOnlyModules.map((mod) => {
                  const evaluation =
                    ruleEvaluationsByModuleId.get(mod.id) ?? DEFAULT_RULE_EVALUATION;
                  return (
                    <li
                      key={`${mod.id}-rule-gap`}
                      className="rounded-lg border border-caution/60 bg-caution-soft/45 px-2.5 py-2 text-xs"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-1.5">
                        <span className="font-medium text-foreground">{mod.label}</span>
                        <span className="rounded-full bg-caution-soft px-2 py-0.5 text-[11px] font-medium text-caution-foreground">
                          {evaluation.needsManualVerification ? "请核对规则" : "规则未满足"}
                        </span>
                      </div>
                      {evaluation.unmetChecks.length > 0 ? (
                        <ul className="mt-1 space-y-0.5 text-[11px] text-caution-foreground">
                          {evaluation.unmetChecks.map((check) => (
                            <li key={check.label}>
                              • {check.label}（{check.detail}）
                            </li>
                          ))}
                        </ul>
                      ) : (
                        mod.ruleHint && (
                          <p className="mt-1 text-[11px] text-caution-foreground">{mod.ruleHint}</p>
                        )
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          {plannedCourseMatch.unmatchedCodes.length > 0 && (
            <div
              data-testid="unmatched-planned-courses"
              className="space-y-1.5 rounded-lg border border-border/80 bg-background/70 px-3 py-2 text-xs"
            >
              <p className="font-medium text-foreground">
                {plannedCourseMatch.matchedCodes.length === 0
                  ? `当前课表中的 ${plannedCourseMatch.unmatchedCodes.length} 门课程未在所选方案内列出，未计入本学期拟选学分：`
                  : `课表中另有 ${plannedCourseMatch.unmatchedCodes.length} 门课程未在所选方案内列出，未计入以上拟选学分（可能属通识或自由选修）：`}
              </p>
              <div className="flex flex-wrap items-center gap-1.5">
                {plannedCourseMatch.unmatchedCodes.map((code) => (
                  <span
                    key={code}
                    className="rounded-md border border-border bg-muted px-1.5 py-0.5 text-[11px] font-medium tabular-nums text-foreground"
                  >
                    {code}
                  </span>
                ))}
              </div>
            </div>
          )}

          <p className="text-xs text-muted-foreground">
            依所选培养方案估算，只统计方案内列出的课程，并非学校官方学位审核结果。
          </p>
        </div>

        {/* 快捷筛选与分模块展开/收起控制 */}
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div
              role="group"
              aria-label="课程修读状态筛选"
              className="flex flex-wrap items-center gap-1.5"
            >
              {FILTER_OPTIONS.map((option, index) => {
                const active = requirementFilter === option.id;
                const count =
                  option.id === "all"
                    ? filterCounts.all
                    : option.id === "remaining"
                      ? filterCounts.remaining
                      : filterCounts.completed;
                return (
                  <button
                    key={option.id}
                    ref={(el) => {
                      filterButtonRefs.current[index] = el;
                    }}
                    type="button"
                    aria-pressed={active}
                    onClick={() => handleFilterSelect(option.id)}
                    onKeyDown={(e) => handleFilterKeyDown(e, index)}
                    className={cn(
                      "inline-flex min-h-8 cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
                      active
                        ? "border-primary bg-primary text-primary-foreground shadow-2xs"
                        : "border-input bg-background text-foreground hover:border-ring/60 hover:bg-accent/60",
                    )}
                  >
                    <span>{option.label}</span>{" "}
                    <span
                      className={cn(
                        "rounded-full px-1.5 py-0.25 text-[11px] font-semibold tabular-nums",
                        active
                          ? "bg-primary-foreground/20 text-primary-foreground"
                          : "bg-muted text-muted-foreground",
                      )}
                    >
                      {count}
                    </span>
                  </button>
                );
              })}
            </div>

            {filteredModules.length > 1 && (
              <div className="flex items-center gap-2">
                <span className="text-xs font-medium tabular-nums text-muted-foreground">
                  培养方案模块（{filteredModules.length}）
                </span>
                <button
                  type="button"
                  onClick={toggleAllModules}
                  className="inline-flex min-h-8 cursor-pointer items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-primary transition-colors hover:bg-accent focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
                >
                  {allExpanded ? (
                    <>
                      <ChevronsDownUp className="size-3.5" aria-hidden="true" />
                      全部收起
                    </>
                  ) : (
                    <>
                      <ChevronsUpDown className="size-3.5" aria-hidden="true" />
                      全部展开
                    </>
                  )}
                </button>
              </div>
            )}
          </div>

          {filteredModules.length === 0 ? (
            <div
              data-testid="degree-filter-empty"
              className="flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-border bg-background/50 px-4 py-8 text-center"
            >
              <p className="text-sm font-medium text-foreground">
                {requirementFilter === "completed"
                  ? "尚未标记任何已修课程"
                  : "当前所选方案的待修要求已全部满足"}
              </p>
              <p className="text-xs text-muted-foreground">
                {requirementFilter === "completed"
                  ? "切换到「全部」后点击课程卡片，或载入示例档案查看修读进度。"
                  : "所有培养方案模块均已达到学分要求，可切换至「全部」或「已修」复查课程。"}
              </p>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => handleFilterSelect("all")}
                className="mt-1 h-8 text-xs"
              >
                查看全部课程
              </Button>
            </div>
          ) : (
            filteredModules.map((mod) => {
              const open = isModuleExpanded(mod.id, mod.needCredits);
              const panelId = `degree-module-panel-${mod.id}`;
              const ruleEval = ruleEvaluationsByModuleId.get(mod.id) ?? DEFAULT_RULE_EVALUATION;
              const creditsMet = mod.needCredits === 0;
              const fullyComplete =
                creditsMet && ruleEval.satisfied && !ruleEval.needsManualVerification;
              const badgeLabel = !creditsMet
                ? `还差 ${mod.needCredits} 学分（约 ${mod.needCourses} 门课）`
                : ruleEval.needsManualVerification
                  ? "学分已满 · 请核对规则"
                  : !ruleEval.satisfied
                    ? "学分已满 · 规则未满足"
                    : "已达修读要求";
              return (
                <div
                  key={mod.id}
                  data-testid={`degree-module-${mod.id}`}
                  className="rounded-xl border border-border bg-background/45 p-3.5 transition-colors sm:p-4"
                >
                  <div className="mb-2.5 flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <h3 className="font-display text-sm font-semibold text-foreground">
                        {mod.label}
                      </h3>
                      <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs tabular-nums text-muted-foreground">
                        <span>
                          已修{" "}
                          <strong className="font-semibold text-foreground">
                            {mod.doneCredits}
                          </strong>{" "}
                          / {mod.requiredCredits} 学分
                        </span>
                        <span
                          className={cn(
                            mod.planCredits > 0
                              ? "font-medium text-caution-foreground"
                              : "text-muted-foreground",
                          )}
                        >
                          拟选 {mod.planCredits > 0 ? `+${mod.planCredits}` : "0"} 学分
                        </span>
                        <span>
                          待修{" "}
                          <strong className="font-semibold text-foreground">
                            {mod.needCredits}
                          </strong>{" "}
                          学分
                        </span>
                        <span className="font-semibold text-primary">{mod.completionPct}%</span>
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-1.5">
                      <span
                        data-testid={`degree-module-badge-${mod.id}`}
                        className={cn(
                          "rounded-full px-2.5 py-0.5 text-xs font-medium tabular-nums",
                          fullyComplete
                            ? "border border-primary/25 bg-primary/10 text-primary"
                            : "bg-caution-soft text-caution-foreground",
                        )}
                      >
                        {badgeLabel}
                      </span>
                      <button
                        type="button"
                        aria-expanded={open}
                        aria-controls={panelId}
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
                    aria-valuetext={`已修 ${mod.doneCredits} / ${mod.requiredCredits} 学分${mod.planCredits > 0 ? `，拟选 ${mod.planCredits} 学分` : ""}，完成 ${mod.completionPct}%`}
                    className="mb-3 flex h-2.5 w-full overflow-hidden rounded-full bg-border/60"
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

                  {mod.ruleHint && (
                    <div
                      className={cn(
                        "mb-3 space-y-1 rounded-lg border px-2.5 py-1.5 text-xs leading-relaxed",
                        creditsMet && !fullyComplete
                          ? "border-caution/60 bg-caution-soft/60 text-foreground"
                          : "border-border/80 bg-muted/50 text-foreground/90",
                      )}
                    >
                      <div className="flex items-start gap-1.5">
                        {creditsMet && !fullyComplete ? (
                          <AlertTriangle
                            className="mt-0.5 size-3.5 shrink-0 text-caution-foreground"
                            aria-hidden="true"
                          />
                        ) : (
                          <Info
                            className="mt-0.5 size-3.5 shrink-0 text-primary"
                            aria-hidden="true"
                          />
                        )}
                        <span>
                          <span className="font-medium text-foreground">规则提示：</span>
                          {mod.ruleHint}
                        </span>
                      </div>
                      {ruleEval.unmetChecks.length > 0 && (creditsMet || mod.doneCredits > 0) && (
                        <ul
                          data-testid={`degree-module-unmet-rules-${mod.id}`}
                          className="space-y-0.5 pl-5 text-[11px] text-caution-foreground"
                        >
                          {ruleEval.unmetChecks.map((check) => (
                            <li key={check.label}>
                              未满足：{check.label}（{check.detail}）
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  )}

                  {open && (
                    <div id={panelId} className="grid grid-cols-1 gap-2 @md:grid-cols-2">
                      {mod.visibleCourses.map((entry) => {
                        const { course, status, equivalentLabel } = entry;
                        const isDone = status === "completed";
                        const isPlanned = status === "planned";

                        return (
                          <button
                            key={course.code}
                            type="button"
                            aria-pressed={isDone}
                            onClick={() => toggleCourseCompleted(course, mod.listedCodes)}
                            className={cn(
                              "flex min-h-14 cursor-pointer items-start justify-between gap-2.5 rounded-lg border px-3 py-2.5 text-left text-xs transition-all focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
                              isDone
                                ? "border-primary bg-primary/10 text-foreground shadow-2xs"
                                : isPlanned
                                  ? "border-caution bg-caution-soft text-foreground shadow-2xs"
                                  : "border-input bg-card text-foreground hover:border-ring/60 hover:bg-accent/50",
                            )}
                          >
                            <div className="min-w-0 flex-1 space-y-0.5">
                              <div className="font-semibold tabular-nums">
                                {course.code}{" "}
                                <span className="font-normal text-muted-foreground">
                                  · {course.credits} 学分
                                </span>
                              </div>
                              <div className="truncate text-xs font-medium text-foreground/95">
                                {course.nameZh}
                              </div>
                              <div className="truncate text-[11px] text-muted-foreground">
                                <span lang="en">{course.nameEn}</span>
                              </div>
                              {(course.note || equivalentLabel) && (
                                <div className="flex flex-wrap items-center gap-1 pt-1">
                                  {course.note && (
                                    <span className="inline-flex items-center rounded-md border border-border bg-muted/80 px-1.5 py-0.5 text-[11px] font-medium text-foreground/90">
                                      {course.note}
                                    </span>
                                  )}
                                  {equivalentLabel && (
                                    <span className="inline-flex items-center rounded-md border border-border bg-background/80 px-1.5 py-0.5 text-[11px] text-muted-foreground">
                                      {equivalentLabel}
                                    </span>
                                  )}
                                </div>
                              )}
                            </div>

                            <span
                              className={cn(
                                "mt-0.5 inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-medium",
                                isDone
                                  ? "bg-primary text-primary-foreground"
                                  : isPlanned
                                    ? "bg-caution text-background"
                                    : "bg-secondary text-secondary-foreground",
                              )}
                            >
                              {isDone && <Check className="size-3" aria-hidden="true" />}
                              {isPlanned && <CalendarDays className="size-3" aria-hidden="true" />}
                              {isDone ? "已修" : isPlanned ? "拟选" : "未修"}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </section>
    );
  },
);
