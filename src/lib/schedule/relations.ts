import type { Course } from "./types";

/**
 * The course-catalogue dump (courses.ts) has no exclusion/prerequisite columns, so those
 * relations are maintained here by hand. Only pairs the university's own study schemes state
 * outright — taking one exempts the other, so they cannot be taken together — are listed;
 * nothing is inferred from course numbers. Prerequisites stay empty for the same reason: the
 * catalogue does not carry them, and guessing would mislead students.
 */
export const CURATED_EXCLUSIONS: readonly (readonly [string, string])[] = [
  // CSE school package: "CSC1001+1002 或 CSC1003+1004 二選一"
  ["CSC1001", "CSC1003"],
  // "可選 STA2001H" / "可選 DDA3020H"
  ["STA2001", "STA2001H"],
  ["DDA3020", "DDA3020H"],
];

function normalizeCourseCode(code: string): string {
  if (typeof code !== "string") return "";
  const trimmed = code.trim();
  return trimmed.length === 0 ? "" : trimmed.toUpperCase();
}

function appendUniqueExclusion(course: Course, targetCode: string): void {
  const selfCode = normalizeCourseCode(course.code);
  const normalizedTarget = normalizeCourseCode(targetCode);
  if (selfCode === "" || normalizedTarget === "" || selfCode === normalizedTarget) return;

  const seen = new Set<string>();
  const cleaned: string[] = [];
  for (const existing of course.exclusions) {
    const normalized = normalizeCourseCode(existing);
    if (normalized === "" || normalized === selfCode || seen.has(normalized)) continue;
    seen.add(normalized);
    cleaned.push(normalized);
  }
  if (!seen.has(normalizedTarget)) {
    cleaned.push(normalizedTarget);
  }
  course.exclusions.length = 0;
  course.exclusions.push(...cleaned);
}

/** Adds the curated pairs to both sides of each relation, skipping codes the catalogue lacks. */
export function applyCuratedRelations(courses: readonly Course[]): void {
  const byCode = new Map<string, Course[]>();
  for (const course of courses) {
    const normalized = normalizeCourseCode(course.code);
    if (normalized === "") continue;
    let bucket = byCode.get(normalized);
    if (!bucket) {
      bucket = [];
      byCode.set(normalized, bucket);
    }
    bucket.push(course);
  }

  for (const [rawLeft, rawRight] of CURATED_EXCLUSIONS) {
    const leftCode = normalizeCourseCode(rawLeft);
    const rightCode = normalizeCourseCode(rawRight);
    if (leftCode === "" || rightCode === "" || leftCode === rightCode) continue;

    const leftCourses = byCode.get(leftCode);
    const rightCourses = byCode.get(rightCode);
    if (!leftCourses || !rightCourses) continue;

    for (const left of leftCourses) {
      appendUniqueExclusion(left, rightCode);
    }
    for (const right of rightCourses) {
      appendUniqueExclusion(right, leftCode);
    }
  }
}
