import {
  CalendarDays,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Plus,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Sparkles,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  ALL_FILTER,
  evaluateCourseFits,
  filterCourses,
  formatTerm,
  isUsableMeeting,
  TIME_SLOT_OPTIONS,
  type LevelFilter,
  type TimeSlotId,
} from "@/lib/schedule/filters";
import { getMeetings } from "@/lib/schedule/state";
import { DAYS, dayLabel, summarizeMeetings } from "@/lib/schedule/time";
import type {
  Course,
  Meeting,
  PlanState,
  SectionType,
  Selection,
  TermFilter,
} from "@/lib/schedule/types";
import { cn } from "@/lib/utils";

import { SelectedCourseCard } from "./SelectedCourseCard";

/** 首屏不渲染全部课程：每次「显示更多」追加这么多行。 */
const LIST_STEP = 60;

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
        {[ALL_FILTER, ...options].map((option) => (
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

export interface ControlPanelProps {
  /** Courses offered in the current term/level filter, i.e. the rows this panel lists. */
  courses: readonly Course[];
  /** Every course in the catalogue; lookups, occupancy and exclusions must not use the filtered list. */
  allCourses: readonly Course[];
  selectedTerm: TermFilter;
  onSelectTerm: (term: TermFilter) => void;
  selectedLevel: LevelFilter;
  onSelectLevel: (level: LevelFilter) => void;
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
  const [school, setSchool] = useState(ALL_FILTER);

  // 渐进式披露：第一层高频开关 + 第二层折叠高级筛选
  const [onlyAvailableNoConflict, setOnlyAvailableNoConflict] = useState(false);
  const [showAdvancedFilters, setShowAdvancedFilters] = useState(false);
  const [selectedDays, setSelectedDays] = useState<number[]>([]);
  const [selectedTimeSlot, setSelectedTimeSlot] = useState<TimeSlotId>("ALL");

  const schools = useMemo(() => Array.from(new Set(courses.map((c) => c.school))), [courses]);
  // 首屏的「从学院开始」快捷入口，按课程数取前四个。
  const topSchools = useMemo(() => {
    const counts = new Map<string, number>();
    for (const course of courses) counts.set(course.school, (counts.get(course.school) ?? 0) + 1);
    return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4);
  }, [courses]);
  const selectedCodes = useMemo(
    () => new Set(state.selections.map((s) => s.code)),
    [state.selections],
  );

  // 每门课的加入判定：既有真实的“能否排出无冲突班别组合”，也对时间未知的课诚实。
  // picks 就是点「加入」时真正会用的班别，列表摘要因此可以显示真实时间而不是默认班别。
  const fitMap = useMemo(
    () => evaluateCourseFits(courses, allCourses, state, selectedTerm),
    [courses, allCourses, state, selectedTerm],
  );

  // 统计高级筛选抽屉里当前激活的条件数量（用于在折叠态展示角标）
  const activeAdvancedCount = useMemo(() => {
    let count = 0;
    if (school !== ALL_FILTER) count += 1;
    if (selectedTerm !== "ALL") count += 1;
    if (selectedLevel !== "ALL") count += 1;
    if (selectedDays.length > 0) count += 1;
    if (selectedTimeSlot !== "ALL") count += 1;
    return count;
  }, [school, selectedTerm, selectedLevel, selectedDays, selectedTimeSlot]);

  const toggleDay = (day: number) => {
    setSelectedDays((prev) =>
      prev.includes(day) ? prev.filter((d) => d !== day) : [...prev, day].sort((a, b) => a - b),
    );
  };

  const resetAllFilters = () => {
    setQuery("");
    setSchool(ALL_FILTER);
    onSelectTerm("ALL");
    onSelectLevel("ALL");
    setSelectedDays([]);
    setSelectedTimeSlot("ALL");
    setOnlyAvailableNoConflict(false);
  };

  const keyword = query.trim().toLowerCase();
  const activeSlotConfig =
    TIME_SLOT_OPTIONS.find((t) => t.id === selectedTimeSlot) ?? TIME_SLOT_OPTIONS[0];

  const filtered = useMemo(
    () =>
      filterCourses(courses, state, fitMap, {
        school,
        keyword: query,
        onlyAvailableNoConflict,
        selectedDays,
        selectedTimeSlot,
      }),
    [
      courses,
      state,
      fitMap,
      school,
      query,
      onlyAvailableNoConflict,
      selectedDays,
      selectedTimeSlot,
    ],
  );

  const hasAnyFilterActive = keyword !== "" || onlyAvailableNoConflict || activeAdvancedCount > 0;
  // 没有任何检索条件时只展示引导，不渲染上千行课程。
  const hasCriteria = hasAnyFilterActive || school !== ALL_FILTER;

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
            onChange={(e) => setQuery(e.target.value)}
            className="pl-8"
          />
        </div>

        {/* 第一层：高频快捷开关 + 渐进式高级筛选触发器 */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            aria-pressed={onlyAvailableNoConflict}
            onClick={() => setOnlyAvailableNoConflict((prev) => !prev)}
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
              onClick={() => setShowAdvancedFilters((prev) => !prev)}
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
            {school !== ALL_FILTER && (
              <span className="rounded bg-background px-1.5 py-0.5 text-foreground shadow-2xs">
                {school}
              </span>
            )}
            {selectedTerm !== "ALL" && (
              <span className="rounded bg-background px-1.5 py-0.5 text-foreground shadow-2xs">
                {formatTerm(selectedTerm)}
              </span>
            )}
            {selectedLevel !== "ALL" && (
              <span className="rounded bg-background px-1.5 py-0.5 text-foreground shadow-2xs">
                {selectedLevel}
              </span>
            )}
            {selectedDays.length > 0 && (
              <span className="rounded bg-background px-1.5 py-0.5 text-foreground shadow-2xs">
                {selectedDays.map(dayLabel).join("/")}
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
                {DAYS.map((day) => {
                  const active = selectedDays.includes(day);
                  return (
                    <button
                      key={day}
                      type="button"
                      aria-pressed={active}
                      onClick={() => toggleDay(day)}
                      className={cn(
                        "cursor-pointer rounded-full border px-2.5 py-1 text-xs transition-colors",
                        active
                          ? "border-primary bg-primary text-primary-foreground"
                          : "border-border bg-background hover:bg-accent",
                      )}
                    >
                      {dayLabel(day)}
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
                      onClick={() => setSelectedTimeSlot(slot.id)}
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

            <Chips label="学院" options={schools} value={school} onChange={setSchool} />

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
                      onClick={() => onSelectTerm(item.value)}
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
                      onClick={() => onSelectLevel(item.value)}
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
        {state.selections.length === 0 ? (
          <div className="rounded-lg border border-dashed border-border bg-card/60 p-4 text-sm text-muted-foreground">
            <p>还没有选课。从下方列表加入课程，或先看一份示例。</p>
            <Button variant="outline" size="sm" className="mt-3" onClick={onLoadExample}>
              <Sparkles />
              载入示例课表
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
          {hasCriteria && (
            <span className="ml-2 text-sm font-normal text-muted-foreground">
              {filtered.length} / {courses.length} 门
            </span>
          )}
        </h2>
        {!hasCriteria ? (
          <div className="rounded-lg border border-dashed border-border bg-card/60 p-4 text-sm text-muted-foreground">
            <p>输入课号或课名开始，也可以先挑一个学院。</p>
            <div className="mt-3 flex flex-wrap gap-2">
              {topSchools.map(([name, count]) => (
                <button
                  key={name}
                  type="button"
                  onClick={() => setSchool(name)}
                  className="cursor-pointer rounded-full border border-border bg-background px-2.5 py-1 text-xs font-medium text-foreground transition-colors hover:bg-accent"
                >
                  {name}
                  <span className="ml-1 text-muted-foreground">{count}</span>
                </button>
              ))}
            </div>
            <p className="mt-2.5 text-[11px]">共 {courses.length} 门课程</p>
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
                    (s) => s.type === "LEC" && s.meetings.some(isUsableMeeting),
                  ) ??
                  course.sections.find((s) => s.type === "LEC");
                const lectureMeetings = lecture
                  ? getMeetings(state, course, lecture.id).filter(isUsableMeeting)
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
