import {
  AlertTriangle,
  ArrowLeftRight,
  BookOpen,
  ChevronDown,
  ChevronUp,
  Clock,
  Focus,
  MapPin,
  Palette,
  Trash2,
  User,
  X,
} from "lucide-react";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  indexConflictsByBlockKey,
  indexConflictsFromList,
  type Conflict,
  type Slot,
} from "@/lib/schedule/conflicts";
import { formatTerm } from "@/lib/schedule/filters";
import { PRESETS } from "@/lib/schedule/palette";
import {
  AUTO_FILTER_CLASH_FREE_THRESHOLD,
  buildSwitchOverlayData,
  getEligibleSectionsForType,
  resolveTermFilterFromLabel,
  type SectionSwitchTarget,
  type SwitchCandidateBlock,
} from "@/lib/schedule/section-switching";
import { getMeetings } from "@/lib/schedule/state";
import {
  DAYS,
  DAY_END,
  DAY_START,
  dayLabel,
  formatRange,
  formatTime,
  summarizeMeetings,
} from "@/lib/schedule/time";
import {
  SECTION_TYPES,
  type Block,
  type Course,
  type PlanState,
  type SectionType,
  type Selection,
  type TermFilter,
} from "@/lib/schedule/types";
import { cn } from "@/lib/utils";

import { ColorPicker } from "./ColorPicker";

const COLUMNS =
  "grid grid-cols-[2.1rem_repeat(6,minmax(0,1fr))] sm:grid-cols-[2.85rem_repeat(6,minmax(0,1fr))]";
/** Grid lines and the auto-fitted window both snap to half hours. */
const SNAP = 30;
/** One pixel per minute is too cramped for a short day, so the grid keeps a minimum height. */
const MIN_HEIGHT_PX = 460;
const MAX_HEIGHT_PX = 780;

export interface WeekCalendarProps {
  blocks: Block[];
  slots: Map<string, Slot>;
  conflictKeys: Set<string>;
  /** 当前学期筛选的文案；有值时周历只包含该学期班别。 */
  termLabel?: string | undefined;
  /** 当前学期筛选值；未传时从 termLabel 推断。 */
  selectedTerm?: TermFilter | undefined;
  /** 已选课程不为空时，空周历的原因和「还没选课」是两回事。 */
  hasSelections?: boolean;
  /** 课程目录与当前状态：传入后可在课表块弹层里查看详情、切换班别/配色或移除课程。 */
  courses?: readonly Course[];
  /** 可选预建课程索引 Map，传入后可避免在组件内重复遍历全量课程目录。 */
  courseByCode?: ReadonlyMap<string, Course>;
  /** 可选预计算冲突列表，传入后可避免颜色变更时重复运行 findConflicts。 */
  conflicts?: readonly Conflict[];
  state?: PlanState;
  onPick?: (code: string, type: SectionType, sectionId: string) => void;
  onColors?: (code: string, colors: Partial<Pick<Selection, "bg" | "fg">>) => void;
  onRemove?: (code: string) => void;
  onFocusCourse?: (code: string) => void;
  /** 外部联动高亮的课程代码（例如在左侧已选列表悬停/聚焦时）。 */
  highlightedCode?: string | null;
  onHighlightCourse?: (code: string | null) => void;
  /** 无障碍实时区域播报回调（例如进入/完成/取消课表切换模式）。 */
  onAnnounce?: ((message: string) => void) | undefined;
}

