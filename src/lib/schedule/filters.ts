import { isUsableMeeting } from "./time";
import type { Course, CourseIndexEntry, Term, TermFilter } from "./types";

export { isUsableMeeting };

export const ALL_FILTER = "全部";

export type LevelFilter = "ALL" | "UG" | "PG";

export interface CourseFilterCriteria {
  readonly query?: string | undefined;
  readonly term?: TermFilter | undefined;
  readonly level?: LevelFilter | undefined;
  readonly school?: string | undefined;
  readonly searchIndex?: ReadonlyMap<string, CourseIndexEntry> | undefined;
}

function isValidTermFilter(value: unknown): value is TermFilter {
  return value === "ALL" || value === "FALL" || value === "SPRING";
}

function isValidLevelFilter(value: unknown): value is LevelFilter {
  return value === "ALL" || value === "UG" || value === "PG";
}

function isCourseObject(value: unknown): value is Course {
  return value !== null && typeof value === "object";
}

export function formatTerm(term: Term): string {
  if (term === "FALL") return "秋季";
  if (term === "SPRING") return "春季";
  return "";
}

export function optionalTermLabel(term: TermFilter): string | undefined {
  if (term === "FALL") return "秋季";
  if (term === "SPRING") return "春季";
  return undefined;
}

/**
 * Splits a free-text query into deduplicated, lowercased tokens once per filter pass.
 * Preserves CJK characters and punctuation verbatim for literal substring matching.
 */
export function normalizeQueryTokens(query: string): string[] {
  if (typeof query !== "string") return [];
  const normalized = query.trim().toLowerCase();
  if (normalized.length === 0) return [];

  const rawTokens = normalized.split(/\s+/);
  if (rawTokens.length === 1) return rawTokens;

  const unique: string[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < rawTokens.length; i += 1) {
    const token = rawTokens[i];
    if (token && !seen.has(token)) {
      seen.add(token);
      unique.push(token);
    }
  }
  return unique;
}

function getCourseInstructorsLower(
  course: Course,
  term: TermFilter,
  indexEntry?: CourseIndexEntry,
): readonly string[] {
  if (indexEntry) {
    return term === "ALL" ? indexEntry.instructorsLower : indexEntry.instructorsLowerByTerm[term];
  }
  if (!Array.isArray(course.sections) || course.sections.length === 0) return [];
  const result: string[] = [];
  for (let i = 0; i < course.sections.length; i += 1) {
    const section = course.sections[i];
    if (!section || typeof section !== "object") continue;
    if (term !== "ALL" && section.term !== term) continue;
    if (typeof section.instructor === "string" && section.instructor.length > 0) {
      result.push(section.instructor.toLowerCase());
    }
  }
  return result;
}

/**
 * Evaluates pre-normalized query tokens against a course's code, name, and instructors.
 * Lowercases unindexed course fields lazily at most once per course across all tokens.
 */
export function matchesCourseQuery(
  course: Course,
  normalizedTokens: readonly string[],
  term: TermFilter = "ALL",
  indexEntry?: CourseIndexEntry,
): boolean {
  if (!isCourseObject(course)) return false;
  if (!Array.isArray(normalizedTokens) || normalizedTokens.length === 0) return true;

  const effectiveTerm: TermFilter = isValidTermFilter(term) ? term : "ALL";
  let codeLower: string | undefined = indexEntry?.codeLower;
  let nameLower: string | undefined = indexEntry?.nameLower;
  let instructorsLower: readonly string[] | undefined;

  for (let i = 0; i < normalizedTokens.length; i += 1) {
    const token = normalizedTokens[i];
    if (typeof token !== "string" || token.length === 0) continue;

    if (codeLower === undefined) {
      codeLower = typeof course.code === "string" ? course.code.toLowerCase() : "";
    }
    if (codeLower.includes(token)) continue;

    if (nameLower === undefined) {
      nameLower = typeof course.name === "string" ? course.name.toLowerCase() : "";
    }
    if (nameLower.includes(token)) continue;

    if (instructorsLower === undefined) {
      instructorsLower = getCourseInstructorsLower(course, effectiveTerm, indexEntry);
    }
    let matchedInstructor = false;
    for (let j = 0; j < instructorsLower.length; j += 1) {
      const instructor = instructorsLower[j];
      if (instructor !== undefined && instructor.includes(token)) {
        matchedInstructor = true;
        break;
      }
    }
    if (!matchedInstructor) return false;
  }

  return true;
}

export function filterCoursesByTermAndLevel(
  courses: readonly Course[],
  term: TermFilter,
  level: LevelFilter,
): Course[] {
  if (!Array.isArray(courses) || courses.length === 0) return [];
  if (!isValidTermFilter(term) || !isValidLevelFilter(level)) return [];

  const matchAllTerms = term === "ALL";
  const matchAllLevels = level === "ALL";
  const result: Course[] = [];

  for (let i = 0; i < courses.length; i += 1) {
    const course = courses[i];
    if (!isCourseObject(course)) continue;
    if (!matchAllLevels && course.level !== level) continue;
    if (!matchAllTerms && (!Array.isArray(course.terms) || !course.terms.includes(term))) {
      continue;
    }
    result.push(course);
  }

  return result;
}

/**
 * Filters courses in a single pass with pre-normalized query tokens and validated options.
 * Preserves input order and never mutates caller arrays, course objects, or criteria.
 */
export function filterCourses(
  courses: readonly Course[],
  criteria?: CourseFilterCriteria,
): Course[] {
  if (!Array.isArray(courses) || courses.length === 0) return [];

  const term: TermFilter = criteria?.term === undefined ? "ALL" : criteria.term;
  const level: LevelFilter = criteria?.level === undefined ? "ALL" : criteria.level;
  if (!isValidTermFilter(term) || !isValidLevelFilter(level)) return [];

  const rawSchool = criteria?.school;
  if (rawSchool !== undefined && typeof rawSchool !== "string") return [];
  const school =
    rawSchool !== undefined && rawSchool.trim().length > 0 && rawSchool !== ALL_FILTER
      ? rawSchool
      : undefined;

  const tokens = criteria?.query !== undefined ? normalizeQueryTokens(criteria.query) : [];
  const hasQuery = tokens.length > 0;
  const matchAllTerms = term === "ALL";
  const matchAllLevels = level === "ALL";
  const searchIndex = criteria?.searchIndex;
  const result: Course[] = [];

  for (let i = 0; i < courses.length; i += 1) {
    const course = courses[i];
    if (!isCourseObject(course)) continue;
    if (!matchAllLevels && course.level !== level) continue;
    if (school !== undefined && course.school !== school) continue;
    if (!matchAllTerms && (!Array.isArray(course.terms) || !course.terms.includes(term))) {
      continue;
    }
    if (hasQuery) {
      const entry =
        searchIndex && typeof course.code === "string" ? searchIndex.get(course.code) : undefined;
      if (!matchesCourseQuery(course, tokens, term, entry)) continue;
    }
    result.push(course);
  }

  return result;
}
