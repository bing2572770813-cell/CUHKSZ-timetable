import {
  AlertTriangle,
  ArrowLeftRight,
  ArrowRightLeft,
  BookOpen,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  Eye,
  Focus,
  MapPin,
  Palette,
  Trash2,
  User,
  X,
} from "lucide-react";
import {
  lazy,
  memo,
  Suspense,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MutableRefObject,
  type RefObject,
} from "react";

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
  type PersonalBlock,
  type PlanState,
  type SectionType,
  type Selection,
  type TermFilter,
} from "@/lib/schedule/types";
import { cn } from "@/lib/utils";

import { ColorPicker } from "./ColorPicker";
import {
  createCourseHighlightStore,
  useBlockHighlightState,
  useCourseHighlightStore,
  useIsCourseHighlighted,
  type CourseHighlightStore,
} from "./highlightStore";
import type { PersonalBlockDraft } from "./PersonalBlockModal";
import { CoursePlanTransferContext } from "./SelectedCourseCard";

const PersonalBlockModal = lazy(() =>
  import("./PersonalBlockModal").then((m) => ({ default: m.PersonalBlockModal })),
);

export interface WeekCalendarActions {
  enterSwitchingMode: (code: string, type: SectionType) => void;
  editPersonalBlockById: (id: string) => void;
}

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
  /** 当前学期筛选值；未传时从 termLabel 推断。 */
  selectedTerm?: TermFilter | undefined;
  /** 已选课程不为空时，空周历的原因和「还没选课」是两回事。 */
  hasSelections?: boolean;
  /** 是否所有已选课程均处于隐藏状态。 */
  allHidden?: boolean;
  /** 桌面端悬停/聚焦隐藏课程卡片时的半透明虚线预览块（不影响计划状态与冲突计算）。 */
  previewBlocks?: readonly Block[] | undefined;
  /** 课程目录与当前状态：传入后可在课表块弹层里查看详情、切换班别/配色或移除课程。 */
  courses?: readonly Course[];
  /** 可选预建课程索引 Map，传入后可避免在组件内重复遍历全量课程目录。 */
  courseByCode?: ReadonlyMap<string, Course>;
  /** 可选预计算冲突列表，传入后可避免颜色变更时重复运行 findConflicts。 */
  conflicts?: readonly Conflict[];
  state?: PlanState;
  onPick?: ((code: string, type: SectionType, sectionId: string) => void) | undefined;
  onColors?: ((code: string, colors: Partial<Pick<Selection, "bg" | "fg">>) => void) | undefined;
  onRemove?: ((code: string) => void) | undefined;
  onFocusCourse?: ((code: string) => void) | undefined;
  /** 外部联动高亮的课程代码（用于独立渲染或测试回退）。 */
  highlightedCode?: string | null;
  onHighlightCourse?: (code: string | null) => void;
  /** 个人时间段新增/编辑与删除回调。 */
  onSavePersonalBlock?: ((draft: PersonalBlockDraft) => void) | undefined;
  onDeletePersonalBlock?: ((id: string) => void) | undefined;
  /** 无障碍实时区域播报回调（例如进入/完成/取消课表切换模式）。 */
  onAnnounce?: ((message: string) => void) | undefined;
  /** 只读预览模式（例如预览他人分享课表时，仅保留块详情与冲突查看，隐藏编辑控件）。 */
  readOnly?: boolean;
  /** 外部操作引用（供冲突横幅直接触发课表内班别切换或个人时间段编辑）。 */
  actionsRef?: MutableRefObject<WeekCalendarActions | null>;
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
        data-section-id={b.sectionId}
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
      data-section-id={b.sectionId}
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

interface SwitchDimmedBlockProps {
  block: Block;
  rangeStart: number;
  rangeEnd: number;
  span: number;
  slot: Slot;
}