export const WeekCalendar = memo(function WeekCalendar({
  blocks,
  slots,
  conflictKeys,
  termLabel,
  selectedTerm,
  hasSelections = false,
  courses,
  courseByCode,
  conflicts,
  state,
  onPick,
  onColors,
  onRemove,
  onFocusCourse,
  highlightedCode = null,
  onHighlightCourse,
  onAnnounce,
}: WeekCalendarProps) {
  const [fullDay, setFullDay] = useState(false);
  const [activeBlockKey, setActiveBlockKey] = useState<string | null>(null);
  const [hoveredCode, setHoveredCode] = useState<string | null>(null);
  const [focusedCode, setFocusedCode] = useState<string | null>(null);
  const [showColors, setShowColors] = useState(false);
  const [isMobile, setIsMobile] = useState(false);
  const [switchTarget, setSwitchTarget] = useState<SectionSwitchTarget | null>(null);
  const [onlyClashFree, setOnlyClashFree] = useState(false);
  const [hoveredSwitchSectionId, setHoveredSwitchSectionId] = useState<string | null>(null);
  const [focusedSwitchSectionId, setFocusedSwitchSectionId] = useState<string | null>(null);
  const calendarRef = useRef<HTMLElement | null>(null);
  const firstCurrentSwitchRef = useRef<HTMLButtonElement | null>(null);
  const cancelSwitchButtonRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const mq = window.matchMedia("(max-width: 639px)");
    const sync = () => setIsMobile(mq.matches);
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);

  const courseMap = useMemo(() => {
    if (courseByCode) return courseByCode;
    const map = new Map<string, Course>();
    for (const course of courses ?? []) map.set(course.code, course);
    return map;
  }, [courseByCode, courses]);

  const selectionMap = useMemo(() => {
    const map = new Map<string, Selection>();
    for (const selection of state?.selections ?? []) map.set(selection.code, selection);
    return map;
  }, [state]);

  const effectiveTerm = selectedTerm ?? resolveTermFilterFromLabel(termLabel);

  const switchOverlay = useMemo(() => {
    if (!switchTarget || !state || !onPick) return null;
    const course = courseMap.get(switchTarget.code);
    const selection = selectionMap.get(switchTarget.code);
    if (!course || !selection) return null;
    return buildSwitchOverlayData({
      course,
      selection,
      state,
      type: switchTarget.type,
      term: effectiveTerm,
      baseBlocks: blocks,
      onlyClashFree,
    });
  }, [switchTarget, state, onPick, courseMap, selectionMap, effectiveTerm, blocks, onlyClashFree]);

  const isSwitching = switchOverlay !== null;
  const activeSwitchGroupId = hoveredSwitchSectionId ?? focusedSwitchSectionId;

  const cancelSwitching = useCallback(
    (announce = true) => {
      if (!switchTarget) return;
      const { code, type } = switchTarget;
      setSwitchTarget(null);
      setHoveredSwitchSectionId(null);
      setFocusedSwitchSectionId(null);
      if (announce) {
        onAnnounce?.(`已取消 ${code} ${type} 班别切换`);
      }
    },
    [switchTarget, onAnnounce],
  );

  const enterSwitchingMode = useCallback(
    (code: string, type: SectionType) => {
      if (!state || !onPick) return;
      const course = courseMap.get(code);
      const selection = selectionMap.get(code);
      if (!course || !selection) return;
      const eligible = getEligibleSectionsForType(course, state, type, effectiveTerm);
      if (eligible.length < 2) return;
      const ofType = course.sections.filter((s) => s.type === type);
      const pickedId = selection.picks[type];
      const currentId =
        (pickedId ? ofType.find((s) => s.id === pickedId) : undefined)?.id ?? ofType[0]?.id;
      const altCount = eligible.filter((s) => s.id !== currentId).length;
      const autoFilter = altCount > AUTO_FILTER_CLASH_FREE_THRESHOLD;

      setActiveBlockKey(null);
      setShowColors(false);
      setHoveredCode(null);
      setFocusedCode(null);
      onHighlightCourse?.(null);
      setOnlyClashFree(autoFilter);
      setHoveredSwitchSectionId(null);
      setFocusedSwitchSectionId(null);
      setSwitchTarget({ code, type });
      onAnnounce?.(
        `已进入 ${code} ${type} 课表切换模式，共 ${eligible.length} 个班别${autoFilter ? "，已自动开启无冲突筛选" : ""}，按 Escape 退出`,
      );
      if (typeof window !== "undefined") {
        window.requestAnimationFrame(() => {
          (firstCurrentSwitchRef.current ?? cancelSwitchButtonRef.current)?.focus();
        });
      }
    },
    [state, onPick, courseMap, selectionMap, effectiveTerm, onHighlightCourse, onAnnounce],
  );

  const commitSwitch = useCallback(
    (block: SwitchCandidateBlock) => {
      if (!onPick) return;
      onPick(block.code, block.sectionType, block.sectionId);
      setSwitchTarget(null);
      setHoveredSwitchSectionId(null);
      setFocusedSwitchSectionId(null);
      onAnnounce?.(`已将 ${block.code} ${block.sectionType} 切换为 ${block.label}`);
    },
    [onPick, onAnnounce],
  );

  useEffect(() => {
    if (switchTarget !== null && switchOverlay === null) {
      setSwitchTarget(null);
      setHoveredSwitchSectionId(null);
      setFocusedSwitchSectionId(null);
    }
  }, [switchTarget, switchOverlay]);

  useEffect(() => {
    if (!isSwitching) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        cancelSwitching(true);
      }
    };
    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (target && calendarRef.current && !calendarRef.current.contains(target)) {
        cancelSwitching(true);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    document.addEventListener("pointerdown", handlePointerDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      document.removeEventListener("pointerdown", handlePointerDown);
    };
  }, [isSwitching, cancelSwitching]);

  const { presentCodes, blocksByDay, switchByDay, fitted, hidden } = useMemo(() => {
    const codes = new Set<string>();
    const byDay: Block[][] = [[], [], [], [], [], [], []];
    const swByDay: {
      dimmed: Block[];
      current: SwitchCandidateBlock[];
      alternatives: SwitchCandidateBlock[];
    }[] = Array.from({ length: 7 }, () => ({ dimmed: [], current: [], alternatives: [] }));
    let first = Infinity;
    let last = -Infinity;
    let outOfRange = 0;

    const rangeSource = switchOverlay ? switchOverlay.allVisibleBlocks : blocks;

    for (const block of blocks) {
      codes.add(block.code);
      if (block.day >= 1 && block.day <= 6) {
        byDay[block.day]!.push(block);
      }
    }

    if (switchOverlay) {
      for (const block of switchOverlay.dimmedBlocks) {
        if (block.day >= 1 && block.day <= 6) swByDay[block.day]!.dimmed.push(block);
      }
      for (const block of switchOverlay.currentBlocks) {
        if (block.day >= 1 && block.day <= 6) swByDay[block.day]!.current.push(block);
      }
      for (const block of switchOverlay.alternativeBlocks) {
        if (block.day >= 1 && block.day <= 6) swByDay[block.day]!.alternatives.push(block);
      }
    }

    for (const block of rangeSource) {
      if (block.start < first) first = block.start;
      if (block.end > last) last = block.end;
      if (block.end <= DAY_START || block.start >= DAY_END) outOfRange += 1;
    }

    let fittedRange = { start: DAY_START, end: DAY_END };
    if (rangeSource.length > 0 && Number.isFinite(first) && Number.isFinite(last)) {
      const start = Math.max(DAY_START, Math.floor((first - SNAP) / SNAP) * SNAP);
      const end = Math.min(DAY_END, Math.ceil((last + SNAP) / SNAP) * SNAP);
      fittedRange = { start, end: Math.max(end, start + 2 * SNAP) };
    }

    return {
      presentCodes: codes,
      blocksByDay: byDay,
      switchByDay: swByDay,
      fitted: fittedRange,
      hidden: outOfRange,
    };
  }, [blocks, switchOverlay]);

  const activeCourseCode = useMemo(
    () => blocks.find((block) => block.key === activeBlockKey)?.code ?? null,
    [blocks, activeBlockKey],
  );

  const rawHighlightedCode =
    activeCourseCode ?? hoveredCode ?? focusedCode ?? highlightedCode ?? null;
  const effectiveHighlightedCode =
    rawHighlightedCode !== null && presentCodes.has(rawHighlightedCode) ? rawHighlightedCode : null;

  const conflictDetailsByKey = useMemo(
    () => (conflicts ? indexConflictsFromList(conflicts) : indexConflictsByBlockKey(blocks)),
    [conflicts, blocks],
  );

  const rangeStart = fullDay || blocks.length === 0 ? DAY_START : fitted.start;
  const rangeEnd = fullDay || blocks.length === 0 ? DAY_END : fitted.end;
  const span = rangeEnd - rangeStart;
  const height = Math.min(MAX_HEIGHT_PX, Math.max(MIN_HEIGHT_PX, span));

  const hourMarks = useMemo(() => {
    const marks: number[] = [];
    for (let minute = Math.ceil(rangeStart / 60) * 60; minute <= rangeEnd; minute += 60) {
      marks.push(minute);
    }
    return marks;
  }, [rangeStart, rangeEnd]);

  const halfMarks = useMemo(() => {
    const marks: number[] = [];
    for (let minute = rangeStart; minute <= rangeEnd; minute += SNAP) {
      if (minute % 60 === 30) marks.push(minute);
    }
    return marks;
  }, [rangeStart, rangeEnd]);

  const percent = (minutes: number) => `${((minutes - rangeStart) / span) * 100}%`;

  return (
    <section
      ref={calendarRef}
      aria-labelledby="calendar-heading"
      data-switching={isSwitching || undefined}
      className="overflow-hidden rounded-xl border border-border bg-card shadow-sm"
    >
      <h2 id="calendar-heading" className="sr-only">
        周历课程表
      </h2>
      {switchOverlay && (
        <div
          data-testid="section-switch-banner"
          className="flex flex-wrap items-center justify-between gap-2.5 border-b border-available-border/60 bg-available-soft px-3.5 py-2.5"
        >
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <span
              aria-hidden="true"
              className="size-2 shrink-0 rounded-full bg-primary motion-safe:animate-pulse"
            />
            <span className="text-xs font-semibold text-available-foreground">
              正在切换 {switchOverlay.target.code} · {switchOverlay.target.type}（共{" "}
              {switchOverlay.totalCandidates} 个班别，{switchOverlay.alternativeCount} 个可选）
            </span>
            {switchOverlay.hiddenConflictCount > 0 && (
              <span className="rounded-full bg-card/80 px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
                已隐藏 {switchOverlay.hiddenConflictCount} 个冲突班别
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              role="switch"
              aria-checked={onlyClashFree}
              data-testid="switch-clash-free-toggle"
              onClick={() => setOnlyClashFree((prev) => !prev)}
              className="inline-flex min-h-8 cursor-pointer items-center gap-2 rounded-md px-1.5 py-1 text-xs font-medium text-available-foreground transition-colors hover:bg-card/50 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring sm:min-h-7"
            >
              <span>仅显示无冲突班别</span>
              <span
                aria-hidden="true"
                className={cn(
                  "relative inline-flex h-4.5 w-8 shrink-0 items-center rounded-full p-0.5 transition-colors",
                  onlyClashFree ? "bg-primary" : "bg-muted-foreground/35",
                )}
              >
                <span
                  className={cn(
                    "size-3.5 rounded-full bg-card shadow-2xs transition-transform",
                    onlyClashFree ? "translate-x-3.5" : "translate-x-0",
                  )}
                />
              </span>
            </button>
            <button
              ref={cancelSwitchButtonRef}
              type="button"
              data-testid="switch-cancel-btn"
              onClick={() => cancelSwitching(true)}
              className="min-h-8 cursor-pointer rounded-md border border-available-border/70 bg-card/90 px-2.5 py-1 text-xs font-medium text-foreground transition-colors hover:bg-card focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring sm:min-h-7"
            >
              取消 (Esc)
            </button>
          </div>
        </div>
      )}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 pt-2.5">
        <p className="text-xs tabular-nums text-muted-foreground">
          {formatTime(rangeStart)}–{formatTime(rangeEnd)}
          {termLabel && <span className="ml-1.5">· 仅{termLabel}班别</span>}
          {!fullDay && blocks.length > 0 && <span className="ml-1.5">· 仅显示有课时段</span>}
          {blocks.length > 0 && (
            <span className="ml-1.5 hidden sm:inline">
              · 点击课程块快速调整 · 按{" "}
              <kbd className="rounded border border-border bg-muted/70 px-1 py-0.2 font-mono text-[10px] leading-none text-foreground/80">
                /
              </kbd>{" "}
              搜索
            </span>
          )}
        </p>
        {blocks.length > 0 && (
          <button
            type="button"
            aria-pressed={fullDay}
            onClick={() => setFullDay((open) => !open)}
            className="inline-flex min-h-8 cursor-pointer items-center gap-1 rounded-md px-2.5 py-1 text-xs text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background sm:min-h-7"
          >
            {fullDay ? (
              <>
                <ChevronUp className="size-3.5" aria-hidden="true" />
                收起到有课时间
              </>
            ) : (
              <>
                <ChevronDown className="size-3.5" aria-hidden="true" />
                显示全天
              </>
            )}
          </button>
        )}
      </div>

      <div
        tabIndex={0}
        role="region"
        aria-label="周历课程表横向滚动区域"
        className="overflow-x-auto rounded-b-xl focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
      >
        <div className="min-w-0 px-1 pb-4 pt-2 sm:px-2">
          <div className={cn(COLUMNS, "border-b border-border pb-2")}>
            <div />
            {DAYS.map((day) => (
              <div key={day} className="text-center font-display text-xs font-semibold sm:text-sm">
                {dayLabel(day)}
              </div>
            ))}
          </div>

          <div
            className={cn(COLUMNS, "relative mt-3")}
            style={{ height }}
            onClick={isSwitching ? () => cancelSwitching(true) : undefined}
          >
            <div className="relative col-start-1 row-start-1">
              {hourMarks.map((mark) => (
                <span
                  key={mark}
                  className="absolute right-1 -translate-y-1/2 text-[10px] tabular-nums text-muted-foreground sm:right-1.5 sm:text-[11px]"
                  style={{ top: percent(mark) }}
                >
                  {formatTime(mark)}
                </span>
              ))}
            </div>

            <div className="pointer-events-none relative col-[2/8] row-start-1">
              {hourMarks.map((mark) => (
                <div
                  key={mark}
                  className="absolute inset-x-0 border-t border-grid-line"
                  style={{ top: percent(mark) }}
                />
              ))}
              {halfMarks.map((mark) => (
                <div
                  key={mark}
                  className="absolute inset-x-0 border-t border-dashed border-grid-line/60"
                  style={{ top: percent(mark) }}
                />
              ))}
            </div>

            {DAYS.map((day) => {
              const daySwitch = switchByDay[day]!;
              return (
                <div
                  key={day}
                  data-testid={`day-${day}`}
                  className="relative row-start-1 border-l border-grid-line"
                  style={{ gridColumnStart: day + 1 }}
                >
                  {switchOverlay ? (
                    <>
                      {daySwitch.dimmed.map((b) => {
                        const start = Math.max(b.start, rangeStart);
                        const end = Math.min(b.end, rangeEnd);
                        if (end <= start) return null;
                        const slot = switchOverlay.slots.get(b.key) ?? { col: 0, cols: 1 };
                        const minutes = end - start;
                        const range = formatRange(b.start, b.end);
                        return (
                          <div
                            key={b.key}
                            data-testid="switch-dimmed-block"
                            data-code={b.code}
                            data-dimmed="true"
                            aria-hidden="true"
                            className="absolute p-px"
                            style={{
                              top: percent(start),
                              height: `${(minutes / span) * 100}%`,
                              left: `${(slot.col / slot.cols) * 100}%`,
                              width: `${100 / slot.cols}%`,
                            }}
                          >
                            <div
                              className="h-full overflow-hidden rounded-md border border-foreground/10 px-1 py-0.5 text-[10px] leading-[1.2] opacity-45 saturate-50 transition-opacity sm:px-1.5 sm:py-1 sm:text-[11px] sm:leading-[1.25]"
                              style={{ backgroundColor: b.bg, color: b.fg }}
                            >
                              <div className="flex items-baseline gap-0.5 overflow-hidden sm:gap-1">
                                <span className="min-w-0 truncate font-semibold tabular-nums">
                                  {b.code}
                                </span>
                                <span className="hidden truncate font-normal sm:inline">
                                  {b.label}
                                </span>
                              </div>
                              {minutes >= 40 && <p className="truncate tabular-nums">{range}</p>}
                            </div>
                          </div>
                        );
                      })}

                      {daySwitch.current.map((b) => {
                        const start = Math.max(b.start, rangeStart);
                        const end = Math.min(b.end, rangeEnd);
                        if (end <= start) return null;
                        const slot = switchOverlay.slots.get(b.key) ?? { col: 0, cols: 1 };
                        const minutes = end - start;
                        const range = formatRange(b.start, b.end);
                        const termText = b.term ? formatTerm(b.term) : "";
                        const isGroupActive = activeSwitchGroupId === b.sectionId;
                        const isFirstCurrent = switchOverlay.currentBlocks[0]?.key === b.key;
                        const showInstructor = minutes >= 60 && Boolean(b.instructor);
                        const showRange = minutes >= 40;
                        const details = [
                          `${b.code} ${b.label}（当前班别）`,
                          `${dayLabel(b.day)} ${range}`,
                          termText,
                          b.instructor,
                          b.location,
                          "点击保持当前班别并退出切换",
                        ].filter(Boolean);
                        const ariaLabel = [
                          b.label,
                          "当前",
                          showInstructor ? b.instructor : "",
                          showRange ? range : "",
                          b.code,
                          `${dayLabel(b.day)} ${range}`,
                          termText,
                          b.location,
                          "当前班别，点击保持并退出切换",
                        ]
                          .filter(Boolean)
                          .join(" ");
                        return (
                          <button
                            key={b.key}
                            ref={isFirstCurrent ? firstCurrentSwitchRef : undefined}
                            type="button"
                            data-testid="switch-current-block"
                            data-code={b.code}
                            data-section-id={b.sectionId}
                            data-group-hovered={isGroupActive}
                            title={details.join("\n")}
                            aria-label={ariaLabel}
                            onMouseEnter={() => setHoveredSwitchSectionId(b.sectionId)}
                            onMouseLeave={() =>
                              setHoveredSwitchSectionId((curr) =>
                                curr === b.sectionId ? null : curr,
                              )
                            }
                            onFocus={() => setFocusedSwitchSectionId(b.sectionId)}
                            onBlur={() =>
                              setFocusedSwitchSectionId((curr) =>
                                curr === b.sectionId ? null : curr,
                              )
                            }
                            onClick={(e) => {
                              e.stopPropagation();
                              cancelSwitching(true);
                            }}
                            className={cn(
                              "absolute cursor-pointer p-px text-left focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring",
                              isGroupActive ? "z-30" : "z-20",
                            )}
                            style={{
                              top: percent(start),
                              height: `${(minutes / span) * 100}%`,
                              left: `${(slot.col / slot.cols) * 100}%`,
                              width: `${100 / slot.cols}%`,
                            }}
                          >
                            <span
                              className={cn(
                                "flex h-full flex-col justify-between overflow-hidden rounded-md border-2 border-foreground/30 px-1 py-0.5 text-[10px] leading-[1.2] shadow-md ring-2 ring-primary ring-offset-1 ring-offset-card transition-all sm:px-1.5 sm:py-1 sm:text-[11px] sm:leading-[1.25]",
                                isGroupActive && "scale-[1.01] brightness-[1.03]",
                              )}
                              style={{ backgroundColor: b.bg, color: b.fg }}
                            >
                              <span className="flex items-start justify-between gap-1 overflow-hidden">
                                <span className="min-w-0 truncate font-bold tabular-nums">
                                  {b.label}
                                </span>{" "}
                                <span className="shrink-0 rounded bg-black/20 px-1 py-0.5 text-[9px] font-semibold leading-none">
                                  当前
                                </span>
                              </span>{" "}
                              <span className="block min-w-0">
                                {showInstructor && (
                                  <span className="block truncate opacity-95">{b.instructor}</span>
                                )}{" "}
                                {showRange && (
                                  <span className="block truncate tabular-nums opacity-90">
                                    {range}
                                  </span>
                                )}
                              </span>
                            </span>
                          </button>
                        );
                      })}

                      {daySwitch.alternatives.map((b) => {
                        const start = Math.max(b.start, rangeStart);
                        const end = Math.min(b.end, rangeEnd);
                        if (end <= start) return null;
                        const slot = switchOverlay.slots.get(b.key) ?? { col: 0, cols: 1 };
                        const minutes = end - start;
                        const range = formatRange(b.start, b.end);
                        const termText = b.term ? formatTerm(b.term) : "";
                        const isGroupActive = activeSwitchGroupId === b.sectionId;
                        const badgeText = b.sectionHasConflict
                          ? "冲突"
                          : isGroupActive
                            ? "点击切换"
                            : "无冲突";
                        const showInstructor = minutes >= 50 && Boolean(b.instructor);
                        const showRange = minutes >= 40;
                        const clashStatus = b.sectionHasConflict
                          ? b.collidingCodes.length > 0
                            ? `与 ${b.collidingCodes.join("/")} 冲突`
                            : "时间冲突"
                          : "无冲突";
                        const details = [
                          `${b.code} ${b.label}`,
                          `${dayLabel(b.day)} ${range}`,
                          termText,
                          b.instructor,
                          b.location,
                          clashStatus,
                          "点击切换为此班别",
                        ].filter(Boolean);
                        const ariaLabel = [
                          b.label,
                          badgeText,
                          showInstructor ? b.instructor : "",
                          showRange ? range : "",
                          b.code,
                          `${dayLabel(b.day)} ${range}`,
                          termText,
                          b.location,
                          clashStatus,
                          "点击切换为此班别",
                        ]
                          .filter(Boolean)
                          .join(" ");
                        return (
                          <button
                            key={b.key}
                            type="button"
                            data-testid="switch-option-block"
                            data-code={b.code}
                            data-section-id={b.sectionId}
                            data-conflict={b.sectionHasConflict}
                            data-group-hovered={isGroupActive}
                            title={details.join("\n")}
                            aria-label={ariaLabel}
                            onMouseEnter={() => setHoveredSwitchSectionId(b.sectionId)}
                            onMouseLeave={() =>
                              setHoveredSwitchSectionId((curr) =>
                                curr === b.sectionId ? null : curr,
                              )
                            }
                            onFocus={() => setFocusedSwitchSectionId(b.sectionId)}
                            onBlur={() =>
                              setFocusedSwitchSectionId((curr) =>
                                curr === b.sectionId ? null : curr,
                              )
                            }
                            onClick={(e) => {
                              e.stopPropagation();
                              commitSwitch(b);
                            }}
                            className={cn(
                              "absolute cursor-pointer p-px text-left focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring",
                              isGroupActive ? "z-30" : "z-10",
                            )}
                            style={{
                              top: percent(start),
                              height: `${(minutes / span) * 100}%`,
                              left: `${(slot.col / slot.cols) * 100}%`,
                              width: `${100 / slot.cols}%`,
                            }}
                          >
                            <span
                              className={cn(
                                "flex h-full flex-col justify-between overflow-hidden rounded-md border-dashed px-1 py-0.5 text-[10px] leading-[1.2] transition-all sm:px-1.5 sm:py-1 sm:text-[11px] sm:leading-[1.25]",
                                b.sectionHasConflict
                                  ? isGroupActive
                                    ? "border-2 border-conflict bg-conflict-soft text-conflict-foreground shadow-md ring-2 ring-conflict/25"
                                    : "border border-conflict/75 bg-conflict-soft/90 text-conflict-foreground hover:bg-conflict-soft"
                                  : isGroupActive
                                    ? "border-2 border-available bg-available-soft text-available-foreground shadow-md ring-2 ring-available/25"
                                    : "border border-available-border bg-available-soft/90 text-available-foreground hover:bg-available-soft",
                              )}
                            >
                              <span className="flex items-start justify-between gap-0.5 overflow-hidden">
                                <span className="min-w-0 truncate font-bold tabular-nums">
                                  {b.label}
                                </span>{" "}
                                <span
                                  className={cn(
                                    "shrink-0 rounded px-1 py-0.5 text-[9px] font-semibold leading-none",
                                    b.sectionHasConflict
                                      ? "bg-conflict text-background"
                                      : isGroupActive
                                        ? "bg-available text-primary-foreground"
                                        : "bg-available/15 text-available-foreground",
                                  )}
                                >
                                  {badgeText}
                                </span>
                              </span>{" "}
                              <span className="block min-w-0">
                                {showInstructor && (
                                  <span className="block truncate font-medium opacity-90">
                                    {b.instructor}
                                  </span>
                                )}{" "}
                                {showRange && (
                                  <span className="block truncate tabular-nums opacity-85">
                                    {range}
                                  </span>
                                )}
                              </span>
                            </span>
                          </button>
                        );
                      })}
                    </>
                  ) : (
                    (blocksByDay[day] ?? []).map((b) => {
                      const start = Math.max(b.start, rangeStart);
                      const end = Math.min(b.end, rangeEnd);
                      if (end <= start) return null;
                      const slot = slots.get(b.key) ?? { col: 0, cols: 1 };
                      const conflict = conflictKeys.has(b.key);
                      const blockConflicts = conflict
                        ? (conflictDetailsByKey.get(b.key) ?? [])
                        : [];
                      const conflictSummary =
                        blockConflicts.length > 0
                          ? `时间冲突：${blockConflicts
                              .map(
                                (item) =>
                                  `${dayLabel(item.day)} ${formatRange(item.start, item.end)} 与 ${item.other.code} ${item.other.label} 重叠`,
                              )
                              .join("；")}`
                          : conflict
                            ? "时间冲突"
                            : "";
                      const collidingCodes = Array.from(
                        new Set(blockConflicts.map((item) => item.other.code)),
                      );
                      const minutes = end - start;
                      const range = formatRange(b.start, b.end);
                      const termText = b.term ? formatTerm(b.term) : "";
                      const details = [
                        `${b.code} ${b.label}`,
                        `${dayLabel(b.day)} ${range}`,
                        termText,
                        b.location,
                        b.instructor,
                        conflictSummary,
                      ].filter(Boolean);
                      const ariaNameParts = [
                        `${b.code} ${b.label}`,
                        `${dayLabel(b.day)} ${range}`,
                        termText,
                        b.location,
                        b.instructor,
                        conflict ? "时间冲突" : "",
                      ].filter(Boolean);
                      const isOpen = activeBlockKey === b.key;
                      const isCourseHighlighted = effectiveHighlightedCode === b.code;
                      const isSiblingHighlighted = !isOpen && isCourseHighlighted;
                      const isDimmed =
                        effectiveHighlightedCode !== null && effectiveHighlightedCode !== b.code;
                      const course = isOpen ? courseMap.get(b.code) : undefined;
                      const selection = isOpen ? selectionMap.get(b.code) : undefined;
                      const picked =
                        isOpen && course && selection
                          ? SECTION_TYPES.flatMap((type) => {
                              const ofType = course.sections.filter((s) => s.type === type);
                              const current =
                                ofType.find((s) => s.id === selection.picks[type]) ?? ofType[0];
                              return current ? [{ type, ofType, current }] : [];
                            })
                          : [];

                      return (
                        <Popover
                          key={b.key}
                          open={isOpen}
                          onOpenChange={(open) => {
                            setActiveBlockKey(open ? b.key : null);
                            if (!open) setShowColors(false);
                          }}
                        >
                          <PopoverTrigger asChild>
                            <div
                              data-testid="cal-block"
                              data-code={b.code}
                              data-conflict={conflict}
                              data-highlighted={isCourseHighlighted}
                              data-dimmed={isDimmed}
                              title={details.join("\n")}
                              role="group"
                              tabIndex={0}
                              aria-haspopup="dialog"
                              aria-expanded={isOpen}
                              aria-label={ariaNameParts.join("，")}
                              aria-description={conflictSummary || undefined}
                              onMouseEnter={() => {
                                setHoveredCode(b.code);
                                onHighlightCourse?.(b.code);
                              }}
                              onMouseLeave={() => {
                                setHoveredCode((curr) => (curr === b.code ? null : curr));
                                onHighlightCourse?.(null);
                              }}
                              onFocus={() => {
                                setFocusedCode(b.code);
                                onHighlightCourse?.(b.code);
                              }}
                              onBlur={() => {
                                setFocusedCode((curr) => (curr === b.code ? null : curr));
                                onHighlightCourse?.(null);
                              }}
                              onKeyDown={(e) => {
                                if (e.key === "Enter" || e.key === " ") {
                                  e.preventDefault();
                                  setShowColors(false);
                                  setActiveBlockKey((current) =>
                                    current === b.key ? null : b.key,
                                  );
                                } else if (e.key === "Escape" && !isOpen) {
                                  e.preventDefault();
                                  setFocusedCode(null);
                                  onHighlightCourse?.(null);
                                  e.currentTarget.blur();
                                }
                              }}
                              className={cn(
                                "absolute cursor-pointer p-px focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring",
                                isOpen ? "z-20" : isSiblingHighlighted && "z-10",
                              )}
                              style={{
                                top: percent(start),
                                height: `${(minutes / span) * 100}%`,
                                left: `${(slot.col / slot.cols) * 100}%`,
                                width: `${100 / slot.cols}%`,
                              }}
                            >
                              <div
                                className={cn(
                                  "h-full overflow-hidden rounded-md px-1 py-0.5 text-[10px] leading-[1.2] shadow-sm transition-all duration-150 hover:shadow-md hover:brightness-[0.97] sm:px-1.5 sm:py-1 sm:text-[11px] sm:leading-[1.25]",
                                  conflict
                                    ? "border-[2px] border-conflict px-0.5 py-0.5 sm:border-[3px] sm:px-1"
                                    : "border border-foreground/10",
                                  isOpen &&
                                    "ring-2 ring-ring ring-offset-1 ring-offset-card shadow-md",
                                  isSiblingHighlighted &&
                                    "scale-[1.01] ring-2 ring-ring/80 ring-offset-1 ring-offset-card shadow-md",
                                  isDimmed && "opacity-85 saturate-50",
                                )}
                                style={{ backgroundColor: b.bg, color: b.fg }}
                              >
                                {conflict && (
                                  <div className="mb-0.5 flex flex-nowrap items-center gap-1 overflow-hidden">
                                    <span
                                      data-testid="conflict-badge"
                                      aria-hidden="true"
                                      className="inline-flex shrink-0 items-center gap-0.5 whitespace-nowrap rounded bg-conflict px-1 py-0.5 text-[10px] font-semibold leading-none text-background ring-1 ring-background/85 shadow-xs"
                                    >
                                      <AlertTriangle
                                        className="size-2.5 shrink-0"
                                        aria-hidden="true"
                                      />
                                      <span
                                        className={cn(slot.cols > 1 && "sr-only sm:not-sr-only")}
                                      >
                                        冲突
                                      </span>
                                    </span>
                                    {collidingCodes.length > 0 && minutes >= 50 && (
                                      <span
                                        aria-hidden="true"
                                        className="hidden min-w-0 truncate rounded bg-background/90 px-1 py-0.5 text-[9px] font-semibold leading-none text-conflict-foreground xl:inline-block"
                                      >
                                        撞 {collidingCodes.join("/")}
                                      </span>
                                    )}
                                  </div>
                                )}
                                <div className="flex items-baseline gap-0.5 overflow-hidden sm:gap-1">
                                  <span className="min-w-0 truncate font-semibold tabular-nums sm:shrink-0 sm:overflow-visible">
                                    {b.code}
                                  </span>
                                  <span className="hidden truncate font-normal sm:inline">
                                    {b.label}
                                  </span>
                                </div>
                                {minutes >= 40 && <p className="truncate tabular-nums">{range}</p>}
                                {minutes >= 60 && b.location && (
                                  <p className="truncate">{b.location}</p>
                                )}
                                {minutes >= 80 && b.instructor && (
                                  <p className="truncate">{b.instructor}</p>
                                )}
                              </div>
                            </div>
                          </PopoverTrigger>
                          {isOpen && (
                            <PopoverContent
                              side={isMobile ? "bottom" : day >= 5 ? "left" : "right"}
                              align={isMobile ? "center" : "start"}
                              collisionPadding={12}
                              data-testid="cal-block-popover"
                              className="w-80 max-w-[calc(100vw-1.5rem)] overflow-hidden p-0"
                            >
                              {/* 顶部课程配色指示条 */}
                              <div
                                aria-hidden
                                className="h-1.5 w-full"
                                style={{ backgroundColor: b.bg }}
                              />

                              <div className="space-y-3 p-3.5">
                                <div className="flex items-start justify-between gap-2">
                                  <div className="flex min-w-0 items-start gap-2">
                                    <span
                                      aria-hidden
                                      className="mt-0.5 grid size-6 shrink-0 place-items-center rounded text-[10px] font-semibold shadow-2xs"
                                      style={{ backgroundColor: b.bg, color: b.fg }}
                                    >
                                      Aa
                                    </span>
                                    <div className="min-w-0">
                                      <div className="flex flex-wrap items-center gap-1.5">
                                        <span className="font-semibold tabular-nums">{b.code}</span>
                                        {course && (
                                          <span className="text-xs text-muted-foreground">
                                            {course.credits} 学分
                                          </span>
                                        )}
                                        {course && (
                                          <span className="rounded bg-secondary px-1.5 py-0.5 text-[10px] font-medium text-secondary-foreground">
                                            {course.school}
                                          </span>
                                        )}
                                      </div>
                                      {course && (
                                        <p
                                          className="truncate text-xs text-muted-foreground"
                                          title={course.name}
                                        >
                                          {course.name}
                                        </p>
                                      )}
                                    </div>
                                  </div>
                                  <button
                                    type="button"
                                    aria-label="关闭课程详情"
                                    title="关闭 (Esc)"
                                    onClick={() => {
                                      setActiveBlockKey(null);
                                      setShowColors(false);
                                    }}
                                    className="grid size-8 shrink-0 cursor-pointer place-items-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring sm:size-6"
                                  >
                                    <X className="size-3.5" />
                                  </button>
                                </div>

                                {conflict && (
                                  <div className="flex items-start gap-2 rounded-lg border border-conflict/35 bg-conflict-soft px-2.5 py-2 text-xs text-conflict-foreground">
                                    <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-conflict" />
                                    <div className="min-w-0 flex-1">
                                      <p className="font-semibold">时间冲突</p>
                                      {blockConflicts.length > 0 && (
                                        <ul className="mt-1 grid gap-0.5 text-[11px] tabular-nums">
                                          {blockConflicts.map((item) => (
                                            <li key={`${item.other.key}-${item.start}-${item.end}`}>
                                              <span className="font-semibold">
                                                {dayLabel(item.day)}{" "}
                                                {formatRange(item.start, item.end)}
                                              </span>{" "}
                                              · 与 {item.other.code} {item.other.label} 重叠
                                            </li>
                                          ))}
                                        </ul>
                                      )}
                                    </div>
                                  </div>
                                )}

                                <dl className="grid gap-1.5 rounded-lg bg-muted/50 px-3 py-2.5 text-xs">
                                  <div className="flex items-center gap-2">
                                    <dt className="flex shrink-0 items-center gap-1 text-muted-foreground">
                                      <BookOpen className="size-3.5" />
                                      <span className="sr-only">班别</span>
                                    </dt>
                                    <dd className="min-w-0 truncate font-medium">
                                      {b.label}
                                      {termText ? ` · ${termText}` : ""}
                                    </dd>
                                  </div>
                                  <div className="flex items-center gap-2">
                                    <dt className="flex shrink-0 items-center gap-1 text-muted-foreground">
                                      <Clock className="size-3.5" />
                                      <span className="sr-only">时间</span>
                                    </dt>
                                    <dd className="tabular-nums">
                                      {dayLabel(b.day)} {range}
                                    </dd>
                                  </div>
                                  {b.location && (
                                    <div className="flex items-center gap-2">
                                      <dt className="flex shrink-0 items-center gap-1 text-muted-foreground">
                                        <MapPin className="size-3.5" />
                                        <span className="sr-only">地点</span>
                                      </dt>
                                      <dd className="min-w-0 truncate" title={b.location}>
                                        {b.location}
                                      </dd>
                                    </div>
                                  )}
                                  {b.instructor && (
                                    <div className="flex items-center gap-2">
                                      <dt className="flex shrink-0 items-center gap-1 text-muted-foreground">
                                        <User className="size-3.5" />
                                        <span className="sr-only">教师</span>
                                      </dt>
                                      <dd className="min-w-0 truncate" title={b.instructor}>
                                        {b.instructor}
                                      </dd>
                                    </div>
                                  )}
                                </dl>

                                {course && state && onPick && picked.length > 0 && (
                                  <div className="grid gap-2">
                                    {picked.map(({ type, ofType, current }) => {
                                      const eligibleCount = getEligibleSectionsForType(
                                        course,
                                        state,
                                        type,
                                        effectiveTerm,
                                      ).length;
                                      return (
                                        <div key={type} className="grid gap-1.5">
                                          <label className="grid grid-cols-[2.25rem_minmax(0,1fr)] items-center gap-2">
                                            <span className="text-xs font-semibold text-muted-foreground">
                                              {type}
                                            </span>
                                            <div className="relative min-w-0">
                                              <select
                                                aria-label={`${course.code} ${type} 班别（课表）`}
                                                value={current.id}
                                                onChange={(e) =>
                                                  onPick(course.code, type, e.target.value)
                                                }
                                                className="h-8 w-full min-w-0 cursor-pointer appearance-none rounded-md border border-input bg-background pl-2 pr-7 text-xs transition-colors hover:border-ring/60 focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-ring"
                                              >
                                                {ofType.map((section) => (
                                                  <option key={section.id} value={section.id}>
                                                    {section.term === "FALL" ? "秋季" : "春季"} ·{" "}
                                                    {section.label} ·{" "}
                                                    {summarizeMeetings(
                                                      getMeetings(state, course, section.id),
                                                    )}{" "}
                                                    · {section.instructor}
                                                  </option>
                                                ))}
                                              </select>
                                              <ChevronDown
                                                aria-hidden
                                                className="pointer-events-none absolute right-2 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground"
                                              />
                                            </div>
                                          </label>
                                          {eligibleCount >= 2 && (
                                            <button
                                              type="button"
                                              data-testid={`switch-on-grid-${course.code}-${type}`}
                                              onClick={() => enterSwitchingMode(course.code, type)}
                                              className="inline-flex min-h-8 w-full cursor-pointer items-center justify-center gap-1.5 rounded-md border border-available-border bg-available-soft px-2.5 py-1 text-xs font-medium text-available-foreground transition-colors hover:bg-available-soft/80 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring sm:min-h-7"
                                            >
                                              <ArrowLeftRight
                                                className="size-3.5 shrink-0"
                                                aria-hidden="true"
                                              />
                                              <span>
                                                在课表上切换 {type}（{eligibleCount} 个班别）
                                              </span>
                                            </button>
                                          )}
                                        </div>
                                      );
                                    })}
                                  </div>
                                )}

                                {selection && onColors && (
                                  <div className="space-y-2">
                                    <div className="flex items-center justify-between gap-2">
                                      <button
                                        type="button"
                                        aria-expanded={showColors}
                                        onClick={() => setShowColors((open) => !open)}
                                        className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-medium text-primary hover:underline"
                                      >
                                        <Palette className="size-3.5" />
                                        {showColors ? "收起配色" : "切换配色"}
                                      </button>
                                      <div
                                        className="flex items-center gap-1.5"
                                        role="group"
                                        aria-label={`${b.code} 快速配色`}
                                      >
                                        {PRESETS.slice(0, 6).map((preset) => {
                                          const active =
                                            preset.bg === selection.bg.toLowerCase() &&
                                            preset.fg === selection.fg.toLowerCase();
                                          return (
                                            <button
                                              key={preset.name}
                                              type="button"
                                              title={preset.name}
                                              aria-label={`快速配色 ${preset.name}`}
                                              aria-pressed={active}
                                              onClick={() =>
                                                onColors(b.code, { bg: preset.bg, fg: preset.fg })
                                              }
                                              className={cn(
                                                "size-6 cursor-pointer rounded-full border transition-transform hover:scale-110",
                                                active
                                                  ? "border-foreground ring-2 ring-ring"
                                                  : "border-foreground/20",
                                              )}
                                              style={{ backgroundColor: preset.bg }}
                                            />
                                          );
                                        })}
                                      </div>
                                    </div>
                                    {showColors && (
                                      <ColorPicker
                                        code={b.code}
                                        bg={selection.bg}
                                        fg={selection.fg}
                                        onChange={(colors) => onColors(b.code, colors)}
                                      />
                                    )}
                                  </div>
                                )}

                                {(onFocusCourse || onRemove) && (
                                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-2.5">
                                    {onFocusCourse ? (
                                      <Button
                                        type="button"
                                        variant="outline"
                                        size="sm"
                                        onClick={() => {
                                          setActiveBlockKey(null);
                                          setShowColors(false);
                                          onFocusCourse(b.code);
                                        }}
                                        className="min-h-8 gap-1 px-2.5 text-xs sm:h-7 sm:min-h-0 sm:px-2"
                                      >
                                        <Focus className="size-3.5" />
                                        在列表定位
                                      </Button>
                                    ) : (
                                      <span />
                                    )}
                                    {onRemove && (
                                      <Button
                                        type="button"
                                        variant="destructive"
                                        size="sm"
                                        onClick={() => {
                                          setActiveBlockKey(null);
                                          setShowColors(false);
                                          onRemove(b.code);
                                        }}
                                        className="min-h-8 gap-1 px-2.5 text-xs sm:h-7 sm:min-h-0 sm:px-2"
                                      >
                                        <Trash2 className="size-3.5" />
                                        移除课程
                                      </Button>
                                    )}
                                  </div>
                                )}
                              </div>
                            </PopoverContent>
                          )}
                        </Popover>
                      );
                    })
                  )}
                </div>
              );
            })}

            {blocks.length === 0 && (
              <p className="pointer-events-none col-[2/8] row-start-1 self-center text-center text-sm text-muted-foreground">
                {!hasSelections
                  ? "从左侧加入课程，课表会显示在这里"
                  : termLabel
                    ? `已选课程没有${termLabel}班别，换一个学期或改选班别后显示`
                    : "已选课程没有可显示的班别，先确认所选班别是否有上课时间"}
              </p>
            )}
          </div>
        </div>
      </div>
      {hidden > 0 && (
        <p className="border-t border-border px-4 py-2 text-xs text-muted-foreground">
          有 {hidden} 个时间段在 8:30–21:30 之外，未在周历中显示。
        </p>
      )}
    </section>
  );
});
