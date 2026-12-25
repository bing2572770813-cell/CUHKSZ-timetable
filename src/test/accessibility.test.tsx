import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { createMemoryHistory, createRouter, RouterProvider } from "@tanstack/react-router";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";

import { DegreeProgressPanel } from "@/components/DegreeProgressPanel";
import { CampusDaydreamPanel } from "@/components/schedule/CampusDaydreamPanel";
import { ControlPanel } from "@/components/schedule/ControlPanel";
import { PlanSwitcher } from "@/components/schedule/PlanSwitcher";
import { SectionEditor } from "@/components/schedule/SectionEditor";
import { SelectedCourseCard } from "@/components/schedule/SelectedCourseCard";
import { ShareButton } from "@/components/schedule/ShareButton";
import { ThemeToggle } from "@/components/schedule/ThemeToggle";
import { WeekCalendar } from "@/components/schedule/WeekCalendar";
import { renderErrorPage } from "@/lib/error-page";
import type { Slot } from "@/lib/schedule/conflicts";
import { COURSES } from "@/lib/schedule/courses";
import { createDefaultPlansStore, createPlan } from "@/lib/schedule/plans";
import { addCourse, EMPTY_STATE, removeCourse } from "@/lib/schedule/state";
import type { Block, Course, Meeting, PlanState } from "@/lib/schedule/types";
import { routeTree } from "@/routeTree.gen";

const noop = () => undefined;

async function renderAppAt(path: string) {
  const router = createRouter({
    routeTree,
    history: createMemoryHistory({ initialEntries: [path] }),
  });
  await router.load();
  const result = render(<RouterProvider router={router} />);
  return { ...result, router };
}

describe("Skip link, landmarks, lang tags, and error views", () => {
  it("renders a skip-to-main-content link targeting #main-content and marks the English footer with lang='en'", async () => {
    const { container } = await renderAppAt("/");
    const skipLink = screen.getByRole("link", { name: "跳到主要内容" });
    expect(skipLink.getAttribute("href")).toBe("#main-content");
    expect(skipLink.className).toContain("sr-only");

    const main = screen.getByRole("main");
    expect(main.id).toBe("main-content");
    expect(main.getAttribute("tabindex")).toBe("-1");

    const englishFooterNodes = Array.from(container.querySelectorAll('footer [lang="en"]'));
    expect(englishFooterNodes.length).toBeGreaterThanOrEqual(2);
    expect(
      englishFooterNodes.some((el) => el.textContent?.includes("2026 AI Vibe Coding Competition")),
    ).toBe(true);
    expect(englishFooterNodes.some((el) => el.textContent === "AI Vibe Coding")).toBe(true);
  });

  it("renders a <main> landmark in the 404 not-found view", async () => {
    await renderAppAt("/does-not-exist-route");
    const main = await screen.findByRole("main");
    expect(main.textContent).toContain("页面未找到");
  });

  it("includes a <main> landmark in the static fallback error page HTML", () => {
    const html = renderErrorPage();
    expect(html).toContain('<main class="card">');
    expect(html).toContain("</main>");
  });
});

describe("Heading hierarchy and lang attributes in DegreeProgressPanel", () => {
  it("renders an h2 summary heading before h3 module headings and tags English text with lang='en'", () => {
    const { container } = render(<DegreeProgressPanel plannedCourseCodes={[]} />);
    const h2 = screen.getByRole("heading", { level: 2, name: /专业修读进度/ });
    const h3s = screen.getAllByRole("heading", { level: 3 });
    expect(h2).toBeTruthy();
    expect(h3s.length).toBeGreaterThan(0);

    const englishSpans = container.querySelectorAll('[lang="en"]');
    expect(englishSpans.length).toBeGreaterThanOrEqual(2);
    expect(Array.from(englishSpans).some((el) => el.textContent?.includes("Major Programme"))).toBe(
      true,
    );
  });

  it("updates a dedicated aria-live='polite' region when degree totals change", () => {
    localStorage.clear();
    render(<DegreeProgressPanel plannedCourseCodes={[]} />);
    const liveRegion = screen.getByTestId("degree-live-region");
    expect(liveRegion.getAttribute("role")).toBe("status");
    expect(liveRegion.getAttribute("aria-live")).toBe("polite");
    const initialText = liveRegion.textContent ?? "";
    expect(initialText).toContain("已修 0 /");

    fireEvent.click(screen.getByRole("button", { name: "一键载入示例档案" }));
    expect(liveRegion.textContent).not.toBe(initialText);
  });
});