const SwitchDimmedBlock = memo(function SwitchDimmedBlock({
  block: b,
  rangeStart,
  rangeEnd,
  span,
  slot,
}: SwitchDimmedBlockProps) {
  const start = Math.max(b.start, rangeStart);
  const end = Math.min(b.end, rangeEnd);
  if (end <= start) return null;
  const minutes = end - start;
  const range = formatRange(b.start, b.end);
  return (
    <div
      data-testid="switch-dimmed-block"
      data-code={b.code}
      data-dimmed="true"
      aria-hidden="true"
      className="absolute p-px"
      style={{
        top: `${((start - rangeStart) / span) * 100}%`,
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
          <span className="min-w-0 truncate font-semibold tabular-nums">{b.code}</span>
          <span className="hidden truncate font-normal sm:inline">{b.label}</span>
        </div>
        {minutes >= 40 && <p className="truncate tabular-nums">{range}</p>}
      </div>
    </div>
  );
});

interface SwitchCurrentBlockProps {
  block: SwitchCandidateBlock;
  rangeStart: number;
  rangeEnd: number;
  span: number;
  slot: Slot;
  isFirstCurrent: boolean;
  firstCurrentRef: RefObject<HTMLButtonElement | null>;
  switchHighlightStore: CourseHighlightStore;
  onCancel: () => void;
}

const SwitchCurrentBlock = memo(function SwitchCurrentBlock({
  block: b,
  rangeStart,
  rangeEnd,
  span,
  slot,
  isFirstCurrent,
  firstCurrentRef,
  switchHighlightStore,
  onCancel,
}: SwitchCurrentBlockProps) {
  const isGroupActive = useIsCourseHighlighted(b.sectionId, switchHighlightStore);
  const start = Math.max(b.start, rangeStart);
  const end = Math.min(b.end, rangeEnd);
  if (end <= start) return null;
  const minutes = end - start;
  const range = formatRange(b.start, b.end);
  const termText = b.term ? formatTerm(b.term) : "";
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
      ref={isFirstCurrent ? firstCurrentRef : undefined}
      type="button"
      data-testid="switch-current-block"
      data-code={b.code}
      data-section-id={b.sectionId}
      data-group-hovered={isGroupActive}
      title={details.join("\n")}
      aria-label={ariaLabel}
      onMouseEnter={() => switchHighlightStore.setHovered(b.sectionId)}
      onMouseLeave={() => switchHighlightStore.clearHovered(b.sectionId)}
      onFocus={() => switchHighlightStore.setFocused(b.sectionId)}
      onBlur={() => switchHighlightStore.clearFocused(b.sectionId)}
      onClick={(e) => {
        e.stopPropagation();
        onCancel();
      }}
      className={cn(
        "absolute cursor-pointer p-px text-left focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring",
        isGroupActive ? "z-30" : "z-20",
      )}
      style={{
        top: `${((start - rangeStart) / span) * 100}%`,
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
          <span className="min-w-0 truncate font-bold tabular-nums">{b.label}</span>{" "}
          <span className="shrink-0 rounded bg-black/20 px-1 py-0.5 text-[9px] font-semibold leading-none">
            当前
          </span>
        </span>{" "}
        <span className="block min-w-0">
          {showInstructor && <span className="block truncate opacity-95">{b.instructor}</span>}{" "}
          {showRange && <span className="block truncate tabular-nums opacity-90">{range}</span>}
        </span>
      </span>
    </button>
  );
});

interface SwitchOptionBlockProps {
  block: SwitchCandidateBlock;
  rangeStart: number;
  rangeEnd: number;
  span: number;
  slot: Slot;
  switchHighlightStore: CourseHighlightStore;
  onCommit: (block: SwitchCandidateBlock) => void;
}

const SwitchOptionBlock = memo(function SwitchOptionBlock({
  block: b,
  rangeStart,
  rangeEnd,
  span,
  slot,
  switchHighlightStore,
  onCommit,
}: SwitchOptionBlockProps) {
  const isGroupActive = useIsCourseHighlighted(b.sectionId, switchHighlightStore);
  const start = Math.max(b.start, rangeStart);
  const end = Math.min(b.end, rangeEnd);
  if (end <= start) return null;
  const minutes = end - start;
  const range = formatRange(b.start, b.end);
  const termText = b.term ? formatTerm(b.term) : "";
  const badgeText = b.sectionHasConflict ? "冲突" : isGroupActive ? "点击切换" : "无冲突";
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
      type="button"
      data-testid="switch-option-block"
      data-code={b.code}
      data-section-id={b.sectionId}
      data-conflict={b.sectionHasConflict}
      data-group-hovered={isGroupActive}
      title={details.join("\n")}
      aria-label={ariaLabel}
      onMouseEnter={() => switchHighlightStore.setHovered(b.sectionId)}
      onMouseLeave={() => switchHighlightStore.clearHovered(b.sectionId)}
      onFocus={() => switchHighlightStore.setFocused(b.sectionId)}
      onBlur={() => switchHighlightStore.clearFocused(b.sectionId)}
      onClick={(e) => {
        e.stopPropagation();
        onCommit(b);
      }}
      className={cn(
        "absolute cursor-pointer p-px text-left focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring",
        isGroupActive ? "z-30" : "z-10",
      )}
      style={{
        top: `${((start - rangeStart) / span) * 100}%`,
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
          <span className="min-w-0 truncate font-bold tabular-nums">{b.label}</span>{" "}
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
            <span className="block truncate font-medium opacity-90">{b.instructor}</span>
          )}{" "}
          {showRange && <span className="block truncate tabular-nums opacity-85">{range}</span>}
        </span>
      </span>
    </button>
  );
});

export const WeekCalendar = memo(function WeekCalendar({
  blocks,
  slots,
  conflictKeys,
  termLabel,
  selectedTerm,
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
  onAnnounce,
  readOnly = false,
  actionsRef,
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
  const [switchTarget, setSwitchTarget] = useState<SectionSwitchTarget | null>(null);
  const [onlyClashFree, setOnlyClashFree] = useState(false);
  const [switchHighlightStore] = useState(() => createCourseHighlightStore());
  const calendarRef = useRef<HTMLElement | null>(null);
  const firstCurrentSwitchRef = useRef<HTMLButtonElement | null>(null);
  const cancelSwitchButtonRef = useRef<HTMLButtonElement | null>(null);
  const pendingFocusRestoreRef = useRef<
    { type: "switch"; code: string; sectionId?: string } | { type: "removed" } | null
  >(null);
  const transferContext = useContext(CoursePlanTransferContext);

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

  const cancelSwitching = useCallback(
    (announce = true, restoreFocus = true) => {
      if (!switchTarget) return;
      const { code, type } = switchTarget;
      if (restoreFocus) {
        pendingFocusRestoreRef.current = { type: "switch", code };
      }
      setSwitchTarget(null);
      switchHighlightStore.clearAll();
      if (announce) {
        onAnnounce?.(`已取消 ${code} ${type} 班别切换`);
      }
    },
    [switchTarget, switchHighlightStore, onAnnounce],
  );

  const handleCancelSwitching = useCallback(() => {
    cancelSwitching(true, true);
  }, [cancelSwitching]);

  const enterSwitchingMode = useCallback(
    (code: string, type: SectionType) => {
      if (readOnly || !state || !onPick) return;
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

      setActivePopover(null);
      setShowColors(false);
      highlightStore.clearAll(code);
      onHighlightCourse?.(null);
      setOnlyClashFree(autoFilter);
      switchHighlightStore.clearAll();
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
    [
      readOnly,
      state,
      onPick,
      courseMap,
      selectionMap,
      effectiveTerm,
      highlightStore,
      switchHighlightStore,
      onHighlightCourse,
      onAnnounce,
    ],
  );

  const commitSwitch = useCallback(
    (block: SwitchCandidateBlock) => {
      if (!onPick) return;
      pendingFocusRestoreRef.current = {
        type: "switch",
        code: block.code,
        sectionId: block.sectionId,
      };
      onPick(block.code, block.sectionType, block.sectionId);
      setSwitchTarget(null);
      switchHighlightStore.clearAll();
      onAnnounce?.(`已将 ${block.code} ${block.sectionType} 切换为 ${block.label}`);
    },
    [onPick, switchHighlightStore, onAnnounce],
  );

  useEffect(() => {
    if (switchTarget !== null && switchOverlay === null) {
      setSwitchTarget(null);
      switchHighlightStore.clearAll();
    }
  }, [switchTarget, switchOverlay, switchHighlightStore]);

  useEffect(() => {
    if (!isSwitching) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        cancelSwitching(true, true);
      }
    };
    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (target && calendarRef.current && !calendarRef.current.contains(target)) {
        cancelSwitching(true, false);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    document.addEventListener("pointerdown", handlePointerDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      document.removeEventListener("pointerdown", handlePointerDown);
    };
  }, [isSwitching, cancelSwitching]);

  // Restore keyboard focus deterministically after exiting section-switch mode or removing/moving a course.
  useEffect(() => {
    const pending = pendingFocusRestoreRef.current;
    if (!pending) return;
    if (pending.type === "switch" && isSwitching) return;
    pendingFocusRestoreRef.current = null;

    const root = calendarRef.current;
    if (!root) return;

    const calBlocks = Array.from(
      root.querySelectorAll<HTMLButtonElement>('[data-testid="cal-block"]'),
    );
    let target: HTMLElement | null = null;
    if (pending.type === "switch") {
      if (pending.sectionId) {
        target =
          calBlocks.find(
            (el) =>
              el.dataset["code"] === pending.code && el.dataset["sectionId"] === pending.sectionId,
          ) ?? null;
      }
      if (!target) {
        target = calBlocks.find((el) => el.dataset["code"] === pending.code) ?? null;
      }
      target ??= scrollContainerRef.current;
    } else {
      target = scrollContainerRef.current;
    }
    target?.focus({ preventScroll: true });
  }, [isSwitching, blocks]);

  const { presentCodes, blocksByDay, previewByDay, switchByDay, fitted, hidden } = useMemo(() => {
    const codes = new Set<string>();
    const byDay: Block[][] = [[], [], [], [], [], [], []];
    const ghostByDay: Block[][] = [[], [], [], [], [], [], []];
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
      const highlightKey =
        block.kind === "personal"
          ? `personal:${block.personalBlockId ?? block.sectionId}`
          : block.code;
      codes.add(highlightKey);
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

    for (const block of effectivePreviewBlocks) {
      if (block.day >= 1 && block.day <= 6) {
        ghostByDay[block.day]!.push(block);
      }
      if (block.start < first) first = block.start;
      if (block.end > last) last = block.end;
    }

    let fittedRange = { start: DAY_START, end: DAY_END };
    if (
      (rangeSource.length > 0 || effectivePreviewBlocks.length > 0) &&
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
      switchByDay: swByDay,
      fitted: fittedRange,
      hidden: outOfRange,
    };
  }, [blocks, effectivePreviewBlocks, switchOverlay]);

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

  const hasRenderedBlocks = blocks.length > 0 || effectivePreviewBlocks.length > 0 || isSwitching;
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
      if (readOnly || !onSavePersonalBlock) return;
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
    [readOnly, onSavePersonalBlock, personalBlockMap],
  );

  const editPersonalBlockById = useCallback(
    (id: string) => {
      if (readOnly || !onSavePersonalBlock) return;
      const source = personalBlockMap.get(id);
      if (!source) return;
      setActivePopover(null);
      setShowColors(false);
      setEditingPersonalBlock(source);
      setPersonalModalOpen(true);
    },
    [readOnly, onSavePersonalBlock, personalBlockMap],
  );

  useEffect(() => {
    if (!actionsRef) return;
    actionsRef.current = {
      enterSwitchingMode,
      editPersonalBlockById,
    };
    return () => {
      actionsRef.current = null;
    };
  }, [actionsRef, enterSwitchingMode, editPersonalBlockById]);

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
  const activePicked = useMemo(() => {
    if (readOnly || !activeBlock || !activeCourse || !activeSelection || !state) return [];
    return SECTION_TYPES.flatMap((type) => {
      const ofType = activeCourse.sections.filter((s) => s.type === type);
      const current = ofType.find((s) => s.id === activeSelection.picks[type]) ?? ofType[0];
      if (!current) return [];
      const eligibleCount = getEligibleSectionsForType(
        activeCourse,
        state,
        type,
        effectiveTerm,
      ).length;
      return [{ type, ofType, current, eligibleCount }];
    });
  }, [readOnly, activeBlock, activeCourse, activeSelection, state, effectiveTerm]);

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
              onClick={handleCancelSwitching}
              className="min-h-8 cursor-pointer rounded-md border border-available-border/70 bg-card/90 px-2.5 py-1 text-xs font-medium text-foreground transition-colors hover:bg-card focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring sm:min-h-7"
            >
              取消 (Esc)
            </button>
          </div>
        </div>
      )}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 pt-2.5">
        <p className="flex flex-wrap items-center text-xs tabular-nums text-muted-foreground">
          {readOnly && (
            <span
              data-testid="calendar-readonly-badge"
              className="mr-2 inline-flex items-center gap-1 rounded-full border border-primary/35 bg-primary/10 px-2 py-0.5 text-[11px] font-semibold text-primary"
            >
              <Eye className="size-3" aria-hidden="true" />
              只读预览
            </span>
          )}
          {formatTime(rangeStart)}–{formatTime(rangeEnd)}
          {termLabel && <span className="ml-1.5">· 仅{termLabel}班别</span>}
          {!fullDay && blocks.length > 0 && <span className="ml-1.5">· 仅显示有课时段</span>}
          {blocks.length > 0 && (
            <span className="ml-1.5 hidden sm:inline">
              {readOnly ? (
                "· 点击课程块查看详情与冲突"
              ) : (
                <>
                  · 点击课程块快速调整 · 按{" "}
                  <kbd className="rounded border border-border bg-muted/70 px-1 py-0.2 font-mono text-[10px] leading-none text-foreground/80">
                    Ctrl/⌘K
                  </kbd>{" "}
                  搜索
                </>
              )}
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
          {!readOnly && onSavePersonalBlock && (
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

            <div
              className={cn(COLUMNS, "relative mt-3")}
              style={{ height }}
              onClick={isSwitching ? () => cancelSwitching(true) : undefined}
            >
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

              {DAYS.map((day) => {
                const daySwitch = switchByDay[day]!;
                return (
                  <div
                    key={day}
                    data-testid={`day-${day}`}
                    className="relative row-start-1 snap-start border-l border-grid-line"
                    style={{ gridColumnStart: day + 1 }}
                  >
                    {switchOverlay ? (
                      <>
                        {daySwitch.dimmed.map((b) => (
                          <SwitchDimmedBlock
                            key={b.key}
                            block={b}
                            rangeStart={rangeStart}
                            rangeEnd={rangeEnd}
                            span={span}
                            slot={switchOverlay.slots.get(b.key) ?? DEFAULT_SLOT}
                          />
                        ))}

                        {daySwitch.current.map((b) => (
                          <SwitchCurrentBlock
                            key={b.key}
                            block={b}
                            rangeStart={rangeStart}
                            rangeEnd={rangeEnd}
                            span={span}
                            slot={switchOverlay.slots.get(b.key) ?? DEFAULT_SLOT}
                            isFirstCurrent={switchOverlay.currentBlocks[0]?.key === b.key}
                            firstCurrentRef={firstCurrentSwitchRef}
                            switchHighlightStore={switchHighlightStore}
                            onCancel={handleCancelSwitching}
                          />
                        ))}

                        {daySwitch.alternatives.map((b) => (
                          <SwitchOptionBlock
                            key={b.key}
                            block={b}
                            rangeStart={rangeStart}
                            rangeEnd={rangeEnd}
                            span={span}
                            slot={switchOverlay.slots.get(b.key) ?? DEFAULT_SLOT}
                            switchHighlightStore={switchHighlightStore}
                            onCommit={commitSwitch}
                          />
                        ))}
                      </>
                    ) : (
                      <>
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
                                !readOnly && onSavePersonalBlock
                                  ? handleEditPersonalBlock
                                  : undefined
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
                      </>
                    )}
                  </div>
                );
              })}

              {!isSwitching && blocks.length === 0 && effectivePreviewBlocks.length === 0 && (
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

            {!readOnly && activeCourse && state && onPick && activePicked.length > 0 && (
              <div className="grid gap-2">
                {activePicked.map(({ type, ofType, current, eligibleCount }) => {
                  return (
                    <div key={type} className="grid gap-1.5">
                      <label className="grid grid-cols-[2.25rem_minmax(0,1fr)] items-center gap-2">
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
                      {eligibleCount >= 2 && (
                        <button
                          type="button"
                          data-testid={`switch-on-grid-${activeCourse.code}-${type}`}
                          onClick={() => enterSwitchingMode(activeCourse.code, type)}
                          className="inline-flex min-h-8 w-full cursor-pointer items-center justify-center gap-1.5 rounded-md border border-available-border bg-available-soft px-2.5 py-1 text-xs font-medium text-available-foreground transition-colors hover:bg-available-soft/80 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring sm:min-h-7"
                        >
                          <ArrowLeftRight className="size-3.5 shrink-0" aria-hidden="true" />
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

            {!readOnly && activeSelection && onColors && (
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

            {!readOnly &&
              transferContext &&
              transferContext.plans.some((p) => p.id !== transferContext.activePlanId) && (
                <div className="space-y-1.5 border-t border-border pt-2.5">
                  <p className="text-[11px] font-medium text-muted-foreground">
                    复制或移至其他方案
                  </p>
                  <div className="grid gap-1">
                    {transferContext.plans
                      .filter((target) => target.id !== transferContext.activePlanId)
                      .map((target) => (
                        <div
                          key={target.id}
                          className="flex items-center justify-between gap-2 rounded-md bg-muted/40 px-2 py-1"
                        >
                          <span className="min-w-0 truncate text-xs font-medium">
                            {target.name}
                          </span>
                          <div className="flex shrink-0 items-center gap-1">
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              data-testid={`cal-copy-to-plan-${target.id}`}
                              onClick={() => {
                                const code = activeBlock.code;
                                setActivePopover(null);
                                setShowColors(false);
                                transferContext.onTransferCourse(code, target.id, "copy");
                              }}
                              className="h-6 gap-1 px-1.5 text-[11px]"
                            >
                              <Copy className="size-3" aria-hidden="true" />
                              复制
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              data-testid={`cal-move-to-plan-${target.id}`}
                              onClick={() => {
                                const code = activeBlock.code;
                                pendingFocusRestoreRef.current = { type: "removed" };
                                setActivePopover(null);
                                setShowColors(false);
                                highlightStore.clearAll(code);
                                transferContext.onTransferCourse(code, target.id, "move");
                              }}
                              className="h-6 gap-1 px-1.5 text-[11px]"
                            >
                              <ArrowRightLeft className="size-3" aria-hidden="true" />
                              移至
                            </Button>
                          </div>
                        </div>
                      ))}
                  </div>
                </div>
              )}

            {!readOnly && (onFocusCourse || onRemove) && (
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
                      pendingFocusRestoreRef.current = { type: "removed" };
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
      {!readOnly && onSavePersonalBlock && personalModalOpen && (
        <Suspense fallback={null}>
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
        </Suspense>
      )}
    </section>
  );
});
