import { createFileRoute } from "@tanstack/react-router";
import { CalendarDays, Columns2, GraduationCap, ListChecks } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import { DegreeProgressPanel } from "@/components/DegreeProgressPanel";
import { ConflictBanner } from "@/components/schedule/ConflictBanner";
import { ControlPanel } from "@/components/schedule/ControlPanel";
import { ExportMenu } from "@/components/schedule/ExportMenu";
import { ScheduleSwitcher } from "@/components/schedule/ScheduleSwitcher";
import { ShareButton } from "@/components/schedule/ShareButton";
import { WeekCalendar } from "@/components/schedule/WeekCalendar";
import { Button } from "@/components/ui/button";
import { findConflicts, findExclusions, layoutBlocks } from "@/lib/schedule/conflicts";
import { COURSES, EXAMPLE_CODES } from "@/lib/schedule/courses";
import {
  addCourse,
  blocksForTerm,
  defaultPicks,
  EMPTY_STATE,
  fittingPicks,
  removeCourse,
  resetMeetings,
  resolveBlocks,
  setColors,
  setMeetings,
  setPick,
} from "@/lib/schedule/state";
import {
  createDefaultStore,
  createSchedule,
  deleteSchedule,
  duplicateSchedule,
  getActiveSchedule,
  importSharedScheduleWithMeta,
  loadScheduleStore,
  parseScheduleStore,
  renameSchedule,
  saveScheduleStore,
  STORAGE_KEY,
  switchSchedule,
  syncScheduleFromUrl,
  updateActiveScheduleState,
  type ScheduleStore,
} from "@/lib/schedule/storage";
import type { PlanState } from "@/lib/schedule/types";
import { decodeState, encodeState, type PlanSearch } from "@/lib/schedule/url-state";
import { cn } from "@/lib/utils";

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

function sameSearch(a: PlanSearch, b: PlanSearch): boolean {
  return (a.s ?? "") === (b.s ?? "") && (a.o ?? "") === (b.o ?? "");
}