describe("Dedicated aria-live status regions", () => {
  it("does not put aria-live on the interactive ShareButton and announces copy status in a dedicated live region", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });

    render(<ShareButton search={{}} />);
    const button = screen.getByRole("button", { name: "复制当前课表链接" });
    expect(button.getAttribute("aria-live")).toBeNull();

    const liveRegion = screen.getByTestId("share-live-region");
    expect(liveRegion.getAttribute("role")).toBe("status");
    expect(liveRegion.getAttribute("aria-live")).toBe("polite");
    expect(liveRegion.textContent).toBe("");

    await act(async () => {
      fireEvent.click(button);
    });

    await waitFor(() => {
      expect(liveRegion.textContent).toBe("已复制当前课表链接");
    });
  });

  it("announces filter result counts in a dedicated aria-live='polite' region in ControlPanel", () => {
    render(
      <ControlPanel
        courses={COURSES}
        allCourses={COURSES}
        selectedTerm="ALL"
        onSelectTerm={noop}
        selectedLevel="ALL"
        onSelectLevel={noop}
        state={EMPTY_STATE}
        conflictCodes={new Set()}
        exclusionCodes={new Set()}
        onAdd={noop}
        onRemove={noop}
        onPick={noop}
        onColors={noop}
        onMeetings={noop}
        onResetMeetings={noop}
        onLoadExample={noop}
      />,
    );

    const liveRegion = screen.getByTestId("filter-live-region");
    expect(liveRegion.getAttribute("role")).toBe("status");
    expect(liveRegion.getAttribute("aria-live")).toBe("polite");
    expect(liveRegion.textContent).toBe("");

    fireEvent.change(screen.getByLabelText("搜索课程"), { target: { value: "CSC3050" } });
    expect(liveRegion.textContent).toMatch(/已筛选出 \d+ 门课程/);

    fireEvent.change(screen.getByLabelText("搜索课程"), { target: { value: "ZZZZ9999" } });
    expect(liveRegion.textContent).toBe("没有符合当前筛选条件的课程");
  });

  it("announces course additions and removals in a dedicated aria-live='polite' region on the main page", async () => {
    await renderAppAt("/");
    const liveRegion = screen.getByTestId("course-live-region");
    expect(liveRegion.getAttribute("role")).toBe("status");
    expect(liveRegion.getAttribute("aria-live")).toBe("polite");

    fireEvent.change(screen.getByLabelText("搜索课程"), { target: { value: "CSC3050" } });
    fireEvent.click(screen.getByRole("button", { name: "加入 CSC3050" }));
    expect(liveRegion.textContent).toContain("已加入 CSC3050");

    fireEvent.click(screen.getByRole("button", { name: "移除 CSC3050" }));
    expect(liveRegion.textContent).toContain("已移除 CSC3050");
  });
});

