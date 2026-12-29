import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ConflictBanner } from "@/components/schedule/ConflictBanner";
import {
  CourseHighlightContext,
  createCourseHighlightStore,
} from "@/components/schedule/highlightStore";
import { PersonalBlockModal } from "@/components/schedule/PersonalBlockModal";
import { PlanSwitcher } from "@/components/schedule/PlanSwitcher";
import {
  CoursePlanTransferContext,
  SelectedCourseCard,
} from "@/components/schedule/SelectedCourseCard";
import { ShareButton } from "@/components/schedule/ShareButton";
import { SharedPlanBanner } from "@/components/schedule/SharedPlanBanner";
import { WeekCalendar } from "@/components/schedule/WeekCalendar";
import { findConflicts, layoutBlocks } from "@/lib/schedule/conflicts";
import {
  createDebouncedPlansPersister,
  createDefaultPlansStore,
  createPlan,
  getActivePlan,
  replaceActivePlanWithState,
  transferCourseBetweenPlans,
  updateActivePlanState,
  updatePlanStateById,
} from "@/lib/schedule/plans";
import { addCourse, addPersonalBlock, EMPTY_STATE, resolveBlocks } from "@/lib/schedule/state";
import type { Course, PlanState } from "@/lib/schedule/types";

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

const MAT1001: Course = {
  code: "MAT1001",
  name: "微积分 I",
  credits: 3,
  language: "EN",
  quota: 120,
  school: "SDS",
  level: "UG",
  terms: ["FALL"],
  prerequisites: [],
  exclusions: [],
  note: "",
  sections: [
    {
      id: "MAT1001-L01",
      type: "LEC",
      label: "L01",
      term: "FALL",
      instructor: "Prof. Wang",
      meetings: [{ day: 2, start: 10 * 60 + 30, end: 11 * 60 + 50, location: "TC 101" }],
    },
  ],
};

const TEST_COURSES: readonly Course[] = [CSC1001, MAT1001];
const TEST_COURSE_MAP: ReadonlyMap<string, Course> = new Map(
  TEST_COURSES.map((course) => [course.code, course]),
);

afterEach(() => {
  cleanup();
});

