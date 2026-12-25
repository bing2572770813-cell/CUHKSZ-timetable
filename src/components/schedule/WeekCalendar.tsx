import {
  AlertTriangle,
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
import { AnchoredPopover } from "@/components/ui/popover";
import {
  indexConflictsByBlockKey,
  indexConflictsFromList,
  type BlockConflictDetail,
  type Conflict,
  type Slot,
} from "@/lib/schedule/conflicts";
import { formatTerm } from "@/lib/schedule/filters";
import { PRESETS } from "@/lib/schedule/palette";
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
  type PersonalBlock,
  type PlanState,
  type SectionType,
  type Selection,
} from "@/lib/schedule/types";
import { cn } from "@/lib/utils";

import { ColorPicker } from "./ColorPicker";
import {
  createCourseHighlightStore,
  useBlockHighlightState,
  useCourseHighlightStore,
  type CourseHighlightStore,
} from "./highlightStore";
import { PersonalBlockModal, type PersonalBlockDraft } from "./PersonalBlockModal";

const COLUMNS =
  "grid grid-cols-[2.5rem_repeat(6,minmax(0,1fr))] sm:grid-cols-[2.85rem_repeat(6,minmax(0,1fr))]";
/** Grid lines and the auto-fitted window both snap to half hours. */
const SNAP = 30;
/** One pixel per minute is too cramped for a short day, so the grid keeps a minimum height. */
const MIN_HEIGHT_PX = 460;
const MAX_HEIGHT_PX = 780;

const DEFAULT_SLOT: Slot = { col: 0, cols: 1 };
const EMPTY_CONFLICTS: readonly BlockConflictDetail[] = [];

export interface WeekCalendarProps {
  blocks: Block[];
  slots: Map<string, Slot>;
  conflictKeys: Set<string>;
  /** 当前学期筛选的文案；有值时周历只包含该学期班别。 */
  termLabel?: string | undefined;
  /** 已选课程不为空时，空周历的原因和「还没选课」是两回事。 */
  hasSelections?: boolean;
  /** 是否所有已选课程均处于隐藏状态。 */
  allHidden?: boolean;
  /** 桌面端悬停/聚焦隐藏课程卡片时的半透明虚线预览块（不影响计划状态与冲突计算）。 */
  previewBlocks?: readonly Block[];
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
  /** 外部联动高亮的课程代码（用于独立渲染或测试回退）。 */
  highlightedCode?: string | null;
  onHighlightCourse?: (code: string | null) => void;
  /** 个人时间段新增/编辑与删除回调。 */
  onSavePersonalBlock?: (draft: PersonalBlockDraft) => void;
  onDeletePersonalBlock?: (id: string) => void;
}

interface CalendarBlockProps {
  block: Block;
  rangeStart: number;
  rangeEnd: number;
  span: number;
  slot: Slot;
  conflict: boolean;
  blockConflicts: readonly BlockConflictDetail[];
  isOpen: boolean;
  isMobile: boolean;
  isXl: boolean;
  activeCourseCode: string | null;
  highlightedCode: string | null;
  presentCodes: ReadonlySet<string>;
  highlightStore: CourseHighlightStore;
  onHighlightCourse?: ((code: string | null) => void) | undefined;
  onTogglePopover: (key: string, anchor: HTMLElement) => void;
  onEditPersonalBlock?: ((block: Block) => void) | undefined;
}

