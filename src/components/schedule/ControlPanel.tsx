import {
  CalendarDays,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Eye,
  EyeOff,
  Loader2,
  Plus,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Sparkles,
  X,
} from "lucide-react";
import {
  memo,
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
  type RefObject,
} from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { StatusMessage } from "@/components/ui/status-message";
import {
  buildCourseIndex,
  buildCourseSearchIndex,
  getMatchedInstructors,
  matchesCourseInstructor,
  parseInstructorNames,
} from "@/lib/schedule/catalog";
import { ALL_FILTER, formatTerm, isUsableMeeting, type LevelFilter } from "@/lib/schedule/filters";
import { hasOpenModalDialog, isSearchShortcut } from "@/lib/schedule/keyboard";
import {
  buildExclusionIndex,
  evaluateCourseFit,
  getExcludedCodes,
  resolveOccupiedByDayFromSignature,
  scheduleSignature,
  type CourseFitResult,
  type OccupiedByDay,
} from "@/lib/schedule/state";
import { DAYS, dayLabel, summarizeMeetings } from "@/lib/schedule/time";
import {
  TIME_SLOT_BIT,
  type Course,
  type CourseIndexEntry,
  type Meeting,
  type Overrides,
  type PlanState,
  type Section,
  type SectionType,
  type Selection,
  type TermFilter,
} from "@/lib/schedule/types";
import { cn } from "@/lib/utils";

import { SelectedCourseCard } from "./SelectedCourseCard";

/** 首屏不渲染全部课程：每次「显示更多」追加这么多行。 */
const LIST_STEP = 60;
const EMPTY_COURSES: readonly Course[] = [];
const EMPTY_FIT_MAP: ReadonlyMap<string, CourseFitResult> = new Map();

type TimeSlotId = "ALL" | "MORNING" | "AFTERNOON" | "EVENING";

const TIME_SLOT_OPTIONS: readonly {
  id: TimeSlotId;
  label: string;
  hint: string;
  startMin: number;
  endMin: number;
  bit: number;
}[] = [
  { id: "ALL", label: "不限时段", hint: "", startMin: 0, endMin: 24 * 60, bit: 0 },
  {
    id: "MORNING",
    label: "上午",
    hint: "08:00-12:30",
    startMin: 8 * 60,
    endMin: 12 * 60 + 30,
    bit: TIME_SLOT_BIT.MORNING,
  },
  {
    id: "AFTERNOON",
    label: "下午",
    hint: "12:30-18:00",
    startMin: 12 * 60 + 30,
    endMin: 18 * 60,
    bit: TIME_SLOT_BIT.AFTERNOON,
  },
  {
    id: "EVENING",
    label: "晚间",
    hint: "18:00后",
    startMin: 18 * 60,
    endMin: 24 * 60,
    bit: TIME_SLOT_BIT.EVENING,
  },
];

function getEffectiveMeetings(
  courseCode: string,
  section: Section,
  overrides: Overrides,
): Meeting[] {
  return overrides[courseCode]?.[section.id] ?? section.meetings;
}
function sectionsForTerm(course: Course, selectedTerm: TermFilter): Section[] {
  if (selectedTerm === "ALL") return course.sections;
  return course.sections.filter((section) => section.term === selectedTerm);
}
const FOCUS_RING =
  "focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background";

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
              "min-h-7 cursor-pointer rounded-full border px-2.5 py-1 text-xs transition-colors",
              FOCUS_RING,
              value === option
                ? "border-primary bg-primary font-medium text-primary-foreground shadow-2xs"
                : "border-input bg-background text-foreground hover:bg-accent",
            )}
          >
            {option}
          </button>
        ))}
      </div>
    </div>
  );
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

const AvailableCourseRow = memo(function AvailableCourseRow({
  course,
  entry,
  keyword,
  selected,
  fit,
  selectedTerm,
  courseOverrides,
  hasSelections,
  onAdd,
}: {
  course: Course;
  entry: CourseIndexEntry | undefined;
  keyword: string;
  selected: boolean;
  fit: CourseFitResult | undefined;
  selectedTerm: TermFilter;
  courseOverrides: Record<string, Meeting[]> | undefined;
  hasSelections: boolean;
  onAdd: (code: string) => void;
}) {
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

  return (
    <li
      data-testid={`available-${course.code}`}
      className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2.5 rounded-lg border border-border bg-card p-2.5 sm:p-3"
    >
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
        <p className="truncate text-xs tabular-nums text-muted-foreground" title={metadataSummary}>
          {metadataSummary}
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
            <Plus aria-hidden="true" />
            加入
          </>
        )}
      </Button>
    </li>
  );
});

