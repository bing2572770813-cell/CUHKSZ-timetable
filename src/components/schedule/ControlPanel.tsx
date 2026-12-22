import {
  AlertCircle,
  CalendarDays,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Loader2,
  Plus,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Sparkles,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { getCatalogSummary } from "@/lib/schedule/catalog-meta";
import { blocksForTerm, fittingPicks, resolveBlocks } from "@/lib/schedule/state";
import { summarizeMeetings } from "@/lib/schedule/time";
import type {
  Course,
  Meeting,
  PlanState,
  Section,
  SectionType,
  Selection,
} from "@/lib/schedule/types";
import { cn } from "@/lib/utils";

import { SelectedCourseCard } from "./SelectedCourseCard";

const ALL = "全部";
/** 首屏不渲染全部课程：每次「显示更多」追加这么多行。 */
const LIST_STEP = 60;

const DAY_OPTIONS = [
  { value: 1, label: "周一" },
  { value: 2, label: "周二" },
  { value: 3, label: "周三" },
  { value: 4, label: "周四" },
  { value: 5, label: "周五" },
  { value: 6, label: "周六" },
] as const;

type TimeSlotId = "ALL" | "MORNING" | "AFTERNOON" | "EVENING";

const TIME_SLOT_OPTIONS: readonly {
  id: TimeSlotId;
  label: string;
  hint: string;
  startMin: number;
  endMin: number;
}[] = [
  { id: "ALL", label: "不限时段", hint: "", startMin: 0, endMin: 24 * 60 },
  { id: "MORNING", label: "上午", hint: "08:00-12:30", startMin: 8 * 60, endMin: 12 * 60 + 30 },
  { id: "AFTERNOON", label: "下午", hint: "12:30-18:00", startMin: 12 * 60 + 30, endMin: 18 * 60 },
  { id: "EVENING", label: "晚间", hint: "18:00后", startMin: 18 * 60, endMin: 24 * 60 },
];

function getEffectiveMeetings(courseCode: string, section: Section, state: PlanState): Meeting[] {
  return state.overrides[courseCode]?.[section.id] ?? section.meetings;
}

/** Without a single section that has real times there is nothing to check against the timetable. */
function hasUsableTime(course: Course): boolean {
  return course.sections.some((section) => section.meetings.some((m) => m.start < m.end));
}

/** Why a course can or cannot join the current timetable; drives both the badge and the filter. */
type FitStatus = "selected" | "no-time" | "excluded" | "clash" | "fit";

function Chips({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: string[];
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <div className="grid grid-cols-[2.75rem_minmax(0,1fr)] items-start gap-2">
      <span className="pt-1 text-xs text-muted-foreground">{label}</span>
      <div className="flex flex-wrap gap-1.5" role="group" aria-label={`${label}筛选`}>
        {[ALL, ...options].map((option) => (
          <button
            key={option}
            type="button"
            aria-pressed={value === option}
            onClick={() => onChange(option)}
            className={cn(
              "cursor-pointer rounded-full border px-2.5 py-1 text-xs transition-colors",
              value === option
                ? "border-primary bg-primary text-primary-foreground"
                : "border-border bg-background hover:bg-accent",
            )}
          >
            {option}
          </button>
        ))}
      </div>
    </div>
  );
}

export type CatalogStatus = "idle" | "loading" | "ready" | "error";

export interface ControlPanelProps {
  /** Courses offered in the current term/level filter, i.e. the rows this panel lists. */
  courses: readonly Course[];
  /** Every course in the catalogue; lookups, occupancy and exclusions must not use the filtered list. */
  allCourses: readonly Course[];
  catalogStatus?: CatalogStatus;
  hydratingSharedLink?: boolean;
  onEnsureCatalog?: () => void;
  onRetryCatalog?: () => void;
  selectedTerm: "ALL" | "FALL" | "SPRING";
  onSelectTerm: (term: "ALL" | "FALL" | "SPRING") => void;
  selectedLevel: "ALL" | "UG" | "PG";
  onSelectLevel: (level: "ALL" | "UG" | "PG") => void;
  state: PlanState;
  conflictCodes: Set<string>;
  exclusionCodes: Set<string>;
  onAdd: (code: string) => void;
  onRemove: (code: string) => void;
  onPick: (code: string, type: SectionType, sectionId: string) => void;
  onColors: (code: string, colors: Partial<Pick<Selection, "bg" | "fg">>) => void;
  onMeetings: (code: string, sectionId: string, meetings: Meeting[]) => void;
  onResetMeetings: (code: string, sectionId: string) => void;
  onLoadExample: () => void;
  onOpenMobileCalendar?: () => void;
}

export function ControlPanel({
  courses,
  allCourses,
  catalogStatus = "ready",
  hydratingSharedLink = false,
  onEnsureCatalog,
  onRetryCatalog,
  selectedTerm,
  onSelectTerm,
  selectedLevel,
  onSelectLevel,
  state,
  conflictCodes,
  exclusionCodes,
  onAdd,
  onRemove,
  onPick,
  onColors,
  onMeetings,
  onResetMeetings,
  onLoadExample,
  onOpenMobileCalendar,
}: ControlPanelProps) {
  const [query, setQuery] = useState("");
  const [school, setSchool] = useState(ALL);

  // 渐进式披露：第一层高频开关 + 第二层折叠高级筛选
  const [onlyAvailableNoConflict, setOnlyAvailableNoConflict] = useState(false);
  const [showAdvancedFilters, setShowAdvancedFilters] = useState(false);
  const [selectedDays, setSelectedDays] = useState<number[]>([]);
  const [selectedTimeSlot, setSelectedTimeSlot] = useState<TimeSlotId>("ALL");

  const catalogSummary = useMemo(
    () => getCatalogSummary(selectedTerm, selectedLevel),
    [selectedTerm, selectedLevel],
  );
  const useSummaryFallback = catalogStatus !== "ready" && courses.length === 0;
  const schools = useMemo(
    () =>
      useSummaryFallback
        ? [...catalogSummary.schools]
        : Array.from(new Set(courses.map((c) => c.school))),
    [useSummaryFallback, catalogSummary, courses],
  );
  // 首屏的「从学院开始」快捷入口，按课程数取前四个。
  const topSchools = useMemo(() => {
    if (useSummaryFallback) return catalogSummary.topSchools;
    const counts = new Map<string, number>();
    for (const course of courses) counts.set(course.school, (counts.get(course.school) ?? 0) + 1);
    return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4);
  }, [useSummaryFallback, catalogSummary, courses]);
  const totalCourseCount = useSummaryFallback ? catalogSummary.total : courses.length;
  const selectedCodeList = useMemo(() => state.selections.map((s) => s.code), [state.selections]);
  const selectedCodes = useMemo(() => new Set(selectedCodeList), [selectedCodeList]);

  // 已选课表占用的时间块。只算当前学期视图里的块：切到秋季后，春季班别不该挡住新增课程。
  const occupiedMeetings = useMemo<Meeting[]>(() => {
    const blocks = blocksForTerm(resolveBlocks(state, allCourses), selectedTerm);
    return blocks.map((b) => ({
      day: b.day,
      start: b.start,
      end: b.end,
      location: b.location,
    }));
  }, [state, allCourses, selectedTerm]);

  // 与已选课程互为互斥的课程代码（任一方列出即算）。
  const excludedBySelection = useMemo(() => {
    const blocked = new Set<string>();
    if (selectedCodeList.length === 0) return blocked;
    const selected = new Set(selectedCodeList);
    for (const course of allCourses) {
      if (course.exclusions.some((code) => selected.has(code))) blocked.add(course.code);
    }
    for (const code of selectedCodeList) {
      const course = allCourses.find((c) => c.code === code);
      for (const other of course?.exclusions ?? []) blocked.add(other);
    }
    return blocked;
  }, [allCourses, selectedCodeList]);

  // 每门课的加入判定：既有真实的“能否排出无冲突班别组合”，也对时间未知的课诚实。
  // picks 就是点「加入」时真正会用的班别，列表摘要因此可以显示真实时间而不是默认班别。
  const fitMap = useMemo(() => {
    const map = new Map<
      string,
      { status: FitStatus; picks: Partial<Record<SectionType, string>> | null }
    >();
    for (const course of courses) {
      if (selectedCodes.has(course.code)) {
        map.set(course.code, { status: "selected", picks: null });
      } else if (excludedBySelection.has(course.code)) {
        map.set(course.code, { status: "excluded", picks: null });
      } else if (!hasUsableTime(course)) {
        map.set(course.code, { status: "no-time", picks: null });
      } else {
        const picks = fittingPicks(state, course, occupiedMeetings);
        map.set(course.code, { status: picks ? "fit" : "clash", picks });
      }
    }
    return map;
  }, [courses, selectedCodes, excludedBySelection, state, occupiedMeetings]);

  // 统计高级筛选抽屉里当前激活的条件数量（用于在折叠态展示角标）
  const activeAdvancedCount = useMemo(() => {
    let count = 0;
    if (school !== ALL) count += 1;
    if (selectedTerm !== "ALL") count += 1;
    if (selectedLevel !== "ALL") count += 1;
    if (selectedDays.length > 0) count += 1;
    if (selectedTimeSlot !== "ALL") count += 1;
    return count;
  }, [school, selectedTerm, selectedLevel, selectedDays, selectedTimeSlot]);

  const toggleDay = (day: number) => {
    onEnsureCatalog?.();
    setSelectedDays((prev) =>
      prev.includes(day) ? prev.filter((d) => d !== day) : [...prev, day].sort((a, b) => a - b),
    );
  };

  const resetAllFilters = () => {
    setQuery("");
    setSchool(ALL);
    onSelectTerm("ALL");
    onSelectLevel("ALL");
    setSelectedDays([]);
    setSelectedTimeSlot("ALL");
    setOnlyAvailableNoConflict(false);
  };

  const keyword = query.trim().toLowerCase();
  const activeSlotConfig =
    TIME_SLOT_OPTIONS.find((t) => t.id === selectedTimeSlot) ?? TIME_SLOT_OPTIONS[0];

  const filtered = useMemo(() => {
    return courses.filter((c) => {
      // 1. 关键词与学院
      if (school !== ALL && c.school !== school) return false;
      if (
        keyword !== "" &&
        !c.code.toLowerCase().includes(keyword) &&
        !c.name.toLowerCase().includes(keyword)
      ) {
        return false;
      }

      // 2. 仅看能真正无冲突加入的课程（时间未知的课也会被过滤掉）
      if (onlyAvailableNoConflict && fitMap.get(c.code)?.status !== "fit") {
        return false;
      }

      // 3. 周几与上课时段精细筛选（只要该课存在任意班别在所选周几/时段上课即命中）
      if (selectedDays.length > 0 || selectedTimeSlot !== "ALL") {
        const hasMatchingSection = c.sections.some((sec) => {
          const meetings = getEffectiveMeetings(c.code, sec, state);
          return meetings.some((m) => {
            const matchDay = selectedDays.length === 0 || selectedDays.includes(m.day);
            const matchSlot =
              !activeSlotConfig ||
              activeSlotConfig.id === "ALL" ||
              (m.start < activeSlotConfig.endMin && m.end > activeSlotConfig.startMin);
            return matchDay && matchSlot;
          });
        });
        if (!hasMatchingSection) return false;
      }

      return true;
    });
  }, [
    courses,
    school,
    keyword,
    onlyAvailableNoConflict,
    fitMap,
    selectedDays,
    selectedTimeSlot,
    activeSlotConfig,
    state,
  ]);

  const hasAnyFilterActive = keyword !== "" || onlyAvailableNoConflict || activeAdvancedCount > 0;
  // 没有任何检索条件时只展示引导，不渲染上千行课程。
  const hasCriteria = hasAnyFilterActive || school !== ALL;

  const [visibleLimit, setVisibleLimit] = useState(LIST_STEP);
  useEffect(() => {
    setVisibleLimit(LIST_STEP);
  }, [
    keyword,
    school,
    selectedTerm,
    selectedLevel,
    selectedDays,
    selectedTimeSlot,
    onlyAvailableNoConflict,
  ]);

  return (
    <aside
      aria-label="选课控制面板"
      className="grid content-start gap-4 lg:sticky lg:top-4 lg:max-h-[calc(100vh-2rem)] lg:gap-5 lg:overflow-y-auto lg:pr-1"
    >
      <section className="grid gap-2.5 rounded-xl border border-border bg-card p-3 shadow-sm">
        {/* 第一层：搜索框 */}
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            type="search"
            aria-label="搜索课程"
            placeholder="按课号或中文课名搜索，如 STA2001"
            value={query}
            onChange={(e) => {
              const value = e.target.value;
              setQuery(value);
              if (value.trim() !== "") onEnsureCatalog?.();
            }}
            className="pl-8"
          />
        </div>

        {/* 第一层：高频快捷开关 + 渐进式高级筛选触发器 */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            aria-pressed={onlyAvailableNoConflict}
            onClick={() => {
              const next = !onlyAvailableNoConflict;
              setOnlyAvailableNoConflict(next);
              if (next) onEnsureCatalog?.();
            }}
            className={cn(
              "inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors",
              onlyAvailableNoConflict
                ? "border-emerald-600 bg-emerald-600 text-white"
                : "border-border bg-background text-foreground hover:bg-accent",
            )}
          >
            <CheckCircle2 className="size-3.5" />
            仅看无冲突可选课
          </button>

          <div className="flex items-center gap-1.5">
            {hasAnyFilterActive && (
              <button
                type="button"
                onClick={resetAllFilters}
                title="清空全部筛选"
                className="inline-flex cursor-pointer items-center gap-1 rounded-md px-2 py-1 text-xs text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                <RotateCcw className="size-3" />
                重置
              </button>
            )}
            <button
              type="button"
              aria-expanded={showAdvancedFilters}
              onClick={() => {
                const next = !showAdvancedFilters;
                setShowAdvancedFilters(next);
                if (next) onEnsureCatalog?.();
              }}
              className={cn(
                "inline-flex cursor-pointer items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors",
                showAdvancedFilters || activeAdvancedCount > 0
                  ? "border-primary/40 bg-primary/10 text-primary"
                  : "border-border bg-background text-muted-foreground hover:text-foreground",
              )}
            >
              <SlidersHorizontal className="size-3.5" />
              筛选
              {activeAdvancedCount > 0 && (
                <span className="ml-0.5 rounded-full bg-primary px-1.5 py-0.2 text-[10px] font-semibold text-primary-foreground">
                  {activeAdvancedCount}
                </span>
              )}
              {showAdvancedFilters ? (
                <ChevronUp className="size-3.5" />
              ) : (
                <ChevronDown className="size-3.5" />
              )}
            </button>
          </div>
        </div>

        {/* 折叠态摘要提示：收起时仍让用户一眼看到当前限制了哪些条件 */}
        {!showAdvancedFilters && activeAdvancedCount > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 rounded-lg bg-muted/50 px-2.5 py-1.5 text-[11px] text-muted-foreground">
            <span>已启用：</span>
            {school !== ALL && (
              <span className="rounded bg-background px-1.5 py-0.5 text-foreground shadow-2xs">
                {school}
              </span>
            )}
            {selectedTerm !== "ALL" && (
              <span className="rounded bg-background px-1.5 py-0.5 text-foreground shadow-2xs">
                {selectedTerm === "FALL" ? "秋季" : "春季"}
              </span>
            )}
            {selectedLevel !== "ALL" && (
              <span className="rounded bg-background px-1.5 py-0.5 text-foreground shadow-2xs">
                {selectedLevel}
              </span>
            )}
            {selectedDays.length > 0 && (
              <span className="rounded bg-background px-1.5 py-0.5 text-foreground shadow-2xs">
                {selectedDays
                  .map((d) => DAY_OPTIONS.find((item) => item.value === d)?.label)
                  .join("/")}
              </span>
            )}
            {selectedTimeSlot !== "ALL" && activeSlotConfig && (
              <span className="rounded bg-background px-1.5 py-0.5 text-foreground shadow-2xs">
                {activeSlotConfig.label}
              </span>
            )}
          </div>
        )}

        {/* 第二层：渐进式展开的精细筛选抽屉 */}
        {showAdvancedFilters && (
          <div className="grid gap-3 border-t border-border/70 pt-2.5">
            {/* 周几筛选（支持多选） */}
            <div className="grid grid-cols-[2.75rem_minmax(0,1fr)] items-start gap-2">
              <span className="pt-1 text-xs text-muted-foreground">周几</span>
              <div className="flex flex-wrap gap-1.5" role="group" aria-label="上课星期筛选">
                <button
                  type="button"
                  aria-pressed={selectedDays.length === 0}
                  onClick={() => setSelectedDays([])}
                  className={cn(
                    "cursor-pointer rounded-full border px-2.5 py-1 text-xs transition-colors",
                    selectedDays.length === 0
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-border bg-background hover:bg-accent",
                  )}
                >
                  不限
                </button>
                {DAY_OPTIONS.map((day) => {
                  const active = selectedDays.includes(day.value);
                  return (
                    <button
                      key={day.value}
                      type="button"
                      aria-pressed={active}
                      onClick={() => toggleDay(day.value)}
                      className={cn(
                        "cursor-pointer rounded-full border px-2.5 py-1 text-xs transition-colors",
                        active
                          ? "border-primary bg-primary text-primary-foreground"
                          : "border-border bg-background hover:bg-accent",
                      )}
                    >
                      {day.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 上课时段筛选 */}
            <div className="grid grid-cols-[2.75rem_minmax(0,1fr)] items-start gap-2">
              <span className="pt-1 text-xs text-muted-foreground">时段</span>
              <div className="flex flex-wrap gap-1.5" role="group" aria-label="上课时段筛选">
                {TIME_SLOT_OPTIONS.map((slot) => {
                  const active = selectedTimeSlot === slot.id;
                  return (
                    <button
                      key={slot.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => {
                        setSelectedTimeSlot(slot.id);
                        if (slot.id !== "ALL") onEnsureCatalog?.();
                      }}
                      className={cn(
                        "cursor-pointer rounded-full border px-2.5 py-1 text-xs transition-colors",
                        active
                          ? "border-primary bg-primary text-primary-foreground"
                          : "border-border bg-background hover:bg-accent",
                      )}
                    >
                      {slot.label}
                      {slot.hint ? (
                        <span
                          className={cn(
                            "ml-1 text-[10px]",
                            active ? "text-primary-foreground/85" : "text-muted-foreground",
                          )}
                        >
                          {slot.hint}
                        </span>
                      ) : null}
                    </button>
                  );
                })}
              </div>
            </div>

            <Chips
              label="学院"
              options={schools}
              value={school}
              onChange={(value) => {
                setSchool(value);
                if (value !== ALL) onEnsureCatalog?.();
              }}
            />

            <div className="grid grid-cols-[2.75rem_minmax(0,1fr)] items-center gap-2">
              <span className="text-xs text-muted-foreground">学期</span>
              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    { value: "ALL", label: "全部" },
                    { value: "FALL", label: "秋季" },
                    { value: "SPRING", label: "春季" },
                  ] as const
                ).map((item) => {
                  const active = selectedTerm === item.value;
                  return (
                    <button
                      key={item.value}
                      type="button"
                      onClick={() => {
                        onSelectTerm(item.value);
                        if (item.value !== "ALL") onEnsureCatalog?.();
                      }}
                      className={
                        active
                          ? "cursor-pointer rounded-full bg-primary px-2.5 py-1 text-xs font-medium text-primary-foreground"
                          : "cursor-pointer rounded-full border border-border bg-background px-2.5 py-1 text-xs text-foreground hover:bg-muted"
                      }
                    >
                      {item.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <p className="col-start-2 text-[11px] text-muted-foreground">
              周历只画该学期的班别；课程列表也按开课学期过滤，加入时会优先选该学期的班别。
            </p>

            <div className="grid grid-cols-[2.75rem_minmax(0,1fr)] items-center gap-2">
              <span className="text-xs text-muted-foreground">层次</span>
              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    { value: "ALL", label: "全部" },
                    { value: "UG", label: "本科 (UG)" },
                    { value: "PG", label: "研究生 (PG)" },
                  ] as const
                ).map((item) => {
                  const active = selectedLevel === item.value;
                  return (
                    <button
                      key={item.value}
                      type="button"
                      onClick={() => {
                        onSelectLevel(item.value);
                        if (item.value !== "ALL") onEnsureCatalog?.();
                      }}
                      className={
                        active
                          ? "cursor-pointer rounded-full bg-primary px-2.5 py-1 text-xs font-medium text-primary-foreground"
                          : "cursor-pointer rounded-full border border-border bg-background px-2.5 py-1 text-xs text-foreground hover:bg-muted"
                      }
                    >
                      {item.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </section>

      <section aria-labelledby="selected-heading" className="grid gap-2">
        <div className="flex items-center justify-between gap-2">
          <h2 id="selected-heading" className="font-display text-base font-semibold">
            已选课程
            <span className="ml-2 text-sm font-normal text-muted-foreground">
              {state.selections.length} 门
            </span>
          </h2>
          {onOpenMobileCalendar && state.selections.length > 0 && (
            <button
              type="button"
              onClick={onOpenMobileCalendar}
              className="inline-flex cursor-pointer items-center gap-1 text-xs font-medium text-primary hover:underline lg:hidden"
            >
              <CalendarDays className="size-3.5" />
              查看课表
            </button>
          )}
        </div>
        {hydratingSharedLink && catalogStatus === "loading" ? (
          <div
            role="status"
            className="flex items-center gap-2 rounded-lg border border-dashed border-border bg-card/60 p-4 text-sm text-muted-foreground"
          >
            <Loader2 className="size-4 animate-spin" />
            <span>正在恢复分享的课表…</span>
          </div>
        ) : state.selections.length === 0 ? (
          <div className="rounded-lg border border-dashed border-border bg-card/60 p-4 text-sm text-muted-foreground">
            <p>还没有选课。从下方列表加入课程，或先看一份示例。</p>
            <Button
              variant="outline"
              size="sm"
              className="mt-3"
              disabled={catalogStatus === "loading"}
              onClick={onLoadExample}
            >
              {catalogStatus === "loading" ? <Loader2 className="animate-spin" /> : <Sparkles />}
              {catalogStatus === "loading" ? "正在加载课程数据…" : "载入示例课表"}
            </Button>
          </div>
        ) : (
          <ul className="grid gap-2">
            {state.selections.map((selection) => {
              const course = allCourses.find((c) => c.code === selection.code);
              if (!course) return null;
              return (
                <SelectedCourseCard
                  key={course.code}
                  course={course}
                  selection={selection}
                  state={state}
                  hasConflict={conflictCodes.has(course.code)}
                  hasExclusion={exclusionCodes.has(course.code)}
                  onPick={(type, sectionId) => onPick(course.code, type, sectionId)}
                  onColors={(colors) => onColors(course.code, colors)}
                  onMeetings={(sectionId, meetings) => onMeetings(course.code, sectionId, meetings)}
                  onResetMeetings={(sectionId) => onResetMeetings(course.code, sectionId)}
                  onRemove={() => onRemove(course.code)}
                />
              );
            })}
          </ul>
        )}
      </section>

      <section aria-labelledby="available-heading" className="grid gap-2">
        <h2 id="available-heading" className="font-display text-base font-semibold">
          可选课程
          {hasCriteria && catalogStatus === "ready" && (
            <span className="ml-2 text-sm font-normal text-muted-foreground">
              {filtered.length} / {totalCourseCount} 门
            </span>
          )}
        </h2>
        {catalogStatus === "error" ? (
          <div
            role="alert"
            className="rounded-lg border border-destructive/40 bg-destructive/5 p-4 text-sm text-destructive"
          >
            <div className="flex items-start gap-2">
              <AlertCircle className="mt-0.5 size-4 shrink-0" />
              <div className="grid gap-2">
                <p>课程目录加载失败，请检查网络后重试。</p>
                <div>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => (onRetryCatalog ?? onEnsureCatalog)?.()}
                  >
                    <RotateCcw className="size-3.5" />
                    重试
                  </Button>
                </div>
              </div>
            </div>
          </div>
        ) : catalogStatus === "loading" && hasCriteria ? (
          <div
            role="status"
            className="flex items-center gap-2 rounded-lg border border-dashed border-border bg-card/60 p-4 text-sm text-muted-foreground"
          >
            <Loader2 className="size-4 animate-spin" />
            <span>正在加载课程目录…</span>
          </div>
        ) : !hasCriteria ? (
          <div className="rounded-lg border border-dashed border-border bg-card/60 p-4 text-sm text-muted-foreground">
            <p>输入课号或课名开始，也可以先挑一个学院。</p>
            <div className="mt-3 flex flex-wrap gap-2">
              {topSchools.map(([name, count]) => (
                <button
                  key={name}
                  type="button"
                  onClick={() => {
                    setSchool(name);
                    onEnsureCatalog?.();
                  }}
                  className="cursor-pointer rounded-full border border-border bg-background px-2.5 py-1 text-xs font-medium text-foreground transition-colors hover:bg-accent"
                >
                  {name}
                  <span className="ml-1 text-muted-foreground">{count}</span>
                </button>
              ))}
            </div>
            <p className="mt-2.5 text-[11px]">共 {totalCourseCount} 门课程</p>
          </div>
        ) : filtered.length === 0 ? (
          <div className="rounded-lg border border-dashed border-border p-4 text-sm text-muted-foreground">
            <p>没有符合当前筛选条件的课程。</p>
            {hasAnyFilterActive && (
              <Button variant="outline" size="sm" className="mt-2.5" onClick={resetAllFilters}>
                清空筛选条件
              </Button>
            )}
          </div>
        ) : (
          <>
            <ul className="grid gap-2">
              {filtered.slice(0, visibleLimit).map((course) => {
                const selected = selectedCodes.has(course.code);
                const fit = fitMap.get(course.code);
                const fitStatus = fit?.status ?? "fit";
                // 摘要显示点「加入」后真正会用的班别；没有可用班别时退回到第一个有时间段的班别。
                const lecture =
                  course.sections.find((s) => s.id === fit?.picks?.LEC) ??
                  course.sections.find(
                    (s) => s.type === "LEC" && s.meetings.some((m) => m.start < m.end),
                  ) ??
                  course.sections.find((s) => s.type === "LEC");
                const lectureMeetings = lecture
                  ? getEffectiveMeetings(course.code, lecture, state).filter(
                      (meeting) => meeting.start < meeting.end,
                    )
                  : [];
                return (
                  <li
                    key={course.code}
                    data-testid={`available-${course.code}`}
                    className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2.5 rounded-lg border border-border bg-card p-3"
                  >
                    <div className="min-w-0">
                      <p className="flex flex-wrap items-center gap-1.5">
                        <span className="font-semibold tabular-nums">{course.code}</span>
                        <span className="rounded bg-secondary px-1.5 py-0.5 text-[10px] font-medium text-secondary-foreground">
                          {course.school}
                        </span>
                        {!selected && (state.selections.length > 0 || fitStatus === "no-time") && (
                          <span
                            className={cn(
                              "rounded px-1.5 py-0.5 text-[10px] font-medium",
                              fitStatus === "fit"
                                ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"
                                : fitStatus === "no-time"
                                  ? "bg-muted text-muted-foreground"
                                  : "bg-amber-500/10 text-amber-700 dark:text-amber-400",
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
                      <p className="truncate text-xs tabular-nums text-muted-foreground">
                        {course.credits} 学分 · {course.language} · 名额 {course.quota}
                        {lecture ? ` · ${summarizeMeetings(lectureMeetings)}` : ""}
                      </p>
                    </div>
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
                          <Plus />
                          加入
                        </>
                      )}
                    </Button>
                  </li>
                );
              })}
            </ul>
            {filtered.length > visibleLimit && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => setVisibleLimit((limit) => limit + LIST_STEP)}
              >
                显示更多（还有 {filtered.length - visibleLimit} 门）
              </Button>
            )}
          </>
        )}
      </section>
    </aside>
  );
}
