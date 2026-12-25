import type { CourseRequirementItem, ModuleRule, ProgramPlan } from "./degreeRequirements";

export interface CreditProgress {
  completedCredits: number;
  plannedCredits: number;
  targetCredits: number;
  remainingCredits: number;
  remainingAfterPlanned: number;
  estimatedRemainingCourses: number;
  completedPct: number;
  plannedPct: number;
}

export interface ModuleProgressStat extends ModuleRule {
  doneCredits: number;
  planCredits: number;
  donePct: number;
  planPct: number;
  needCredits: number;
  needCourses: number;
  courses: CourseRequirementItem[];
}

export interface ProgramProgressResult {
  summary: CreditProgress;
  moduleStats: ModuleProgressStat[];
}

export type CourseProgressStatus = "completed" | "planned" | "none";

export type RequirementFilter = "all" | "remaining" | "completed";

export interface CourseProgressEntry {
  course: CourseRequirementItem;
  status: CourseProgressStatus;
  equivalentLabel: string | null;
}

export interface EnrichedModuleProgress extends ModuleProgressStat {
  listedCodes: ReadonlySet<string>;
  courseEntries: CourseProgressEntry[];
  completedCount: number;
  plannedCount: number;
  unmetCount: number;
  remainingAfterPlanned: number;
  completionPct: number;
}

export interface FilteredModuleProgress extends EnrichedModuleProgress {
  visibleCourses: CourseProgressEntry[];
}

export interface RequirementFilterCounts {
  all: number;
  remaining: number;
  completed: number;
  remainingModules: number;
  completedModules: number;
}

export interface RemainingModuleSummary {
  id: ModuleProgressStat["id"];
  label: string;
  doneCredits: number;
  planCredits: number;
  requiredCredits: number;
  needCredits: number;
  remainingAfterPlanned: number;
  needCourses: number;
  ruleHint: string | undefined;
  suggestedCourses: string[];
}

export interface RemainingPlanSummary {
  programNames: string[];
  completedCredits: number;
  plannedCredits: number;
  targetCredits: number;
  remainingCredits: number;
  remainingAfterPlanned: number;
  estimatedRemainingCourses: number;
  remainingModules: RemainingModuleSummary[];
}

export function normalizeCourseCode(code: string): string {
  return code.trim().toUpperCase();
}

function normalizeCodeSet(codes: ReadonlySet<string>): Set<string> {
  const normalized = new Set<string>();
  for (const code of codes) {
    const clean = normalizeCourseCode(code);
    if (clean) normalized.add(clean);
  }
  return normalized;
}

function getCourseEquivalenceGroup(course: CourseRequirementItem): string[] {
  const primary = normalizeCourseCode(course.code);
  const group: string[] = primary ? [primary] : [];
  if (course.equivalentCodes) {
    for (const eq of course.equivalentCodes) {
      const clean = normalizeCourseCode(eq);
      if (clean && !group.includes(clean)) {
        group.push(clean);
      }
    }
  }
  return group;
}

function sanitizeCredits(credits: number): number {
  return Number.isFinite(credits) && credits > 0 ? credits : 0;
}

function buildProgressMetrics(
  completedCredits: number,
  plannedCredits: number,
  requiredCredits: number,
  creditsPerCourse = 3,
): CreditProgress {
  const safeRequired = Number.isFinite(requiredCredits) ? Math.max(0, requiredCredits) : 0;
  const targetCredits = Math.max(1, safeRequired);
  const completedPct = Math.min(100, (completedCredits / targetCredits) * 100);
  const plannedPct = Math.min(100 - completedPct, (plannedCredits / targetCredits) * 100);
  const remainingCredits = Math.max(0, safeRequired - completedCredits);
  const remainingAfterPlanned = Math.max(0, safeRequired - completedCredits - plannedCredits);
  const perCourse =
    Number.isFinite(creditsPerCourse) && creditsPerCourse > 0 ? creditsPerCourse : 3;
  const estimatedRemainingCourses = Math.ceil(remainingCredits / perCourse);

  return {
    completedCredits,
    plannedCredits,
    targetCredits,
    remainingCredits,
    remainingAfterPlanned,
    estimatedRemainingCourses,
    completedPct,
    plannedPct,
  };
}