export interface ControlPanelProps {
  /** Courses offered in the current term/level filter, i.e. the rows this panel lists. */
  courses: readonly Course[];
  /** Every course in the catalogue; lookups, occupancy and exclusions must not use the filtered list. */
  allCourses: readonly Course[];
  /** Optional pre-indexed map of allCourses by code; built lazily if omitted. */
  courseByCode?: ReadonlyMap<string, Course>;
  /** Optional precomputed search/section/bitmask index keyed by code; built lazily if omitted. */
  courseIndexByCode?: ReadonlyMap<string, CourseIndexEntry>;
  /** Optional precomputed symmetric exclusion index; built lazily if omitted. */
  exclusionIndex?: ReadonlyMap<string, ReadonlySet<string>>;
  /** Optional pre-computed occupied meetings grouped by day for the active term. */
  occupiedByDay?: OccupiedByDay;
  /** Whether the async course catalog chunk is currently loading. */
  catalogLoading?: boolean;
  /** Error message if loading the async course catalog chunk failed. */
  catalogError?: string | null;
  /** Retry handler when loading the async course catalog failed. */
  onRetryCatalog?: () => void;
  /** Whether the URL has a shared schedule waiting for the catalog to finish loading. */
  hasPendingSharedLink?: boolean;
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
  onToggleHidden?: (code: string) => void;
  onSetAllHidden?: (hidden: boolean) => void;
  onLoadExample: () => void;
  onOpenMobileCalendar?: () => void;
  /** Optional external ref for the course search input (used by global keyboard shortcuts). */
  searchInputRef?: RefObject<HTMLInputElement | null>;
  /** Called right before focusing search via keyboard shortcut (e.g. to switch mobile tab). */
  onBeforeSearchFocus?: () => void;
}

