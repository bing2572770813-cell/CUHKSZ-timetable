import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { LoadInsightsStrip } from "@/components/schedule/LoadInsightsStrip";
import { PlanSwitcher } from "@/components/schedule/PlanSwitcher";
import { SharedPlanBanner } from "@/components/schedule/SharedPlanBanner";
import { computeScheduleInsights } from "@/lib/schedule/analytics";
import { createDefaultPlansStore, createPlan } from "@/lib/schedule/plans";
import { addCourse, EMPTY_STATE } from "@/lib/schedule/state";
import type { Block, Course } from "@/lib/schedule/types";

const COURSE_A: Course = {
  code: "CSC3050",
  name: "Computer Architecture",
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
      instructor: "Prof. A",
      meetings: [{ day: 1, start: 510, end: 590, location: "TB 201" }],
    },
  ],
};

describe("PlanSwitcher component", () => {
  it("renders plan tabs with per-plan course/credit badges and supports switching, duplicating, renaming, and clearing", () => {
    let store = createDefaultPlansStore(addCourse(EMPTY_STATE, COURSE_A), 100);
    store = createPlan(store, "Plan B", EMPTY_STATE, 200);

    const onSelect = vi.fn();
    const onCreate = vi.fn();
    const onDuplicate = vi.fn();
    const onRename = vi.fn();
    const onClear = vi.fn();
    const onDelete = vi.fn();

    render(
      <PlanSwitcher
        plans={store.plans}
        activeId="plan-a"
        courses={[COURSE_A]}
        onSelect={onSelect}
        onCreate={onCreate}
        onDuplicate={onDuplicate}
        onRename={onRename}
        onClear={onClear}
        onDelete={onDelete}
      />,
    );

    expect(screen.getByTestId("plan-tab-plan-a").textContent).toContain("Plan A");
    expect(screen.getByTestId("plan-tab-plan-a").textContent).toContain("1门·3分");
    expect(screen.getByTestId("plan-tab-plan-b").textContent).toContain("Plan B");
    expect(screen.getByTestId("plan-tab-plan-b").textContent).toContain("空");

    fireEvent.click(screen.getByTestId("plan-tab-plan-b"));
    expect(onSelect).toHaveBeenCalledWith("plan-b");

    fireEvent.click(screen.getByTestId("plan-duplicate-btn"));
    expect(onDuplicate).toHaveBeenCalledWith("plan-a");

    fireEvent.click(screen.getByTestId("plan-clear-btn"));
    expect(onClear).toHaveBeenCalledWith("plan-a");

    // Inline rename flow (form must stay outside role="tablist" for WCAG aria-required-children)
    fireEvent.click(screen.getByTestId("plan-rename-btn"));
    const tablist = screen.getByRole("tablist", { name: "课表方案" });
    const input = screen.getByLabelText("重命名方案");
    expect(tablist.contains(input)).toBe(false);
    fireEvent.change(input, { target: { value: "主选方案" } });
    fireEvent.click(screen.getByRole("button", { name: "保存方案名称" }));
    expect(onRename).toHaveBeenCalledWith("plan-a", "主选方案");
  });
});

describe("SharedPlanBanner component", () => {
  it("renders non-destructive preview metadata and triggers import / dismiss actions", () => {
    const onImport = vi.fn();
    const onDismiss = vi.fn();

    render(
      <SharedPlanBanner
        plan={{
          name: "室友秋季课表",
          state: addCourse(EMPTY_STATE, COURSE_A),
          courseCount: 1,
          credits: 3,
        }}
        willReplaceCurrent={false}
        onImport={onImport}
        onDismiss={onDismiss}
      />,
    );

    const banner = screen.getByTestId("shared-plan-banner");
    expect(banner.textContent).toContain("室友秋季课表");
    expect(banner.textContent).toContain("1 门课程 · 3 学分");
    expect(banner.textContent).toContain("CSC3050");

    fireEvent.click(screen.getByTestId("shared-plan-import"));
    expect(onImport).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByTestId("shared-plan-dismiss"));
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });
});

describe("LoadInsightsStrip component", () => {
  it("renders nothing for an empty schedule and displays metrics + streak warning for a busy schedule", () => {
    const empty = computeScheduleInsights([]);
    const { container, rerender } = render(<LoadInsightsStrip insights={empty} />);
    expect(container.firstChild).toBeNull();

    const makeBlock = (
      key: string,
      code: string,
      day: number,
      start: number,
      end: number,
    ): Block => ({
      key,
      code,
      sectionId: "FALL_L01",
      term: "FALL",
      label: "LEC 01",
      day,
      start,
      end,
      location: "TB 201",
      instructor: "TBA",
      bg: "#2f6f5e",
      fg: "#ffffff",
    });

    const busy = computeScheduleInsights([
      makeBlock("1", "CSC3050", 2, 510, 590),
      makeBlock("2", "MAT2041", 2, 600, 680),
      makeBlock("3", "STA2001", 2, 690, 770),
    ]);

    rerender(<LoadInsightsStrip insights={busy} />);
    expect(screen.getByTestId("insight-weekly-hours").textContent).toContain("4h");
    expect(screen.getByTestId("insight-busiest-day").textContent).toContain("周二 4h");
    expect(screen.getByTestId("insight-free-days").textContent).toContain(
      "周一/周三/周四/周五无课",
    );
    expect(screen.getByTestId("insight-time-span").textContent).toContain("8:30–12:50");
    expect(screen.getByTestId("insight-streak-warning").textContent).toContain("周二 3 节连上");

    // Mobile expandable toggle updates aria-expanded
    const mobileToggle = screen.getByTestId("load-insights-mobile-toggle");
    expect(mobileToggle.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(mobileToggle);
    expect(mobileToggle.getAttribute("aria-expanded")).toBe("true");
  });
});
