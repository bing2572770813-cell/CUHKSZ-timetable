import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from "@tanstack/react-router";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it } from "vitest";

import { DegreeProgressPanel } from "@/components/DegreeProgressPanel";
import { ControlPanel } from "@/components/schedule/ControlPanel";
import { SelectedCourseCard } from "@/components/schedule/SelectedCourseCard";
import { Progress } from "@/components/ui/progress";
import { COURSES } from "@/lib/schedule/courses";
import { EMPTY_STATE } from "@/lib/schedule/state";
import type { Course, PlanState } from "@/lib/schedule/types";
import { Route as IndexRoute } from "@/routes/index";

const noop = () => undefined;

async function renderIndexRoute() {
  const testRoot = createRootRoute({ component: () => <Outlet /> });
  const testIndex = createRoute({
    getParentRoute: () => testRoot,
    path: "/",
    validateSearch: IndexRoute.options.validateSearch,
    component: IndexRoute.options.component!,
  });
  const router = createRouter({
    routeTree: testRoot.addChildren([testIndex]),
    history: createMemoryHistory({ initialEntries: ["/"] }),
  });
  const result = render(<RouterProvider router={router} />);
  await waitFor(() => {
    expect(screen.getByRole("navigation", { name: "主视图切换" })).toBeInTheDocument();
  });
  return result;
}

describe("top view switcher and mobile tabs accessibility", () => {
  it("renders view switcher in a named nav landmark with aria-current on the active view", async () => {
    await renderIndexRoute();

    const nav = screen.getByRole("navigation", { name: "主视图切换" });
    const scheduleBtn = within(nav).getByRole("button", { name: "排课表" });
    const progressBtn = within(nav).getByRole("button", { name: "专业修读进度" });
    const splitBtn = within(nav).getByRole("button", { name: "课表 + 进度对照" });

    expect(scheduleBtn).toHaveAttribute("aria-current", "page");
    expect(progressBtn).not.toHaveAttribute("aria-current");
    expect(splitBtn).not.toHaveAttribute("aria-current");

    fireEvent.click(progressBtn);
    expect(progressBtn).toHaveAttribute("aria-current", "page");
    expect(scheduleBtn).not.toHaveAttribute("aria-current");
    expect(splitBtn).not.toHaveAttribute("aria-current");

    fireEvent.click(splitBtn);
    expect(splitBtn).toHaveAttribute("aria-current", "page");
    expect(scheduleBtn).not.toHaveAttribute("aria-current");
    expect(progressBtn).not.toHaveAttribute("aria-current");
  });

  it("links mobile tabs to tabpanels with forceMount and supports arrow, Home, and End navigation", async () => {
    await renderIndexRoute();

    const tablist = screen.getByRole("tablist", { name: "移动端视图切换" });
    const [panelTab, calendarTab] = within(tablist).getAllByRole("tab");
    const panels = screen.getAllByRole("tabpanel");

    expect(panelTab).toBeDefined();
    expect(calendarTab).toBeDefined();
    expect(panels).toHaveLength(2);

    const [panelContent, calendarContent] = panels;
    expect(panelTab).toHaveAttribute("aria-selected", "true");
    expect(calendarTab).toHaveAttribute("aria-selected", "false");

    expect(panelTab).toHaveAttribute("aria-controls", panelContent!.id);
    expect(calendarTab).toHaveAttribute("aria-controls", calendarContent!.id);
    expect(panelContent).toHaveAttribute("aria-labelledby", panelTab!.id);
    expect(calendarContent).toHaveAttribute("aria-labelledby", calendarTab!.id);

    // forceMount keeps both panels without the HTML hidden attribute so desktop lg:block stays accessible
    expect(panelContent).not.toHaveAttribute("hidden");
    expect(calendarContent).not.toHaveAttribute("hidden");
    expect(calendarContent).toHaveClass("hidden", "lg:block");

    // Keyboard navigation: focus active tab, then ArrowRight, ArrowLeft, End, Home
    act(() => {
      panelTab!.focus();
    });
    expect(panelTab).toHaveAttribute("tabindex", "0");
    expect(calendarTab).toHaveAttribute("tabindex", "-1");

    fireEvent.keyDown(panelTab!, { key: "ArrowRight" });
    await waitFor(() => {
      expect(calendarTab).toHaveFocus();
    });
    expect(calendarTab).toHaveAttribute("aria-selected", "true");
    expect(calendarTab).toHaveAttribute("tabindex", "0");
    expect(panelTab).toHaveAttribute("aria-selected", "false");
    expect(panelTab).toHaveAttribute("tabindex", "-1");
    expect(panelContent).toHaveClass("hidden", "lg:block");
    expect(calendarContent).not.toHaveClass("hidden");

    fireEvent.keyDown(calendarTab!, { key: "ArrowLeft" });
    await waitFor(() => {
      expect(panelTab).toHaveFocus();
    });
    expect(panelTab).toHaveAttribute("aria-selected", "true");

    fireEvent.keyDown(panelTab!, { key: "End" });
    await waitFor(() => {
      expect(calendarTab).toHaveFocus();
    });
    expect(calendarTab).toHaveAttribute("aria-selected", "true");

    fireEvent.keyDown(calendarTab!, { key: "Home" });
    await waitFor(() => {
      expect(panelTab).toHaveFocus();
    });
    expect(panelTab).toHaveAttribute("aria-selected", "true");
  });
});

