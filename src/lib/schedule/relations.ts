import { isCourseMap, type Course, type CourseLookup } from "./types";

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

export interface CourseRelations {
  readonly code: string;
  readonly exclusions: readonly string[];
  readonly prerequisites: readonly string[];
}

export interface CourseRelationIndex {
  readonly getExclusions: (code: string) => readonly string[];
  readonly getPrerequisites: (code: string) => readonly string[];
  readonly getRelations: (code: string) => CourseRelations;
  readonly areMutuallyExclusive: (codeA: string, codeB: string) => boolean;
  readonly hasPrerequisite: (code: string, prereqCode: string) => boolean;
}

const EMPTY_CODES: readonly string[] = Object.freeze([]);
const relationIndexCache = new WeakMap<object, CourseRelationIndex>();

function compareCodes(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** Normalizes a course code for deterministic relation lookups; returns "" for blank/malformed values. */
export function normalizeCourseCode(code: string): string {
  if (typeof code !== "string") return "";
  const trimmed = code.trim();
  return trimmed.length === 0 ? "" : trimmed.toUpperCase();
}

function addDirectedRelation(map: Map<string, Set<string>>, source: string, target: string): void {
  if (source === "" || target === "" || source === target) return;
  let set = map.get(source);
  if (!set) {
    set = new Set<string>();
    map.set(source, set);
  }
  set.add(target);
}

function freezeSortedLists(sets: Map<string, Set<string>>): Map<string, readonly string[]> {
  const lists = new Map<string, readonly string[]>();
  for (const [code, related] of sets) {
    lists.set(code, Object.freeze(Array.from(related).sort(compareCodes)));
  }
  return lists;
}

/**
 * Builds a pre-indexed, deduplicated relation lookup for a course catalog in a single O(n) pass.
 * Exclusions are indexed symmetrically; prerequisites are indexed directionally; malformed,
 * empty, duplicate, and self-referential codes are stripped.
 */
export function buildCourseRelationIndex(courses: CourseLookup): CourseRelationIndex {
  const exclusionSets = new Map<string, Set<string>>();
  const prerequisiteSets = new Map<string, Set<string>>();
  const iterable = isCourseMap(courses) ? courses.values() : courses;

  for (const course of iterable) {
    const code = normalizeCourseCode(course.code);
    if (code === "") continue;

    if (Array.isArray(course.exclusions)) {
      for (const rawExclusion of course.exclusions) {
        const excluded = normalizeCourseCode(rawExclusion);
        if (excluded === "" || excluded === code) continue;
        addDirectedRelation(exclusionSets, code, excluded);
        addDirectedRelation(exclusionSets, excluded, code);
      }
    }

    if (Array.isArray(course.prerequisites)) {
      for (const rawPrerequisite of course.prerequisites) {
        const prerequisite = normalizeCourseCode(rawPrerequisite);
        if (prerequisite === "" || prerequisite === code) continue;
        addDirectedRelation(prerequisiteSets, code, prerequisite);
      }
    }
  }

  const exclusionsByCode = freezeSortedLists(exclusionSets);
  const prerequisitesByCode = freezeSortedLists(prerequisiteSets);

  const getExclusions = (code: string): readonly string[] => {
    const normalized = normalizeCourseCode(code);
    if (normalized === "") return EMPTY_CODES;
    return exclusionsByCode.get(normalized) ?? EMPTY_CODES;
  };

  const getPrerequisites = (code: string): readonly string[] => {
    const normalized = normalizeCourseCode(code);
    if (normalized === "") return EMPTY_CODES;
    return prerequisitesByCode.get(normalized) ?? EMPTY_CODES;
  };

  const getRelations = (code: string): CourseRelations => {
    const normalized = normalizeCourseCode(code);
    if (normalized === "") {
      return { code: "", exclusions: EMPTY_CODES, prerequisites: EMPTY_CODES };
    }
    return {
      code: normalized,
      exclusions: exclusionsByCode.get(normalized) ?? EMPTY_CODES,
      prerequisites: prerequisitesByCode.get(normalized) ?? EMPTY_CODES,
    };
  };

  const areMutuallyExclusive = (codeA: string, codeB: string): boolean => {
    const a = normalizeCourseCode(codeA);
    const b = normalizeCourseCode(codeB);
    if (a === "" || b === "" || a === b) return false;
    return exclusionSets.get(a)?.has(b) ?? false;
  };

  const hasPrerequisite = (code: string, prereqCode: string): boolean => {
    const normalizedCode = normalizeCourseCode(code);
    const normalizedPrereq = normalizeCourseCode(prereqCode);
    if (normalizedCode === "" || normalizedPrereq === "" || normalizedCode === normalizedPrereq) {
      return false;
    }
    return prerequisiteSets.get(normalizedCode)?.has(normalizedPrereq) ?? false;
  };

  return {
    getExclusions,
    getPrerequisites,
    getRelations,
    areMutuallyExclusive,
    hasPrerequisite,
  };
}

/**
 * Returns a WeakMap-memoized CourseRelationIndex for the given catalog reference,
 * avoiding O(n) rescans across repeated hover, filter, and selection queries.
 */
export function getCourseRelationIndex(courses: CourseLookup): CourseRelationIndex {
  const cached = relationIndexCache.get(courses);
  if (cached) return cached;
  const built = buildCourseRelationIndex(courses);
  relationIndexCache.set(courses, built);
  return built;
}

/** Invalidates the memoized CourseRelationIndex for a mutated catalog reference. */
export function invalidateCourseRelationIndex(courses: CourseLookup): void {
  relationIndexCache.delete(courses);
}

/** O(1) memoized lookup of sorted, deduplicated exclusion codes for a course. */
export function getCourseExclusions(courses: CourseLookup, code: string): readonly string[] {
  return getCourseRelationIndex(courses).getExclusions(code);
}

/** O(1) memoized lookup of sorted, deduplicated prerequisite codes for a course. */
export function getCoursePrerequisites(courses: CourseLookup, code: string): readonly string[] {
  return getCourseRelationIndex(courses).getPrerequisites(code);
}

/** O(1) memoized lookup of both exclusions and prerequisites for a course. */
export function getCourseRelations(courses: CourseLookup, code: string): CourseRelations {
  return getCourseRelationIndex(courses).getRelations(code);
}

/** O(1) memoized check whether two course codes are mutually exclusive in the catalog. */
export function areCoursesMutuallyExclusive(
  courses: CourseLookup,
  codeA: string,
  codeB: string,
): boolean {
  return getCourseRelationIndex(courses).areMutuallyExclusive(codeA, codeB);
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

  invalidateCourseRelationIndex(courses);
}