const CalendarBlock = memo(function CalendarBlock({
  block: b,
  rangeStart,
  rangeEnd,
  span,
  slot,
  conflict,
  blockConflicts,
  isOpen,
  isMobile,
  isXl,
  activeCourseCode,
  highlightedCode,
  presentCodes,
  highlightStore,
  onHighlightCourse,
  onTogglePopover,
  onEditPersonalBlock,
}: CalendarBlockProps) {
  const isPersonal = b.kind === "personal";
  const personalId = b.personalBlockId ?? b.sectionId;
  const blockHighlightKey = isPersonal ? `personal:${personalId}` : b.code;

  const highlightState = useBlockHighlightState(
    blockHighlightKey,
    highlightStore,
    activeCourseCode,
    highlightedCode,
    presentCodes,
  );

  const start = Math.max(b.start, rangeStart);
  const end = Math.min(b.end, rangeEnd);
  if (end <= start) return null;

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
  const collidingCodes = Array.from(new Set(blockConflicts.map((item) => item.other.code)));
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
  const showConflictText = conflict;
  const showCollidingText = conflict && isXl && collidingCodes.length > 0 && minutes >= 50;
  const showLabelText = slot.cols === 1 || !isMobile;
  const visiblePrefixParts = [
    showConflictText ? "冲突" : "",
    showCollidingText ? `撞 ${collidingCodes.join("/")}` : "",
    b.code,
    showLabelText ? b.label : "",
    minutes >= 40 ? range : "",
    minutes >= 60 ? b.location : "",
    minutes >= 80 ? b.instructor : "",
  ].filter(Boolean);
  const ariaNameParts = [
    visiblePrefixParts.join(" "),
    !showLabelText ? b.label : "",
    `${dayLabel(b.day)} ${range}`,
    termText,
    minutes < 60 ? b.location : "",
    minutes < 80 ? b.instructor : "",
    conflict ? "时间冲突" : "",
  ].filter(Boolean);

  const isCourseHighlighted = highlightState === "highlighted";
  const isSiblingHighlighted = !isOpen && isCourseHighlighted;
  const isDimmed = highlightState === "dimmed";

  if (isPersonal) {
    const personalVisiblePrefix = [
      showConflictText ? "冲突" : "",
      showCollidingText ? `撞 ${collidingCodes.join("/")}` : "",
      b.code,
      minutes >= 50 ? b.location : "",
      minutes >= 40 ? range : "",
    ].filter(Boolean);
    const personalAriaParts = [
      personalVisiblePrefix.join(" "),
      "个人时间",
      `${dayLabel(b.day)} ${range}`,
      minutes < 50 ? b.location : "",
      conflict ? "时间冲突" : "",
    ].filter(Boolean);

    return (
      <button
        type="button"
        data-testid="cal-block"
        data-kind="personal"
        data-personal-id={personalId}
        data-code={b.code}
        data-conflict={conflict}
        data-highlighted={isCourseHighlighted}
        data-dimmed={isDimmed}
        title={details.join("\n")}
        aria-haspopup={onEditPersonalBlock ? "dialog" : undefined}
        aria-label={personalAriaParts.join("，")}
        aria-description={conflictSummary || undefined}
        onClick={() => onEditPersonalBlock?.(b)}
        onMouseEnter={() => {
          highlightStore.setHovered(blockHighlightKey);
        }}
        onMouseLeave={() => {
          highlightStore.clearHovered(blockHighlightKey);
        }}
        onFocus={() => {
          highlightStore.setFocused(blockHighlightKey);
        }}
        onBlur={() => {
          highlightStore.clearFocused(blockHighlightKey);
        }}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.preventDefault();
            highlightStore.clearFocused(blockHighlightKey);
            e.currentTarget.blur();
          }
        }}
        className={cn(
          "absolute block cursor-pointer p-px text-left focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring",
          isSiblingHighlighted && "z-10",
        )}
        style={{
          top: `${((start - rangeStart) / span) * 100}%`,
          height: `${(minutes / span) * 100}%`,
          left: `${(slot.col / slot.cols) * 100}%`,
          width: `${100 / slot.cols}%`,
        }}
      >
        <div
          className={cn(
            "flex h-full flex-col justify-between overflow-hidden rounded-lg border-2 border-dashed bg-personal-bg px-1.5 py-1 text-[10px] leading-[1.2] text-personal-foreground transition-all duration-150 hover:bg-personal-bg-hover sm:px-2 sm:py-1.5 sm:text-[11px] sm:leading-[1.25]",
            conflict ? "border-conflict" : "border-personal-border",
            isSiblingHighlighted &&
              "scale-[1.01] ring-2 ring-ring/80 ring-offset-1 ring-offset-card shadow-sm",
            isDimmed && "opacity-80",
          )}
        >
          <div className="min-w-0">
            {conflict && (
              <div className="mb-0.5 flex flex-nowrap items-center gap-1 overflow-hidden">
                <span
                  data-testid="conflict-badge"
                  aria-hidden="true"
                  className="inline-flex shrink-0 items-center gap-0.5 whitespace-nowrap rounded bg-conflict px-1 py-0.5 text-[10px] font-semibold leading-none text-background ring-1 ring-background/85 shadow-xs"
                >
                  <AlertTriangle className="size-2.5 shrink-0" aria-hidden="true" />
                  <span>冲突 </span>
                </span>
                {collidingCodes.length > 0 && minutes >= 50 && (
                  <span
                    aria-hidden="true"
                    className="hidden min-w-0 truncate rounded bg-background/90 px-1 py-0.5 text-[9px] font-semibold leading-none text-conflict-foreground xl:inline-block"
                  >
                    撞 {collidingCodes.join("/")}{" "}
                  </span>
                )}
              </div>
            )}
            <p className="truncate font-semibold leading-tight">{b.code} </p>
            {minutes >= 50 && b.location && (
              <p className="mt-0.5 truncate text-[10px] text-personal-muted">{b.location} </p>
            )}
          </div>
          {minutes >= 40 && (
            <p className="truncate text-[10px] tabular-nums text-personal-muted">{range}</p>
          )}
        </div>
      </button>
    );
  }

  return (
    <button
      type="button"
      data-testid="cal-block"
      data-code={b.code}
      data-conflict={conflict}
      data-highlighted={isCourseHighlighted}
      data-dimmed={isDimmed}
      title={details.join("\n")}
      aria-haspopup="dialog"
      aria-expanded={isOpen}
      aria-label={ariaNameParts.join("，")}
      aria-description={conflictSummary || undefined}
      onClick={(e) => onTogglePopover(b.key, e.currentTarget)}
      onMouseEnter={() => {
        highlightStore.setHovered(b.code);
        onHighlightCourse?.(b.code);
      }}
      onMouseLeave={() => {
        highlightStore.clearHovered(b.code);
        onHighlightCourse?.(null);
      }}
      onFocus={() => {
        highlightStore.setFocused(b.code);
        onHighlightCourse?.(b.code);
      }}
      onBlur={() => {
        highlightStore.clearFocused(b.code);
        onHighlightCourse?.(null);
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape" && !isOpen) {
          e.preventDefault();
          highlightStore.clearFocused(b.code);
          onHighlightCourse?.(null);
          e.currentTarget.blur();
        }
      }}
      className={cn(
        "absolute block cursor-pointer p-px text-left focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring",
        isOpen ? "z-20" : isSiblingHighlighted && "z-10",
      )}
      style={{
        top: `${((start - rangeStart) / span) * 100}%`,
        height: `${(minutes / span) * 100}%`,
        left: `${(slot.col / slot.cols) * 100}%`,
        width: `${100 / slot.cols}%`,
      }}
    >
      <div
        className={cn(
          "h-full overflow-hidden rounded-md px-1.5 py-1 text-[11px] leading-[1.25] shadow-sm transition-all duration-150 hover:shadow-md hover:brightness-[0.97]",
          conflict
            ? "border-[2px] border-conflict px-1 py-0.5 sm:border-[3px] sm:px-1"
            : "border border-foreground/10",
          isOpen && "ring-2 ring-ring ring-offset-1 ring-offset-card shadow-md",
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
              <AlertTriangle className="size-2.5 shrink-0" aria-hidden="true" />
              <span>冲突 </span>
            </span>
            {collidingCodes.length > 0 && minutes >= 50 && (
              <span
                aria-hidden="true"
                className="hidden min-w-0 truncate rounded bg-background/90 px-1 py-0.5 text-[9px] font-semibold leading-none text-conflict-foreground xl:inline-block"
              >
                撞 {collidingCodes.join("/")}{" "}
              </span>
            )}
          </div>
        )}
        <div className="flex items-baseline gap-1 overflow-hidden">
          <span
            className={cn(
              "font-semibold tabular-nums",
              slot.cols > 1 ? "min-w-0 truncate sm:shrink-0 sm:overflow-visible" : "shrink-0",
            )}
          >
            {b.code}{" "}
          </span>
          <span className={cn("truncate font-normal", slot.cols > 1 ? "hidden sm:inline" : "")}>
            {b.label}{" "}
          </span>
        </div>
        {minutes >= 40 && <p className="truncate tabular-nums">{range} </p>}
        {minutes >= 60 && b.location && <p className="truncate">{b.location} </p>}
        {minutes >= 80 && b.instructor && <p className="truncate">{b.instructor}</p>}
      </div>
    </button>
  );
});

