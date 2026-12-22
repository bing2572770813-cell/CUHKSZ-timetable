import type { CourseRequirementItem } from "./degreeRequirements";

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

/**
 * Canonical pure credit progress calculator shared by overall degree summary and per-module stats.
 * Completed courses take precedence over planned courses so credits are never double-counted.
 */
export function calculateCreditProgress(
  courses: readonly CourseRequirementItem[],
  completedSet: ReadonlySet<string>,
  plannedSet: ReadonlySet<string>,
  requiredCredits: number,
  creditsPerCourse = 3,
): CreditProgress {
  let completedCredits = 0;
  let plannedCredits = 0;

  for (const course of courses) {
    const code = course.code.toUpperCase();
    if (completedSet.has(code)) {
      completedCredits += course.credits;
    } else if (plannedSet.has(code)) {
      plannedCredits += course.credits;
    }
  }

  const targetCredits = Math.max(1, requiredCredits);
  const completedPct = Math.min(100, (completedCredits / targetCredits) * 100);
  const plannedPct = Math.min(100 - completedPct, (plannedCredits / targetCredits) * 100);
  const remainingCredits = Math.max(0, requiredCredits - completedCredits);
  const remainingAfterPlanned = Math.max(0, requiredCredits - completedCredits - plannedCredits);
  const perCourse = creditsPerCourse > 0 ? creditsPerCourse : 3;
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
