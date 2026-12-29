import {
  ArrowRightLeft,
  CalendarClock,
  Copy,
  Eye,
  EyeOff,
  FolderOutput,
  Palette,
  X,
} from "lucide-react";
import { createContext, lazy, memo, Suspense, useContext, useState } from "react";

import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { formatTerm, isUsableMeeting } from "@/lib/schedule/filters";
import { getMeetings, isOverridden } from "@/lib/schedule/state";
import { summarizeMeetings } from "@/lib/schedule/time";
import {
  CUSTOM_SECTION_ID,
  SECTION_TYPES,
  type Course,
  type CourseIndexEntry,
  type Meeting,
  type PlanState,
  type SectionType,
  type Selection,
  type TermFilter,
} from "@/lib/schedule/types";
import { cn } from "@/lib/utils";

import { ColorPicker } from "./ColorPicker";
import { useCourseHighlightStore, useIsCourseHighlighted } from "./highlightStore";

const SectionEditor = lazy(() =>
  import("./SectionEditor").then((m) => ({ default: m.SectionEditor })),
);

export interface PlanTransferTarget {
  id: string;
  name: string;
}

export interface CoursePlanTransferContextValue {
  plans: readonly PlanTransferTarget[];
  activePlanId: string;
  onTransferCourse: (code: string, targetPlanId: string, mode: "copy" | "move") => void;
}

// eslint-disable-next-line react-refresh/only-export-components
export const CoursePlanTransferContext = createContext<CoursePlanTransferContextValue | null>(null);

export interface SelectedCourseCardProps {
  course: Course;
  indexEntry?: CourseIndexEntry | undefined;
  selection: Selection;
  state: PlanState;
  selectedTerm?: TermFilter;
  hasConflict: boolean;
  hasExclusion: boolean;
  onPick: (type: SectionType, sectionId: string) => void;
  onColors: (colors: Partial<Pick<Selection, "bg" | "fg">>) => void;
  onMeetings: (sectionId: string, meetings: Meeting[]) => void;
  onResetMeetings: (sectionId: string) => void;
  onToggleHidden?: () => void;
  onRemove: () => void;
  removeButtonRef?: (node: HTMLButtonElement | null) => void;
  isHighlighted?: boolean;
  onHighlight?: (highlighted: boolean) => void;
}

function areSelectedCourseCardPropsEqual(
  prev: SelectedCourseCardProps,
  next: SelectedCourseCardProps,
): boolean {
  return (
    prev.course === next.course &&
    prev.indexEntry === next.indexEntry &&
    prev.selection === next.selection &&
    prev.state.overrides[prev.course.code] === next.state.overrides[next.course.code] &&
    prev.selectedTerm === next.selectedTerm &&
    prev.hasConflict === next.hasConflict &&
    prev.hasExclusion === next.hasExclusion &&
    prev.isHighlighted === next.isHighlighted
  );
}