describe("plans.ts pure store helpers", () => {
  it("uses structural sharing in updateActivePlanState without deep cloning the incoming state", () => {
    const store = createDefaultPlansStore(EMPTY_STATE, 1000);
    const nextState = addCourse(EMPTY_STATE, CSC1001);
    const updated = updateActivePlanState(store, nextState, 2000);
    const active = getActivePlan(updated);
    expect(active.state).toBe(nextState);
    expect(active.updatedAt).toBe(2000);
  });

  it("updates a specific non-active plan via updatePlanStateById", () => {
    let store = createDefaultPlansStore(addCourse(EMPTY_STATE, CSC1001), 1000);
    const planAId = store.activeId;
    store = createPlan(store, "Plan B", EMPTY_STATE, 1100);
    expect(store.activeId).not.toBe(planAId);

    const updated = updatePlanStateById(store, planAId, (prev) => addCourse(prev, MAT1001), 1200);
    const planA = updated.plans.find((p) => p.id === planAId)!;
    const planB = getActivePlan(updated);
    expect(planA.state.selections.map((s) => s.code)).toEqual(["CSC1001", "MAT1001"]);
    expect(planB.state.selections).toHaveLength(0);
  });

  it("copies and moves courses between plans, preserving overrides and detecting duplicates", () => {
    const stateA: PlanState = {
      ...addCourse(EMPTY_STATE, CSC1001),
      overrides: {
        CSC1001: {
          [CSC1001.sections[0]!.id]: [{ day: 5, start: 600, end: 680, location: "TB 101" }],
        },
      },
    };
    let store = createDefaultPlansStore(stateA, 1000);
    const planAId = store.activeId;
    store = createPlan(store, "Plan B", EMPTY_STATE, 1100);
    const planBId = store.activeId;

    // Copy CSC1001 from Plan A to Plan B
    const copyRes = transferCourseBetweenPlans(store, planAId, planBId, "CSC1001", "copy", 1200);
    expect(copyRes.status).toBe("transferred");
    expect(copyRes.store.plans.find((p) => p.id === planAId)!.state.selections).toHaveLength(1);
    expect(copyRes.store.plans.find((p) => p.id === planBId)!.state.selections).toHaveLength(1);
    expect(copyRes.store.plans.find((p) => p.id === planBId)!.state.overrides["CSC1001"]).toEqual(
      stateA.overrides["CSC1001"],
    );

    // Duplicate detection when copying again
    const dupRes = transferCourseBetweenPlans(
      copyRes.store,
      planAId,
      planBId,
      "CSC1001",
      "copy",
      1300,
    );
    expect(dupRes.status).toBe("duplicate");

    // Move CSC1001 from Plan A to a fresh Plan C
    const storeWithC = createPlan(store, "Plan C", EMPTY_STATE, 1400);
    const planCId = storeWithC.activeId;
    const moveRes = transferCourseBetweenPlans(
      storeWithC,
      planAId,
      planCId,
      "CSC1001",
      "move",
      1500,
    );
    expect(moveRes.status).toBe("transferred");
    expect(moveRes.store.plans.find((p) => p.id === planAId)!.state.selections).toHaveLength(0);
    expect(
      moveRes.store.plans.find((p) => p.id === planAId)!.state.overrides["CSC1001"],
    ).toBeUndefined();
    expect(moveRes.store.plans.find((p) => p.id === planCId)!.state.selections).toHaveLength(1);
  });

  it("replaces the active plan via replaceActivePlanWithState", () => {
    const store = createDefaultPlansStore(addCourse(EMPTY_STATE, CSC1001), 1000);
    const incoming = addCourse(EMPTY_STATE, MAT1001);
    const result = replaceActivePlanWithState(store, "朋友的课表", incoming, 2000);
    expect(result.replaced).toBe(true);
    expect(result.plan.name).toBe("朋友的课表");
    expect(result.plan.state.selections.map((s) => s.code)).toEqual(["MAT1001"]);
  });

  it("invokes onWriteError when localStorage throws during debounced persistence", () => {
    const onWriteError = vi.fn();
    const throwingStorage = {
      getItem: () => null,
      setItem: () => {
        throw new Error("QuotaExceededError");
      },
      removeItem: () => {},
    };
    const persister = createDebouncedPlansPersister({
      storage: throwingStorage,
      delayMs: 0,
      onWriteError,
    });
    persister.schedule(createDefaultPlansStore(EMPTY_STATE, 1000));
    const saved = persister.flush();
    expect(saved).toBe(false);
    expect(onWriteError).toHaveBeenCalledTimes(1);
  });
});

describe("PersonalBlockModal CUHKSZ 10-min precision, quick-fill chips, and Dialog shell", () => {
  it("renders inside shared Dialog with 10-minute CUHKSZ class boundaries and period quick-fill chips", () => {
    const onSave = vi.fn();
    render(<PersonalBlockModal open onOpenChange={() => {}} onSave={onSave} />);

    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveAttribute("aria-modal", "true");

    // 10-minute precision covers :20 and :50 boundaries
    const startSelect = screen.getByLabelText("开始时间");
    const endSelect = screen.getByLabelText("结束时间");
    expect(within(startSelect).getByRole("option", { name: "08:30" })).toBeInTheDocument();
    expect(within(endSelect).getByRole("option", { name: "09:50" })).toBeInTheDocument();
    expect(within(startSelect).getByRole("option", { name: "10:30" })).toBeInTheDocument();
    expect(within(endSelect).getByRole("option", { name: "11:50" })).toBeInTheDocument();

    // Quick-fill chip fills exact CUHKSZ class slot
    fireEvent.click(screen.getByRole("button", { name: /上午1/ }));
    expect(startSelect).toHaveValue(String(8 * 60 + 30));
    expect(endSelect).toHaveValue(String(9 * 60 + 50));

    fireEvent.change(screen.getByLabelText("事项名称"), { target: { value: "早八自习" } });
    fireEvent.click(screen.getByTestId("personal-block-save"));
    expect(onSave).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "早八自习",
        start: 8 * 60 + 30,
        end: 9 * 60 + 50,
      }),
    );
  });
});

