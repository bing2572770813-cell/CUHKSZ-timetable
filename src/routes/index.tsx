import { createFileRoute } from "@tanstack/react-router";
import {
  CalendarDays,
  Columns2,
  Download,
  GraduationCap,
  ListChecks,
  Loader2,
  MoreVertical,
  Sparkles,
} from "lucide-react";
import { lazy, Suspense, useCallback, useEffect, useId, useMemo, useRef, useState } from "react";

import { toast } from "@/components/ui/sonner";

import { ConflictBanner } from "@/components/schedule/ConflictBanner";
import { ControlPanel } from "@/components/schedule/ControlPanel";
import { ExportMenu } from "@/components/schedule/ExportMenu";
import {
  CourseHighlightContext,
  createCourseHighlightStore,
  useHiddenHighlightCode,
} from "@/components/schedule/highlightStore";
import { LoadInsightsStrip } from "@/components/schedule/LoadInsightsStrip";
import { PlanSwitcher } from "@/components/schedule/PlanSwitcher";
import { ShareButton } from "@/components/schedule/ShareButton";
import { SharedPlanBanner } from "@/components/schedule/SharedPlanBanner";
import {
  CoursePlanTransferContext,
  type CoursePlanTransferContextValue,
} from "@/components/schedule/SelectedCourseCard";
import { ThemeToggle } from "@/components/schedule/ThemeToggle";
import { WeekCalendar, type WeekCalendarActions } from "@/components/schedule/WeekCalendar";
import type { PersonalBlockDraft } from "@/components/schedule/PersonalBlockModal";
import { Button } from "@/components/ui/button";
import { buttonVariants } from "@/components/ui/button-variants";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useRovingTablist } from "@/components/ui/use-roving-tablist";
import { computeScheduleInsights } from "@/lib/schedule/analytics";
import {
  COURSE_CATALOG_URL,
  EXAMPLE_CODES,
  getLoadedCourseCatalog,
  loadCourseCatalog,
  type CourseCatalog,
} from "@/lib/schedule/catalog";
import { findConflicts, findExclusions, layoutBlocks } from "@/lib/schedule/conflicts";
import {
  filterCoursesByTermAndLevel,
  optionalTermLabel,
  type LevelFilter,
} from "@/lib/schedule/filters";
import { isSearchShortcut } from "@/lib/schedule/keyboard";
import {
  clearPlan,
  createDebouncedPlansPersister,
  createDefaultPlansStore,
  createPlan,
  deletePlan,
  duplicatePlan,
  getActivePlan,
  importPlanIntoStore,
  loadPlansStore,
  MAX_PLANS,
  parsePlansStore,
  PLAN_STORAGE_KEY,
  renamePlan,
  replaceActivePlanWithState,
  switchPlan,
  transferCourseBetweenPlans,
  updateActivePlanState,
  updatePlanStateById,
  type DebouncedPlansPersister,
  type PlansStore,
} from "@/lib/schedule/plans";
import { getEligibleSectionsForType } from "@/lib/schedule/section-switching";
import {
  decodeSharePlan,
  extractShareTokenFromUrl,
  MAX_SHARE_TOKEN_LENGTH,
  type SharedPlanPayload,
} from "@/lib/schedule/shareLink";
import {
  addCourse,
  addPersonalBlock,
  arePlanStatesEqual,
  blocksForTerm,
  courseHasBlocks,
  defaultPicks,
  EMPTY_STATE,
  fittingPicks,
  groupMeetingsByDay,
  hasPlanContent,
  removeCourse,
  removePersonalBlock,
  resetMeetings,
  resolveBlocks,
  resolvePreviewBlocks,
  resolveScheduleBlocks,
  scheduleSignature,
  setAllCoursesHidden,
  setColors,
  setMeetings,
  setPick,
  toggleCourseHidden,
  updatePersonalBlock,
} from "@/lib/schedule/state";
import {
  SECTION_TYPES,
  type Block,
  type Course,
  type CourseIndexEntry,
  type Meeting,
  type PlanState,
  type SectionType,
  type TermFilter,
} from "@/lib/schedule/types";
import { decodeState, encodeState, type PlanSearch } from "@/lib/schedule/url-state";
import { useSoundscape } from "@/lib/schedule/useSoundscape";
import { sanitizeSearchParam } from "@/lib/security";
import { cn } from "@/lib/utils";

const loadDegreeProgressPanel = () =>
  import("@/components/DegreeProgressPanel").then((m) => ({ default: m.DegreeProgressPanel }));

const DegreeProgressPanel = lazy(loadDegreeProgressPanel);

let cachedDaydreamStorage: typeof import("@/lib/schedule/daydreamStorage") | null = null;

const loadCampusDaydreamPanel = () => {
  void import("@/lib/schedule/daydreamStorage")
    .then((m) => {
      cachedDaydreamStorage = m;
    })
    .catch(() => {});
  return import("@/components/schedule/CampusDaydreamPanel").then((m) => ({
    default: m.CampusDaydreamPanel,
  }));
};

const CampusDaydreamPanel = lazy(loadCampusDaydreamPanel);

const SoundscapeMiniPlayer = lazy(() =>
  import("@/components/schedule/SoundscapeMiniPlayer").then((m) => ({
    default: m.SoundscapeMiniPlayer,
  })),
);

function clearQuestProgressAsync(scheduleId: string) {
  if (cachedDaydreamStorage) {
    cachedDaydreamStorage.clearAllCompletedQuestIdsForSchedule(scheduleId);
    return;
  }
  void import("@/lib/schedule/daydreamStorage")
    .then((m) => {
      cachedDaydreamStorage = m;
      m.clearAllCompletedQuestIdsForSchedule(scheduleId);
    })
    .catch(() => {});
}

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

function DaydreamFallback() {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-label="正在进入白日梦境"
      className="grid gap-4 rounded-2xl border border-daydream/30 bg-card p-6 shadow-sm"
    >
      <div className="flex items-center gap-2 text-xs text-daydream-foreground">
        <Loader2 className="size-3.5 animate-spin" />
        正在展开平行学期…
      </div>
      <div className="h-24 animate-pulse rounded-xl bg-daydream-soft/60" />
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="h-40 animate-pulse rounded-xl bg-muted/60" />
        <div className="h-40 animate-pulse rounded-xl bg-muted/60" />
      </div>
    </div>
  );
}

const CREDIT = "2026 AI Vibe Coding 大赛";
const TITLE = "选课试排器｜课表试排与冲突检测";
const DESCRIPTION =
  "基于真实课程数据试排课表、检测冲突、用链接分享，实际开课与时间请以教务系统为准。";

type MainView = "schedule" | "progress" | "split" | "daydream";

interface IndexSearch extends PlanSearch {
  plan?: string;
}

export const Route = createFileRoute("/")({
  validateSearch: (search: Record<string, unknown>): IndexSearch => {
    const result: IndexSearch = {};
    const s = sanitizeSearchParam(search["s"], { maxLength: 4096 });
    const o = sanitizeSearchParam(search["o"], { maxLength: 16384, pattern: /^[A-Za-z0-9_-]+$/ });
    const p = sanitizeSearchParam(search["p"], { maxLength: 16384, pattern: /^[A-Za-z0-9_-]+$/ });
    const plan = sanitizeSearchParam(search["plan"], {
      maxLength: MAX_SHARE_TOKEN_LENGTH,
      pattern: /^[A-Za-z0-9_-]+$/,
    });
    if (s !== undefined) result.s = s;
    if (o !== undefined) result.o = o;
    if (p !== undefined) result.p = p;
    if (plan !== undefined) result.plan = plan;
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
    links: [
      {
        rel: "preload",
        href: COURSE_CATALOG_URL,
        as: "fetch",
        crossOrigin: "anonymous",
      },
    ],
  }),
  component: Index,
});