describe("Focus management on delete", () => {
  function StatefulControlPanel({ initialCodes }: { initialCodes: string[] }) {
    const [state, setState] = useState<PlanState>(() =>
      initialCodes.reduce((acc, code) => {
        const course = COURSES.find((c) => c.code === code)!;
        return addCourse(acc, course);
      }, EMPTY_STATE),
    );
    return (
      <ControlPanel
        courses={COURSES}
        allCourses={COURSES}
        selectedTerm="ALL"
        onSelectTerm={noop}
        selectedLevel="ALL"
        onSelectLevel={noop}
        state={state}
        conflictCodes={new Set()}
        exclusionCodes={new Set()}
        onAdd={noop}
        onRemove={(code) => setState((prev) => removeCourse(prev, code))}
        onPick={noop}
        onColors={noop}
        onMeetings={noop}
        onResetMeetings={noop}
        onLoadExample={noop}
      />
    );
  }

  it("moves focus to the next, previous, and finally empty-state container when removing selected courses", () => {
    render(<StatefulControlPanel initialCodes={["CSC3050", "MAT3007", "CSC4120"]} />);

    const removeFirst = screen.getByRole("button", { name: "移除 CSC3050" });
    removeFirst.focus();
    fireEvent.click(removeFirst);
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "移除 MAT3007" }));

    const removeLast = screen.getByRole("button", { name: "移除 CSC4120" });
    removeLast.focus();
    fireEvent.click(removeLast);
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "移除 MAT3007" }));

    const removeOnly = screen.getByRole("button", { name: "移除 MAT3007" });
    removeOnly.focus();
    fireEvent.click(removeOnly);
    expect(document.activeElement).toBe(screen.getByTestId("empty-selected-courses"));
    expect(document.activeElement).not.toBe(document.body);
  });

  function StatefulSectionEditor({ initialMeetings }: { initialMeetings: Meeting[] }) {
    const [meetings, setMeetings] = useState<Meeting[]>(initialMeetings);
    return (
      <SectionEditor
        name="CSC3050 LEC 01"
        title="LEC 01"
        meetings={meetings}
        overridden={false}
        onChange={setMeetings}
      />
    );
  }

  it("moves focus to the next/previous meeting delete button and then to '添加时间段' when deleting meeting rows", () => {
    const meetings: Meeting[] = [
      { day: 1, start: 540, end: 620, location: "Room A" },
      { day: 3, start: 540, end: 620, location: "Room B" },
      { day: 5, start: 540, end: 620, location: "Room C" },
    ];
    render(<StatefulSectionEditor initialMeetings={meetings} />);

    // Delete middle row (index 1) -> focus stays at index 1 (former row 2)
    const del2 = screen.getByRole("button", { name: "删除 CSC3050 LEC 01 时间段 2" });
    del2.focus();
    fireEvent.click(del2);
    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: "删除 CSC3050 LEC 01 时间段 2" }),
    );

    // Delete last remaining row (index 1 of 2) -> focus moves to previous row (index 0)
    fireEvent.click(screen.getByRole("button", { name: "删除 CSC3050 LEC 01 时间段 2" }));
    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: "删除 CSC3050 LEC 01 时间段 1" }),
    );

    // Delete final row -> focus moves to 添加时间段 button
    fireEvent.click(screen.getByRole("button", { name: "删除 CSC3050 LEC 01 时间段 1" }));
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "添加时间段" }));
    expect(document.activeElement).not.toBe(document.body);
  });
});

describe("Non-color conflict indicator on WeekCalendar", () => {
  const blockA: Block = {
    key: "CSC3050:FALL_L01:0",
    code: "CSC3050",
    sectionId: "FALL_L01",
    term: "FALL",
    label: "LEC 01",
    day: 1,
    start: 540,
    end: 620,
    location: "Teaching B 201",
    instructor: "Rui CHEN",
    bg: "#2f6f5e",
    fg: "#ffffff",
  };
  const blockB: Block = {
    key: "CSC4120:FALL_L01:0",
    code: "CSC4120",
    sectionId: "FALL_L01",
    term: "FALL",
    label: "LEC 01",
    day: 2,
    start: 630,
    end: 710,
    location: "Teaching A 101",
    instructor: "Jane DOE",
    bg: "#3b5b92",
    fg: "#ffffff",
  };
  const slots = new Map<string, Slot>([
    [blockA.key, { col: 0, cols: 2 }],
    [blockB.key, { col: 0, cols: 1 }],
  ]);

  it("renders a visible conflict icon and '冲突' badge on conflicting blocks only", () => {
    render(
      <WeekCalendar
        blocks={[blockA, blockB]}
        slots={slots}
        conflictKeys={new Set([blockA.key])}
        hasSelections
      />,
    );

    const blocks = screen.getAllByTestId("cal-block");
    const conflicting = blocks.find((b) => b.getAttribute("data-code") === "CSC3050")!;
    const nonConflicting = blocks.find((b) => b.getAttribute("data-code") === "CSC4120")!;

    const badge = within(conflicting).getByTestId("conflict-badge");
    expect(badge.textContent).toContain("冲突");
    expect(badge.querySelector("svg")).not.toBeNull();
    expect(badge.className).toContain("ring-1");
    expect(within(nonConflicting).queryByTestId("conflict-badge")).toBeNull();
  });
});