describe("ControlPanel filter groups and advanced disclosure", () => {
  function StatefulControlPanel() {
    const [term, setTerm] = useState<"ALL" | "FALL" | "SPRING">("ALL");
    const [level, setLevel] = useState<"ALL" | "UG" | "PG">("ALL");
    return (
      <ControlPanel
        courses={COURSES}
        allCourses={COURSES}
        selectedTerm={term}
        onSelectTerm={setTerm}
        selectedLevel={level}
        onSelectLevel={setLevel}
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
      />
    );
  }

  it("links advanced filter trigger to its collapsible content and exposes term/level groups with aria-pressed", () => {
    render(<StatefulControlPanel />);

    const filterTrigger = screen.getByRole("button", { name: /筛选/ });
    expect(filterTrigger).toHaveAttribute("aria-expanded", "false");

    fireEvent.click(filterTrigger);
    expect(filterTrigger).toHaveAttribute("aria-expanded", "true");
    const controlledId = filterTrigger.getAttribute("aria-controls");
    expect(controlledId).toBeTruthy();
    expect(document.getElementById(controlledId!)).toBeInTheDocument();

    const termGroup = screen.getByRole("group", { name: "学期筛选" });
    const termAll = within(termGroup).getByRole("button", { name: "全部" });
    const termFall = within(termGroup).getByRole("button", { name: "秋季" });
    expect(termAll).toHaveAttribute("aria-pressed", "true");
    expect(termFall).toHaveAttribute("aria-pressed", "false");

    // Clicking an already active option never leaves the filter empty
    fireEvent.click(termAll);
    expect(termAll).toHaveAttribute("aria-pressed", "true");

    fireEvent.click(termFall);
    expect(termFall).toHaveAttribute("aria-pressed", "true");
    expect(termAll).toHaveAttribute("aria-pressed", "false");

    const levelGroup = screen.getByRole("group", { name: "层次筛选" });
    const levelAll = within(levelGroup).getByRole("button", { name: "全部" });
    const levelUg = within(levelGroup).getByRole("button", { name: "本科 (UG)" });
    expect(levelAll).toHaveAttribute("aria-pressed", "true");
    expect(levelUg).toHaveAttribute("aria-pressed", "false");

    fireEvent.click(levelAll);
    expect(levelAll).toHaveAttribute("aria-pressed", "true");

    fireEvent.click(levelUg);
    expect(levelUg).toHaveAttribute("aria-pressed", "true");
    expect(levelAll).toHaveAttribute("aria-pressed", "false");
  });
});

