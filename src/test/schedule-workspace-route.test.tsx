import { createMemoryHistory, createRouter, RouterProvider } from "@tanstack/react-router";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { toast } from "@/components/ui/sonner";
import {
  createDefaultPlansStore,
  createPlan,
  PLAN_STORAGE_KEY,
  switchPlan,
} from "@/lib/schedule/plans";
import { encodeSharePlan } from "@/lib/schedule/shareLink";
import { addCourse, EMPTY_STATE } from "@/lib/schedule/state";
import type { Course } from "@/lib/schedule/types";
import { routeTree } from "@/routeTree.gen";

const CSC1001: Course = {
  code: "CSC1001",
  name: "计算机科学导论",
  credits: 3,
  language: "EN",
  quota: 100,
  school: "SDS",
  level: "UG",
  terms: ["FALL"],
  prerequisites: [],
  exclusions: [],
  note: "",
  sections: [
    {
      id: "CSC1001-L01",
      type: "LEC",
      label: "L01",
      term: "FALL",
      instructor: "Prof. Zhang",
      meetings: [{ day: 1, start: 8 * 60 + 30, end: 9 * 60 + 50, location: "TB 101" }],
    },
    {
      id: "CSC1001-L02",
      type: "LEC",
      label: "L02",
      term: "FALL",
      instructor: "Prof. Li",
      meetings: [{ day: 3, start: 10 * 60 + 30, end: 11 * 60 + 50, location: "TB 202" }],
    },
  ],
};

describe("Route integration: Degree Progress PlanSwitcher, Shared Preview, Invalid Share URL, Cross-plan Undo", () => {
  beforeEach(() => {
    window.localStorage.clear();
    toast.dismiss();
  });

  afterEach(() => {
    cleanup();
    window.localStorage.clear();
    toast.dismiss();
  });

  it("keeps PlanSwitcher visible on Degree Progress view with a live tabpanel", async () => {
    const router = createRouter({
      routeTree,
      history: createMemoryHistory({ initialEntries: ["/"] }),
    });
    await router.load();
    render(<RouterProvider router={router} />);

    const nav = screen.getByRole("navigation", { name: "主视图切换" });
    fireEvent.click(within(nav).getByRole("button", { name: "专业修读进度" }));

    const switcher = screen.getByTestId("plan-switcher");
    expect(switcher).toBeInTheDocument();
    const activeTab = within(switcher).getByRole("tab", { selected: true });
    const panelId = activeTab.getAttribute("aria-controls");
    expect(panelId).toBeTruthy();
    expect(document.getElementById(panelId!)).toBeInTheDocument();
  });

  it("renders a read-only shared timetable preview on the grid for a valid ?plan= link", async () => {
    const sharedState = addCourse(EMPTY_STATE, CSC1001);
    const token = encodeSharePlan(sharedState, "学姐推荐课表");

    const router = createRouter({
      routeTree,
      history: createMemoryHistory({ initialEntries: [`/?plan=${token}`] }),
    });
    await router.load();
    render(<RouterProvider router={router} />);

    await waitFor(() => {
      expect(screen.getByTestId("shared-plan-banner")).toBeInTheDocument();
    });
    expect(screen.getByTestId("calendar-readonly-badge")).toHaveTextContent("只读预览");
    expect(
      screen.getAllByTestId("cal-block").some((el) => el.getAttribute("data-code") === "CSC1001"),
    ).toBe(true);
  });

  it("shows an error toast when opening an invalid ?plan= token", async () => {
    const router = createRouter({
      routeTree,
      history: createMemoryHistory({ initialEntries: ["/?plan=not_a_valid_token_123"] }),
    });
    await router.load();
    render(<RouterProvider router={router} />);

    await waitFor(() => {
      expect(screen.getByText("分享链接无效或已损坏")).toBeInTheDocument();
    });
  });

  it("restores a removed course to its original plan even after switching to another plan", async () => {
    let initialStore = createDefaultPlansStore(addCourse(EMPTY_STATE, CSC1001), 1000);
    const planAId = initialStore.activeId;
    initialStore = createPlan(initialStore, "Plan B", EMPTY_STATE, 1100);
    const planBId = initialStore.activeId;
    initialStore = switchPlan(initialStore, planAId);
    window.localStorage.setItem(PLAN_STORAGE_KEY, JSON.stringify(initialStore));

    const router = createRouter({
      routeTree,
      history: createMemoryHistory({ initialEntries: ["/"] }),
    });
    await router.load();
    render(<RouterProvider router={router} />);

    // Wait for Plan A with CSC1001 to hydrate
    await waitFor(() => {
      expect(screen.getByTestId("selected-CSC1001")).toBeInTheDocument();
    });

    // Remove CSC1001 from Plan A
    const card = screen.getByTestId("selected-CSC1001");
    fireEvent.click(within(card).getByRole("button", { name: /移除 CSC1001/ }));
    expect(screen.queryByTestId("selected-CSC1001")).not.toBeInTheDocument();

    // Switch to Plan B before clicking Undo
    fireEvent.click(screen.getByTestId(`plan-tab-${planBId}`));

    // Click Undo on the toast
    const undoBtn = await screen.findByRole("button", { name: "撤销" });
    act(() => {
      fireEvent.click(undoBtn);
    });

    // Plan B must stay empty; Plan A must have CSC1001 restored
    expect(screen.queryByTestId("selected-CSC1001")).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId(`plan-tab-${planAId}`));
    await waitFor(() => {
      expect(screen.getByTestId("selected-CSC1001")).toBeInTheDocument();
    });
  });
});