describe("Navigation landmarks, heading sequence, progressbars, and target/focus polish", () => {
  function assertNoSkippedHeadingLevels(container: HTMLElement) {
    const headings = Array.from(container.querySelectorAll("h1, h2, h3, h4, h5, h6"));
    expect(headings.length).toBeGreaterThan(0);
    let prevLevel = 0;
    for (const heading of headings) {
      const level = Number(heading.tagName[1]);
      if (prevLevel > 0) {
        expect(level).toBeLessThanOrEqual(prevLevel + 1);
      } else {
        expect(level).toBe(1);
      }
      prevLevel = level;
    }
  }

  it("exposes a main-view <nav> landmark with aria-pressed and zero skipped heading levels across all views", async () => {
    const { container } = await renderAppAt("/");
    const nav = screen.getByRole("navigation", { name: "主视图切换" });
    const scheduleBtn = within(nav).getByRole("button", { name: "排课表" });
    const progressBtn = within(nav).getByRole("button", { name: "专业修读进度" });
    const splitBtn = within(nav).getByRole("button", { name: "课表 + 进度对照" });

    expect(scheduleBtn.getAttribute("aria-pressed")).toBe("true");
    expect(progressBtn.getAttribute("aria-pressed")).toBe("false");
    assertNoSkippedHeadingLevels(container);

    fireEvent.click(progressBtn);
    expect(progressBtn.getAttribute("aria-pressed")).toBe("true");
    expect(scheduleBtn.getAttribute("aria-pressed")).toBe("false");
    assertNoSkippedHeadingLevels(container);

    fireEvent.click(splitBtn);
    expect(splitBtn.getAttribute("aria-pressed")).toBe("true");
    assertNoSkippedHeadingLevels(container);
  });

  it("supports arrow-key roving tabindex and tabpanel linkage on the mobile view switcher in index.tsx", async () => {
    await renderAppAt("/");
    const tablist = screen.getByRole("tablist", { name: "移动端视图切换" });
    const panelTab = within(tablist).getByRole("tab", { name: /选课与已选/ });
    const calendarTab = within(tablist).getByRole("tab", { name: /周课表/ });

    expect(panelTab.getAttribute("tabindex")).toBe("0");
    expect(calendarTab.getAttribute("tabindex")).toBe("-1");

    const calendarPanel = document.getElementById(calendarTab.getAttribute("aria-controls")!)!;
    expect(calendarPanel.getAttribute("role")).toBe("tabpanel");
    expect(calendarPanel.getAttribute("aria-labelledby")).toBe(calendarTab.id);

    panelTab.focus();
    fireEvent.keyDown(panelTab, { key: "ArrowRight" });
    expect(document.activeElement).toBe(calendarTab);
    expect(calendarTab.getAttribute("aria-selected")).toBe("true");
    expect(calendarTab.getAttribute("tabindex")).toBe("0");
    expect(panelTab.getAttribute("tabindex")).toBe("-1");
  });

  it("exposes accessible role='progressbar' semantics and >=3:1 interactive button borders in DegreeProgressPanel", () => {
    render(<DegreeProgressPanel plannedCourseCodes={["CSC3050"]} />);
    const progressbars = screen.getAllByRole("progressbar");
    expect(progressbars.length).toBeGreaterThanOrEqual(2);
    for (const bar of progressbars) {
      expect(bar.getAttribute("aria-valuemin")).toBe("0");
      expect(Number(bar.getAttribute("aria-valuemax"))).toBeGreaterThan(0);
      expect(bar.getAttribute("aria-valuenow")).not.toBeNull();
      expect(bar.getAttribute("aria-valuetext")).toContain("已修");
    }

    const toggleButtons = screen
      .getAllByRole("button")
      .filter((btn) => btn.hasAttribute("aria-pressed"));
    expect(toggleButtons.length).toBeGreaterThan(0);
    for (const btn of toggleButtons) {
      expect(btn.className).toContain("focus-visible:ring-2");
      expect(btn.className).toMatch(/border-(input|primary|caution)/);
    }
  });

  it("makes the horizontally scrollable WeekCalendar grid keyboard-focusable", () => {
    render(<WeekCalendar blocks={[]} slots={new Map()} conflictKeys={new Set()} />);
    const scrollRegion = screen.getByRole("region", { name: "周历课程表横向滚动区域" });
    expect(scrollRegion.getAttribute("tabindex")).toBe("0");
  });
});