function accumulateCourseCredits(
  courses: readonly CourseRequirementItem[],
  completed: ReadonlySet<string>,
  planned: ReadonlySet<string>,
  claimedCodes: Set<string>,
): { completedCredits: number; plannedCredits: number } {
  let completedCredits = 0;
  let plannedCredits = 0;

  for (const course of courses) {
    const group = getCourseEquivalenceGroup(course);
    if (group.length === 0) continue;

    // Skip if this course or any equivalent in its group has already been credited.
    if (group.some((code) => claimedCodes.has(code))) continue;

    const credits = sanitizeCredits(course.credits);
    if (group.some((code) => completed.has(code))) {
      completedCredits += credits;
      for (const code of group) claimedCodes.add(code);
    } else if (group.some((code) => planned.has(code))) {
      plannedCredits += credits;
      for (const code of group) claimedCodes.add(code);
    }
  }

  return { completedCredits, plannedCredits };
}

/**
 * Canonical pure credit progress calculator shared by overall degree summary and per-module stats.
 * - Normalizes course codes (trim + uppercase).
 * - Deduplicates repeated course codes and mutually-exclusive/equivalent course groups.
 * - Completed courses always take precedence over planned courses across an equivalence group.
 */
export function calculateCreditProgress(
  courses: readonly CourseRequirementItem[],
  completedSet: ReadonlySet<string>,
  plannedSet: ReadonlySet<string>,
  requiredCredits: number,
  creditsPerCourse = 3,
): CreditProgress {
  const completed = normalizeCodeSet(completedSet);
  const planned = normalizeCodeSet(plannedSet);
  const claimedCodes = new Set<string>();

  const { completedCredits, plannedCredits } = accumulateCourseCredits(
    courses,
    completed,
    planned,
    claimedCodes,
  );

  return buildProgressMetrics(completedCredits, plannedCredits, requiredCredits, creditsPerCourse);
}

/**
 * Computes per-module stats and overall degree summary across one or more ProgramPlans (e.g. major + minor).
 * - Each module's contribution to the overall total is capped at its own `requiredCredits` so excess
 *   electives in one module cannot offset unsatisfied core/school-package requirements in another.
 * - Tracks globally claimed course/equivalence codes across modules so a course listed in multiple
 *   requirement groups or across major & minor is never double-counted in the overall total.
 */
export function calculateProgramProgress(
  plans: readonly ProgramPlan[],
  completedSet: ReadonlySet<string>,
  plannedSet: ReadonlySet<string>,
): ProgramProgressResult {
  const completed = normalizeCodeSet(completedSet);
  const planned = normalizeCodeSet(plannedSet);

  const moduleStats: ModuleProgressStat[] = [];
  const globallyClaimedCodes = new Set<string>();

  let totalRequired = 0;
  let cappedCompletedTotal = 0;
  let cappedPlannedTotal = 0;

  for (const plan of plans) {
    const planRequired =
      Number.isFinite(plan.schemeCreditsRequired) && plan.schemeCreditsRequired > 0
        ? plan.schemeCreditsRequired
        : 0;
    totalRequired += planRequired;

    if (plan.modules.length === 0) {
      if (plan.courses.length > 0 && planRequired > 0) {
        const { completedCredits, plannedCredits } = accumulateCourseCredits(
          plan.courses,
          completed,
          planned,
          globallyClaimedCodes,
        );
        const effCompleted = Math.min(completedCredits, planRequired);
        const remainingCap = Math.max(0, planRequired - effCompleted);
        const effPlanned = Math.min(plannedCredits, remainingCap);
        cappedCompletedTotal += effCompleted;
        cappedPlannedTotal += effPlanned;
      }
      continue;
    }

    for (const mod of plan.modules) {
      const modCourses = plan.courses.filter((c) => c.category === mod.id);
      const progress = calculateCreditProgress(
        modCourses,
        completed,
        planned,
        mod.requiredCredits,
        mod.estimatedCourseCredits || 3,
      );

      moduleStats.push({
        ...mod,
        doneCredits: progress.completedCredits,
        planCredits: progress.plannedCredits,
        donePct: progress.completedPct,
        planPct: progress.plannedPct,
        needCredits: progress.remainingCredits,
        needCourses: progress.estimatedRemainingCourses,
        courses: modCourses,
      });

      const modCap =
        Number.isFinite(mod.requiredCredits) && mod.requiredCredits > 0 ? mod.requiredCredits : 0;
      const { completedCredits, plannedCredits } = accumulateCourseCredits(
        modCourses,
        completed,
        planned,
        globallyClaimedCodes,
      );
      const effCompleted = Math.min(completedCredits, modCap);
      const remainingCap = Math.max(0, modCap - effCompleted);
      const effPlanned = Math.min(plannedCredits, remainingCap);

      cappedCompletedTotal += effCompleted;
      cappedPlannedTotal += effPlanned;
    }
  }

  const summary = buildProgressMetrics(cappedCompletedTotal, cappedPlannedTotal, totalRequired, 3);

  return { summary, moduleStats };
}