describe("PlanSwitcher personal block badge, popover aria-label, and focus restoration", () => {
  it("shows personal block count on plans with personal blocks and restores focus after rename cancel", () => {
    const stateWithPersonal = addPersonalBlock(EMPTY_STATE, {
      id: "pb-1",
      title: "助教答疑",
      days: [2],
      start: 14 * 60,
      end: 16 * 60,
      blocksConflict: true,
    });
    const store = createDefaultPlansStore(stateWithPersonal, 1000);
    render(
      <PlanSwitcher
        plans={store.plans}
        activeId={store.activeId}
        courses={TEST_COURSE_MAP}
        panelId="plan-panel"
        tabIdPrefix="plan"
        onSelect={() => {}}
        onCreate={() => {}}
        onDuplicate={() => {}}
        onRename={() => {}}
        onClear={() => {}}
        onDelete={() => {}}
      />,
    );

    const tab = screen.getByTestId(`plan-tab-${store.activeId}`);
    expect(tab.textContent).toContain("1项个人");

    // Rename cancel restores focus to desktop rename button
    fireEvent.click(screen.getByTestId("plan-rename-btn"));
    const input = screen.getByLabelText("重命名方案");
    fireEvent.keyDown(input, { key: "Escape" });
    expect(document.activeElement).toBe(screen.getByTestId("plan-rename-btn"));

    // Mobile popover has explicit aria-label
    fireEvent.click(screen.getByTestId("plan-switcher-mobile-trigger"));
    expect(screen.getByRole("dialog", { name: "备选课表方案" })).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("plan-switcher-mobile-trigger"));
  });
});

describe("ShareButton empty state guard", () => {
  it("disables sharing when state is explicitly empty and enables when content exists", () => {
    const { rerender } = render(<ShareButton search={{}} state={EMPTY_STATE} />);
    expect(screen.getByTestId("share-link-button")).toBeDisabled();

    rerender(<ShareButton search={{}} state={addCourse(EMPTY_STATE, CSC1001)} />);
    expect(screen.getByTestId("share-link-button")).toBeEnabled();
  });
});

describe("ConflictBanner direct resolution actions", () => {
  it("provides direct switch/focus/hide/edit actions and hides them in readOnly mode", () => {
    const stateWithConflict = addPersonalBlock(addCourse(EMPTY_STATE, CSC1001), {
      id: "pb-clash",
      title: "实验室例会",
      days: [1],
      start: 8 * 60 + 30,
      end: 9 * 60 + 50,
      blocksConflict: true,
    });
    const blocks = resolveBlocks(stateWithConflict, TEST_COURSE_MAP);
    const conflicts = findConflicts(blocks);
    expect(conflicts.length).toBeGreaterThan(0);

    const onSwitchSection = vi.fn();
    const onFocusCourse = vi.fn();
    const onHideCourse = vi.fn();
    const onEditPersonalBlock = vi.fn();
    const highlightStore = createCourseHighlightStore();

    const { rerender } = render(
      <CourseHighlightContext.Provider value={highlightStore}>
        <ConflictBanner
          conflicts={conflicts}
          exclusions={[{ a: "CSC1001", b: "MAT1001" }]}
          onFocusCourse={onFocusCourse}
          onSwitchSection={onSwitchSection}
          onHideCourse={onHideCourse}
          onEditPersonalBlock={onEditPersonalBlock}
          resolveSwitchableType={(b) => (b.code === "CSC1001" ? "LEC" : null)}
        />
      </CourseHighlightContext.Provider>,
    );

    const switchBtn = screen.getByTestId("conflict-switch-CSC1001-LEC");
    fireEvent.mouseEnter(switchBtn);
    expect(highlightStore.getSnapshot()).toBe("CSC1001");
    fireEvent.click(switchBtn);
    expect(onSwitchSection).toHaveBeenCalledWith("CSC1001", "LEC");

    fireEvent.click(screen.getByTestId("conflict-edit-personal-pb-clash"));
    expect(onEditPersonalBlock).toHaveBeenCalledWith("pb-clash");

    fireEvent.click(screen.getByTestId("exclusion-hide-CSC1001"));
    expect(onHideCourse).toHaveBeenCalledWith("CSC1001");

    // In readOnly mode, edit action buttons are hidden
    rerender(
      <CourseHighlightContext.Provider value={highlightStore}>
        <ConflictBanner
          conflicts={conflicts}
          exclusions={[{ a: "CSC1001", b: "MAT1001" }]}
          readOnly
          onFocusCourse={onFocusCourse}
          onSwitchSection={onSwitchSection}
          onHideCourse={onHideCourse}
          onEditPersonalBlock={onEditPersonalBlock}
          resolveSwitchableType={(b) => (b.code === "CSC1001" ? "LEC" : null)}
        />
      </CourseHighlightContext.Provider>,
    );
    expect(screen.queryByTestId("conflict-switch-CSC1001-LEC")).not.toBeInTheDocument();
    expect(screen.queryByTestId("conflict-edit-personal-pb-clash")).not.toBeInTheDocument();
  });
});

