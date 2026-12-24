import { isUsableMeeting } from "./time";
import type { Course, Term, TermFilter } from "./types";

export { isUsableMeeting };

export const ALL_FILTER = "全部";

export type LevelFilter = "ALL" | "UG" | "PG";

export function formatTerm(term: Term): string {
  return term === "FALL" ? "秋季" : "春季";
}

export function optionalTermLabel(term: TermFilter): string | undefined {
  return term === "ALL" ? undefined : formatTerm(term);
}

export function filterCoursesByTermAndLevel(
  courses: readonly Course[],
  term: TermFilter,
  level: LevelFilter,
): Course[] {
  return courses.filter((course) => {
    const matchesTerm = term === "ALL" || course.terms.includes(term);
    const matchesLevel = level === "ALL" || course.level === level;
    return matchesTerm && matchesLevel;
  });
}
