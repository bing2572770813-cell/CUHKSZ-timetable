import { createFileRoute } from "@tanstack/react-router";
import { CalendarDays, Columns2, GraduationCap, ListChecks, Loader2 } from "lucide-react";
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import { ConflictBanner } from "@/components/schedule/ConflictBanner";
import { ControlPanel } from "@/components/schedule/ControlPanel";
import { ShareButton } from "@/components/schedule/ShareButton";
import { WeekCalendar } from "@/components/schedule/WeekCalendar";
import { Button } from "@/components/ui/button";
import {
  EXAMPLE_CODES,
  getLoadedCourseCatalog,
  loadCourseCatalog,
  type CourseCatalog,
} from "@/lib/schedule/catalog";
import { findConflicts, findExclusions, layoutBlocks } from "@/lib/schedule/conflicts";
import {
  addCourse,
  blocksForTerm,
  courseHasBlocks,
  EMPTY_STATE,
  fittingPicks,
  groupMeetingsByDay,
  removeCourse,
  resetMeetings,
  resolveBlocks,
  resolveScheduleBlocks,
  scheduleSignature,
  setColors,
  setMeetings,
  setPick,
} from "@/lib/schedule/state";
import type { Block, Course, CourseIndexEntry, PlanState } from "@/lib/schedule/types";
import { decodeState, encodeState, type PlanSearch } from "@/lib/schedule/url-state";
import { cn } from "@/lib/utils";

const loadDegreeProgressPanel = () =>
  import("@/components/DegreeProgressPanel").then((m) => ({ default: m.DegreeProgressPanel }));

const DegreeProgressPanel = lazy(loadDegreeProgressPanel);

const EMPTY_COURSES: readonly Course[] = [];
const EMPTY_COURSE_MAP: ReadonlyMap<string, Course> = new Map();
const EMPTY_INDEX_MAP: ReadonlyMap<string, CourseIndexEntry> = new Map();
const EMPTY_EXCLUSION_INDEX: ReadonlyMap<string, ReadonlySet<string>> = new Map();

function DegreeProgressFallback() {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-label="正在加载专业修读进度"
      className="grid gap-4 rounded-xl border border-border bg-card p-5 shadow-sm"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="grid gap-2">
          <div className="h-5 w-44 animate-pulse rounded bg-muted" />
          <div className="h-3.5 w-64 animate-pulse rounded bg-muted/70" />
        </div>
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <Loader2 className="size-3.5 animate-spin" />
          正在加载专业修读进度…
        </div>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="h-10 animate-pulse rounded-lg bg-muted/70" />
        <div className="h-10 animate-pulse rounded-lg bg-muted/70" />
      </div>
      <div className="h-3 w-full animate-pulse rounded-full bg-muted/80" />
      <div className="grid gap-2.5">
        <div className="h-16 animate-pulse rounded-lg border border-border/60 bg-muted/40" />
        <div className="h-16 animate-pulse rounded-lg border border-border/60 bg-muted/40" />
        <div className="h-16 animate-pulse rounded-lg border border-border/60 bg-muted/40" />
      </div>
    </div>
  );
}

const CREDIT = "2026 AI Vibe Coding 大赛";
const TITLE = "选课试排器｜课表试排与冲突检测";
const DESCRIPTION =
  "基于真实课程数据试排课表、检测冲突、用链接分享，实际开课与时间请以教务系统为准。";

type MainView = "schedule" | "progress" | "split";

