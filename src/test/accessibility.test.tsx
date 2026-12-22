import { QueryClient } from "@tanstack/react-query";
import { createMemoryHistory, createRouter, RouterProvider } from "@tanstack/react-router";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";

import { DegreeProgressPanel } from "@/components/DegreeProgressPanel";
import { ControlPanel } from "@/components/schedule/ControlPanel";
import { SectionEditor } from "@/components/schedule/SectionEditor";
import { ShareButton } from "@/components/schedule/ShareButton";
import { WeekCalendar } from "@/components/schedule/WeekCalendar";
import { renderErrorPage } from "@/lib/error-page";
import type { Slot } from "@/lib/schedule/conflicts";
import { COURSES } from "@/lib/schedule/courses";
import { addCourse, EMPTY_STATE, removeCourse } from "@/lib/schedule/state";
import type { Block, Meeting, PlanState } from "@/lib/schedule/types";
import { routeTree } from "@/routeTree.gen";

const noop = () => undefined;

async function renderAppAt(path: string) {
  const router = createRouter({
    routeTree,
    history: createMemoryHistory({ initialEntries: [path] }),
    context: { queryClient: new QueryClient() },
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
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => COURSES,
    } as Response);
    try {
      await renderAppAt("/");
      const liveRegion = screen.getByTestId("course-live-region");
      expect(liveRegion.getAttribute("role")).toBe("status");
      expect(liveRegion.getAttribute("aria-live")).toBe("polite");

      fireEvent.change(screen.getByLabelText("搜索课程"), { target: { value: "CSC3050" } });
      fireEvent.click(await screen.findByRole("button", { name: "加入 CSC3050" }));
      expect(liveRegion.textContent).toContain("已加入 CSC3050");

      fireEvent.click(screen.getByRole("button", { name: "移除 CSC3050" }));
      expect(liveRegion.textContent).toContain("已移除 CSC3050");
    } finally {
      fetchSpy.mockRestore();
    }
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