describe("SharedPlanBanner actions & conflict badge", () => {
  it("shows conflict badge and triggers import, replace-active, and dismiss callbacks", () => {
    const onImport = vi.fn();
    const onReplaceActive = vi.fn();
    const onDismiss = vi.fn();
    render(
      <SharedPlanBanner
        plan={{
          name: "室友课表",
          state: addCourse(EMPTY_STATE, CSC1001),
          courseCount: 1,
          credits: 3,
        }}
        activePlanName="Plan A"
        conflictCount={2}
        willReplaceCurrent={false}
        onImport={onImport}
        onReplaceActive={onReplaceActive}
        onDismiss={onDismiss}
      />,
    );

    expect(screen.getByTestId("shared-plan-conflict-badge")).toHaveTextContent("2 处冲突");
    fireEvent.click(screen.getByTestId("shared-plan-import"));
    expect(onImport).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByTestId("shared-plan-replace"));
    expect(onReplaceActive).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByTestId("shared-plan-dismiss"));
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });
});

describe("SelectedCourseCard plan transfer popover", () => {
  it("renders Copy/Move options to other plans with accessible popover label", () => {
    const onTransferCourse = vi.fn();
    const state = addCourse(EMPTY_STATE, CSC1001);
    render(
      <CoursePlanTransferContext.Provider
        value={{
          plans: [
            { id: "plan-a", name: "Plan A" },
            { id: "plan-b", name: "Plan B" },
          ],
          activePlanId: "plan-a",
          onTransferCourse,
        }}
      >
        <SelectedCourseCard
          course={CSC1001}
          selection={state.selections[0]!}
          state={state}
          hasConflict={false}
          hasExclusion={false}
          onRemove={() => {}}
          onPick={() => {}}
          onColors={() => {}}
          onMeetings={() => {}}
          onResetMeetings={() => {}}
          onToggleHidden={() => {}}
        />
      </CoursePlanTransferContext.Provider>,
    );

    fireEvent.click(screen.getByTestId("transfer-course-trigger-CSC1001"));
    expect(
      screen.getByRole("dialog", { name: "将 CSC1001 复制或移动到其他方案" }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("copy-course-CSC1001-to-plan-b"));
    expect(onTransferCourse).toHaveBeenCalledWith("CSC1001", "plan-b", "copy");
  });
});

describe("WeekCalendar readOnly preview & keyboard focus restoration", () => {
  it("renders read-only preview badge and hides editing controls in popover", () => {
    const state = addCourse(EMPTY_STATE, CSC1001);
    const blocks = resolveBlocks(state, TEST_COURSE_MAP);
    const slots = layoutBlocks(blocks);

    render(
      <WeekCalendar
        blocks={blocks}
        slots={slots}
        conflictKeys={new Set()}
        hasSelections
        courses={TEST_COURSES}
        state={state}
        readOnly
      />,
    );

    expect(screen.getByTestId("calendar-readonly-badge")).toHaveTextContent("只读预览");
    expect(screen.queryByTestId("add-personal-block-trigger")).not.toBeInTheDocument();

    fireEvent.click(screen.getAllByTestId("cal-block")[0]!);
    const popover = screen.getByTestId("cal-block-popover");
    expect(within(popover).getByText("CSC1001")).toBeInTheDocument();
    expect(within(popover).queryByRole("button", { name: /移除课程/ })).not.toBeInTheDocument();
  });

  it("restores focus to the course block after canceling on-grid section switch with Escape", () => {
    const state = addCourse(EMPTY_STATE, CSC1001);
    const blocks = resolveBlocks(state, TEST_COURSE_MAP);
    const slots = layoutBlocks(blocks);

    render(
      <WeekCalendar
        blocks={blocks}
        slots={slots}
        conflictKeys={new Set()}
        hasSelections
        courses={TEST_COURSES}
        state={state}
        onPick={() => {}}
        onRemove={() => {}}
      />,
    );

    fireEvent.click(screen.getAllByTestId("cal-block")[0]!);
    fireEvent.click(screen.getByTestId("switch-on-grid-CSC1001-LEC"));
    expect(screen.getByTestId("section-switch-banner")).toBeInTheDocument();

    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByTestId("section-switch-banner")).not.toBeInTheDocument();
    expect(document.activeElement?.getAttribute("data-code")).toBe("CSC1001");
  });
});