export const Route = createFileRoute("/")({
  validateSearch: (search: Record<string, unknown>): PlanSearch => {
    const result: PlanSearch = {};
    const s = search["s"];
    const o = search["o"];
    if (typeof s === "string" && s !== "") result.s = s;
    if (typeof o === "string" && o !== "") result.o = o;
    return result;
  },
  head: () => ({
    meta: [
      { title: TITLE },
      { name: "description", content: DESCRIPTION },
      { property: "og:title", content: TITLE },
      { property: "og:description", content: DESCRIPTION },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Index,
});

function Index() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const initialSearchRef = useRef(search);

  const [catalog, setCatalog] = useState<CourseCatalog | null>(() => getLoadedCourseCatalog());
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [catalogAttempt, setCatalogAttempt] = useState(0);
  // The link is read once as soon as the catalog is available; afterwards this state is the
  // working copy and the effect below mirrors it back into the address bar.
  const [state, setState] = useState<PlanState>(() => {
    const preloaded = getLoadedCourseCatalog();
    return preloaded ? decodeState(search, preloaded.byCode) : EMPTY_STATE;
  });
  const [hydratedFromSearch, setHydratedFromSearch] = useState(
    () => getLoadedCourseCatalog() !== null,
  );
  const [ready, setReady] = useState(false);
  const [selectedTerm, setSelectedTerm] = useState<"ALL" | "FALL" | "SPRING">("ALL");
  const [selectedLevel, setSelectedLevel] = useState<"ALL" | "UG" | "PG">("ALL");
  const [mobileTab, setMobileTab] = useState<"panel" | "calendar">("panel");
  const [mainView, setMainView] = useState<MainView>("schedule");
  useEffect(() => setReady(true), []);

  useEffect(() => {
    if (catalog) return;
    let cancelled = false;
    setCatalogError(null);
    void loadCourseCatalog()
      .then((loaded) => {
        if (cancelled) return;
        setCatalog(loaded);
        setState((prev) =>
          prev === EMPTY_STATE ? decodeState(initialSearchRef.current, loaded.byCode) : prev,
        );
        setHydratedFromSearch(true);
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        setCatalogError(error instanceof Error ? error.message : "请检查网络后重试");
      });
    return () => {
      cancelled = true;
    };
  }, [catalog, catalogAttempt]);

  const retryCatalog = useCallback(() => {
    setCatalogError(null);
    setCatalogAttempt((attempt) => attempt + 1);
  }, []);

  const allCourses = catalog?.courses ?? EMPTY_COURSES;
  const courseByCode = catalog?.byCode ?? EMPTY_COURSE_MAP;
  const courseIndexByCode = catalog?.indexByCode ?? EMPTY_INDEX_MAP;
  const exclusionIndex = catalog?.exclusionIndex ?? EMPTY_EXCLUSION_INDEX;
  const catalogLoading = catalog === null && catalogError === null;

  const prefetchDegreeProgress = useCallback(() => {
    void loadDegreeProgressPanel();
  }, []);

  // 【2 的位置】从 state.selections 提取当前已选课程代码，传给修读进度组件做“本学期拟选”双色预览
  const selectedCodesKey = state.selections.map((s) => s.code).join("\0");
  const plannedCourseCodes = useMemo(
    () => (selectedCodesKey ? selectedCodesKey.split("\0") : []),
    [selectedCodesKey],
  );

  const visibleCourses = useMemo(() => {
    if (selectedTerm === "ALL" && selectedLevel === "ALL") return allCourses;
    return allCourses.filter((course) => {
      const terms = (course as { terms?: string[] }).terms;
      const matchesTerm =
        selectedTerm === "ALL" || (Array.isArray(terms) ? terms.includes(selectedTerm) : true);

      const level = (course as { level?: string }).level;
      const matchesLevel = selectedLevel === "ALL" || (level ? level === selectedLevel : true);

      return matchesTerm && matchesLevel;
    });
  }, [allCourses, selectedTerm, selectedLevel]);

  const encoded = useMemo(() => encodeState(state), [state]);
  useEffect(() => {
    // Wait until the catalog has loaded and initial URL state has been hydrated so a shared
    // link (?s=...) is never overwritten with an empty query during chunk loading.
    if (!hydratedFromSearch) return;
    // Short delay: dragging a color picker would otherwise hit the browser's history rate limit.
    const timer = window.setTimeout(() => {
      void navigate({ to: ".", search: encoded, replace: true, resetScroll: false });
    }, 150);
    return () => window.clearTimeout(timer);
  }, [encoded, hydratedFromSearch, navigate]);

  // 仅依赖选课、班别签名与时间覆盖解析课表几何结构：
  // 修改颜色（setColors）只走 O(blocks) 的颜色映射，完全跳过冲突扫描、布局与占用区间重建。
  const scheduleKey = scheduleSignature(state.selections);
  const scheduleBlocks = useMemo(
    () => resolveScheduleBlocks(scheduleKey, state.overrides, courseByCode, selectedTerm),
    [scheduleKey, state.overrides, courseByCode, selectedTerm],
  );
  const blocks = useMemo<Block[]>(() => {
    if (scheduleBlocks.length === 0) return scheduleBlocks;
    const colorsByCode = new Map(state.selections.map((sel) => [sel.code, sel]));
    return scheduleBlocks.map((block) => {
      const sel = colorsByCode.get(block.code);
      if (!sel) return block;
      return { ...block, bg: sel.bg, fg: sel.fg };
    });
  }, [scheduleBlocks, state.selections]);

  const termLabel = selectedTerm === "ALL" ? undefined : selectedTerm === "FALL" ? "秋季" : "春季";
  const conflicts = useMemo(() => findConflicts(scheduleBlocks), [scheduleBlocks]);
  const slots = useMemo(() => layoutBlocks(scheduleBlocks), [scheduleBlocks]);
  const occupiedByDay = useMemo(() => groupMeetingsByDay(scheduleBlocks), [scheduleBlocks]);
  const exclusions = useMemo(
    () => findExclusions(plannedCourseCodes, courseByCode),
    [plannedCourseCodes, courseByCode],
  );
  const conflictKeys = useMemo(
    () => new Set(conflicts.flatMap((c) => [c.a.key, c.b.key])),
    [conflicts],
  );
  const conflictCodes = useMemo(
    () => new Set(conflicts.flatMap((c) => [c.a.code, c.b.code])),
    [conflicts],
  );
  const exclusionCodes = useMemo(
    () => new Set(exclusions.flatMap((pair) => [pair.a, pair.b])),
    [exclusions],
  );

  const credits = useMemo(
    () => plannedCourseCodes.reduce((sum, code) => sum + (courseByCode.get(code)?.credits ?? 0), 0),
    [plannedCourseCodes, courseByCode],
  );

  const addByCode = (prev: PlanState, code: string) => {
    const course = courseByCode.get(code);
    if (!course) return prev;
    // 优先挑一组不撞当前课表的班别；若正在按学期筛选，先试该学期的班别。
    // 只按当前学期视图里看得见的时间来避让，否则切到秋季视图后仍会被春季班别挡住。
    const occupied =
      prev === state
        ? occupiedByDay
        : groupMeetingsByDay(blocksForTerm(resolveBlocks(prev, courseByCode), selectedTerm));
    const preferredTerm = selectedTerm === "ALL" ? undefined : selectedTerm;
    const picks = fittingPicks(
      prev.overrides,
      course,
      occupied,
      preferredTerm,
      courseIndexByCode.get(code),
    );
    return picks ? addCourse(prev, course, picks) : addCourse(prev, course);
  };

  // 加入课程是用户操作，可能产生提示；保持 addByCode 纯函数给批量载入示例用。
  const handleAdd = (code: string) => {
    const course = courseByCode.get(code);
    if (!course) return;
    // 用当前状态预判结果（复用已 memoized 的 occupiedByDay），避免重复 resolveBlocks。
    const preview = addByCode(state, code);
    // 状态更新仍走函数式，连续点击不会互相覆盖。
    setState((prev) => (prev === state ? preview : addByCode(prev, code)));
    if (preview === state) return;
    // 目录里有大量没有上课时间的班别：加进去课表是空的，必须当场说清楚。
    if (!courseHasBlocks(preview, course, courseIndexByCode.get(code))) {
      toast(`${code} 没有可用的上课时间`, {
        description: "课表上不会显示它；可在卡片里的「编辑时间段」补上。",
      });
    }
  };

  // 清空与移除都是破坏性操作：即时生效，但给 5 秒撤销窗口。
  const clearTimetable = () => {
    const previous = state;
    if (previous.selections.length === 0) return;
    setState(EMPTY_STATE);
    toast(`已清空 ${previous.selections.length} 门课程`, {
      description: "整张课表已移除",
      action: { label: "撤销", onClick: () => setState(previous) },
    });
  };

  const removeByCode = (code: string) => {
    const index = state.selections.findIndex((selection) => selection.code === code);
    if (index === -1) return;
    const removed = state.selections[index]!;
    const removedOverrides = state.overrides[code];
    setState((prev) => removeCourse(prev, code));
    toast(`已移除 ${code}`, {
      action: {
        label: "撤销",
        onClick: () =>
          setState((prev) => {
            if (prev.selections.some((selection) => selection.code === code)) return prev;
            const selections = [...prev.selections];
            selections.splice(Math.min(index, selections.length), 0, removed);
            return {
              selections,
              overrides: removedOverrides
                ? { ...prev.overrides, [code]: removedOverrides }
                : prev.overrides,
            };
          }),
      },
    });
  };

  return (
    <div className="flex min-h-screen flex-col bg-background" data-ready={ready}>
      <header className="border-b border-border bg-card/70">
        <div className="mx-auto grid w-full max-w-[1500px] gap-3 px-3.5 py-3.5 sm:px-4 sm:py-4 md:grid-cols-[minmax(0,1fr)_auto] md:items-center">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
              <h1 className="font-display text-xl font-semibold tracking-tight sm:text-2xl">
                选课试排器
              </h1>
              <span className="rounded-full border border-primary/30 bg-primary/10 px-2.5 py-0.5 text-xs font-semibold text-primary">
                {CREDIT}
              </span>
            </div>
            <p className="mt-1 text-xs text-muted-foreground sm:text-sm">{DESCRIPTION}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <p
              className="mr-1 text-xs tabular-nums text-muted-foreground sm:text-sm"
              data-testid="summary"
            >
              已选 <span className="font-semibold text-foreground">{state.selections.length}</span>{" "}
              门 · <span className="font-semibold text-foreground">{credits}</span> 学分
            </p>
            <ShareButton search={encoded} />
            <Button
              variant="outline"
              size="sm"
              disabled={state.selections.length === 0}
              onClick={clearTimetable}
            >
              清空课表
            </Button>
          </div>
        </div>

        {/* 【3 的位置】顶部主功能切换栏（排课表 / 修读进度 / 桌面对照） */}
        <div className="border-t border-border/70 bg-background/60 px-3.5 py-2 sm:px-4">
          <div className="mx-auto flex w-full max-w-[1500px] flex-wrap items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant={mainView === "schedule" ? "default" : "outline"}
              onClick={() => setMainView("schedule")}
              className="gap-1.5"
            >
              <CalendarDays className="size-3.5" />
              排课表
            </Button>
            <Button
              type="button"
              size="sm"
              variant={mainView === "progress" ? "default" : "outline"}
              onMouseEnter={prefetchDegreeProgress}
              onFocus={prefetchDegreeProgress}
              onClick={() => setMainView("progress")}
              className="gap-1.5"
            >
              <GraduationCap className="size-3.5" />
              专业修读进度
            </Button>
            <Button
              type="button"
              size="sm"
              variant={mainView === "split" ? "default" : "outline"}
              onMouseEnter={prefetchDegreeProgress}
              onFocus={prefetchDegreeProgress}
              onClick={() => setMainView("split")}
              className="hidden gap-1.5 lg:inline-flex"
            >
              <Columns2 className="size-3.5" />
              课表 + 进度对照
            </Button>
          </div>
        </div>

        {/* 移动端视图切换栏（仅在“排课表”视图且 lg 以下显示） */}
        {mainView === "schedule" && (
          <div className="border-t border-border/70 bg-muted/30 px-3.5 py-2 lg:hidden">
            <div
              role="tablist"
              aria-label="移动端视图切换"
              className="mx-auto grid max-w-md grid-cols-2 gap-1.5 rounded-lg bg-muted p-1"
            >
              <button
                type="button"
                role="tab"
                aria-selected={mobileTab === "panel"}
                onClick={() => setMobileTab("panel")}
                className={cn(
                  "flex cursor-pointer items-center justify-center gap-1.5 rounded-md px-3 py-2 text-xs font-medium transition-colors",
                  mobileTab === "panel"
                    ? "bg-background text-foreground shadow-xs"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                <ListChecks className="size-3.5" />
                选课与已选 ({state.selections.length})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mobileTab === "calendar"}
                onClick={() => setMobileTab("calendar")}
                className={cn(
                  "flex cursor-pointer items-center justify-center gap-1.5 rounded-md px-3 py-2 text-xs font-medium transition-colors",
                  mobileTab === "calendar"
                    ? "bg-background text-foreground shadow-xs"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                <CalendarDays className="size-3.5" />
                周课表 ({blocks.length})
              </button>
            </div>
          </div>
        )}
      </header>

      <ConflictBanner conflicts={conflicts} exclusions={exclusions} />

      <main className="mx-auto w-full max-w-[1500px] flex-1 px-3.5 py-3.5 sm:px-4 sm:py-4">
        {mainView === "schedule" && (
          <div className="grid items-start gap-4 sm:gap-5 lg:grid-cols-[380px_minmax(0,1fr)]">
            <div className={cn(mobileTab !== "panel" && "hidden lg:block")}>
              <ControlPanel
                courses={visibleCourses}
                allCourses={allCourses}
                courseByCode={courseByCode}
                courseIndexByCode={courseIndexByCode}
                exclusionIndex={exclusionIndex}
                occupiedByDay={occupiedByDay}
                catalogLoading={catalogLoading}
                catalogError={catalogError}
                onRetryCatalog={retryCatalog}
                hasPendingSharedLink={Boolean(initialSearchRef.current.s)}
                selectedTerm={selectedTerm}
                onSelectTerm={setSelectedTerm}
                selectedLevel={selectedLevel}
                onSelectLevel={setSelectedLevel}
                state={state}
                conflictCodes={conflictCodes}
                exclusionCodes={exclusionCodes}
                onAdd={handleAdd}
                onRemove={removeByCode}
                onPick={(code, type, sectionId) =>
                  setState((prev) => setPick(prev, code, type, sectionId))
                }
                onColors={(code, colors) => setState((prev) => setColors(prev, code, colors))}
                onMeetings={(code, sectionId, meetings) =>
                  setState((prev) => setMeetings(prev, code, sectionId, meetings))
                }
                onResetMeetings={(code, sectionId) =>
                  setState((prev) => resetMeetings(prev, code, sectionId))
                }
                onLoadExample={() => setState(EXAMPLE_CODES.reduce(addByCode, EMPTY_STATE))}
                onOpenMobileCalendar={() => setMobileTab("calendar")}
              />
            </div>

            <div className={cn("min-w-0", mobileTab !== "calendar" && "hidden lg:block")}>
              <WeekCalendar
                blocks={blocks}
                slots={slots}
                conflictKeys={conflictKeys}
                termLabel={termLabel}
                hasSelections={state.selections.length > 0}
              />
            </div>
          </div>
        )}

        {mainView === "progress" && (
          <Suspense fallback={<DegreeProgressFallback />}>
            <DegreeProgressPanel plannedCourseCodes={plannedCourseCodes} />
          </Suspense>
        )}

        {mainView === "split" && (
          <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
            <WeekCalendar
              blocks={blocks}
              slots={slots}
              conflictKeys={conflictKeys}
              termLabel={termLabel}
              hasSelections={state.selections.length > 0}
            />
            <Suspense fallback={<DegreeProgressFallback />}>
              <DegreeProgressPanel plannedCourseCodes={plannedCourseCodes} />
            </Suspense>
          </div>
        )}
      </main>

      <footer className="border-t border-border bg-card/70">
        <div className="mx-auto grid w-full max-w-[1500px] gap-2.5 px-3.5 py-4 text-sm sm:px-4">
          <div>
            <p className="font-display font-semibold">{CREDIT}</p>
            <p className="mt-0.5 text-xs text-muted-foreground">
              主办单位 | 香港中文大学（深圳）人文社科学院跨文化交流学科部
            </p>
          </div>
          <div className="text-xs text-muted-foreground">
            <p className="font-medium">2026 AI Vibe Coding Competition</p>
            <p>Presented by the Division of Intercultural Communication</p>
            <p>School of Humanities and Social Science</p>
            <p>The Chinese University of Hong Kong, Shenzhen</p>
          </div>
          <p className="text-xs text-muted-foreground">
            课程与开课信息抓取自教务系统，部分班别缺少上课时间；互斥与先修关系为手工补充。实际开课与时间请以学校教务系统为准，本页未使用任何学校官方标识。
          </p>
        </div>
      </footer>
    </div>
  );
}