// Start fetching and decoding the preloaded compact catalog as soon as the `/` route
// initializes on the client so it runs in parallel with React hydration instead of after.
if (typeof window !== "undefined" && !import.meta.env["VITEST"]) {
  void loadCourseCatalog().catch(() => {});
}

function sameSearch(a: IndexSearch, b: IndexSearch): boolean {
  return (
    (a.s ?? "") === (b.s ?? "") &&
    (a.o ?? "") === (b.o ?? "") &&
    (a.p ?? "") === (b.p ?? "") &&
    (a.plan ?? "") === (b.plan ?? "")
  );
}

function clearPlanHashIfPresent() {
  if (typeof window === "undefined") return;
  if (window.location.hash && window.location.hash.includes("plan=")) {
    window.history.replaceState(null, "", `${window.location.pathname}${window.location.search}`);
  }
}

function Index() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const initialSearchRef = useRef(search);

  // Always start with null catalog on initial render to match SSR HTML (even when the
  // preloaded catalog has already resolved before hydrateRoot), then adopt the cached or
  // in-flight catalog immediately in the mount effect.
  const [catalog, setCatalog] = useState<CourseCatalog | null>(null);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [catalogAttempt, setCatalogAttempt] = useState(0);
  // Initial SSR/first-render state is empty to match SSR HTML; client mount restores
  // saved localStorage plans (migrating legacy single-schedule data into Plan A)
  // and surfaces any incoming shared permalink in a non-destructive preview banner.
  const [store, setStore] = useState<PlansStore>(() => createDefaultPlansStore(EMPTY_STATE));
  const [pendingSharedPlan, setPendingSharedPlan] = useState<SharedPlanPayload | null>(null);
  const [ready, setReady] = useState(false);
  const [hydrated, setHydrated] = useState(false);
  const [selectedTerm, setSelectedTerm] = useState<TermFilter>("ALL");
  const [selectedLevel, setSelectedLevel] = useState<LevelFilter>("ALL");
  const [mobileTab, setMobileTab] = useState<"panel" | "calendar">("panel");
  const { getTabProps: getMobileTabProps, getPanelProps: getMobilePanelProps } = useRovingTablist<
    "panel" | "calendar"
  >({
    items: ["panel", "calendar"],
    activeId: mobileTab,
    onSelect: setMobileTab,
  });
  const planPanelId = useId();
  const planTabPrefix = useId();
  const [mainView, setMainView] = useState<MainView>("schedule");
  const [highlightStore] = useState(() => createCourseHighlightStore());
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const daydreamNavBtnRef = useRef<HTMLButtonElement | null>(null);
  const weekCalendarActionsRef = useRef<WeekCalendarActions | null>(null);
  const lastSyncedRef = useRef<IndexSearch>(search);
  const lastStorageErrorAtRef = useRef(0);
  const [preserveFailedShareUrl, setPreserveFailedShareUrl] = useState(false);
  const persisterRef = useRef<DebouncedPlansPersister | null>(null);
  if (persisterRef.current === null) {
    persisterRef.current = createDebouncedPlansPersister({
      onWriteError: () => {
        const now = Date.now();
        if (now - lastStorageErrorAtRef.current < 10_000) return;
        lastStorageErrorAtRef.current = now;
        toast.error("本地保存失败", {
          description: "浏览器存储空间可能已满或处于无痕模式，建议尽快通过分享链接或导出备份课表。",
        });
      },
    });
  }
  const hydratedOnceRef = useRef(false);
  const [liveAnnouncement, setLiveAnnouncement] = useState("");

  const activePlan = useMemo(() => getActivePlan(store), [store]);
  const state = activePlan.state;

  const setState = useCallback((next: PlanState | ((prev: PlanState) => PlanState)) => {
    setPreserveFailedShareUrl(false);
    setStore((prevStore) => {
      const current = getActivePlan(prevStore).state;
      const resolved = typeof next === "function" ? next(current) : next;
      if (resolved === current) return prevStore;
      return updateActivePlanState(prevStore, resolved);
    });
  }, []);
  useEffect(() => setReady(true), []);

  useEffect(() => {
    if (catalog) return;
    const preloaded = getLoadedCourseCatalog();
    if (preloaded) {
      setCatalog(preloaded);
      return;
    }
    let cancelled = false;
    setCatalogError(null);
    void loadCourseCatalog()
      .then((loaded) => {
        if (cancelled) return;
        setCatalog(loaded);
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        setCatalogError(error instanceof Error ? error.message : "请检查网络后重试");
      });
    return () => {
      cancelled = true;
    };
  }, [catalog, catalogAttempt]);

  // Hydrate saved plans from localStorage once the async catalog is available.
  useEffect(() => {
    if (!catalog || hydratedOnceRef.current) return;
    hydratedOnceRef.current = true;
    try {
      persisterRef.current?.setLastPersistedJson(window.localStorage.getItem(PLAN_STORAGE_KEY));
    } catch {
      persisterRef.current?.setLastPersistedJson(null);
    }
    const saved = loadPlansStore(catalog.byCode);
    const initialSearch = initialSearchRef.current;

    const shareToken =
      initialSearch.plan ??
      (typeof window !== "undefined"
        ? extractShareTokenFromUrl({
            search: window.location.search,
            hash: window.location.hash,
          })
        : null);

    if (shareToken) {
      const decodedShare = decodeSharePlan(shareToken, catalog.byCode);
      setStore(saved);
      if (decodedShare) {
        setPendingSharedPlan(decodedShare);
        setMobileTab("calendar");
      } else {
        setPreserveFailedShareUrl(true);
        toast.error("分享链接无效或已损坏", {
          description: "无法解析该课表链接，已保留你当前的本地课表。",
        });
      }
      setHydrated(true);
      return;
    }

    if (initialSearch.s || initialSearch.p) {
      const urlState = decodeState(initialSearch, catalog.byCode);
      if (hasPlanContent(urlState)) {
        const matching = saved.plans.find((plan) => arePlanStatesEqual(plan.state, urlState));
        if (matching) {
          setStore(switchPlan(saved, matching.id));
        } else if (saved.plans.length === 1 && !hasPlanContent(saved.plans[0]!.state)) {
          setStore(updateActivePlanState(saved, urlState));
        } else {
          setStore(saved);
          const credits = urlState.selections.reduce(
            (sum, sel) => sum + (catalog.byCode.get(sel.code)?.credits ?? 0),
            0,
          );
          setPendingSharedPlan({
            name: "分享方案",
            state: urlState,
            courseCount: urlState.selections.length,
            credits,
          });
          setMobileTab("calendar");
        }
        setHydrated(true);
        return;
      }
      toast.error("分享链接无效或已损坏", {
        description: "链接中未找到可识别的课程或时间安排，已保留你当前的本地课表。",
      });
    }

    setStore(saved);
    setHydrated(true);
  }, [catalog]);

  // Support opening a #plan=... hash permalink while the app is already open.
  useEffect(() => {
    if (!hydrated || !catalog) return;
    const handleHashChange = () => {
      const token = extractShareTokenFromUrl({ hash: window.location.hash });
      if (!token) return;
      const decoded = decodeSharePlan(token, catalog.byCode);
      if (decoded) {
        setPreserveFailedShareUrl(false);
        setPendingSharedPlan(decoded);
        setMobileTab("calendar");
      } else {
        toast.error("分享链接无效或已损坏", {
          description: "无法解析该课表链接，已保留你当前的本地课表。",
        });
      }
    };
    window.addEventListener("hashchange", handleHashChange);
    return () => window.removeEventListener("hashchange", handleHashChange);
  }, [hydrated, catalog]);

  // Persist plan changes to localStorage with a 150 ms debounce after client hydration,
  // serializing once per write and flushing synchronously before tab exit.
  useEffect(() => {
    if (!hydrated) return;
    persisterRef.current?.schedule(store);
  }, [store, hydrated]);

  useEffect(() => {
    if (!hydrated) return;
    const handleFlush = () => {
      persisterRef.current?.flush();
    };
    const handleVisibilityChange = () => {
      if (document.visibilityState === "hidden") {
        persisterRef.current?.flush();
      }
    };
    window.addEventListener("pagehide", handleFlush);
    window.addEventListener("beforeunload", handleFlush);
    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => {
      window.removeEventListener("pagehide", handleFlush);
      window.removeEventListener("beforeunload", handleFlush);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      persisterRef.current?.flush();
    };
  }, [hydrated]);

  // Sync plan changes made in other browser tabs via the storage event.
  useEffect(() => {
    if (!hydrated || !catalog) return;
    const handleStorage = (event: StorageEvent) => {
      if (event.key !== PLAN_STORAGE_KEY || !event.newValue) return;
      const incoming = parsePlansStore(event.newValue, catalog.byCode);
      if (incoming) {
        persisterRef.current?.cancel();
        persisterRef.current?.setLastPersistedJson(JSON.stringify(incoming));
        setStore(incoming);
      }
    };
    window.addEventListener("storage", handleStorage);
    return () => window.removeEventListener("storage", handleStorage);
  }, [hydrated, catalog]);

  // Preserve browser Back/Forward navigation: when URL search changes externally, reconcile without
  // overwriting existing saved plans.
  useEffect(() => {
    if (!hydrated || !catalog) return;
    if (sameSearch(search, lastSyncedRef.current)) return;
    lastSyncedRef.current = search;
    if (search.plan) {
      const decoded = decodeSharePlan(search.plan, catalog.byCode);
      if (decoded) {
        setPreserveFailedShareUrl(false);
        setPendingSharedPlan(decoded);
        setMobileTab("calendar");
      } else {
        setPreserveFailedShareUrl(true);
        toast.error("分享链接无效或已损坏", {
          description: "无法解析该课表链接，已保留你当前的本地课表。",
        });
      }
      return;
    }
    const decoded = decodeState(search, catalog.byCode);
    setStore((prevStore) => {
      const current = getActivePlan(prevStore);
      if (arePlanStatesEqual(current.state, decoded)) return prevStore;
      const match = prevStore.plans.find((p) => arePlanStatesEqual(p.state, decoded));
      return match ? switchPlan(prevStore, match.id) : prevStore;
    });
  }, [search, hydrated, catalog]);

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

  const prefetchDaydream = useCallback(() => {
    void loadCampusDaydreamPanel();
  }, []);

  // 仅统计未隐藏的课程作为当前激活选课，用于互斥检查、学分汇总与修读进度双色预览。
  const activeSelections = useMemo(
    () => state.selections.filter((s) => !s.hidden),
    [state.selections],
  );
  const hiddenCount = state.selections.length - activeSelections.length;
  const activeCodesKey = activeSelections.map((s) => s.code).join("\0");
  const plannedCourseCodes = useMemo(
    () => (activeCodesKey ? activeCodesKey.split("\0") : []),
    [activeCodesKey],
  );

  const visibleCourses = useMemo(
    () => filterCoursesByTermAndLevel(allCourses, selectedTerm, selectedLevel),
    [allCourses, selectedTerm, selectedLevel],
  );

  const encoded = useMemo(() => encodeState(state), [state]);
  useEffect(() => {
    // Wait until the catalog has loaded and initial URL/localStorage state has been hydrated,
    // and do not overwrite a pending ?plan=... shared link (or a failed share URL) while viewing it.
    if (!hydrated || pendingSharedPlan || preserveFailedShareUrl) return;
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
  }, [encoded, hydrated, navigate, pendingSharedPlan, preserveFailedShareUrl, search]);

  // 仅依赖选课、班别签名与时间覆盖解析课表几何结构：
  // 修改颜色（setColors）只走 O(blocks) 的颜色映射，完全跳过冲突扫描、布局与占用区间重建。
  const scheduleKey = scheduleSignature(state.selections);
  const scheduleBlocks = useMemo(
    () =>
      resolveScheduleBlocks(
        scheduleKey,
        state.overrides,
        courseByCode,
        selectedTerm,
        courseIndexByCode,
        state.personalBlocks,
      ),
    [
      scheduleKey,
      state.overrides,
      courseByCode,
      selectedTerm,
      courseIndexByCode,
      state.personalBlocks,
    ],
  );
  const blocks = useMemo<Block[]>(() => {
    if (scheduleBlocks.length === 0) return scheduleBlocks;
    const colorsByCode = new Map(state.selections.map((sel) => [sel.code, sel]));
    return scheduleBlocks.map((block) => {
      if (block.kind === "personal") return block;
      const sel = colorsByCode.get(block.code);
      if (!sel) return block;
      return { ...block, bg: sel.bg, fg: sel.fg };
    });
  }, [scheduleBlocks, state.selections]);

  const termLabel = optionalTermLabel(selectedTerm);
  const conflicts = useMemo(() => findConflicts(scheduleBlocks), [scheduleBlocks]);
  const slots = useMemo(() => layoutBlocks(scheduleBlocks), [scheduleBlocks]);
  const insights = useMemo(() => computeScheduleInsights(scheduleBlocks), [scheduleBlocks]);
  const occupiedByDay = useMemo(
    () => groupMeetingsByDay(scheduleBlocks.filter((block) => block.blocksConflict !== false)),
    [scheduleBlocks],
  );
  const exclusions = useMemo(
    () => findExclusions(plannedCourseCodes, courseByCode, exclusionIndex),
    [plannedCourseCodes, courseByCode, exclusionIndex],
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

  // NUSMods-style read-only preview data when inspecting an incoming shared plan before importing.
  const sharedPreview = useMemo(() => {
    if (!pendingSharedPlan) return null;
    const previewState = pendingSharedPlan.state;
    const previewSig = scheduleSignature(previewState.selections);
    const rawBlocks = resolveScheduleBlocks(
      previewSig,
      previewState.overrides,
      courseByCode,
      selectedTerm,
      courseIndexByCode,
      previewState.personalBlocks,
    );
    const colorsByCode = new Map(previewState.selections.map((sel) => [sel.code, sel]));
    const coloredBlocks: Block[] =
      rawBlocks.length === 0
        ? rawBlocks
        : rawBlocks.map((block) => {
            if (block.kind === "personal") return block;
            const sel = colorsByCode.get(block.code);
            return sel ? { ...block, bg: sel.bg, fg: sel.fg } : block;
          });
    const previewConflicts = findConflicts(rawBlocks);
    const previewSlots = layoutBlocks(rawBlocks);
    const previewConflictKeys = new Set(previewConflicts.flatMap((c) => [c.a.key, c.b.key]));
    const previewActiveCodes = previewState.selections.filter((s) => !s.hidden).map((s) => s.code);
    const previewExclusions = findExclusions(previewActiveCodes, courseByCode, exclusionIndex);
    const previewInsights = computeScheduleInsights(rawBlocks);
    return {
      state: previewState,
      blocks: coloredBlocks,
      conflicts: previewConflicts,
      slots: previewSlots,
      conflictKeys: previewConflictKeys,
      exclusions: previewExclusions,
      insights: previewInsights,
      hasSelections: previewState.selections.length > 0,
      allHidden: previewState.selections.length > 0 && previewActiveCodes.length === 0,
    };
  }, [pendingSharedPlan, courseByCode, selectedTerm, courseIndexByCode, exclusionIndex]);

  const credits = useMemo(
    () => plannedCourseCodes.reduce((sum, code) => sum + (courseByCode.get(code)?.credits ?? 0), 0),
    [plannedCourseCodes, courseByCode],
  );
  const displayedCourseCodes = useMemo(
    () =>
      selectedTerm === "ALL"
        ? activeSelections.map((s) => s.code)
        : Array.from(new Set(blocks.filter((b) => b.kind !== "personal").map((b) => b.code))),
    [selectedTerm, activeSelections, blocks],
  );
  const displayedCredits = useMemo(
    () =>
      displayedCourseCodes.reduce((sum, code) => sum + (courseByCode.get(code)?.credits ?? 0), 0),
    [displayedCourseCodes, courseByCode],
  );
  const isTermFiltered = selectedTerm !== "ALL";
  const hasAllTermDiff =
    isTermFiltered &&
    (displayedCourseCodes.length !== activeSelections.length || displayedCredits !== credits);

  const [exportDialogOpen, setExportDialogOpen] = useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const soundscape = useSoundscape({ onAnnounce: setLiveAnnouncement });

  const hiddenCodes = useMemo(
    () => new Set(state.selections.filter((s) => s.hidden).map((s) => s.code)),
    [state.selections],
  );
  const highlightedHiddenCode = useHiddenHighlightCode(highlightStore, hiddenCodes);
  const previewBlocks = useMemo(
    () =>
      highlightedHiddenCode
        ? resolvePreviewBlocks(
            state,
            highlightedHiddenCode,
            courseByCode,
            selectedTerm,
            courseIndexByCode,
          )
        : [],
    [highlightedHiddenCode, state, courseByCode, selectedTerm, courseIndexByCode],
  );

  // Keep latest values in refs so memoized child components receive stable callback identities
  // and hover highlights (highlightedCode) never trigger cascade re-renders.
  const stateRef = useRef(state);
  stateRef.current = state;
  const storeRef = useRef(store);
  storeRef.current = store;
  const occupiedByDayRef = useRef(occupiedByDay);
  occupiedByDayRef.current = occupiedByDay;
  const selectedTermRef = useRef(selectedTerm);
  selectedTermRef.current = selectedTerm;
  const termLabelRef = useRef(termLabel);
  termLabelRef.current = termLabel;
  const courseByCodeRef = useRef(courseByCode);
  courseByCodeRef.current = courseByCode;
  const courseIndexByCodeRef = useRef(courseIndexByCode);
  courseIndexByCodeRef.current = courseIndexByCode;

  const addByCode = useCallback((prev: PlanState, code: string) => {
    const byCode = courseByCodeRef.current;
    const indexByCode = courseIndexByCodeRef.current;
    const term = selectedTermRef.current;
    const course = byCode.get(code);
    if (!course) return prev;
    // 优先挑一组不撞当前课表的班别；若正在按学期筛选，先试该学期的班别。
    // 只按当前学期视图里看得见的时间来避让，否则切到秋季视图后仍会被春季班别挡住。
    const occupied =
      prev === stateRef.current
        ? occupiedByDayRef.current
        : groupMeetingsByDay(
            blocksForTerm(resolveBlocks(prev, byCode, indexByCode), term).filter(
              (block) => block.blocksConflict !== false,
            ),
          );
    const preferredTerm = term === "ALL" ? undefined : term;
    const picks =
      fittingPicks(
        prev.overrides,
        course,
        occupied,
        preferredTerm,
        preferredTerm !== undefined,
        indexByCode.get(code),
      ) ?? (preferredTerm ? defaultPicks(course, preferredTerm) : undefined);
    return picks ? addCourse(prev, course, picks) : addCourse(prev, course);
  }, []);

  // 加入课程是用户操作，可能产生提示；保持 addByCode 纯函数给批量载入示例用。
  const handleAdd = useCallback(
    (code: string) => {
      const byCode = courseByCodeRef.current;
      const indexByCode = courseIndexByCodeRef.current;
      const term = selectedTermRef.current;
      const currentTermLabel = termLabelRef.current;
      const currentState = stateRef.current;
      const course = byCode.get(code);
      if (!course) return;
      // 用当前状态预判结果（复用已 memoized 的 occupiedByDay），避免重复 resolveBlocks。
      const preview = addByCode(currentState, code);
      // 状态更新仍走函数式，连续点击不会互相覆盖。
      setState((prev) => (prev === currentState ? preview : addByCode(prev, code)));
      if (preview === currentState) return;
      const nextActive = preview.selections.filter((sel) => !sel.hidden);
      const nextCredits = nextActive.reduce(
        (sum, sel) => sum + (byCode.get(sel.code)?.credits ?? 0),
        0,
      );
      setLiveAnnouncement(
        `已加入 ${code}，当前已选 ${nextActive.length} 门课程，共 ${nextCredits} 学分`,
      );
      // 目录里有大量没有上课时间的班别：加进去课表是空的，必须当场说清楚。
      const hasVisibleBlocks =
        term === "ALL"
          ? courseHasBlocks(preview, course, indexByCode.get(code))
          : blocksForTerm(resolveBlocks(preview, byCode, indexByCode), term).some(
              (block) => block.code === code,
            );
      if (!hasVisibleBlocks) {
        toast(
          currentTermLabel
            ? `${code} 在${currentTermLabel}没有可用的上课时间`
            : `${code} 没有可用的上课时间`,
          {
            description: "课表上不会显示它；可在卡片里的「编辑时间段」补上。",
          },
        );
      }
    },
    [addByCode, setState],
  );

  const removeByCode = useCallback(
    (code: string) => {
      const currentState = stateRef.current;
      const targetPlanId = storeRef.current.activeId;
      const byCode = courseByCodeRef.current;
      const index = currentState.selections.findIndex((selection) => selection.code === code);
      if (index === -1) return;
      const removed = currentState.selections[index]!;
      const removedOverrides = currentState.overrides[code];
      const nextState = removeCourse(currentState, code);
      const nextActive = nextState.selections.filter((sel) => !sel.hidden);
      const nextCredits = nextActive.reduce(
        (sum, sel) => sum + (byCode.get(sel.code)?.credits ?? 0),
        0,
      );
      highlightStore.clearAll(code);
      setState((prev) => removeCourse(prev, code));
      setLiveAnnouncement(
        `已移除 ${code}，当前已选 ${nextActive.length} 门课程，共 ${nextCredits} 学分`,
      );
      toast(`已移除 ${code}`, {
        action: {
          label: "撤销",
          onClick: () => {
            setStore((prevStore) =>
              updatePlanStateById(prevStore, targetPlanId, (prev) => {
                if (prev.selections.some((selection) => selection.code === code)) return prev;
                const selections = [...prev.selections];
                selections.splice(Math.min(index, selections.length), 0, removed);
                return {
                  ...prev,
                  selections,
                  overrides: removedOverrides
                    ? { ...prev.overrides, [code]: removedOverrides }
                    : prev.overrides,
                };
              }),
            );
            setLiveAnnouncement(`已恢复 ${code}`);
          },
        },
      });
    },
    [highlightStore, setState],
  );

  const handlePick = useCallback(
    (code: string, type: SectionType, sectionId: string) => {
      setState((prev) => setPick(prev, code, type, sectionId));
    },
    [setState],
  );

  const handleColors = useCallback(
    (code: string, colors: { bg?: string; fg?: string }) => {
      setState((prev) => setColors(prev, code, colors));
    },
    [setState],
  );

  const handleMeetings = useCallback(
    (code: string, sectionId: string, meetings: Meeting[]) => {
      setState((prev) => setMeetings(prev, code, sectionId, meetings));
    },
    [setState],
  );

  const handleResetMeetings = useCallback(
    (code: string, sectionId: string) => {
      setState((prev) => resetMeetings(prev, code, sectionId));
    },
    [setState],
  );

  const handleSavePersonalBlock = useCallback(
    (draft: PersonalBlockDraft) => {
      if (draft.id) {
        const updated = { ...draft, id: draft.id };
        setState((prev) => updatePersonalBlock(prev, updated));
        setLiveAnnouncement(`已更新个人时间段「${draft.title}」`);
        toast(`已更新个人时间段「${draft.title}」`);
      } else {
        setState((prev) => addPersonalBlock(prev, draft));
        setLiveAnnouncement(`已添加个人时间段「${draft.title}」`);
        toast(`已添加个人时间段「${draft.title}」`);
      }
    },
    [setState],
  );

  const handleDeletePersonalBlock = useCallback(
    (id: string) => {
      const target = stateRef.current.personalBlocks?.find((item) => item.id === id);
      if (!target) return;
      const targetPlanId = storeRef.current.activeId;
      setState((prev) => removePersonalBlock(prev, id));
      setLiveAnnouncement(`已删除个人时间段「${target.title}」`);
      toast(`已删除个人时间段「${target.title}」`, {
        action: {
          label: "撤销",
          onClick: () => {
            setStore((prevStore) =>
              updatePlanStateById(prevStore, targetPlanId, (prev) =>
                addPersonalBlock(prev, target),
              ),
            );
            setLiveAnnouncement(`已恢复个人时间段「${target.title}」`);
          },
        },
      });
    },
    [setState],
  );

  const handleToggleHidden = useCallback(
    (code: string) => {
      const currentState = stateRef.current;
      const target = currentState.selections.find((sel) => sel.code === code);
      if (!target) return;
      const nextHidden = !target.hidden;
      const nextState = toggleCourseHidden(currentState, code);
      const byCode = courseByCodeRef.current;
      const nextActive = nextState.selections.filter((sel) => !sel.hidden);
      const nextCredits = nextActive.reduce(
        (sum, sel) => sum + (byCode.get(sel.code)?.credits ?? 0),
        0,
      );
      setState((prev) => toggleCourseHidden(prev, code));
      setLiveAnnouncement(
        nextHidden
          ? `已隐藏 ${code}，当前显示 ${nextActive.length} 门课程，共 ${nextCredits} 学分`
          : `已显示 ${code}，当前显示 ${nextActive.length} 门课程，共 ${nextCredits} 学分`,
      );
    },
    [setState],
  );

  const handleSetAllHidden = useCallback(
    (hidden: boolean) => {
      const currentState = stateRef.current;
      if (currentState.selections.length === 0) return;
      const byCode = courseByCodeRef.current;
      const totalCredits = currentState.selections.reduce(
        (sum, sel) => sum + (byCode.get(sel.code)?.credits ?? 0),
        0,
      );
      setState((prev) => setAllCoursesHidden(prev, hidden));
      setLiveAnnouncement(
        hidden
          ? `已隐藏全部 ${currentState.selections.length} 门课程`
          : `已显示全部 ${currentState.selections.length} 门课程，共 ${totalCredits} 学分`,
      );
    },
    [setState],
  );

  const handleLoadExample = useCallback(() => {
    const next = EXAMPLE_CODES.reduce(addByCode, EMPTY_STATE);
    setState(next);
    setLiveAnnouncement(`已载入示例课表，共 ${next.selections.length} 门课程`);
  }, [addByCode, setState]);

  const handleOpenMobileCalendar = useCallback(() => {
    setMobileTab("calendar");
  }, []);

  const handleReturnToSchedule = useCallback(() => {
    setMainView("schedule");
  }, []);

  const handleOpenDaydream = useCallback(() => {
    setMainView("daydream");
  }, []);

  const handleSelectPlan = useCallback(
    (id: string) => {
      highlightStore.clearAll();
      setStore((prev) => switchPlan(prev, id));
    },
    [highlightStore],
  );

  const handleCreatePlan = useCallback(() => {
    highlightStore.clearAll();
    setStore((prev) => {
      const next = createPlan(prev);
      if (next !== prev) {
        clearQuestProgressAsync(next.activeId);
      }
      return next;
    });
    toast("已新建空白备选方案");
  }, [highlightStore]);

  const handleDuplicatePlan = useCallback(
    (id: string) => {
      highlightStore.clearAll();
      setStore((prev) => {
        const next = duplicatePlan(prev, id);
        if (next !== prev) {
          clearQuestProgressAsync(next.activeId);
        }
        return next;
      });
      toast("已复制当前方案到新备选槽位");
    },
    [highlightStore],
  );

  const handleRenamePlan = useCallback((id: string, name: string) => {
    setStore((prev) => renamePlan(prev, id, name));
    toast(`已重命名为「${name}」`);
  }, []);

  const handleClearPlan = useCallback(
    (id: string) => {
      const previousStore = storeRef.current;
      const target = previousStore.plans.find((p) => p.id === id);
      if (!target || !hasPlanContent(target.state)) return;
      const count = target.state.selections.length;
      const personalCount = target.state.personalBlocks?.length ?? 0;
      const label =
        count > 0 && personalCount === 0
          ? `「${target.name}」的 ${count} 门课程`
          : `「${target.name}」的安排`;
      highlightStore.clearAll();
      setStore((prev) => clearPlan(prev, id));
      setLiveAnnouncement(`已清空${label}`);
      toast(`已清空${label}`, {
        action: {
          label: "撤销",
          onClick: () => {
            setStore(previousStore);
            setLiveAnnouncement(`已恢复${label}`);
          },
        },
      });
    },
    [highlightStore],
  );

  const handleDeletePlan = useCallback(
    (id: string) => {
      const previousStore = storeRef.current;
      const target = previousStore.plans.find((p) => p.id === id);
      highlightStore.clearAll();
      setStore((prev) => deletePlan(prev, id));
      if (target) {
        toast(`已删除「${target.name}」`, {
          action: {
            label: "撤销",
            onClick: () => setStore(previousStore),
          },
        });
      }
    },
    [highlightStore],
  );

  const handleTransferCourse = useCallback(
    (code: string, targetPlanId: string, mode: "copy" | "move") => {
      const previousStore = storeRef.current;
      const targetPlanName =
        previousStore.plans.find((p) => p.id === targetPlanId)?.name ?? "目标方案";
      const result = transferCourseBetweenPlans(
        previousStore,
        previousStore.activeId,
        targetPlanId,
        code,
        mode,
      );
      if (result.status === "duplicate") {
        toast(`${code} 已在「${targetPlanName}」中`, {
          description: "目标方案已有该课程，未重复添加。",
        });
        return;
      }
      if (result.status !== "transferred") return;
      if (mode === "move") {
        highlightStore.clearAll(code);
      }
      setStore(result.store);
      const actionLabel = mode === "move" ? "移至" : "复制到";
      const message = `已将 ${code} ${actionLabel}「${targetPlanName}」`;
      setLiveAnnouncement(message);
      toast(message, {
        action: {
          label: "撤销",
          onClick: () => {
            setStore(previousStore);
            setLiveAnnouncement(`已撤销将 ${code} ${actionLabel}「${targetPlanName}」`);
          },
        },
      });
    },
    [highlightStore],
  );

  // Memoize transfer context on plan IDs/names + activeId so schedule/color edits don't re-render cards.
  const planListSignature = store.plans.map((p) => `${p.id}\u0000${p.name}`).join("\u0001");
  const planTransferContextValue = useMemo<CoursePlanTransferContextValue>(() => {
    const plans = planListSignature
      ? planListSignature.split("\u0001").map((entry) => {
          const [id, name] = entry.split("\u0000");
          return { id: id ?? "", name: name ?? "" };
        })
      : [];
    return {
      plans,
      activePlanId: store.activeId,
      onTransferCourse: handleTransferCourse,
    };
  }, [planListSignature, store.activeId, handleTransferCourse]);

  const willReplaceCurrentOnImport =
    store.plans.length >= MAX_PLANS && store.plans.every((p) => hasPlanContent(p.state));

  const restoreFocusAfterSharedBanner = useCallback(
    (targetPlanId: string) => {
      if (typeof window === "undefined") return;
      window.requestAnimationFrame(() => {
        const activeTab = document.getElementById(`${planTabPrefix}-tab-${targetPlanId}`);
        if (activeTab instanceof HTMLElement) {
          activeTab.focus({ preventScroll: true });
          return;
        }
        const mainEl = document.getElementById("main-content");
        mainEl?.focus({ preventScroll: true });
      });
    },
    [planTabPrefix],
  );

  const handleImportSharedPlan = () => {
    if (!pendingSharedPlan) return;
    const previousStore = store;
    const result = importPlanIntoStore(store, pendingSharedPlan.name, pendingSharedPlan.state);
    clearQuestProgressAsync(result.plan.id);
    highlightStore.clearAll();
    setStore(result.store);
    setPendingSharedPlan(null);
    setPreserveFailedShareUrl(false);
    clearPlanHashIfPresent();
    restoreFocusAfterSharedBanner(result.plan.id);
    setLiveAnnouncement(`已导入分享课表「${result.plan.name}」`);
    toast(
      result.replaced
        ? `已将分享课表导入并替换当前方案为「${result.plan.name}」`
        : `已导入分享课表为「${result.plan.name}」`,
      {
        description: result.replaced ? "可通过撤销恢复原方案" : "原有备选方案均已保留",
        action: {
          label: "撤销",
          onClick: () => setStore(previousStore),
        },
      },
    );
  };

  const handleReplaceActiveWithSharedPlan = () => {
    if (!pendingSharedPlan) return;
    const previousStore = store;
    const result = replaceActivePlanWithState(
      store,
      pendingSharedPlan.name,
      pendingSharedPlan.state,
    );
    clearQuestProgressAsync(result.plan.id);
    highlightStore.clearAll();
    setStore(result.store);
    setPendingSharedPlan(null);
    setPreserveFailedShareUrl(false);
    clearPlanHashIfPresent();
    restoreFocusAfterSharedBanner(result.plan.id);
    setLiveAnnouncement(`已用分享课表替换「${result.plan.name}」`);
    toast(`已用分享课表替换「${result.plan.name}」`, {
      description: "可通过撤销恢复原方案内容",
      action: {
        label: "撤销",
        onClick: () => setStore(previousStore),
      },
    });
  };

  const handleDismissSharedPlan = () => {
    setPendingSharedPlan(null);
    setPreserveFailedShareUrl(false);
    clearPlanHashIfPresent();
    lastSyncedRef.current = encoded;
    void navigate({ to: ".", search: encoded, replace: true, resetScroll: false });
    restoreFocusAfterSharedBanner(store.activeId);
  };

  const focusCourseInPanel = useCallback((code: string) => {
    setMobileTab("panel");
    window.requestAnimationFrame(() => {
      const card = document.querySelector<HTMLElement>(`[data-testid="selected-${code}"]`);
      card?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    });
  }, []);

  const resolveSwitchableType = useCallback((block: Block): SectionType | null => {
    if (block.kind === "personal") return null;
    const course = courseByCodeRef.current.get(block.code);
    if (!course) return null;
    const currentState = stateRef.current;
    const term = selectedTermRef.current;
    const matchedSection = course.sections.find((s) => s.id === block.sectionId);
    if (
      matchedSection &&
      getEligibleSectionsForType(course, currentState, matchedSection.type, term).length >= 2
    ) {
      return matchedSection.type;
    }
    for (const type of SECTION_TYPES) {
      if (getEligibleSectionsForType(course, currentState, type, term).length >= 2) {
        return type;
      }
    }
    return null;
  }, []);

  const handleSwitchConflictSection = useCallback((code: string, type: SectionType) => {
    setMobileTab("calendar");
    window.requestAnimationFrame(() => {
      weekCalendarActionsRef.current?.enterSwitchingMode(code, type);
    });
  }, []);

  const handleEditConflictPersonalBlock = useCallback((id: string) => {
    setMobileTab("calendar");
    window.requestAnimationFrame(() => {
      weekCalendarActionsRef.current?.editPersonalBlockById(id);
    });
  }, []);

  const handleBeforeSearchFocus = useCallback(() => {
    setMobileTab("panel");
  }, []);

  // When viewing Degree Progress or Daydream Mode alone, `Cmd/Ctrl+K` switches back to schedule and focuses search.
  useEffect(() => {
    if (mainView !== "progress" && mainView !== "daydream") return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (!isSearchShortcut(event)) return;
      event.preventDefault();
      setMainView("schedule");
      setMobileTab("panel");
      window.requestAnimationFrame(() => {
        const input = searchInputRef.current;
        if (!input) return;
        input.focus();
        input.select();
      });
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [mainView]);

  const controlPanel = (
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
      hasPendingSharedLink={Boolean(
        initialSearchRef.current.s || initialSearchRef.current.p || initialSearchRef.current.plan,
      )}
      selectedTerm={selectedTerm}
      onSelectTerm={setSelectedTerm}
      selectedLevel={selectedLevel}
      onSelectLevel={setSelectedLevel}
      state={state}
      conflictCodes={conflictCodes}
      exclusionCodes={exclusionCodes}
      onAdd={handleAdd}
      onRemove={removeByCode}
      onPick={handlePick}
      onColors={handleColors}
      onMeetings={handleMeetings}
      onResetMeetings={handleResetMeetings}
      onToggleHidden={handleToggleHidden}
      onSetAllHidden={handleSetAllHidden}
      onLoadExample={handleLoadExample}
      onOpenMobileCalendar={handleOpenMobileCalendar}
      searchInputRef={searchInputRef}
      onBeforeSearchFocus={handleBeforeSearchFocus}
    />
  );

  const isPreviewingSharedPlan = sharedPreview !== null;
  const displayedBlocks = sharedPreview ? sharedPreview.blocks : blocks;
  const displayedSlots = sharedPreview ? sharedPreview.slots : slots;
  const displayedConflictKeys = sharedPreview ? sharedPreview.conflictKeys : conflictKeys;
  const displayedConflicts = sharedPreview ? sharedPreview.conflicts : conflicts;
  const displayedExclusions = sharedPreview ? sharedPreview.exclusions : exclusions;
  const displayedInsights = sharedPreview ? sharedPreview.insights : insights;

  const weekCalendar = (
    <WeekCalendar
      blocks={displayedBlocks}
      slots={displayedSlots}
      conflictKeys={displayedConflictKeys}
      conflicts={displayedConflicts}
      termLabel={termLabel}
      selectedTerm={selectedTerm}
      hasSelections={sharedPreview ? sharedPreview.hasSelections : state.selections.length > 0}
      allHidden={
        sharedPreview
          ? sharedPreview.allHidden
          : state.selections.length > 0 && activeSelections.length === 0
      }
      previewBlocks={isPreviewingSharedPlan ? undefined : previewBlocks}
      courses={allCourses}
      courseByCode={courseByCode}
      state={sharedPreview ? sharedPreview.state : state}
      readOnly={isPreviewingSharedPlan}
      actionsRef={weekCalendarActionsRef}
      onPick={isPreviewingSharedPlan ? undefined : handlePick}
      onColors={isPreviewingSharedPlan ? undefined : handleColors}
      onRemove={isPreviewingSharedPlan ? undefined : removeByCode}
      onFocusCourse={isPreviewingSharedPlan ? undefined : focusCourseInPanel}
      onSavePersonalBlock={isPreviewingSharedPlan ? undefined : handleSavePersonalBlock}
      onDeletePersonalBlock={isPreviewingSharedPlan ? undefined : handleDeletePersonalBlock}
      onAnnounce={setLiveAnnouncement}
    />
  );

  return (
    <div className="flex min-h-screen flex-col bg-background" data-ready={ready}>
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-primary focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:text-primary-foreground focus:shadow-lg focus:outline-hidden focus:ring-2 focus:ring-ring focus:ring-offset-2 focus:ring-offset-background"
      >
        跳到主要内容
      </a>
      <div
        role="status"
        aria-live="polite"
        aria-atomic="true"
        data-testid="course-live-region"
        className="sr-only"
      >
        {liveAnnouncement}
      </div>
      <header className="border-b border-border bg-card/70">
        <div className="mx-auto flex w-full max-w-[1500px] items-center justify-between gap-2 px-3 py-1 sm:px-4 md:grid md:grid-cols-[minmax(0,1fr)_auto] md:gap-3 md:py-4">
          <div className="min-w-0 shrink-0 md:shrink">
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
              <h1 className="font-display text-lg font-semibold tracking-tight md:text-2xl">
                选课试排器
              </h1>
              <span className="hidden items-center gap-1 rounded-full border border-primary/30 bg-primary/10 px-2.5 py-0.5 text-xs font-semibold text-primary md:inline-flex">
                2026 <span lang="en">AI Vibe Coding</span> 大赛
              </span>
            </div>
            <p className="mt-1 hidden text-xs text-muted-foreground md:block md:text-sm">
              {DESCRIPTION}
            </p>
          </div>
          <div className="flex min-w-0 flex-1 items-center justify-between gap-1.5 md:flex-initial md:justify-end md:gap-2">
            <p
              className="truncate text-xs tabular-nums text-muted-foreground md:mr-1 md:text-sm"
              data-testid="summary"
            >
              {isTermFiltered && termLabel ? (
                <>
                  {termLabel}{" "}
                  <span className="font-semibold text-foreground">
                    {displayedCourseCodes.length}
                  </span>{" "}
                  门 · <span className="font-semibold text-foreground">{displayedCredits}</span>{" "}
                  学分
                  {hasAllTermDiff && (
                    <span className="ml-1 text-[11px] text-muted-foreground/90">
                      （共 {activeSelections.length} 门 · {credits} 学分）
                    </span>
                  )}
                </>
              ) : (
                <>
                  已选{" "}
                  <span className="font-semibold text-foreground">{activeSelections.length}</span>{" "}
                  门 · <span className="font-semibold text-foreground">{credits}</span> 学分
                </>
              )}
              {hiddenCount > 0 && <span>（已隐藏 {hiddenCount} 门）</span>}
            </p>
            <div className="flex shrink-0 items-center gap-1.5 md:gap-2">
              <ExportMenu
                scheduleName={activePlan.name}
                blocks={blocks}
                slots={slots}
                conflictKeys={conflictKeys}
                courses={courseByCode}
                selectedTerm={selectedTerm}
                credits={displayedCredits}
                courseCount={displayedCourseCodes.length}
                open={exportDialogOpen}
                onOpenChange={setExportDialogOpen}
                triggerClassName="hidden md:inline-flex"
              />
              <div className="hidden md:contents">
                <ShareButton search={encoded} state={state} planName={activePlan.name} />
              </div>
              <ThemeToggle />
              <div className="md:hidden">
                <Popover open={moreMenuOpen} onOpenChange={setMoreMenuOpen}>
                  <PopoverTrigger
                    data-testid="mobile-more-trigger"
                    aria-label="更多课表操作"
                    className={buttonVariants({
                      variant: "outline",
                      size: "sm",
                      className: "h-9 gap-1 px-2.5 text-xs",
                    })}
                  >
                    <span>更多</span>
                    <MoreVertical className="size-3.5" aria-hidden="true" />
                  </PopoverTrigger>
                  <PopoverContent
                    align="end"
                    aria-label="更多课表操作"
                    data-testid="mobile-more-popover"
                    className="w-56 p-2.5"
                  >
                    <div className="grid gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        data-testid="mobile-export-trigger"
                        onClick={() => {
                          setMoreMenuOpen(false);
                          setExportDialogOpen(true);
                        }}
                        className="min-h-9 w-full justify-start gap-1.5"
                      >
                        <Download className="size-3.5" aria-hidden="true" />
                        导出课表
                      </Button>
                      <div className="[&_button]:min-h-9 [&_button]:w-full [&_button]:justify-start">
                        <ShareButton search={encoded} state={state} planName={activePlan.name} />
                      </div>
                    </div>
                  </PopoverContent>
                </Popover>
              </div>
            </div>
          </div>
        </div>

        {/* 【3 的位置】顶部主功能切换栏（排课表 / 修读进度 / 桌面对照） + 多方案切换栏 */}
        <nav
          aria-label="主视图切换"
          className="border-t border-border/70 bg-background/60 px-3 py-1 sm:px-4 md:py-2"
        >
          <div className="mx-auto flex w-full max-w-[1500px] flex-wrap items-center justify-between gap-1.5 md:gap-2.5">
            <div className="flex min-w-0 flex-wrap items-center gap-1 md:gap-2">
              <Button
                type="button"
                size="sm"
                aria-pressed={mainView === "schedule"}
                variant={mainView === "schedule" ? "default" : "outline"}
                onClick={() => setMainView("schedule")}
                className="h-9 gap-1 px-2 text-xs md:h-8 md:gap-1.5 md:px-3"
              >
                <CalendarDays className="size-3.5" aria-hidden="true" />
                排课表
              </Button>
              <Button
                type="button"
                size="sm"
                aria-pressed={mainView === "progress"}
                variant={mainView === "progress" ? "default" : "outline"}
                onMouseEnter={prefetchDegreeProgress}
                onFocus={prefetchDegreeProgress}
                onClick={() => setMainView("progress")}
                className="h-9 gap-1 px-2 text-xs md:h-8 md:gap-1.5 md:px-3"
              >
                <GraduationCap className="hidden size-3.5 md:inline-block" aria-hidden="true" />
                专业修读进度
              </Button>
              <Button
                type="button"
                size="sm"
                aria-pressed={mainView === "split"}
                variant={mainView === "split" ? "default" : "outline"}
                onMouseEnter={prefetchDegreeProgress}
                onFocus={prefetchDegreeProgress}
                onClick={() => setMainView("split")}
                className="hidden gap-1.5 lg:inline-flex"
              >
                <Columns2 className="size-3.5" aria-hidden="true" />
                课表 + 进度对照
              </Button>
              <Button
                ref={daydreamNavBtnRef}
                type="button"
                size="sm"
                aria-pressed={mainView === "daydream"}
                variant={mainView === "daydream" ? "default" : "outline"}
                onMouseEnter={prefetchDaydream}
                onFocus={prefetchDaydream}
                onClick={() => setMainView("daydream")}
                className={cn(
                  "h-9 gap-1 px-2 text-xs md:h-8 md:gap-1.5 md:px-3",
                  mainView === "daydream"
                    ? "bg-daydream text-primary-foreground hover:bg-daydream/90"
                    : "border-daydream/40 text-daydream-foreground hover:bg-daydream-soft",
                )}
              >
                <Sparkles className="hidden size-3.5 md:inline-block" aria-hidden="true" />
                白日梦境
              </Button>
              {soundscape.activeMood !== null && (
                <Suspense fallback={null}>
                  <SoundscapeMiniPlayer
                    activeMood={soundscape.activeMood}
                    isPlaying={soundscape.isPlaying}
                    volume={soundscape.volume}
                    onTogglePlayPause={soundscape.togglePlayPause}
                    onVolumeChange={soundscape.setVolume}
                    onStop={soundscape.stop}
                    onOpenDaydream={handleOpenDaydream}
                    returnFocusRef={daydreamNavBtnRef}
                  />
                </Suspense>
              )}
            </div>

            <PlanSwitcher
              plans={store.plans}
              activeId={store.activeId}
              courses={courseByCode}
              termFiltered={isTermFiltered}
              panelId={planPanelId}
              tabIdPrefix={planTabPrefix}
              onSelect={handleSelectPlan}
              onCreate={handleCreatePlan}
              onDuplicate={handleDuplicatePlan}
              onRename={handleRenamePlan}
              onClear={handleClearPlan}
              onDelete={handleDeletePlan}
            />
          </div>
        </nav>

        {/* 移动端视图切换栏（仅在“排课表”视图且 lg 以下显示） */}
        {mainView === "schedule" && (
          <div className="border-t border-border/70 bg-muted/30 px-3 py-1 lg:hidden">
            <div
              role="tablist"
              aria-label="移动端视图切换"
              className="mx-auto grid max-w-md grid-cols-2 gap-1 rounded-lg bg-muted p-0.5"
            >
              <button
                type="button"
                {...getMobileTabProps("panel")}
                onClick={() => setMobileTab("panel")}
                className={cn(
                  "flex min-h-9 cursor-pointer items-center justify-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-background",
                  mobileTab === "panel"
                    ? "bg-background text-foreground shadow-xs"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                <ListChecks className="size-3.5" aria-hidden="true" />
                选课与已选 ({state.selections.length})
              </button>
              <button
                type="button"
                {...getMobileTabProps("calendar")}
                onClick={() => setMobileTab("calendar")}
                className={cn(
                  "flex min-h-9 cursor-pointer items-center justify-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-background",
                  mobileTab === "calendar"
                    ? "bg-background text-foreground shadow-xs"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                <CalendarDays className="size-3.5" aria-hidden="true" />
                周课表 ({displayedBlocks.length})
              </button>
            </div>
          </div>
        )}
      </header>

      <main
        id="main-content"
        tabIndex={-1}
        className="mx-auto w-full max-w-[1500px] flex-1 px-3 py-2 focus:outline-hidden sm:px-4 md:py-4"
      >
        {pendingSharedPlan && (
          <SharedPlanBanner
            plan={pendingSharedPlan}
            activePlanName={activePlan.name}
            conflictCount={sharedPreview?.conflicts.length ?? 0}
            willReplaceCurrent={willReplaceCurrentOnImport}
            onImport={handleImportSharedPlan}
            onReplaceActive={handleReplaceActiveWithSharedPlan}
            onDismiss={handleDismissSharedPlan}
          />
        )}

        <CourseHighlightContext.Provider value={highlightStore}>
          <CoursePlanTransferContext.Provider value={planTransferContextValue}>
            {(mainView === "schedule" || mainView === "split") && (
              <>
                <ConflictBanner
                  conflicts={displayedConflicts}
                  exclusions={displayedExclusions}
                  readOnly={isPreviewingSharedPlan}
                  {...(!isPreviewingSharedPlan
                    ? {
                        onFocusCourse: focusCourseInPanel,
                        onSwitchSection: handleSwitchConflictSection,
                        onHideCourse: handleToggleHidden,
                        onEditPersonalBlock: handleEditConflictPersonalBlock,
                        resolveSwitchableType,
                      }
                    : {})}
                />
                <LoadInsightsStrip insights={displayedInsights} />
              </>
            )}

            <div
              id={planPanelId}
              role="tabpanel"
              aria-labelledby={`${planTabPrefix}-tab-${activePlan.id}`}
            >
              {mainView === "progress" && (
                <Suspense fallback={<DegreeProgressFallback />}>
                  <DegreeProgressPanel plannedCourseCodes={plannedCourseCodes} />
                </Suspense>
              )}

              {mainView === "schedule" && (
                <div className="grid items-start gap-4 sm:gap-5 lg:grid-cols-[380px_minmax(0,1fr)]">
                  <div
                    {...getMobilePanelProps("panel")}
                    className={cn("min-w-0", mobileTab !== "panel" && "hidden lg:block")}
                  >
                    {controlPanel}
                  </div>

                  <div
                    {...getMobilePanelProps("calendar")}
                    className={cn("min-w-0", mobileTab !== "calendar" && "hidden lg:block")}
                  >
                    {weekCalendar}
                  </div>
                </div>
              )}

              {mainView === "split" && (
                <div
                  data-testid="split-view"
                  className="grid items-start gap-4 lg:grid-cols-[300px_minmax(0,1fr)] xl:grid-cols-[290px_minmax(0,1.25fr)_minmax(0,1fr)] 2xl:grid-cols-[340px_minmax(0,1.25fr)_minmax(0,1fr)]"
                >
                  <div className="min-w-0">{controlPanel}</div>
                  <div className="min-w-0 xl:sticky xl:top-4">{weekCalendar}</div>
                  <div className="min-w-0 lg:col-start-2 xl:col-start-auto">
                    <Suspense fallback={<DegreeProgressFallback />}>
                      <DegreeProgressPanel plannedCourseCodes={plannedCourseCodes} />
                    </Suspense>
                  </div>
                </div>
              )}

              {mainView === "daydream" && (
                <Suspense fallback={<DaydreamFallback />}>
                  <CampusDaydreamPanel
                    blocks={blocks}
                    courseByCode={courseByCode}
                    credits={displayedCredits}
                    conflictCount={conflicts.length}
                    scheduleId={activePlan.id}
                    scheduleName={activePlan.name}
                    selectedTerm={selectedTerm}
                    termLabel={termLabel}
                    activeMood={soundscape.activeMood}
                    isSoundscapePlaying={soundscape.isPlaying}
                    soundscapeVolume={soundscape.volume}
                    onToggleMood={soundscape.toggleMood}
                    onSoundscapeVolumeChange={soundscape.setVolume}
                    onStopSoundscape={soundscape.stop}
                    onLoadExample={handleLoadExample}
                    onReturnToSchedule={handleReturnToSchedule}
                  />
                </Suspense>
              )}
            </div>
          </CoursePlanTransferContext.Provider>
        </CourseHighlightContext.Provider>
      </main>

      <footer className="border-t border-border bg-card/70">
        <div className="mx-auto grid w-full max-w-[1500px] gap-2.5 px-3.5 py-4 text-sm sm:px-4">
          <div>
            <p className="font-display font-semibold" title={CREDIT}>
              2026 <span lang="en">AI Vibe Coding</span> 大赛
            </p>
            <p className="mt-0.5 text-xs text-muted-foreground">
              主办单位 | 香港中文大学（深圳）人文社科学院跨文化交流学科部
            </p>
          </div>
          <div lang="en" className="text-xs text-muted-foreground">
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