describe("DegreeProgressPanel progress bars, disclosures, swatches, and course toggles", () => {
  it("exposes progressbar ARIA attributes, legend aria-hidden, module collapsible IDs, and course aria-pressed", () => {
    localStorage.clear();
    const { container } = render(<DegreeProgressPanel plannedCourseCodes={[]} />);

    const progressbars = screen.getAllByRole("progressbar");
    expect(progressbars.length).toBeGreaterThanOrEqual(2);

    const overallBar = screen.getByRole("progressbar", { name: "方案總修讀進度" });
    expect(overallBar).toHaveAttribute("aria-valuemin", "0");
    expect(overallBar).toHaveAttribute("aria-valuenow", "0");
    expect(Number(overallBar.getAttribute("aria-valuemax"))).toBeGreaterThan(0);
    expect(overallBar.getAttribute("aria-valuetext")).toContain("已修 0 /");

    // Decorative legend swatches are hidden from assistive technology
    const swatches = container.querySelectorAll('span[aria-hidden="true"]');
    expect(swatches.length).toBeGreaterThanOrEqual(2);

    // Module disclosure trigger links to its CollapsibleContent panel
    const collapseBtn = screen.getAllByRole("button", { name: /^收起/ })[0]!;
    expect(collapseBtn).toHaveAttribute("aria-expanded", "true");
    const modulePanelId = collapseBtn.getAttribute("aria-controls");
    expect(modulePanelId).toBeTruthy();
    const modulePanel = document.getElementById(modulePanelId!);
    expect(modulePanel).toBeInTheDocument();

    // Course completion toggle exposes aria-pressed and updates progressbar value
    const courseToggle = within(modulePanel!).getAllByRole("button")[0]!;
    expect(courseToggle).toHaveAttribute("aria-pressed", "false");

    fireEvent.click(courseToggle);
    expect(courseToggle).toHaveAttribute("aria-pressed", "true");
    expect(Number(overallBar.getAttribute("aria-valuenow"))).toBeGreaterThan(0);

    // Collapsing hides the module content and sets aria-expanded="false"
    fireEvent.click(collapseBtn);
    expect(collapseBtn).toHaveAttribute("aria-expanded", "false");
  });

  it("supports secondary planned segment in Progress without violating max bounds", () => {
    render(
      <Progress
        value={12}
        max={9}
        secondaryValue={3}
        aria-label="測試進度"
        aria-valuetext="已修 12 / 9 學分"
      />,
    );
    const bar = screen.getByRole("progressbar", { name: "測試進度" });
    expect(bar).toHaveAttribute("aria-valuemin", "0");
    expect(bar).toHaveAttribute("aria-valuemax", "9");
    expect(bar).toHaveAttribute("aria-valuenow", "9");
    expect(bar).toHaveAttribute("aria-valuetext", "已修 12 / 9 學分");
  });
});

describe("SelectedCourseCard collapsible disclosures", () => {
  const course: Course = {
    code: "CSC3050",
    name: "计算机体系结构",
    credits: 3,
    language: "English",
    quota: 60,
    school: "SDS",
    level: "UG",
    terms: ["FALL"],
    prerequisites: [],
    exclusions: [],
    note: "",
    sections: [
      {
        id: "FALL_L01",
        term: "FALL",
        type: "LEC",
        label: "LEC 01",
        instructor: "Rui CHEN",
        meetings: [{ day: 1, start: 540, end: 620, location: "Teaching B 201" }],
      },
    ],
  };

  const state: PlanState = {
    selections: [{ code: "CSC3050", picks: { LEC: "FALL_L01" }, bg: "#2f6f5e", fg: "#ffffff" }],
    overrides: {},
  };

  it("manages independent aria-expanded and aria-controls IDs for color picker and section editor", () => {
    render(
      <SelectedCourseCard
        course={course}
        selection={state.selections[0]!}
        state={state}
        hasConflict={false}
        hasExclusion={false}
        onPick={noop}
        onColors={noop}
        onMeetings={noop}
        onResetMeetings={noop}
        onRemove={noop}
      />,
    );

    const colorBtn = screen.getByRole("button", { name: /配色/ });
    const editBtn = screen.getByRole("button", { name: /编辑时间段/ });

    expect(colorBtn).toHaveAttribute("aria-expanded", "false");
    expect(editBtn).toHaveAttribute("aria-expanded", "false");

    fireEvent.click(colorBtn);
    expect(colorBtn).toHaveAttribute("aria-expanded", "true");
    expect(editBtn).toHaveAttribute("aria-expanded", "false");
    const colorPanelId = colorBtn.getAttribute("aria-controls");
    expect(colorPanelId).toBeTruthy();
    expect(document.getElementById(colorPanelId!)).toBeInTheDocument();

    fireEvent.click(editBtn);
    expect(editBtn).toHaveAttribute("aria-expanded", "true");
    const editPanelId = editBtn.getAttribute("aria-controls");
    expect(editPanelId).toBeTruthy();
    expect(editPanelId).not.toBe(colorPanelId);
    expect(document.getElementById(editPanelId!)).toBeInTheDocument();
  });
});