/**
 * Determines a single course card's UI status ("completed" | "planned" | "none") in a way that
 * stays consistent with equivalent/cross-listed courses:
 * - Direct match in `completedSet` -> "completed".
 * - Unlisted equivalent code in `completedSet` (e.g. DDA3020H satisfying DDA3020) -> "completed".
 * - If any equivalent code is already completed, this card is not shown as "planned" (prevents
 *   misleading "+planned" badges on already-satisfied mutually-exclusive alternatives).
 * - Direct match or unlisted equivalent code in `plannedSet` -> "planned".
 */
export function getCourseProgressStatus(
  course: CourseRequirementItem,
  completedSet: ReadonlySet<string>,
  plannedSet: ReadonlySet<string>,
  listedCodesInModule: ReadonlySet<string>,
): CourseProgressStatus {
  const primary = normalizeCourseCode(course.code);
  if (!primary) return "none";

  const equivalents = (course.equivalentCodes ?? [])
    .map(normalizeCourseCode)
    .filter((code) => code && code !== primary);
  const unlistedEquivalents = equivalents.filter((code) => !listedCodesInModule.has(code));

  if (completedSet.has(primary) || unlistedEquivalents.some((code) => completedSet.has(code))) {
    return "completed";
  }

  // If a listed mutually-exclusive alternative is already completed, this course cannot add planned credits.
  if (equivalents.some((code) => completedSet.has(code))) {
    return "none";
  }

  if (plannedSet.has(primary) || unlistedEquivalents.some((code) => plannedSet.has(code))) {
    return "planned";
  }

  return "none";
}

function formatEquivalentHint(course: CourseRequirementItem): string | null {
  if (!course.equivalentCodes || course.equivalentCodes.length === 0) return null;
  const noteText = course.note ?? "";
  const unmentioned = course.equivalentCodes
    .map(normalizeCourseCode)
    .filter((code) => code && !noteText.toUpperCase().includes(code));
  if (unmentioned.length === 0) return null;
  return `等效 ${unmentioned.join(" / ")}`;
}

/**
 * Enriches module stats with precomputed per-course statuses, counts, and remaining-after-planned
 * metrics so filter toggles do not recompute course matching.
 */
export function enrichModuleStats(
  moduleStats: readonly ModuleProgressStat[],
  completedSet: ReadonlySet<string>,
  plannedSet: ReadonlySet<string>,
): EnrichedModuleProgress[] {
  return moduleStats.map((mod) => {
    const listedCodes = new Set(mod.courses.map((course) => normalizeCourseCode(course.code)));
    let completedCount = 0;
    let plannedCount = 0;
    let unmetCount = 0;

    const courseEntries: CourseProgressEntry[] = mod.courses.map((course) => {
      const status = getCourseProgressStatus(course, completedSet, plannedSet, listedCodes);
      if (status === "completed") completedCount += 1;
      else if (status === "planned") plannedCount += 1;
      else unmetCount += 1;

      return {
        course,
        status,
        equivalentLabel: formatEquivalentHint(course),
      };
    });

    const remainingAfterPlanned = Math.max(
      0,
      mod.requiredCredits - mod.doneCredits - mod.planCredits,
    );

    return {
      ...mod,
      listedCodes,
      courseEntries,
      completedCount,
      plannedCount,
      unmetCount,
      remainingAfterPlanned,
      completionPct: Math.round(mod.donePct),
    };
  });
}

/**
 * Computes course and module counts for each requirement filter tab.
 */
export function getRequirementFilterCounts(
  enrichedModules: readonly EnrichedModuleProgress[],
): RequirementFilterCounts {
  let all = 0;
  let remaining = 0;
  let completed = 0;
  let remainingModules = 0;
  let completedModules = 0;

  for (const mod of enrichedModules) {
    all += mod.courseEntries.length;
    if (mod.needCredits > 0) {
      remainingModules += 1;
      remaining += mod.plannedCount + mod.unmetCount;
    }
    if (mod.completedCount > 0) {
      completedModules += 1;
      completed += mod.completedCount;
    }
  }

  return { all, remaining, completed, remainingModules, completedModules };
}