function Index() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  // Initial SSR/first-render state comes from URL query; client mount restores saved localStorage
  // schedules and merges any incoming shared URL without overwriting existing plans.
  const [store, setStore] = useState<ScheduleStore>(() =>
    createDefaultStore(decodeState(search, COURSES)),
  );
  const [ready, setReady] = useState(false);
  const [hydrated, setHydrated] = useState(false);
  const [selectedTerm, setSelectedTerm] = useState<"ALL" | "FALL" | "SPRING">("ALL");
  const [selectedLevel, setSelectedLevel] = useState<"ALL" | "UG" | "PG">("ALL");
  const [mobileTab, setMobileTab] = useState<"panel" | "calendar">("panel");
  const [mainView, setMainView] = useState<MainView>("schedule");
  const lastSyncedRef = useRef<PlanSearch>(search);

  const activeSchedule = useMemo(() => getActiveSchedule(store), [store]);
  const state = activeSchedule.state;

  const setState = useCallback((next: PlanState | ((prev: PlanState) => PlanState)) => {
    setStore((prevStore) => {
      const current = getActiveSchedule(prevStore).state;
      const resolved = typeof next === "function" ? next(current) : next;
      if (resolved === current) return prevStore;
      return updateActiveScheduleState(prevStore, resolved);
    });
  }, []);

  // Hydrate saved schedules from localStorage on client mount.
  useEffect(() => {
    setReady(true);
    const saved = loadScheduleStore(COURSES);
    const hasUrlSchedule = Boolean(search.s);
    if (hasUrlSchedule) {
      const result = importSharedScheduleWithMeta(saved, decodeState(search, COURSES));
      setStore(result.store);
      if (result.action === "created") {
        toast(`已导入分享课表为「${result.schedule.name}」`, {
          description: `原有 ${saved.schedules.length} 个本地方案均已保留`,
        });
      } else if (result.action === "switched") {
        toast(`已切换到匹配的本地方案「${result.schedule.name}」`);
      }
    } else {
      setStore(saved);
    }
    setHydrated(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Persist schedule changes to localStorage automatically after client hydration.
  useEffect(() => {
    if (!hydrated) return;
    saveScheduleStore(store);
  }, [store, hydrated]);

  // Sync schedule changes made in other browser tabs via the storage event.
  useEffect(() => {
    if (!hydrated) return;
    const handleStorage = (event: StorageEvent) => {
      if (event.key !== STORAGE_KEY || !event.newValue) return;
      const incoming = parseScheduleStore(event.newValue, COURSES);
      if (incoming) setStore(incoming);
    };
    window.addEventListener("storage", handleStorage);
    return () => window.removeEventListener("storage", handleStorage);
  }, [hydrated]);

  // Preserve browser Back/Forward navigation: when URL search changes externally, reconcile without
  // overwriting existing saved plans.
  useEffect(() => {
    if (!hydrated) return;
    if (sameSearch(search, lastSyncedRef.current)) return;
    lastSyncedRef.current = search;
    const decoded = decodeState(search, COURSES);
    setStore((prevStore) => syncScheduleFromUrl(prevStore, decoded));
  }, [search, hydrated]);

  // 【2 的位置】从 state.selections 提取当前已选课程代码，传给修读进度组件做“本学期拟选”双色预览
  const plannedCourseCodes = useMemo(() => state.selections.map((s) => s.code), [state.selections]);

  const visibleCourses = useMemo(() => {
    return COURSES.filter((course) => {
      const terms = (course as { terms?: string[] }).terms;
      const matchesTerm =
        selectedTerm === "ALL" || (Array.isArray(terms) ? terms.includes(selectedTerm) : true);

      const level = (course as { level?: string }).level;
      const matchesLevel = selectedLevel === "ALL" || (level ? level === selectedLevel : true);

      return matchesTerm && matchesLevel;
    });
  }, [selectedTerm, selectedLevel]);

  const encoded = useMemo(() => encodeState(state), [state]);
  useEffect(() => {
    if (!hydrated) return;
    if (sameSearch(encoded, search)) {
      lastSyncedRef.current = encoded;
      return;
    }
    // Short delay: dragging a color picker would otherwise hit the browser's history rate limit.
    const timer = window.setTimeout(() => {
      lastSyncedRef.current = encoded;
      void navigate({ to: ".", search: encoded, replace: true, resetScroll: false });
    }, 150);
    return () => window.clearTimeout(timer);
  }, [encoded, hydrated, navigate, search]);

  // 学期筛选现在也作用于周历：选「秋季」时只画秋季班别，冲突也只在这批块之间计算。
  const allBlocks = useMemo(() => resolveBlocks(state, COURSES), [state]);
  const blocks = useMemo(() => blocksForTerm(allBlocks, selectedTerm), [allBlocks, selectedTerm]);
  const termLabel = selectedTerm === "ALL" ? undefined : selectedTerm === "FALL" ? "秋季" : "春季";
  const conflicts = useMemo(() => findConflicts(blocks), [blocks]);
  const slots = useMemo(() => layoutBlocks(blocks), [blocks]);
  const exclusions = useMemo(
    () =>
      findExclusions(
        state.selections.map((s) => s.code),
        COURSES,
      ),
    [state.selections],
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

  const credits = state.selections.reduce(
    (sum, sel) => sum + (COURSES.find((c) => c.code === sel.code)?.credits ?? 0),
    0,
  );
  const displayedCourseCodes = useMemo(
    () =>
      selectedTerm === "ALL"
        ? state.selections.map((s) => s.code)
        : Array.from(new Set(blocks.map((b) => b.code))),
    [selectedTerm, state.selections, blocks],
  );
  const displayedCredits = useMemo(
    () =>
      displayedCourseCodes.reduce(
        (sum, code) => sum + (COURSES.find((c) => c.code === code)?.credits ?? 0),
        0,
      ),
    [displayedCourseCodes],
  );

  const addByCode = (prev: PlanState, code: string) => {
    const course = COURSES.find((c) => c.code === code);
    if (!course) return prev;
    // 优先挑一组不撞当前课表的班别；若正在按学期筛选，先试该学期的班别。
    // 只按当前学期视图里看得见的时间来避让，否则切到秋季视图后仍会被春季班别挡住。
    const occupied = blocksForTerm(resolveBlocks(prev, COURSES), selectedTerm).map((block) => ({
      day: block.day,
      start: block.start,
      end: block.end,
      location: block.location,
    }));
    const preferredTerm = selectedTerm === "ALL" ? undefined : selectedTerm;
    const picks =
      fittingPicks(prev, course, occupied, preferredTerm, preferredTerm !== undefined) ??
      (preferredTerm ? defaultPicks(course, preferredTerm) : undefined);
    return picks ? addCourse(prev, course, picks) : addCourse(prev, course);
  };

  // 加入课程是用户操作，可能产生提示；保持 addByCode 纯函数给批量载入示例用。
  const handleAdd = (code: string) => {
    // 状态更新仍走函数式，连续点击不会互相覆盖。
    setState((prev) => addByCode(prev, code));
    // 用当前状态预判结果：只是用来决定要不要提示，不参与写入。
    const preview = addByCode(state, code);
    if (preview === state) return;
    // 目录里有大量没有上课时间的班别：加进去课表是空的，必须当场说清楚。
    if (
      !blocksForTerm(resolveBlocks(preview, COURSES), selectedTerm).some(
        (block) => block.code === code,
      )
    ) {
      toast(termLabel ? `${code} 在${termLabel}没有可用的上课时间` : `${code} 没有可用的上课时间`, {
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
            <ScheduleSwitcher
              schedules={store.schedules}
              activeId={store.activeId}
              courses={COURSES}
              onSelect={(id) => setStore((prev) => switchSchedule(prev, id))}
              onCreate={() => {
                setStore((prev) => createSchedule(prev));
                toast("已新建空白课表方案");
              }}
              onRename={(id, name) => {
                setStore((prev) => renameSchedule(prev, id, name));
                toast(`已重命名为「${name}」`);
              }}
              onDuplicate={(id) => {
                setStore((prev) => duplicateSchedule(prev, id));
                toast("已复制当前课表方案");
              }}
              onDelete={(id) => {
                const previousStore = store;
                const target = previousStore.schedules.find((s) => s.id === id);
                setStore((prev) => deleteSchedule(prev, id));
                if (target) {
                  toast(
                    previousStore.schedules.length > 1
                      ? `已删除「${target.name}」`
                      : `已重置「${target.name}」`,
                    {
                      action: {
                        label: "撤销",
                        onClick: () => setStore(previousStore),
                      },
                    },
                  );
                }
              }}
            />
            <p
              className="mr-1 text-xs tabular-nums text-muted-foreground sm:text-sm"
              data-testid="summary"
            >
              已选 <span className="font-semibold text-foreground">{state.selections.length}</span>{" "}
              门 · <span className="font-semibold text-foreground">{credits}</span> 学分
            </p>
            <ExportMenu
              scheduleName={activeSchedule.name}
              blocks={blocks}
              slots={slots}
              conflictKeys={conflictKeys}
              courses={COURSES}
              selectedTerm={selectedTerm}
              credits={displayedCredits}
              courseCount={displayedCourseCodes.length}
            />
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
                allCourses={COURSES}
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

        {mainView === "progress" && <DegreeProgressPanel plannedCourseCodes={plannedCourseCodes} />}

        {mainView === "split" && (
          <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
            <WeekCalendar
              blocks={blocks}
              slots={slots}
              conflictKeys={conflictKeys}
              termLabel={termLabel}
              hasSelections={state.selections.length > 0}
            />
            <DegreeProgressPanel plannedCourseCodes={plannedCourseCodes} />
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