export const WeekCalendar = memo(function WeekCalendar({
  blocks,
  slots,
  conflictKeys,
  termLabel,
  hasSelections = false,
  allHidden = false,
  previewBlocks,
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
  onSavePersonalBlock,
  onDeletePersonalBlock,
}: WeekCalendarProps) {
  const [fullDay, setFullDay] = useState(false);
  const [activePopover, setActivePopover] = useState<{
    key: string;
    anchorEl: HTMLElement;
  } | null>(null);
  const [showColors, setShowColors] = useState(false);
  const [isMobile, setIsMobile] = useState(false);
  const [isXl, setIsXl] = useState(false);
  const [isDesktop, setIsDesktop] = useState(true);
  const [canScrollRight, setCanScrollRight] = useState(false);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const [personalModalOpen, setPersonalModalOpen] = useState(false);
  const [editingPersonalBlock, setEditingPersonalBlock] = useState<PersonalBlock | null>(null);

  const contextStore = useCourseHighlightStore();
  const [fallbackStore] = useState(() => createCourseHighlightStore());
  const highlightStore = contextStore ?? fallbackStore;

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const mobileMq = window.matchMedia("(max-width: 639px)");
    const narrowMq = window.matchMedia("(max-width: 1023px)");
    const xlMq = window.matchMedia("(min-width: 1280px)");
    const sync = () => {
      setIsMobile(mobileMq.matches);
      setIsDesktop(!narrowMq.matches);
      setIsXl(xlMq.matches);
    };
    sync();
    mobileMq.addEventListener("change", sync);
    narrowMq.addEventListener("change", sync);
    xlMq.addEventListener("change", sync);
    return () => {
      mobileMq.removeEventListener("change", sync);
      narrowMq.removeEventListener("change", sync);
      xlMq.removeEventListener("change", sync);
    };
  }, []);

  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el || typeof window === "undefined") return;

    const syncScrollHint = () => {
      const remaining = el.scrollWidth - el.clientWidth - el.scrollLeft;
      setCanScrollRight(remaining > 4);
    };

    syncScrollHint();
    el.addEventListener("scroll", syncScrollHint, { passive: true });
    window.addEventListener("resize", syncScrollHint, { passive: true });

    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined") {
      resizeObserver = new ResizeObserver(syncScrollHint);
      resizeObserver.observe(el);
    }

    return () => {
      el.removeEventListener("scroll", syncScrollHint);
      window.removeEventListener("resize", syncScrollHint);
      resizeObserver?.disconnect();
    };
  }, [blocks.length]);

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

  const personalBlockMap = useMemo(() => {
    const map = new Map<string, PersonalBlock>();
    for (const pb of state?.personalBlocks ?? []) map.set(pb.id, pb);
    return map;
  }, [state?.personalBlocks]);

  const effectivePreviewBlocks = useMemo(
    () => (isDesktop && previewBlocks && previewBlocks.length > 0 ? previewBlocks : []),
    [isDesktop, previewBlocks],
  );

  const { presentCodes, blocksByDay, previewByDay, fitted, hidden } = useMemo(() => {
    const codes = new Set<string>();
    const byDay: Block[][] = [[], [], [], [], [], [], []];
    const ghostByDay: Block[][] = [[], [], [], [], [], [], []];
    let first = Infinity;
    let last = -Infinity;
    let outOfRange = 0;

    for (const block of blocks) {
      const highlightKey =
        block.kind === "personal"
          ? `personal:${block.personalBlockId ?? block.sectionId}`
          : block.code;
      codes.add(highlightKey);
      if (block.day >= 1 && block.day <= 6) {
        byDay[block.day]!.push(block);
      }
      if (block.start < first) first = block.start;
      if (block.end > last) last = block.end;
      if (block.end <= DAY_START || block.start >= DAY_END) outOfRange += 1;
    }

    for (const block of effectivePreviewBlocks) {
      if (block.day >= 1 && block.day <= 6) {
        ghostByDay[block.day]!.push(block);
      }
      if (block.start < first) first = block.start;
      if (block.end > last) last = block.end;
    }

    let fittedRange = { start: DAY_START, end: DAY_END };
    if (
      (blocks.length > 0 || effectivePreviewBlocks.length > 0) &&
      Number.isFinite(first) &&
      Number.isFinite(last)
    ) {
      const start = Math.max(DAY_START, Math.floor((first - SNAP) / SNAP) * SNAP);
      const end = Math.min(DAY_END, Math.ceil((last + SNAP) / SNAP) * SNAP);
      fittedRange = { start, end: Math.max(end, start + 2 * SNAP) };
    }

    return {
      presentCodes: codes,
      blocksByDay: byDay,
      previewByDay: ghostByDay,
      fitted: fittedRange,
      hidden: outOfRange,
    };
  }, [blocks, effectivePreviewBlocks]);

  const activeBlock = useMemo(
    () =>
      activePopover ? (blocks.find((block) => block.key === activePopover.key) ?? null) : null,
    [blocks, activePopover],
  );
  const activeCourseCode = activeBlock?.code ?? null;

  const conflictDetailsByKey = useMemo(
    () => (conflicts ? indexConflictsFromList(conflicts) : indexConflictsByBlockKey(blocks)),
    [conflicts, blocks],
  );

  const hasRenderedBlocks = blocks.length > 0 || effectivePreviewBlocks.length > 0;
  const rangeStart = fullDay || !hasRenderedBlocks ? DAY_START : fitted.start;
  const rangeEnd = fullDay || !hasRenderedBlocks ? DAY_END : fitted.end;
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

  const handleTogglePopover = useCallback((key: string, anchor: HTMLElement) => {
    setShowColors(false);
    setActivePopover((current) => (current?.key === key ? null : { key, anchorEl: anchor }));
  }, []);

  const handleClosePopover = useCallback((open: boolean) => {
    if (!open) {
      setActivePopover(null);
      setShowColors(false);
    }
  }, []);

  const handleEditPersonalBlock = useCallback(
    (b: Block) => {
      if (!onSavePersonalBlock) return;
      const personalId = b.personalBlockId ?? b.sectionId;
      const source = personalBlockMap.get(personalId) ?? {
        id: personalId,
        title: b.code,
        days: [b.day],
        start: b.start,
        end: b.end,
        ...(b.location ? { location: b.location } : {}),
        blocksConflict: b.blocksConflict !== false,
      };
      setActivePopover(null);
      setShowColors(false);
      setEditingPersonalBlock(source);
      setPersonalModalOpen(true);
    },
    [onSavePersonalBlock, personalBlockMap],
  );

  const activeConflict = activeBlock ? conflictKeys.has(activeBlock.key) : false;
  const activeBlockConflicts = activeBlock
    ? activeConflict
      ? (conflictDetailsByKey.get(activeBlock.key) ?? EMPTY_CONFLICTS)
      : EMPTY_CONFLICTS
    : EMPTY_CONFLICTS;
  const activeCourse = activeBlock ? courseMap.get(activeBlock.code) : undefined;
  const activeSelection = activeBlock ? selectionMap.get(activeBlock.code) : undefined;
  const activeRange = activeBlock ? formatRange(activeBlock.start, activeBlock.end) : "";
  const activeTermText = activeBlock?.term ? formatTerm(activeBlock.term) : "";
  const activePicked =
    activeBlock && activeCourse && activeSelection
      ? SECTION_TYPES.flatMap((type) => {
          const ofType = activeCourse.sections.filter((s) => s.type === type);
          const current = ofType.find((s) => s.id === activeSelection.picks[type]) ?? ofType[0];
          return current ? [{ type, ofType, current }] : [];
        })
      : [];

  return (
    <section
      aria-labelledby="calendar-heading"
      className="rounded-xl border border-border bg-card shadow-sm"
    >
      <h2 id="calendar-heading" className="sr-only">
        周历课程表
      </h2>
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 pt-2.5">
        <p className="text-xs tabular-nums text-muted-foreground">
          {formatTime(rangeStart)}–{formatTime(rangeEnd)}
          {termLabel && <span className="ml-1.5">· 仅{termLabel}班别</span>}
          {!fullDay && blocks.length > 0 && <span className="ml-1.5">· 仅显示有课时段</span>}
          {blocks.length > 0 && (
            <span className="ml-1.5 hidden sm:inline">
              · 点击课程块快速调整 · 按{" "}
              <kbd className="rounded border border-border bg-muted/70 px-1 py-0.2 font-mono text-[10px] leading-none text-foreground/80">
                Ctrl/⌘K
              </kbd>{" "}
              搜索
            </span>
          )}
        </p>
        <div className="flex items-center gap-2">
          {canScrollRight && (
            <span
              data-testid="calendar-scroll-hint"
              className="inline-flex items-center gap-1 text-[11px] font-medium text-muted-foreground sm:hidden"
            >
              左右滑动查看整周 →
            </span>
          )}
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
          {onSavePersonalBlock && (
            <button
              type="button"
              data-testid="add-personal-block-trigger"
              onClick={() => {
                setActivePopover(null);
                setShowColors(false);
                setEditingPersonalBlock(null);
                setPersonalModalOpen(true);
              }}
              className="inline-flex min-h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-border bg-background px-2.5 py-1 text-xs font-medium text-foreground shadow-2xs transition-colors hover:bg-accent focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background sm:min-h-7"
            >
              <Clock className="size-3.5 text-primary" aria-hidden="true" />+ 添加个人时间
            </button>
          )}
        </div>
      </div>

      <div className="relative">
        <div
          ref={scrollContainerRef}
          tabIndex={0}
          role="region"
          aria-label="周历课程表横向滚动区域"
          className="snap-x snap-proximity scroll-pl-[2.5rem] overflow-x-auto rounded-b-xl focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring sm:snap-none sm:scroll-pl-0"
        >
          <div className="min-w-[740px] pb-4 pl-0 pr-1 pt-2 sm:min-w-0 sm:px-2">
            <div className={cn(COLUMNS, "border-b border-border pb-2")}>
              <div
                aria-hidden="true"
                className="sticky left-0 z-30 border-r border-grid-line/70 bg-card sm:static sm:z-auto sm:border-r-0 sm:bg-transparent"
              />
              {DAYS.map((day) => (
                <div
                  key={day}
                  className="text-center font-display text-xs font-semibold sm:text-sm"
                >
                  {dayLabel(day)}
                </div>
              ))}
            </div>

            <div className={cn(COLUMNS, "relative mt-3")} style={{ height }}>
              <div
                data-testid="calendar-time-rail"
                className="sticky left-0 z-30 col-start-1 row-start-1 border-r border-grid-line/70 bg-card sm:relative sm:z-auto sm:border-r-0 sm:bg-transparent"
              >
                {hourMarks.map((mark) => (
                  <span
                    key={mark}
                    className="absolute right-1.5 -translate-y-1/2 text-[10px] tabular-nums text-muted-foreground sm:text-[11px]"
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

              {DAYS.map((day) => (
                <div
                  key={day}
                  data-testid={`day-${day}`}
                  className="relative row-start-1 snap-start border-l border-grid-line"
                  style={{ gridColumnStart: day + 1 }}
                >
                  {(blocksByDay[day] ?? []).map((b) => {
                    const conflict = conflictKeys.has(b.key);
                    return (
                      <CalendarBlock
                        key={b.key}
                        block={b}
                        rangeStart={rangeStart}
                        rangeEnd={rangeEnd}
                        span={span}
                        slot={slots.get(b.key) ?? DEFAULT_SLOT}
                        conflict={conflict}
                        blockConflicts={
                          conflict
                            ? (conflictDetailsByKey.get(b.key) ?? EMPTY_CONFLICTS)
                            : EMPTY_CONFLICTS
                        }
                        isOpen={b.kind !== "personal" && activeBlock?.key === b.key}
                        isMobile={isMobile}
                        isXl={isXl}
                        activeCourseCode={activeCourseCode}
                        highlightedCode={highlightedCode}
                        presentCodes={presentCodes}
                        highlightStore={highlightStore}
                        onHighlightCourse={onHighlightCourse}
                        onTogglePopover={handleTogglePopover}
                        onEditPersonalBlock={
                          onSavePersonalBlock ? handleEditPersonalBlock : undefined
                        }
                      />
                    );
                  })}
                  {(previewByDay[day] ?? []).map((b) => {
                    const start = Math.max(b.start, rangeStart);
                    const end = Math.min(b.end, rangeEnd);
                    if (end <= start) return null;
                    const minutes = end - start;
                    const range = formatRange(b.start, b.end);
                    return (
                      <div
                        key={`preview:${b.key}`}
                        data-testid="cal-preview-block"
                        data-code={b.code}
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-x-0 z-10 p-px"
                        style={{
                          top: percent(start),
                          height: `${(minutes / span) * 100}%`,
                        }}
                      >
                        <div
                          className="h-full overflow-hidden rounded-md border-[1.5px] border-dashed px-1 py-0.5 text-[10px] leading-[1.2] backdrop-blur-[1px] sm:px-1.5 sm:py-1 sm:text-[11px] sm:leading-[1.25]"
                          style={{
                            backgroundColor: `color-mix(in srgb, ${b.bg} 58%, transparent)`,
                            borderColor: `color-mix(in srgb, ${b.bg} 70%, ${b.fg})`,
                            color: b.fg,
                          }}
                        >
                          <div className="flex items-start justify-between gap-1 overflow-hidden">
                            <div className="flex min-w-0 items-baseline gap-0.5 overflow-hidden sm:gap-1">
                              <span className="min-w-0 truncate font-semibold tabular-nums sm:shrink-0 sm:overflow-visible">
                                {b.code}
                              </span>
                              <span className="hidden truncate font-normal opacity-85 sm:inline">
                                {b.label}
                              </span>
                            </div>
                            <span
                              className="shrink-0 rounded px-1 py-0.5 text-[9px] font-semibold leading-none"
                              style={{
                                backgroundColor:
                                  "color-mix(in srgb, currentColor 12%, transparent)",
                              }}
                            >
                              预览
                            </span>
                          </div>
                          {minutes >= 40 && (
                            <p className="truncate opacity-80 tabular-nums">{range}</p>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              ))}

              {blocks.length === 0 && effectivePreviewBlocks.length === 0 && (
                <p className="pointer-events-none col-[2/8] row-start-1 self-center text-center text-sm text-muted-foreground">
                  {!hasSelections
                    ? "从左侧加入课程，课表会显示在这里"
                    : allHidden
                      ? "当前已选课程均已隐藏，点击「全部显示」或课程卡片上的眼睛图标恢复显示"
                      : termLabel
                        ? `已选课程没有${termLabel}班别，换一个学期或改选班别后显示`
                        : "已选课程没有可显示的班别，先确认所选班别是否有上课时间"}
                </p>
              )}
            </div>
          </div>
        </div>

        {canScrollRight && (
          <div
            aria-hidden="true"
            data-testid="calendar-scroll-fade"
            className="pointer-events-none absolute inset-y-0 right-0 z-30 w-8 rounded-br-xl bg-gradient-to-l from-card via-card/75 to-transparent sm:hidden"
          />
        )}
      </div>

      {activeBlock && activePopover && (
        <AnchoredPopover
          open
          anchorEl={activePopover.anchorEl}
          onOpenChange={handleClosePopover}
          side={isMobile ? "bottom" : activeBlock.day >= 5 ? "left" : "right"}
          align={isMobile ? "center" : "start"}
          collisionPadding={12}
          data-testid="cal-block-popover"
          aria-label={`${activeBlock.code} ${activeBlock.label} 课程详情`}
          className="w-80 max-w-[calc(100vw-1.5rem)] overflow-hidden p-0"
        >
          {/* 顶部课程配色指示条 */}
          <div aria-hidden className="h-1.5 w-full" style={{ backgroundColor: activeBlock.bg }} />

          <div className="space-y-3 p-3.5">
            <div className="flex items-start justify-between gap-2">
              <div className="flex min-w-0 items-start gap-2">
                <span
                  aria-hidden
                  className="mt-0.5 grid size-6 shrink-0 place-items-center rounded text-[10px] font-semibold shadow-2xs"
                  style={{ backgroundColor: activeBlock.bg, color: activeBlock.fg }}
                >
                  Aa
                </span>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-semibold tabular-nums">{activeBlock.code}</span>
                    {activeCourse && (
                      <span className="text-xs text-muted-foreground">
                        {activeCourse.credits} 学分
                      </span>
                    )}
                    {activeCourse && (
                      <span className="rounded bg-secondary px-1.5 py-0.5 text-[10px] font-medium text-secondary-foreground">
                        {activeCourse.school}
                      </span>
                    )}
                  </div>
                  {activeCourse && (
                    <p className="truncate text-xs text-muted-foreground" title={activeCourse.name}>
                      {activeCourse.name}
                    </p>
                  )}
                </div>
              </div>
              <button
                type="button"
                aria-label="关闭课程详情"
                title="关闭 (Esc)"
                onClick={() => {
                  const anchor = activePopover.anchorEl;
                  setActivePopover(null);
                  setShowColors(false);
                  if (anchor.isConnected) {
                    anchor.focus({ preventScroll: true });
                  }
                }}
                className="grid size-8 shrink-0 cursor-pointer place-items-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring sm:size-6"
              >
                <X className="size-3.5" />
              </button>
            </div>

            {activeConflict && (
              <div className="flex items-start gap-2 rounded-lg border border-conflict/35 bg-conflict-soft px-2.5 py-2 text-xs text-conflict-foreground">
                <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-conflict" />
                <div className="min-w-0 flex-1">
                  <p className="font-semibold">时间冲突</p>
                  {activeBlockConflicts.length > 0 && (
                    <ul className="mt-1 grid gap-0.5 text-[11px] tabular-nums">
                      {activeBlockConflicts.map((item) => (
                        <li key={`${item.other.key}-${item.start}-${item.end}`}>
                          <span className="font-semibold">
                            {dayLabel(item.day)} {formatRange(item.start, item.end)}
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
                  {activeBlock.label}
                  {activeTermText ? ` · ${activeTermText}` : ""}
                </dd>
              </div>
              <div className="flex items-center gap-2">
                <dt className="flex shrink-0 items-center gap-1 text-muted-foreground">
                  <Clock className="size-3.5" />
                  <span className="sr-only">时间</span>
                </dt>
                <dd className="tabular-nums">
                  {dayLabel(activeBlock.day)} {activeRange}
                </dd>
              </div>
              {activeBlock.location && (
                <div className="flex items-center gap-2">
                  <dt className="flex shrink-0 items-center gap-1 text-muted-foreground">
                    <MapPin className="size-3.5" />
                    <span className="sr-only">地点</span>
                  </dt>
                  <dd className="min-w-0 truncate" title={activeBlock.location}>
                    {activeBlock.location}
                  </dd>
                </div>
              )}
              {activeBlock.instructor && (
                <div className="flex items-center gap-2">
                  <dt className="flex shrink-0 items-center gap-1 text-muted-foreground">
                    <User className="size-3.5" />
                    <span className="sr-only">教师</span>
                  </dt>
                  <dd className="min-w-0 truncate" title={activeBlock.instructor}>
                    {activeBlock.instructor}
                  </dd>
                </div>
              )}
            </dl>

            {activeCourse && state && onPick && activePicked.length > 0 && (
              <div className="grid gap-1.5">
                {activePicked.map(({ type, ofType, current }) => (
                  <label
                    key={type}
                    className="grid grid-cols-[2.25rem_minmax(0,1fr)] items-center gap-2"
                  >
                    <span className="text-xs font-semibold text-muted-foreground">{type}</span>
                    <div className="relative min-w-0">
                      <select
                        aria-label={`${activeCourse.code} ${type} 班别（课表）`}
                        value={current.id}
                        onChange={(e) => onPick(activeCourse.code, type, e.target.value)}
                        className="h-8 w-full min-w-0 cursor-pointer appearance-none rounded-md border border-input bg-background pl-2 pr-7 text-xs transition-colors hover:border-ring/60 focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-ring"
                      >
                        {ofType.map((section) => (
                          <option key={section.id} value={section.id}>
                            {section.term === "FALL" ? "秋季" : "春季"} · {section.label} ·{" "}
                            {summarizeMeetings(getMeetings(state, activeCourse, section.id))} ·{" "}
                            {section.instructor}
                          </option>
                        ))}
                      </select>
                      <ChevronDown
                        aria-hidden
                        className="pointer-events-none absolute right-2 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground"
                      />
                    </div>
                  </label>
                ))}
              </div>
            )}

            {activeSelection && onColors && (
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <Button
                    type="button"
                    variant="inline-action"
                    size="inline"
                    aria-expanded={showColors}
                    onClick={() => setShowColors((open) => !open)}
                    className="gap-1.5"
                  >
                    <Palette className="size-3.5" aria-hidden="true" />
                    {showColors ? "收起配色" : "切换配色"}
                  </Button>
                  <div
                    className="flex items-center gap-1.5"
                    role="group"
                    aria-label={`${activeBlock.code} 快速配色`}
                  >
                    {PRESETS.slice(0, 6).map((preset) => {
                      const active =
                        preset.bg === activeSelection.bg.toLowerCase() &&
                        preset.fg === activeSelection.fg.toLowerCase();
                      return (
                        <button
                          key={preset.name}
                          type="button"
                          title={preset.name}
                          aria-label={`快速配色 ${preset.name}`}
                          aria-pressed={active}
                          onClick={() =>
                            onColors(activeBlock.code, { bg: preset.bg, fg: preset.fg })
                          }
                          className={cn(
                            "size-6 cursor-pointer rounded-full border transition-transform hover:scale-110",
                            active ? "border-foreground ring-2 ring-ring" : "border-foreground/20",
                          )}
                          style={{ backgroundColor: preset.bg }}
                        />
                      );
                    })}
                  </div>
                </div>
                {showColors && (
                  <ColorPicker
                    code={activeBlock.code}
                    bg={activeSelection.bg}
                    fg={activeSelection.fg}
                    onChange={(colors) => onColors(activeBlock.code, colors)}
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
                      setActivePopover(null);
                      setShowColors(false);
                      onFocusCourse(activeBlock.code);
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
                      const code = activeBlock.code;
                      setActivePopover(null);
                      setShowColors(false);
                      highlightStore.clearHovered(code);
                      highlightStore.clearFocused(code);
                      onRemove(code);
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
        </AnchoredPopover>
      )}

      {hidden > 0 && (
        <p className="border-t border-border px-4 py-2 text-xs text-muted-foreground">
          有 {hidden} 个时间段在 8:30–21:30 之外，未在周历中显示。
        </p>
      )}
      {onSavePersonalBlock && (
        <PersonalBlockModal
          open={personalModalOpen}
          onOpenChange={(open) => {
            setPersonalModalOpen(open);
            if (!open) setEditingPersonalBlock(null);
          }}
          initialBlock={editingPersonalBlock}
          onSave={onSavePersonalBlock}
          {...(onDeletePersonalBlock ? { onDelete: onDeletePersonalBlock } : {})}
        />
      )}
    </section>
  );
});