export const SelectedCourseCard = memo(function SelectedCourseCard({
  course,
  indexEntry,
  selection,
  state,
  selectedTerm = "ALL",
  hasConflict,
  hasExclusion,
  onPick,
  onColors,
  onMeetings,
  onResetMeetings,
  onToggleHidden,
  onRemove,
  removeButtonRef,
  isHighlighted = false,
  onHighlight,
}: SelectedCourseCardProps) {
  const [editing, setEditing] = useState(false);
  const [showColors, setShowColors] = useState(false);
  const [transferOpen, setTransferOpen] = useState(false);
  const highlightStore = useCourseHighlightStore();
  const transferCtx = useContext(CoursePlanTransferContext);
  const highlighted = useIsCourseHighlighted(course.code, highlightStore, isHighlighted);
  const isHidden = Boolean(selection.hidden);
  const effectiveConflict = !isHidden && hasConflict;
  const effectiveExclusion = !isHidden && hasExclusion;
  const otherPlans = transferCtx
    ? transferCtx.plans.filter((p) => p.id !== transferCtx.activePlanId)
    : [];

  const picked = SECTION_TYPES.flatMap((type) => {
    const rawOfType = indexEntry
      ? indexEntry.sectionsByType[type]
      : course.sections.filter((s) => s.type === type);
    const ofType =
      selectedTerm === "ALL"
        ? rawOfType
        : [...rawOfType].sort(
            (a, b) => Number(b.term === selectedTerm) - Number(a.term === selectedTerm),
          );
    const current = rawOfType.find((s) => s.id === selection.picks[type]) ?? rawOfType[0];
    return current ? [{ type, ofType, current }] : [];
  });

  const mismatchedTermPicks =
    selectedTerm === "ALL" ? [] : picked.filter(({ current }) => current.term !== selectedTerm);

  const termSwitchTargets =
    selectedTerm === "ALL"
      ? []
      : mismatchedTermPicks
          .map(({ type, ofType }) => {
            const preferred =
              ofType.find(
                (s) =>
                  s.term === selectedTerm &&
                  getMeetings(state, course, s.id).some((m) => m.start < m.end),
              ) ?? ofType.find((s) => s.term === selectedTerm);
            return preferred ? { type, sectionId: preferred.id } : null;
          })
          .filter((item): item is { type: SectionType; sectionId: string } => item !== null);

  // 没有可用时间段时，这门课不会出现在周历上，也不参与冲突检测 —— 必须说清楚。
  const missingTimes = picked.some(
    ({ current }) =>
      (selectedTerm === "ALL" || current.term === selectedTerm) &&
      !getMeetings(state, course, current.id).some(isUsableMeeting),
  );

  return (
    <li
      data-testid={`selected-${course.code}`}
      data-highlighted={highlighted}
      data-hidden={isHidden}
      onMouseEnter={() => {
        highlightStore?.setHovered(course.code);
        onHighlight?.(true);
      }}
      onMouseLeave={() => {
        highlightStore?.clearAll(course.code);
        onHighlight?.(false);
      }}
      onFocus={() => {
        highlightStore?.setFocused(course.code);
        onHighlight?.(true);
      }}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
          highlightStore?.clearFocused(course.code);
          onHighlight?.(false);
        }
      }}
      className={cn(
        "rounded-lg border p-2.5 shadow-xs transition-[box-shadow,border-color,background-color] duration-150 sm:p-3",
        isHidden
          ? "border-border/80 bg-muted/50"
          : effectiveConflict
            ? "border-conflict bg-card"
            : effectiveExclusion
              ? "border-caution bg-card"
              : "border-border bg-card",
        highlighted && "ring-2 ring-ring/50 shadow-sm",
      )}
    >
      <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-start gap-2">
        <span
          aria-hidden
          className={cn(
            "mt-0.5 grid size-6 place-items-center rounded text-[10px] font-semibold transition-opacity",
            isHidden && "opacity-60",
          )}
          style={{ backgroundColor: selection.bg, color: selection.fg }}
        >
          Aa
        </span>
        <div className="min-w-0">
          <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
            <span className={cn("font-semibold tabular-nums", isHidden && "text-muted-foreground")}>
              {course.code}
            </span>
            <span className="text-xs text-muted-foreground">
              {course.credits} 学分 · {course.language}
            </span>
            {isHidden && (
              <span
                data-testid={`hidden-badge-${course.code}`}
                className="rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground"
              >
                已隐藏
              </span>
            )}
            {effectiveConflict && (
              <span className="rounded bg-conflict px-1.5 py-0.5 text-[10px] font-semibold text-background">
                时间冲突
              </span>
            )}
            {effectiveExclusion && (
              <span className="rounded bg-caution px-1.5 py-0.5 text-[10px] font-semibold text-background">
                互斥
              </span>
            )}
          </p>
          <p className="truncate text-sm text-muted-foreground" title={course.name}>
            {course.name}
          </p>
        </div>
        <div className="flex items-center gap-0.5">
          <button
            type="button"
            data-testid={`toggle-hide-${course.code}`}
            aria-label={isHidden ? `显示 ${course.code}` : `隐藏 ${course.code}`}
            aria-pressed={isHidden}
            title={isHidden ? "显示课程" : "隐藏课程"}
            onClick={onToggleHidden}
            className="grid size-8 cursor-pointer place-items-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
          >
            {isHidden ? (
              <EyeOff className="size-4" aria-hidden="true" />
            ) : (
              <Eye className="size-4" aria-hidden="true" />
            )}
          </button>
          <button
            ref={removeButtonRef}
            type="button"
            aria-label={`移除 ${course.code}`}
            onClick={onRemove}
            className="grid size-8 cursor-pointer place-items-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      <div className="mt-2.5 grid gap-1.5">
        {picked.map(({ type, ofType, current }) => (
          <label key={type} className="grid grid-cols-[2.25rem_minmax(0,1fr)] items-center gap-2">
            <span lang="en" className="text-xs font-semibold text-muted-foreground">
              {type}
            </span>
            <select
              aria-label={`${course.code} ${type} 班别`}
              value={current.id}
              onChange={(e) => onPick(type, e.target.value)}
              className="h-8 w-full min-w-0 cursor-pointer rounded-md border border-input bg-background px-2 text-xs focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-background"
            >
              {ofType.map((section) => (
                <option key={section.id} value={section.id}>
                  {formatTerm(section.term)} · {section.label} ·{" "}
                  {summarizeMeetings(getMeetings(state, course, section.id))} · {section.instructor}
                </option>
              ))}
            </select>
          </label>
        ))}
      </div>

      <dl className="mt-2.5 grid grid-cols-[auto_minmax(0,1fr)] gap-x-2 gap-y-0.5 text-xs">
        <dt className="text-muted-foreground">名额</dt>
        <dd className="tabular-nums">{course.quota}</dd>
        {course.prerequisites.length > 0 && (
          <>
            <dt className="text-muted-foreground">先修</dt>
            <dd>{course.prerequisites.join("、")}</dd>
          </>
        )}
        {course.exclusions.length > 0 && (
          <>
            <dt className="text-muted-foreground">互斥</dt>
            <dd className={cn(effectiveExclusion && "font-semibold text-caution-foreground")}>
              {course.exclusions.join("、")}
            </dd>
          </>
        )}
        {course.note && (
          <>
            <dt className="text-muted-foreground">备注</dt>
            <dd>{course.note}</dd>
          </>
        )}
      </dl>

      {mismatchedTermPicks.length > 0 && selectedTerm !== "ALL" && (
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-md bg-muted px-2 py-1.5 text-[11px] text-muted-foreground">
          <span>
            当前周历仅显示{selectedTerm === "FALL" ? "秋季" : "春季"}班别，所选班别未显示。
          </span>
          {termSwitchTargets.length > 0 && (
            <Button
              type="button"
              variant="inline-action"
              size="inline"
              onClick={() => {
                for (const target of termSwitchTargets) {
                  onPick(target.type, target.sectionId);
                }
              }}
              className="text-[11px]"
            >
              切到{selectedTerm === "FALL" ? "秋季" : "春季"}班别
            </Button>
          )}
        </div>
      )}

      {missingTimes && (
        <p className="mt-2 rounded-md bg-caution-soft px-2 py-1.5 text-[11px] text-caution-foreground">
          所选班别没有可用上课时间，不会出现在周历上，也不参与冲突检测。可在「编辑时间段」里补上。
        </p>
      )}

      <div className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1.5 border-t border-border pt-2">
        <button
          type="button"
          aria-expanded={showColors}
          onClick={() => setShowColors((open) => !open)}
          className="inline-flex min-h-8 cursor-pointer items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium text-primary hover:bg-accent/60 hover:underline focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background sm:min-h-7"
        >
          <Palette className="size-3.5" aria-hidden="true" />
          {showColors ? "收起配色" : "配色"}
          <span
            aria-hidden
            className="size-3 rounded-sm border border-foreground/25"
            style={{ backgroundColor: selection.bg }}
          />
        </button>
        <button
          type="button"
          aria-expanded={editing}
          onClick={() => setEditing((open) => !open)}
          className="inline-flex min-h-8 cursor-pointer items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium text-primary hover:bg-accent/60 hover:underline focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background sm:min-h-7"
        >
          <CalendarClock className="size-3.5" aria-hidden="true" />
          {editing ? "收起时间段编辑" : "编辑时间段"}
        </button>
        {transferCtx && otherPlans.length > 0 && (
          <Popover open={transferOpen} onOpenChange={setTransferOpen}>
            <PopoverTrigger
              data-testid={`transfer-course-trigger-${course.code}`}
              className="inline-flex min-h-8 cursor-pointer items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium text-primary hover:bg-accent/60 hover:underline focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background sm:min-h-7"
            >
              <FolderOutput className="size-3.5" aria-hidden="true" />
              复制/移至方案
            </PopoverTrigger>
            <PopoverContent
              align="start"
              data-testid={`transfer-course-popover-${course.code}`}
              aria-label={`将 ${course.code} 复制或移动到其他方案`}
              className="w-64 p-2.5"
            >
              <p className="mb-2 text-xs font-semibold text-foreground">
                将 {course.code} 复制或移动到：
              </p>
              <ul className="grid gap-1.5">
                {otherPlans.map((targetPlan) => (
                  <li
                    key={targetPlan.id}
                    className="flex items-center justify-between gap-2 rounded-md border border-border/70 bg-muted/30 px-2 py-1.5"
                  >
                    <span className="min-w-0 truncate text-xs font-medium text-foreground">
                      {targetPlan.name}
                    </span>
                    <span className="flex shrink-0 items-center gap-1">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        data-testid={`copy-course-${course.code}-to-${targetPlan.id}`}
                        onClick={() => {
                          setTransferOpen(false);
                          transferCtx.onTransferCourse(course.code, targetPlan.id, "copy");
                        }}
                        className="h-7 gap-1 px-2 text-[11px]"
                      >
                        <Copy className="size-3" aria-hidden="true" />
                        复制
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        data-testid={`move-course-${course.code}-to-${targetPlan.id}`}
                        onClick={() => {
                          setTransferOpen(false);
                          transferCtx.onTransferCourse(course.code, targetPlan.id, "move");
                        }}
                        className="h-7 gap-1 px-2 text-[11px]"
                      >
                        <ArrowRightLeft className="size-3" aria-hidden="true" />
                        移动
                      </Button>
                    </span>
                  </li>
                ))}
              </ul>
            </PopoverContent>
          </Popover>
        )}
      </div>

      {showColors && (
        <div className="mt-2">
          <ColorPicker code={course.code} bg={selection.bg} fg={selection.fg} onChange={onColors} />
        </div>
      )}

      <div className="mt-2.5">
        {editing && (
          <Suspense
            fallback={
              <div
                role="status"
                aria-busy="true"
                className="h-20 animate-pulse rounded-md border border-border/60 bg-muted/40"
              />
            }
          >
            <div className="grid gap-2">
              {picked.map(({ current }) => (
                <SectionEditor
                  key={current.id}
                  name={`${course.code} ${current.label}`}
                  title={current.label}
                  meetings={getMeetings(state, course, current.id)}
                  overridden={isOverridden(state, course.code, current.id)}
                  onChange={(meetings) => onMeetings(current.id, meetings)}
                  onReset={() => onResetMeetings(current.id)}
                />
              ))}
              <SectionEditor
                name={`${course.code} 自定义`}
                title="自定义时间段"
                meetings={state.overrides[course.code]?.[CUSTOM_SECTION_ID] ?? []}
                overridden={false}
                onChange={(meetings) => onMeetings(CUSTOM_SECTION_ID, meetings)}
              />
            </div>
          </Suspense>
        )}
      </div>
    </li>
  );
}, areSelectedCourseCardPropsEqual);