export const ControlPanel = memo(function ControlPanel({
  courses,
  allCourses,
  courseByCode,
  courseIndexByCode,
  exclusionIndex: providedExclusionIndex,
  occupiedByDay,
  catalogLoading = false,
  catalogError = null,
  onRetryCatalog,
  hasPendingSharedLink = false,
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
  onToggleHidden,
  onSetAllHidden,
  onLoadExample,
  onOpenMobileCalendar,
  searchInputRef,
  onBeforeSearchFocus,
}: ControlPanelProps) {
  const [query, setQuery] = useState("");
  const [school, setSchool] = useState(ALL_FILTER);
  const internalSearchRef = useRef<HTMLInputElement | null>(null);
  const effectiveSearchRef = searchInputRef ?? internalSearchRef;

  // 渐进式披露：第一层高频开关 + 第二层折叠高级筛选
  const [onlyAvailableNoConflict, setOnlyAvailableNoConflict] = useState(false);
  const [showAdvancedFilters, setShowAdvancedFilters] = useState(false);
  const [selectedDays, setSelectedDays] = useState<number[]>([]);
  const [selectedTimeSlot, setSelectedTimeSlot] = useState<TimeSlotId>("ALL");

  // 键盘快捷键：`Cmd/Ctrl+K` 立即聚焦搜索框；`Escape` 在未打开弹层时收起高级筛选抽屉。
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (isSearchShortcut(event)) {
        event.preventDefault();
        onBeforeSearchFocus?.();
        const focusSearch = () => {
          const input = effectiveSearchRef.current;
          if (!input) return;
          input.focus();
          input.select();
        };
        focusSearch();
        if (document.activeElement !== effectiveSearchRef.current) {
          window.requestAnimationFrame(focusSearch);
        }
        return;
      }

      if (
        event.key === "Escape" &&
        !event.defaultPrevented &&
        showAdvancedFilters &&
        !hasOpenModalDialog() &&
        document.activeElement !== effectiveSearchRef.current &&
        !document.querySelector("[data-radix-popper-content-wrapper]")
      ) {
        setShowAdvancedFilters(false);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [effectiveSearchRef, onBeforeSearchFocus, showAdvancedFilters]);

  const courseIndex = useMemo(
    () => courseByCode ?? buildCourseIndex(allCourses),
    [courseByCode, allCourses],
  );
  const searchIndex = useMemo(
    () => courseIndexByCode ?? buildCourseSearchIndex(allCourses),
    [courseIndexByCode, allCourses],
  );
  const exclusionIndex = useMemo(
    () => providedExclusionIndex ?? buildExclusionIndex(allCourses),
    [providedExclusionIndex, allCourses],
  );

  const schools = useMemo(() => Array.from(new Set(courses.map((c) => c.school))), [courses]);
  // 首屏的「从学院开始」快捷入口，按课程数取前四个。
  const topSchools = useMemo(() => {
    const counts = new Map<string, number>();
    for (const course of courses) counts.set(course.school, (counts.get(course.school) ?? 0) + 1);
    return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4);
  }, [courses]);
  // 仅由已选课号和选定班别派生签名，修改颜色不会触发互斥/占用时间/冲突重算。
  const selectedCodesKey = state.selections.map((s) => s.code).join("\0");
  const selectedCodeList = useMemo(
    () => (selectedCodesKey ? selectedCodesKey.split("\0") : []),
    [selectedCodesKey],
  );
  const selectedCodes = useMemo(() => new Set(selectedCodeList), [selectedCodeList]);

  const activeCodesKey = state.selections
    .filter((s) => !s.hidden)
    .map((s) => s.code)
    .join("\0");
  const activeCodeList = useMemo(
    () => (activeCodesKey ? activeCodesKey.split("\0") : []),
    [activeCodesKey],
  );
  const allHidden =
    state.selections.length > 0 && state.selections.every((selection) => Boolean(selection.hidden));

  const scheduleKey = scheduleSignature(state.selections);
  const effectiveOccupiedByDay = useMemo<OccupiedByDay>(
    () =>
      occupiedByDay ??
      resolveOccupiedByDayFromSignature(
        scheduleKey,
        state.overrides,
        courseIndex,
        selectedTerm,
        state.personalBlocks,
      ),
    [occupiedByDay, scheduleKey, state.overrides, courseIndex, selectedTerm, state.personalBlocks],
  );

  // 与已选且未隐藏课程互为互斥的课程代码（O(已选数)，基于预建对称互斥索引）。
  const excludedBySelection = useMemo(
    () => getExcludedCodes(activeCodeList, exclusionIndex),
    [activeCodeList, exclusionIndex],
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

  const deferredQuery = useDeferredValue(query);
  const keyword = deferredQuery.trim().toLowerCase();
  const activeSlotConfig =
    TIME_SLOT_OPTIONS.find((t) => t.id === selectedTimeSlot) ?? TIME_SLOT_OPTIONS[0];

  const hasAnyFilterActive =
    query.trim() !== "" || keyword !== "" || onlyAvailableNoConflict || activeAdvancedCount > 0;
  // 没有任何检索条件时只展示引导，不渲染上千行课程，也不提前扫描全量课程冲突。
  // 使用 deferred keyword 触发列表与冲突计算，避免紧急输入帧对旧空关键词重复扫描 60 行。
  const hasCriteria =
    keyword !== "" || onlyAvailableNoConflict || activeAdvancedCount > 0 || school !== ALL_FILTER;

  const removeBtnRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
  const emptySelectedRef = useRef<HTMLDivElement>(null);
  const pendingFocusCodeRef = useRef<string | "EMPTY" | null>(null);

  useEffect(() => {
    const target = pendingFocusCodeRef.current;
    if (target === null) return;
    pendingFocusCodeRef.current = null;
    if (target === "EMPTY") {
      emptySelectedRef.current?.focus();
    } else {
      removeBtnRefs.current.get(target)?.focus();
    }
  }, [state.selections]);

  const selectionsRef = useRef(state.selections);
  selectionsRef.current = state.selections;

  const handleRemoveCourse = useCallback(
    (code: string) => {
      const selections = selectionsRef.current;
      const index = selections.findIndex((s) => s.code === code);
      if (index !== -1) {
        if (selections.length > 1) {
          const nextIndex = index < selections.length - 1 ? index + 1 : index - 1;
          pendingFocusCodeRef.current = selections[nextIndex]!.code;
        } else {
          pendingFocusCodeRef.current = "EMPTY";
        }
      }
      onRemove(code);
    },
    [onRemove],
  );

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

  // 先执行低开销的学院/关键词/星期/时段过滤，未输入任何条件时直接跳过。
  // 利用预建的 searchIndex（预小写课号/课名 + 星期/时段位掩码）避免逐键字符串分配与冗余遍历。
  const selectedDayMask = useMemo(() => {
    let mask = 0;
    for (const day of selectedDays) {
      if (day >= 1 && day <= 6) mask |= 1 << day;
    }
    return mask;
  }, [selectedDays]);

  const preFiltered = useMemo(() => {
    if (!hasCriteria) return EMPTY_COURSES;
    const hasDayFilter = selectedDayMask !== 0;
    const slotBit = activeSlotConfig?.bit ?? 0;
    const hasSlotFilter = slotBit !== 0;
    const keywordTokens = keyword === "" ? [] : keyword.split(/\s+/).filter(Boolean);
    return courses.filter((c) => {
      if (school !== ALL_FILTER && c.school !== school) return false;
      const entry = searchIndex.get(c.code);
      if (keyword !== "") {
        const codeMatch = entry
          ? entry.codeLower.includes(keyword)
          : c.code.toLowerCase().includes(keyword);
        if (!codeMatch) {
          const nameMatch = entry
            ? entry.nameLower.includes(keyword)
            : c.name.toLowerCase().includes(keyword);
          if (
            !nameMatch &&
            !matchesCourseInstructor(c, keyword, selectedTerm, entry, keywordTokens)
          ) {
            return false;
          }
        }
      }

      if (hasDayFilter || hasSlotFilter) {
        const hasOverrides = state.overrides[c.code] !== undefined;
        if (entry && !hasOverrides) {
          const courseDayMask =
            selectedTerm === "ALL" ? entry.dayMask : entry.dayMaskByTerm[selectedTerm];
          const courseSlotMask =
            selectedTerm === "ALL" ? entry.slotMask : entry.slotMaskByTerm[selectedTerm];
          if (hasDayFilter && (courseDayMask & selectedDayMask) === 0) return false;
          if (hasSlotFilter && (courseSlotMask & slotBit) === 0) return false;
          // 仅按星期或仅按时段筛选时，位掩码即为精确结果（O(1)）；同时启用两者时再校验同一时间段同时命中。
          if (!hasDayFilter || !hasSlotFilter) return true;
        }

        const hasMatchingSection = sectionsForTerm(c, selectedTerm).some((sec) => {
          const meetings = getEffectiveMeetings(c.code, sec, state.overrides);
          for (const m of meetings) {
            if (!isUsableMeeting(m)) continue;
            const matchDay =
              !hasDayFilter || (m.day >= 1 && m.day <= 6 && (selectedDayMask & (1 << m.day)) !== 0);
            const matchSlot =
              !hasSlotFilter ||
              !activeSlotConfig ||
              (m.start < activeSlotConfig.endMin && m.end > activeSlotConfig.startMin);
            if (matchDay && matchSlot) return true;
          }
          return false;
        });
        if (!hasMatchingSection) return false;
      }

      return true;
    });
  }, [
    hasCriteria,
    courses,
    school,
    keyword,
    selectedDayMask,
    activeSlotConfig,
    selectedTerm,
    searchIndex,
    state.overrides,
  ]);

  const preferredTerm = selectedTerm === "ALL" ? undefined : selectedTerm;
  const strictTerm = selectedTerm !== "ALL";

  // 按需计算冲突状态：
  // - 无筛选条件时 0 次计算；
  // - 未开「仅看无冲突」时只算当前可见的最多 visibleLimit 行；
  // - 开启「仅看无冲突」时只对通过前置筛选的候选课计算。
  const { filtered, fitMap } = useMemo(() => {
    if (!hasCriteria) {
      return { filtered: EMPTY_COURSES, fitMap: EMPTY_FIT_MAP };
    }
    const map = new Map<string, CourseFitResult>();
    if (onlyAvailableNoConflict) {
      const fitting: Course[] = [];
      for (const course of preFiltered) {
        const result = evaluateCourseFit(
          course,
          state.overrides,
          selectedCodes,
          excludedBySelection,
          effectiveOccupiedByDay,
          preferredTerm,
          searchIndex.get(course.code),
          strictTerm,
        );
        if (result.status === "fit") {
          map.set(course.code, result);
          fitting.push(course);
        }
      }
      return { filtered: fitting, fitMap: map };
    }

    const limit = Math.min(visibleLimit, preFiltered.length);
    for (let i = 0; i < limit; i += 1) {
      const course = preFiltered[i]!;
      map.set(
        course.code,
        evaluateCourseFit(
          course,
          state.overrides,
          selectedCodes,
          excludedBySelection,
          effectiveOccupiedByDay,
          preferredTerm,
          searchIndex.get(course.code),
          strictTerm,
        ),
      );
    }
    return { filtered: preFiltered, fitMap: map };
  }, [
    hasCriteria,
    onlyAvailableNoConflict,
    preFiltered,
    visibleLimit,
    state.overrides,
    selectedCodes,
    excludedBySelection,
    effectiveOccupiedByDay,
    preferredTerm,
    strictTerm,
    searchIndex,
  ]);

  return (
    <aside
      aria-label="选课控制面板"
      className="grid content-start gap-4 lg:sticky lg:top-4 lg:max-h-[calc(100vh-2rem)] lg:gap-5 lg:overflow-y-auto lg:pr-1"
    >
      <section className="grid gap-2.5 rounded-xl border border-border bg-card p-3 shadow-sm">
        {/* 第一层：搜索框 */}
        <div className="relative">
          <Search
            className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden="true"
          />
          <Input
            ref={effectiveSearchRef}
            type="search"
            aria-label="搜索课程"
            aria-keyshortcuts="Control+K Meta+K"
            title="按 Ctrl+K 或 ⌘K 快速搜索，Esc 清空或退出"
            placeholder="按课号、课名或教师搜索，如 STA2001"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                e.preventDefault();
                if (query !== "") {
                  setQuery("");
                } else {
                  e.currentTarget.blur();
                }
              }
            }}
            className={cn(
              "pl-8 [&::-webkit-search-cancel-button]:hidden",
              query !== "" ? "pr-10" : "pr-3 sm:pr-16",
            )}
          />
          {query !== "" ? (
            <button
              type="button"
              aria-label="清空搜索"
              title="清空搜索 (Esc)"
              onClick={() => {
                setQuery("");
                effectiveSearchRef.current?.focus();
              }}
              className={cn(
                "absolute right-1.5 top-1/2 grid size-7 -translate-y-1/2 cursor-pointer place-items-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground",
                FOCUS_RING,
              )}
            >
              <X className="size-3.5" aria-hidden="true" />
            </button>
          ) : (
            <span
              aria-hidden="true"
              data-testid="search-shortcut-hint"
              className="pointer-events-none absolute right-2 top-1/2 hidden -translate-y-1/2 items-center gap-0.5 sm:inline-flex"
            >
              <kbd className="rounded border border-border bg-muted/80 px-1.5 py-0.5 font-mono text-[10px] font-medium leading-none text-muted-foreground shadow-[0_1px_0_var(--border)]">
                Ctrl/⌘K
              </kbd>
            </span>
          )}
        </div>

        {/* 第一层：高频快捷开关 + 渐进式高级筛选触发器 */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            aria-pressed={onlyAvailableNoConflict}
            onClick={() => setOnlyAvailableNoConflict((prev) => !prev)}
            className={cn(
              "inline-flex min-h-8 cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors sm:min-h-7",
              FOCUS_RING,
              onlyAvailableNoConflict
                ? "border-primary bg-primary text-primary-foreground shadow-2xs"
                : "border-input bg-background text-foreground hover:bg-accent",
            )}
          >
            <CheckCircle2 className="size-3.5" aria-hidden="true" />
            仅看无冲突可选课
          </button>

          <div className="flex items-center gap-1.5">
            {hasAnyFilterActive && (
              <button
                type="button"
                onClick={resetAllFilters}
                title="清空全部筛选"
                className={cn(
                  "inline-flex min-h-8 cursor-pointer items-center gap-1 rounded-md px-2 py-1 text-xs text-muted-foreground hover:bg-muted hover:text-foreground sm:min-h-7",
                  FOCUS_RING,
                )}
              >
                <RotateCcw className="size-3" aria-hidden="true" />
                重置
              </button>
            )}
            <button
              type="button"
              aria-expanded={showAdvancedFilters}
              onClick={() => setShowAdvancedFilters((prev) => !prev)}
              className={cn(
                "inline-flex min-h-8 cursor-pointer items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors sm:min-h-7",
                FOCUS_RING,
                showAdvancedFilters || activeAdvancedCount > 0
                  ? "border-primary bg-primary/10 text-primary"
                  : "border-input bg-background text-muted-foreground hover:text-foreground",
              )}
            >
              <SlidersHorizontal className="size-3.5" aria-hidden="true" />
              筛选
              {activeAdvancedCount > 0 && (
                <span className="ml-0.5 rounded-full bg-primary px-1.5 py-0.2 text-[10px] font-semibold text-primary-foreground">
                  {activeAdvancedCount}
                </span>
              )}
              {showAdvancedFilters ? (
                <ChevronUp className="size-3.5" aria-hidden="true" />
              ) : (
                <ChevronDown className="size-3.5" aria-hidden="true" />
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
          <div
            data-testid="advanced-filters"
            className="grid gap-3 rounded-lg border border-border/70 bg-muted/30 p-2.5"
          >
            {/* 周几筛选（支持多选） */}
            <div className="grid grid-cols-[2.75rem_minmax(0,1fr)] items-start gap-2">
              <span className="pt-1 text-xs font-medium text-muted-foreground">周几</span>
              <div className="flex flex-wrap gap-1.5" role="group" aria-label="上课星期筛选">
                <button
                  type="button"
                  aria-pressed={selectedDays.length === 0}
                  onClick={() => setSelectedDays([])}
                  className={cn(
                    "min-h-7 cursor-pointer rounded-full border px-2.5 py-1 text-xs transition-colors",
                    FOCUS_RING,
                    selectedDays.length === 0
                      ? "border-primary bg-primary font-medium text-primary-foreground shadow-2xs"
                      : "border-input bg-background text-foreground hover:bg-accent",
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
                        "min-h-7 cursor-pointer rounded-full border px-2.5 py-1 text-xs transition-colors",
                        FOCUS_RING,
                        active
                          ? "border-primary bg-primary font-medium text-primary-foreground shadow-2xs"
                          : "border-input bg-background text-foreground hover:bg-accent",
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
              <span className="pt-1 text-xs font-medium text-muted-foreground">时段</span>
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
                        "min-h-7 cursor-pointer rounded-full border px-2.5 py-1 text-xs transition-colors",
                        FOCUS_RING,
                        active
                          ? "border-primary bg-primary font-medium text-primary-foreground shadow-2xs"
                          : "border-input bg-background text-foreground hover:bg-accent",
                      )}
                    >
                      {slot.label}
                      {slot.hint ? (
                        <span
                          className={cn(
                            "ml-1 text-[10px] tabular-nums",
                            active ? "text-primary-foreground" : "text-muted-foreground",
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

            <div className="grid grid-cols-[2.75rem_minmax(0,1fr)] items-start gap-x-2 gap-y-1.5">
              <span className="pt-1 text-xs font-medium text-muted-foreground">学期</span>
              <div
                className="flex flex-wrap items-center gap-1.5"
                role="group"
                aria-label="学期筛选"
              >
                {(
                  [
                    { value: "ALL", label: ALL_FILTER },
                    { value: "FALL", label: formatTerm("FALL") },
                    { value: "SPRING", label: formatTerm("SPRING") },
                  ] as const
                ).map((item) => {
                  const active = selectedTerm === item.value;
                  return (
                    <button
                      key={item.value}
                      type="button"
                      aria-pressed={active}
                      onClick={() => onSelectTerm(item.value)}
                      className={cn(
                        "min-h-7 cursor-pointer rounded-full border px-2.5 py-1 text-xs transition-colors",
                        FOCUS_RING,
                        active
                          ? "border-primary bg-primary font-medium text-primary-foreground shadow-2xs"
                          : "border-input bg-background text-foreground hover:bg-accent",
                      )}
                    >
                      {item.label}
                    </button>
                  );
                })}
              </div>
              <p className="col-start-2 text-[11px] leading-relaxed text-muted-foreground">
                周历只画该学期的班别；课程列表也按开课学期过滤，加入时会优先选该学期的班别。
              </p>
            </div>

            <div className="grid grid-cols-[2.75rem_minmax(0,1fr)] items-center gap-2">
              <span className="text-xs font-medium text-muted-foreground">层次</span>
              <div
                className="flex flex-wrap items-center gap-1.5"
                role="group"
                aria-label="层次筛选"
              >
                {(
                  [
                    { value: "ALL", label: "全部", en: null },
                    { value: "UG", label: "本科", en: "UG" },
                    { value: "PG", label: "研究生", en: "PG" },
                  ] as const
                ).map((item) => {
                  const active = selectedLevel === item.value;
                  return (
                    <button
                      key={item.value}
                      type="button"
                      aria-pressed={active}
                      onClick={() => onSelectLevel(item.value)}
                      className={cn(
                        "min-h-7 cursor-pointer rounded-full border px-2.5 py-1 text-xs transition-colors",
                        FOCUS_RING,
                        active
                          ? "border-primary bg-primary font-medium text-primary-foreground shadow-2xs"
                          : "border-input bg-background text-foreground hover:bg-accent",
                      )}
                    >
                      {item.label}
                      {item.en ? (
                        <>
                          {" "}
                          (<span lang="en">{item.en}</span>)
                        </>
                      ) : null}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex items-center justify-between gap-2 border-t border-border/60 pt-2 text-[11px] text-muted-foreground">
              <span className="tabular-nums">
                当前匹配{" "}
                <strong className="font-semibold text-foreground">{filtered.length}</strong> /{" "}
                {courses.length} 门课程
              </span>
              {hasAnyFilterActive && (
                <Button
                  type="button"
                  variant="inline-action"
                  size="inline"
                  onClick={resetAllFilters}
                  className="text-[11px] [&_svg]:size-3"
                >
                  <RotateCcw className="size-3" aria-hidden="true" />
                  清空筛选
                </Button>
              )}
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
          <div className="flex items-center gap-1">
            {onSetAllHidden && state.selections.length > 0 && (
              <button
                type="button"
                data-testid="toggle-hide-all"
                onClick={() => onSetAllHidden(!allHidden)}
                className={cn(
                  "inline-flex min-h-7 cursor-pointer items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-muted-foreground transition-colors hover:bg-accent/60 hover:text-foreground",
                  FOCUS_RING,
                )}
              >
                {allHidden ? (
                  <>
                    <Eye className="size-3.5" aria-hidden="true" />
                    全部显示
                  </>
                ) : (
                  <>
                    <EyeOff className="size-3.5" aria-hidden="true" />
                    全部隐藏
                  </>
                )}
              </button>
            )}
            {onOpenMobileCalendar && state.selections.length > 0 && (
              <button
                type="button"
                onClick={onOpenMobileCalendar}
                className={cn(
                  "inline-flex min-h-7 cursor-pointer items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-primary hover:bg-accent/60 hover:underline lg:hidden",
                  FOCUS_RING,
                )}
              >
                <CalendarDays className="size-3.5" aria-hidden="true" />
                查看课表
              </button>
            )}
          </div>
        </div>
        {state.selections.length === 0 ? (
          <div
            ref={emptySelectedRef}
            tabIndex={-1}
            data-testid="empty-selected-courses"
            className="rounded-lg border border-dashed border-border bg-card/60 p-4 text-sm text-muted-foreground focus:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
          >
            {catalogLoading && hasPendingSharedLink ? (
              <p className="flex items-center gap-2">
                <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                正在加载分享的课表…
              </p>
            ) : (
              <>
                <p>还没有选课。从下方列表加入课程，或先看一份示例。</p>
                <Button
                  variant="outline"
                  size="sm"
                  className="mt-3"
                  disabled={catalogLoading || Boolean(catalogError)}
                  onClick={onLoadExample}
                >
                  <Sparkles aria-hidden="true" />
                  {catalogLoading ? "正在加载课程目录…" : "载入示例课表"}
                </Button>
              </>
            )}
          </div>
        ) : (
          <ul className="grid gap-2">
            {state.selections.map((selection) => {
              const course = courseIndex.get(selection.code);
              if (!course) return null;
              return (
                <SelectedCourseCard
                  key={course.code}
                  course={course}
                  indexEntry={searchIndex.get(course.code)}
                  selection={selection}
                  state={state}
                  selectedTerm={selectedTerm}
                  hasConflict={conflictCodes.has(course.code)}
                  hasExclusion={exclusionCodes.has(course.code)}
                  onPick={(type, sectionId) => onPick(course.code, type, sectionId)}
                  onColors={(colors) => onColors(course.code, colors)}
                  onMeetings={(sectionId, meetings) => onMeetings(course.code, sectionId, meetings)}
                  onResetMeetings={(sectionId) => onResetMeetings(course.code, sectionId)}
                  {...(onToggleHidden ? { onToggleHidden: () => onToggleHidden(course.code) } : {})}
                  onRemove={() => handleRemoveCourse(course.code)}
                  removeButtonRef={(node) => {
                    if (node) {
                      removeBtnRefs.current.set(course.code, node);
                    } else {
                      removeBtnRefs.current.delete(course.code);
                    }
                  }}
                />
              );
            })}
          </ul>
        )}
      </section>

      <section aria-labelledby="available-heading" className="grid gap-2">
        <p
          role="status"
          aria-live="polite"
          aria-atomic="true"
          data-testid="filter-live-region"
          className="sr-only"
        >
          {hasCriteria
            ? filtered.length === 0
              ? "没有符合当前筛选条件的课程"
              : `已筛选出 ${filtered.length} 门课程，共 ${courses.length} 门`
            : ""}
        </p>
        <h2 id="available-heading" className="font-display text-base font-semibold">
          可选课程
          {!catalogLoading && !catalogError && hasCriteria && (
            <span className="ml-2 text-sm font-normal text-muted-foreground">
              {filtered.length} / {courses.length} 门
            </span>
          )}
        </h2>
        {catalogLoading ? (
          <div
            role="status"
            aria-busy="true"
            aria-label="正在加载课程目录"
            className="grid gap-3 rounded-lg border border-dashed border-border bg-card/60 p-4 text-sm text-muted-foreground"
          >
            <div className="flex items-center gap-2">
              <Loader2 className="size-4 animate-spin" />
              <span>正在加载课程目录…</span>
            </div>
            <div className="flex flex-wrap gap-2">
              <span className="h-6 w-16 animate-pulse rounded-full bg-muted" />
              <span className="h-6 w-14 animate-pulse rounded-full bg-muted" />
              <span className="h-6 w-18 animate-pulse rounded-full bg-muted" />
              <span className="h-6 w-15 animate-pulse rounded-full bg-muted" />
            </div>
            <div className="h-3 w-24 animate-pulse rounded bg-muted/70" />
          </div>
        ) : catalogError ? (
          <div className="rounded-lg border border-dashed border-destructive/40 bg-card/60 p-4 text-sm text-muted-foreground">
            <StatusMessage variant="alert">
              <p>课程目录加载失败：{catalogError}</p>
            </StatusMessage>
            {onRetryCatalog && (
              <Button variant="outline" size="sm" className="mt-2.5" onClick={onRetryCatalog}>
                重试加载
              </Button>
            )}
          </div>
        ) : !hasCriteria ? (
          <div className="rounded-lg border border-dashed border-border bg-card/60 p-4 text-sm text-muted-foreground">
            <p>输入课号、课名或教师开始，也可以先挑一个学院。</p>
            <div className="mt-3 flex flex-wrap gap-2">
              {topSchools.map(([name, count]) => (
                <button
                  key={name}
                  type="button"
                  onClick={() => setSchool(name)}
                  className={cn(
                    "min-h-7 cursor-pointer rounded-full border border-input bg-background px-2.5 py-1 text-xs font-medium text-foreground transition-colors hover:bg-accent",
                    FOCUS_RING,
                  )}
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
              {filtered.slice(0, visibleLimit).map((course) => (
                <AvailableCourseRow
                  key={course.code}
                  course={course}
                  entry={searchIndex.get(course.code)}
                  keyword={keyword}
                  selected={selectedCodes.has(course.code)}
                  fit={fitMap.get(course.code)}
                  selectedTerm={selectedTerm}
                  courseOverrides={state.overrides[course.code]}
                  hasSelections={
                    state.selections.length > 0 || effectiveOccupiedByDay.dayMask !== 0
                  }
                  onAdd={onAdd}
                />
              ))}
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
});