describe("WCAG 2.2 SC 1.4.11 Non-text contrast tokens in src/styles.css", () => {
  function oklchToRelativeLuminance(L: number, C: number, hDeg: number): number {
    const hRad = (hDeg * Math.PI) / 180;
    const a = C * Math.cos(hRad);
    const b = C * Math.sin(hRad);

    const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
    const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
    const s_ = L - 0.0894841775 * a - 1.291485548 * b;

    const l = l_ * l_ * l_;
    const m = m_ * m_ * m_;
    const s = s_ * s_ * s_;

    const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
    const r = clamp01(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s);
    const g = clamp01(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s);
    const bl = clamp01(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s);

    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  }

  function contrastRatio(lumA: number, lumB: number): number {
    const lighter = Math.max(lumA, lumB);
    const darker = Math.min(lumA, lumB);
    return (lighter + 0.05) / (darker + 0.05);
  }

  function parseOklchBlock(css: string, selector: string): Map<string, [number, number, number]> {
    const escaped = selector.replace(".", "\\.");
    const blockMatch = css.match(new RegExp(`${escaped}\\s*\\{([\\s\\S]*?)\\n\\}`));
    expect(blockMatch).not.toBeNull();
    const tokens = new Map<string, [number, number, number]>();
    const tokenRegex = /(--[a-z0-9-]+):\s*oklch\(\s*([\d.]+)\s+([\d.]+)\s+([\d.]+)\s*\)/g;
    let match: RegExpExecArray | null;
    while ((match = tokenRegex.exec(blockMatch![1]!)) !== null) {
      tokens.set(match[1]!, [Number(match[2]), Number(match[3]), Number(match[4])]);
    }
    return tokens;
  }

  it("ensures --input achieves >= 3.0:1 contrast against --background, --card, --popover, and --muted in both light and dark themes", () => {
    const css = readFileSync(resolve(process.cwd(), "src/styles.css"), "utf8");
    for (const selector of [":root", ".dark"]) {
      const tokens = parseOklchBlock(css, selector);
      const inputToken = tokens.get("--input");
      expect(inputToken, `${selector} --input must be an opaque oklch() token`).toBeDefined();
      const inputLum = oklchToRelativeLuminance(...inputToken!);

      for (const surface of ["--background", "--card", "--popover", "--muted"]) {
        const surfaceToken = tokens.get(surface);
        expect(surfaceToken, `${selector} ${surface} must be defined`).toBeDefined();
        const ratio = contrastRatio(inputLum, oklchToRelativeLuminance(...surfaceToken!));
        expect(
          ratio,
          `${selector} --input vs ${surface} contrast (${ratio.toFixed(2)}:1) must be >= 3.0:1`,
        ).toBeGreaterThanOrEqual(3.0);
      }
    }
  });
});