/**
 * Filters enriched module progress by requirement status without recomputing credit totals.
 */
export function filterModuleProgress(
  enrichedModules: readonly EnrichedModuleProgress[],
  filter: RequirementFilter,
): FilteredModuleProgress[] {
  if (filter === "all") {
    return enrichedModules.map((mod) => ({
      ...mod,
      visibleCourses: mod.courseEntries,
    }));
  }

  const filtered: FilteredModuleProgress[] = [];
  for (const mod of enrichedModules) {
    if (filter === "remaining") {
      if (mod.needCredits <= 0) continue;
      const visibleCourses = mod.courseEntries.filter((entry) => entry.status !== "completed");
      if (visibleCourses.length > 0) {
        filtered.push({ ...mod, visibleCourses });
      }
    } else {
      const visibleCourses = mod.courseEntries.filter((entry) => entry.status === "completed");
      if (visibleCourses.length > 0) {
        filtered.push({ ...mod, visibleCourses });
      }
    }
  }
  return filtered;
}

/**
 * Builds a structured summary of remaining requirement groups for next-semester planning.
 */
export function buildRemainingPlanSummary(
  plans: readonly ProgramPlan[],
  summary: CreditProgress,
  enrichedModules: readonly EnrichedModuleProgress[],
): RemainingPlanSummary {
  const programNames = plans
    .filter((plan) => plan.schemeCreditsRequired > 0)
    .map((plan) => plan.name);

  const remainingModules: RemainingModuleSummary[] = enrichedModules
    .filter((mod) => mod.needCredits > 0)
    .map((mod) => {
      const suggestedCourses = mod.courseEntries
        .filter((entry) => entry.status === "none")
        .slice(0, 6)
        .map((entry) => entry.course.code);

      return {
        id: mod.id,
        label: mod.label,
        doneCredits: mod.doneCredits,
        planCredits: mod.planCredits,
        requiredCredits: mod.requiredCredits,
        needCredits: mod.needCredits,
        remainingAfterPlanned: mod.remainingAfterPlanned,
        needCourses: mod.needCourses,
        ruleHint: mod.ruleHint,
        suggestedCourses,
      };
    });

  return {
    programNames,
    completedCredits: summary.completedCredits,
    plannedCredits: summary.plannedCredits,
    targetCredits: summary.targetCredits,
    remainingCredits: summary.remainingCredits,
    remainingAfterPlanned: summary.remainingAfterPlanned,
    estimatedRemainingCourses: summary.estimatedRemainingCourses,
    remainingModules,
  };
}

/**
 * Formats the remaining requirement breakdown as clean plain text for clipboard copy.
 */
export function formatRemainingSummaryText(breakdown: RemainingPlanSummary): string {
  const lines: string[] = [];
  const header =
    breakdown.programNames.length > 0
      ? `培养方案待修清单：${breakdown.programNames.join(" + ")}`
      : "培养方案待修清单";
  lines.push(header);

  const plannedPart =
    breakdown.plannedCredits > 0 ? `，本学期拟选 +${breakdown.plannedCredits} 学分` : "";
  lines.push(
    `总进度：已修 ${breakdown.completedCredits} / ${breakdown.targetCredits} 学分${plannedPart}，还差 ${breakdown.remainingCredits} 学分（约 ${breakdown.estimatedRemainingCourses} 门课）`,
  );

  if (breakdown.remainingModules.length === 0) {
    lines.push("状态：所选方案学分要求已全部满足。");
    return lines.join("\n");
  }

  lines.push("");
  for (const mod of breakdown.remainingModules) {
    const planText = mod.planCredits > 0 ? `，拟选 +${mod.planCredits} 学分` : "";
    lines.push(
      `- ${mod.label}：已修 ${mod.doneCredits}/${mod.requiredCredits} 学分${planText}，还差 ${mod.needCredits} 学分（约 ${mod.needCourses} 门课）`,
    );
    if (mod.ruleHint) {
      lines.push(`  规则：${mod.ruleHint}`);
    }
    if (mod.suggestedCourses.length > 0) {
      lines.push(`  待选参考：${mod.suggestedCourses.join(", ")}`);
    }
  }

  return lines.join("\n");
}
