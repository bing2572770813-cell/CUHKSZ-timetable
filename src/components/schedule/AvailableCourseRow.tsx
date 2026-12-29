import { ChevronDown, ChevronUp, Info, Plus } from "lucide-react";
import { memo, useId, useMemo, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { getMatchedInstructors, parseInstructorNames } from "@/lib/schedule/catalog";
import { formatTerm, isUsableMeeting } from "@/lib/schedule/filters";
import type { CourseFitResult } from "@/lib/schedule/state";
import { dayLabel, formatRange, summarizeMeetings } from "@/lib/schedule/time";
import {
  SECTION_TYPES,
  type Course,
  type CourseIndexEntry,
  type Meeting,
  type Section,
  type TermFilter,
} from "@/lib/schedule/types";
import { cn } from "@/lib/utils";

const FOCUS_RING =
  "focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background";

function sectionsForTerm(course: Course, selectedTerm: TermFilter): Section[] {
  if (selectedTerm === "ALL") return course.sections;
  return course.sections.filter((section) => section.term === selectedTerm);
}

function HighlightedInstructorName({ name, keyword }: { name: string; keyword: string }) {
  if (!keyword) return <>{name}</>;
  const lower = name.toLowerCase();
  const terms = lower.includes(keyword) ? [keyword] : keyword.split(/\s+/).filter(Boolean);
  const ranges: Array<[number, number]> = [];
  for (const term of terms) {
    if (!term) continue;
    let from = 0;
    while (from < lower.length) {
      const idx = lower.indexOf(term, from);
      if (idx === -1) break;
      ranges.push([idx, idx + term.length]);
      from = idx + term.length;
    }
  }
  if (ranges.length === 0) return <>{name}</>;
  ranges.sort((a, b) => a[0] - b[0] || b[1] - a[1]);
  const merged: Array<[number, number]> = [];
  for (const [start, end] of ranges) {
    const prev = merged[merged.length - 1];
    if (prev && start <= prev[1]) {
      prev[1] = Math.max(prev[1], end);
    } else {
      merged.push([start, end]);
    }
  }
  const parts: Array<{ text: string; match: boolean; key: number }> = [];
  let cursor = 0;
  for (const [start, end] of merged) {
    if (start > cursor) {
      parts.push({ text: name.slice(cursor, start), match: false, key: cursor });
    }
    parts.push({ text: name.slice(start, end), match: true, key: start });
    cursor = end;
  }
  if (cursor < name.length) {
    parts.push({ text: name.slice(cursor), match: false, key: cursor });
  }
  return (
    <>
      {parts.map((part) =>
        part.match ? (
          <span key={part.key} className="font-semibold text-foreground">
            {part.text}
          </span>
        ) : (
          <span key={part.key}>{part.text}</span>
        ),
      )}
    </>
  );
}

interface FormattedMeetingSlot {
  readonly key: string;
  readonly schedule: string;
  readonly location: string;
}

function formatDetailedMeetings(meetings: readonly Meeting[]): FormattedMeetingSlot[] {
  const usable = meetings.filter(isUsableMeeting);
  if (usable.length === 0) return [];
  const grouped = new Map<string, { days: number[]; range: string; location: string }>();
  for (const meeting of usable) {
    const range = formatRange(meeting.start, meeting.end);
    const location = meeting.location.trim();
    const key = `${range}\0${location}`;
    const existing = grouped.get(key);
    if (existing) {
      if (!existing.days.includes(meeting.day)) {
        existing.days.push(meeting.day);
      }
    } else {
      grouped.set(key, { days: [meeting.day], range, location });
    }
  }
  return Array.from(grouped.entries()).map(([key, group]) => ({
    key,
    schedule: `${group.days
      .sort((a, b) => a - b)
      .map(dayLabel)
      .join("/")} ${group.range}`,
    location: group.location || "教室待定",
  }));
}

export interface AvailableCourseRowProps {
  course: Course;
  entry: CourseIndexEntry | undefined;
  keyword: string;
  selected: boolean;
  fit: CourseFitResult | undefined;
  selectedTerm: TermFilter;
  courseOverrides: Record<string, Meeting[]> | undefined;
  hasSelections: boolean;
  /** Symmetric mutual exclusion codes for this course (precomputed from exclusionIndex). */
  excludedCodes?: ReadonlySet<string> | readonly string[] | undefined;
  /** Currently selected course codes, used to flag active mutual exclusions in the details panel. */
  selectedCodes?: ReadonlySet<string>;
  onAdd: (code: string) => void;
}

export const AvailableCourseRow = memo(function AvailableCourseRow({
  course,
  entry,
  keyword,
  selected,
  fit,
  selectedTerm,
  courseOverrides,
  hasSelections,
  excludedCodes,
  selectedCodes,
  onAdd,
}: AvailableCourseRowProps) {
  const [detailsOpen, setDetailsOpen] = useState(false);
  const detailsId = useId();
  const inspectBtnRef = useRef<HTMLButtonElement | null>(null);

  const fitStatus = fit?.status ?? "fit";
  const pickedLecId = fit?.picks?.LEC;
  let lecture: Section | undefined;
  if (pickedLecId) {
    const lecList = entry
      ? selectedTerm === "ALL"
        ? entry.sectionsByType.LEC
        : entry.sectionsByTypeByTerm[selectedTerm].LEC
      : sectionsForTerm(course, selectedTerm);
    lecture = lecList.find((s) => s.id === pickedLecId);
  }
  if (!lecture) {
    lecture =
      selectedTerm === "ALL" ? entry?.defaultLecture : entry?.defaultLectureByTerm[selectedTerm];
  }
  if (!lecture) {
    const termSections = sectionsForTerm(course, selectedTerm);
    const getSecMeetings = (s: Section) => courseOverrides?.[s.id] ?? s.meetings;
    lecture =
      termSections.find((s) => s.type === "LEC" && getSecMeetings(s).some(isUsableMeeting)) ??
      termSections.find((s) => getSecMeetings(s).some(isUsableMeeting)) ??
      termSections.find((s) => s.type === "LEC") ??
      termSections[0];
  }

  const rawMeetings = lecture ? (courseOverrides?.[lecture.id] ?? lecture.meetings) : [];
  const lectureMeetings = rawMeetings.some((m) => !isUsableMeeting(m))
    ? rawMeetings.filter(isUsableMeeting)
    : rawMeetings;
  const matchedInstructors =
    keyword !== "" ? getMatchedInstructors(course, keyword, selectedTerm, entry) : [];
  const primaryInstructors = lecture ? parseInstructorNames(lecture.instructor) : [];
  const metadataSummary = [
    `${course.credits} 学分`,
    course.language,
    `名额 ${course.quota}`,
    ...(lecture ? [summarizeMeetings(lectureMeetings)] : []),
    ...(matchedInstructors.length === 0 && primaryInstructors.length > 0
      ? [primaryInstructors.join("、")]
      : []),
  ].join(" · ");

  const orderedSections = useMemo(() => {
    if (!detailsOpen) return [];
    const byType = entry
      ? selectedTerm === "ALL"
        ? entry.sectionsByType
        : entry.sectionsByTypeByTerm[selectedTerm]
      : null;
    if (byType) {
      return SECTION_TYPES.flatMap((type) => byType[type]);
    }
    const scoped = sectionsForTerm(course, selectedTerm);
    return SECTION_TYPES.flatMap((type) => scoped.filter((s) => s.type === type));
  }, [detailsOpen, entry, selectedTerm, course]);

  const effectiveExclusions = useMemo(() => {
    if (!detailsOpen) return [];
    const merged = new Set<string>(course.exclusions);
    if (excludedCodes) {
      for (const code of excludedCodes) {
        merged.add(code);
      }
    }
    merged.delete(course.code);
    return Array.from(merged).sort((a, b) => a.localeCompare(b, "en"));
  }, [detailsOpen, course.exclusions, course.code, excludedCodes]);

  const allTermInstructors = useMemo(() => {
    if (!detailsOpen) return [];
    if (entry) {
      return selectedTerm === "ALL" ? entry.instructors : entry.instructorsByTerm[selectedTerm];
    }
    const seen = new Set<string>();
    const names: string[] = [];
    for (const sec of orderedSections) {
      for (const name of parseInstructorNames(sec.instructor)) {
        const lower = name.toLowerCase();
        if (!seen.has(lower)) {
          seen.add(lower);
          names.push(name);
        }
      }
    }
    return names;
  }, [detailsOpen, entry, selectedTerm, orderedSections]);

  return (
    <li
      data-testid={`available-${course.code}`}
      className="rounded-lg border border-border bg-card p-2.5 sm:p-3"
    >
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
        <div className="min-w-0">
          <p className="flex flex-wrap items-center gap-1.5">
            <span className="font-semibold tabular-nums">{course.code}</span>
            <span className="rounded bg-secondary px-1.5 py-0.5 text-[10px] font-medium text-secondary-foreground">
              {course.school}
            </span>
            {matchedInstructors.length > 0 && (
              <span className="rounded bg-primary/10 px-1.5 py-0.5 text-[10px] font-medium text-primary">
                教师匹配
              </span>
            )}
            {!selected && (hasSelections || fitStatus === "no-time") && (
              <span
                className={cn(
                  "rounded px-1.5 py-0.5 text-[10px] font-medium",
                  fitStatus === "fit"
                    ? "bg-primary/10 text-primary"
                    : fitStatus === "no-time"
                      ? "bg-muted text-muted-foreground"
                      : "bg-caution-soft text-caution-foreground",
                )}
              >
                {fitStatus === "fit"
                  ? "可无冲突加入"
                  : fitStatus === "no-time"
                    ? "时间待定"
                    : fitStatus === "excluded"
                      ? "与已选课互斥"
                      : "时间冲突"}
              </span>
            )}
          </p>
          <p className="truncate text-sm" title={course.name}>
            {course.name}
          </p>
          {matchedInstructors.length > 0 && (
            <p
              className="truncate text-xs text-muted-foreground"
              title={`教师：${matchedInstructors.join("、")}`}
            >
              教师：
              {matchedInstructors.map((name, index) => (
                <span key={name}>
                  {index > 0 ? "、" : null}
                  <HighlightedInstructorName name={name} keyword={keyword} />
                </span>
              ))}
            </p>
          )}
          <p
            className="truncate text-xs tabular-nums text-muted-foreground"
            title={metadataSummary}
          >
            {metadataSummary}
          </p>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          <button
            ref={inspectBtnRef}
            type="button"
            data-testid={`inspect-${course.code}`}
            aria-expanded={detailsOpen}
            aria-controls={detailsId}
            aria-label={
              detailsOpen ? `收起 ${course.code} 课程详情` : `查看 ${course.code} 课程详情`
            }
            title={detailsOpen ? "收起课程详情" : "查看班别、教师、教室与互斥详情"}
            onClick={() => setDetailsOpen((prev) => !prev)}
            className={cn(
              "inline-flex size-8 cursor-pointer items-center justify-center rounded-md border border-input bg-background text-muted-foreground transition-colors hover:bg-accent hover:text-foreground",
              FOCUS_RING,
              detailsOpen && "border-primary/50 bg-primary/10 text-primary",
            )}
          >
            {detailsOpen ? (
              <ChevronUp className="size-4" aria-hidden="true" />
            ) : (
              <Info className="size-3.5" aria-hidden="true" />
            )}
          </button>
          <Button
            size="sm"
            variant={selected ? "ghost" : "outline"}
            disabled={selected}
            aria-label={selected ? `${course.code} 已选` : `加入 ${course.code}`}
            onClick={() => onAdd(course.code)}
            className="shrink-0"
          >
            {selected ? (
              "已选"
            ) : (
              <>
                <Plus aria-hidden="true" />
                加入
              </>
            )}
          </Button>
        </div>
      </div>

      {detailsOpen && (
        <div
          id={detailsId}
          role="region"
          aria-label={`${course.code} 课程详情`}
          data-testid={`course-details-${course.code}`}
          className="mt-2.5 grid gap-2.5 border-t border-border/70 pt-2.5 text-xs"
        >
          <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
            <span className="rounded bg-muted px-1.5 py-0.5 text-foreground">
              {course.level === "UG" ? "本科" : "研究生"} (<span lang="en">{course.level}</span>)
            </span>
            <span className="rounded bg-muted px-1.5 py-0.5 text-foreground">
              开课：{course.terms.map(formatTerm).join(" / ")}
            </span>
            <span className="rounded bg-muted px-1.5 py-0.5 tabular-nums text-foreground">
              共 {orderedSections.length} 个班别
            </span>
          </div>

          {allTermInstructors.length > 0 && (
            <p className="text-[11px] leading-relaxed text-muted-foreground">
              <span className="font-medium text-foreground">授课教师：</span>
              {allTermInstructors.join("、")}
            </p>
          )}

          {effectiveExclusions.length > 0 && (
            <div className="flex flex-wrap items-center gap-1 text-[11px]">
              <span className="font-medium text-foreground">互斥课程：</span>
              {effectiveExclusions.map((code) => {
                const isConflictSelected = selectedCodes?.has(code) ?? false;
                return (
                  <span
                    key={code}
                    className={cn(
                      "rounded px-1.5 py-0.5 tabular-nums font-medium",
                      isConflictSelected
                        ? "bg-caution-soft text-caution-foreground"
                        : "bg-muted text-foreground",
                    )}
                  >
                    {code}
                    {isConflictSelected ? "（已选）" : ""}
                  </span>
                );
              })}
            </div>
          )}

          {course.prerequisites.length > 0 && (
            <p className="text-[11px] leading-relaxed text-muted-foreground">
              <span className="font-medium text-foreground">先修要求：</span>
              {course.prerequisites.join("、")}
            </p>
          )}

          {course.note.trim() !== "" && (
            <p className="text-[11px] leading-relaxed text-muted-foreground">
              <span className="font-medium text-foreground">备注：</span>
              {course.note}
            </p>
          )}

          <div className="grid gap-1.5">
            <div className="flex items-center justify-between text-[11px]">
              <span className="font-medium text-foreground">
                全部班别{selectedTerm !== "ALL" ? `（${formatTerm(selectedTerm)}）` : ""}
              </span>
              <button
                type="button"
                onClick={() => {
                  setDetailsOpen(false);
                  inspectBtnRef.current?.focus();
                }}
                className={cn(
                  "inline-flex min-h-6 cursor-pointer items-center gap-0.5 rounded px-1.5 text-[11px] text-muted-foreground hover:bg-muted hover:text-foreground",
                  FOCUS_RING,
                )}
              >
                收起
                <ChevronDown className="size-3 rotate-180" aria-hidden="true" />
              </button>
            </div>
            {orderedSections.length === 0 ? (
              <p className="text-[11px] text-muted-foreground">当前学期暂无班别信息。</p>
            ) : (
              <ul className="grid gap-1.5">
                {orderedSections.map((section) => {
                  const secMeetings = courseOverrides?.[section.id] ?? section.meetings;
                  const slots = formatDetailedMeetings(secMeetings);
                  const instructors = parseInstructorNames(section.instructor);
                  return (
                    <li
                      key={section.id}
                      className="rounded-md border border-border/60 bg-muted/30 px-2 py-1.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5">
                        <span className="font-medium text-foreground">
                          <span lang="en">{section.label}</span>
                          {selectedTerm === "ALL" && (
                            <span className="ml-1.5 rounded bg-background px-1 py-0.5 text-[10px] font-normal text-muted-foreground">
                              {formatTerm(section.term)}
                            </span>
                          )}
                        </span>
                        <span className="text-[11px] text-muted-foreground">
                          {instructors.length > 0 ? instructors.join("、") : "教师待定"}
                        </span>
                      </div>
                      {slots.length === 0 ? (
                        <p className="mt-0.5 text-[11px] text-muted-foreground">时间待定</p>
                      ) : (
                        <ul className="mt-1 grid gap-0.5 text-[11px] tabular-nums text-muted-foreground">
                          {slots.map((slot) => (
                            <li
                              key={slot.key}
                              className="flex flex-wrap items-center justify-between gap-x-2"
                            >
                              <span>{slot.schedule}</span>
                              <span className="text-foreground/80">{slot.location}</span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>
      )}
    </li>
  );
});