describe("Roving tablists, FormField, StatusMessage, inline actions, and ThemeToggle", () => {
  it("supports roving tabindex and arrow/Home/End navigation in PlanSwitcher and preserves focus-visible ring on rename input", () => {
    let store = createDefaultPlansStore(EMPTY_STATE, 100);
    store = createPlan(store, "Plan B", EMPTY_STATE, 200);
    store = createPlan(store, "Plan C", EMPTY_STATE, 300);

    function StatefulPlanSwitcher() {
      const [activeId, setActiveId] = useState("plan-a");
      return (
        <PlanSwitcher
          plans={store.plans}
          activeId={activeId}
          courses={[]}
          panelId="test-plan-panel"
          tabIdPrefix="test-plans"
          onSelect={setActiveId}
          onCreate={noop}
          onDuplicate={noop}
          onRename={noop}
          onClear={noop}
          onDelete={noop}
        />
      );
    }

    render(<StatefulPlanSwitcher />);
    const tabA = screen.getByTestId("plan-tab-plan-a");
    const tabB = screen.getByTestId("plan-tab-plan-b");
    const tabC = screen.getByTestId("plan-tab-plan-c");

    expect(tabA.getAttribute("tabindex")).toBe("0");
    expect(tabB.getAttribute("tabindex")).toBe("-1");
    expect(tabA.getAttribute("aria-controls")).toBe("test-plan-panel");

    tabA.focus();
    fireEvent.keyDown(tabA, { key: "ArrowRight" });
    expect(document.activeElement).toBe(tabB);
    expect(tabB.getAttribute("aria-selected")).toBe("true");
    expect(tabB.getAttribute("tabindex")).toBe("0");

    fireEvent.keyDown(tabB, { key: "End" });
    expect(document.activeElement).toBe(tabC);
    expect(tabC.getAttribute("aria-selected")).toBe("true");

    fireEvent.keyDown(tabC, { key: "Home" });
    expect(document.activeElement).toBe(tabA);
    expect(tabA.getAttribute("aria-selected")).toBe("true");

    // Rename input must NOT strip the focus-visible ring (SC 2.4.7)
    fireEvent.click(screen.getByTestId("plan-rename-btn"));
    const renameInput = screen.getByLabelText("重命名方案");
    expect(renameInput.className).toContain("focus-visible:ring-2");
    expect(renameInput.className).not.toContain("focus-visible:ring-0");
  });

  it("wires roving tablist and FormField error linkage in CampusDaydreamPanel", () => {
    render(
      <CampusDaydreamPanel
        blocks={[]}
        courseByCode={new Map()}
        credits={0}
        conflictCount={0}
        scheduleName="Plan A"
        selectedTerm="ALL"
        termLabel="全部学期"
        onLoadExample={noop}
        onReturnToSchedule={noop}
      />,
    );

    const rpgTab = screen.getByRole("tab", { name: /剑与学分/ });
    const serendipityTab = screen.getByRole("tab", { name: /咖啡偶遇/ });
    expect(rpgTab.getAttribute("tabindex")).toBe("0");
    expect(serendipityTab.getAttribute("tabindex")).toBe("-1");

    // ArrowRight switches lens and renders linked tabpanel
    rpgTab.focus();
    fireEvent.keyDown(rpgTab, { key: "ArrowRight" });
    expect(document.activeElement).toBe(serendipityTab);
    expect(serendipityTab.getAttribute("aria-selected")).toBe("true");
    const panelId = serendipityTab.getAttribute("aria-controls")!;
    const panel = document.getElementById(panelId)!;
    expect(panel.getAttribute("role")).toBe("tabpanel");
    expect(panel.getAttribute("aria-labelledby")).toBe(serendipityTab.id);

    // Friend-link label associates ONLY with the input, not the submit button (SC 1.3.1)
    const friendInput = screen.getByLabelText("好友的分享链接");
    const matchBtn = screen.getByRole("button", { name: "比对空窗" });
    const label = document.querySelector(`label[for="${friendInput.id}"]`)!;
    expect(label).not.toBeNull();
    expect(label.contains(matchBtn)).toBe(false);

    // Submitting invalid link sets aria-invalid and aria-describedby pointing to role="alert" (SC 3.3.1)
    fireEvent.change(friendInput, { target: { value: "invalid-link" } });
    fireEvent.click(matchBtn);
    expect(friendInput.getAttribute("aria-invalid")).toBe("true");
    const describedById = friendInput.getAttribute("aria-describedby");
    expect(describedById).toBeTruthy();
    const alertEl = document.getElementById(describedById!)!;
    expect(alertEl.getAttribute("role")).toBe("alert");
  });

  it("announces catalogError via role='alert' outside the retry button and gives inline action buttons >=24px height + focus ring", () => {
    const onRetry = vi.fn();
    render(
      <ControlPanel
        courses={COURSES}
        allCourses={COURSES}
        catalogError="网络异常"
        onRetryCatalog={onRetry}
        selectedTerm="ALL"
        onSelectTerm={noop}
        selectedLevel="ALL"
        onSelectLevel={noop}
        state={EMPTY_STATE}
        conflictCodes={new Set()}
        exclusionCodes={new Set()}
        onAdd={noop}
        onRemove={noop}
        onPick={noop}
        onColors={noop}
        onMeetings={noop}
        onResetMeetings={noop}
        onLoadExample={noop}
      />,
    );

    const alertEl = screen.getByRole("alert");
    expect(alertEl.textContent).toContain("课程目录加载失败：网络异常");
    const retryBtn = screen.getByRole("button", { name: "重试加载" });
    expect(alertEl.contains(retryBtn)).toBe(false);

    // Expand advanced filters and activate a filter to verify the inline-action reset button
    fireEvent.click(screen.getByRole("button", { name: "筛选" }));
    fireEvent.click(screen.getByRole("button", { name: /仅看无冲突可选课/ }));
    const resetBtn = screen.getByRole("button", { name: /清空筛选/ });
    expect(resetBtn.className).toContain("min-h-6");
    expect(resetBtn.className).toContain("focus-visible:ring-2");
  });

  it("gives SelectedCourseCard term-switch button and WeekCalendar color-toggle button >=24px height and focus-visible rings", () => {
    const multiTermCourse: Course = {
      code: "TEST1001",
      name: "Test Course",
      credits: 3,
      language: "English",
      quota: 50,
      school: "SDS",
      level: "UG",
      terms: ["FALL", "SPRING"],
      prerequisites: [],
      exclusions: [],
      note: "",
      sections: [
        {
          id: "FALL_L01",
          term: "FALL",
          type: "LEC",
          label: "LEC 01",
          instructor: "Prof. A",
          meetings: [{ day: 1, start: 540, end: 620, location: "TB 101" }],
        },
        {
          id: "SPRING_L01",
          term: "SPRING",
          type: "LEC",
          label: "LEC 02",
          instructor: "Prof. B",
          meetings: [{ day: 2, start: 540, end: 620, location: "TB 102" }],
        },
      ],
    };
    const selection = {
      code: "TEST1001",
      picks: { LEC: "SPRING_L01" },
      bg: "#2f6f5e",
      fg: "#ffffff",
    };
    const planState: PlanState = { selections: [selection], overrides: {} };

    const { unmount } = render(
      <SelectedCourseCard
        course={multiTermCourse}
        selection={selection}
        state={planState}
        selectedTerm="FALL"
        hasConflict={false}
        hasExclusion={false}
        onPick={noop}
        onColors={noop}
        onMeetings={noop}
        onResetMeetings={noop}
        onRemove={noop}
      />,
    );

    const termSwitchBtn = screen.getByRole("button", { name: "切到秋季班别" });
    expect(termSwitchBtn.className).toContain("min-h-6");
    expect(termSwitchBtn.className).toContain("focus-visible:ring-2");
    unmount();

    const calBlock: Block = {
      key: "TEST1001:FALL_L01:0",
      code: "TEST1001",
      sectionId: "FALL_L01",
      term: "FALL",
      label: "LEC 01",
      day: 1,
      start: 540,
      end: 620,
      location: "TB 101",
      instructor: "Prof. A",
      bg: "#2f6f5e",
      fg: "#ffffff",
    };

    const calRender = render(
      <WeekCalendar
        blocks={[calBlock]}
        slots={new Map([[calBlock.key, { col: 0, cols: 1 }]])}
        conflictKeys={new Set()}
        hasSelections
        courses={[multiTermCourse]}
        state={planState}
        onColors={noop}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /TEST1001 LEC 01/ }));
    const colorToggleBtn = screen.getByRole("button", { name: /切换配色/ });
    expect(colorToggleBtn.className).toContain("min-h-6");
    expect(colorToggleBtn.className).toContain("focus-visible:ring-2");
    fireEvent.keyDown(document, { key: "Escape" });
    calRender.unmount();
  });

  it("exposes static aria-label='深色模式' paired with aria-pressed on ThemeToggle", () => {
    localStorage.clear();
    document.documentElement.classList.remove("dark");
    render(<ThemeToggle />);

    const toggleBtn = screen.getByTestId("theme-toggle");
    expect(toggleBtn.getAttribute("aria-label")).toBe("深色模式");
    expect(toggleBtn.getAttribute("aria-pressed")).toBe("false");

    fireEvent.click(toggleBtn);
    expect(toggleBtn.getAttribute("aria-label")).toBe("深色模式");
    expect(toggleBtn.getAttribute("aria-pressed")).toBe("true");
  });
});
