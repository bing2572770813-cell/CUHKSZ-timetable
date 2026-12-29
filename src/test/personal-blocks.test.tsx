import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { useState } from "react";

import { ControlPanel } from "@/components/schedule/ControlPanel";
import type { PersonalBlockDraft } from "@/components/schedule/PersonalBlockModal";
import { WeekCalendar } from "@/components/schedule/WeekCalendar";
import { findConflicts, layoutBlocks } from "@/lib/schedule/conflicts";
import { generateScheduleIcs } from "@/lib/schedule/exportIcs";
import {
  clonePlanState,
  createDefaultPlansStore,
  duplicatePlan,
  getActivePlan,
} from "@/lib/schedule/plans";
import { decodeSharePlan, encodeSharePlan } from "@/lib/schedule/shareLink";
import {
  addCourse,
  addPersonalBlock,
  arePlanStatesEqual,
  EMPTY_STATE,
  MAX_PERSONAL_LOCATION_LENGTH,
  MAX_PERSONAL_TITLE_LENGTH,
  removeCourse,
  removePersonalBlock,
  resolveBlocks,
  resolveOccupiedByDayFromSignature,
  sanitizePersonalBlock,
  updatePersonalBlock,
} from "@/lib/schedule/state";
import { sanitizePlanState } from "@/lib/schedule/storage";
import type { Course, PlanState } from "@/lib/schedule/types";
import { decodeState, encodeState } from "@/lib/schedule/url-state";

const TEST_COURSES: Course[] = [
  {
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
        id: "FALL_L01",
        term: "FALL",
        type: "LEC",
        label: "L01",
        instructor: "Prof. Zhang",
        meetings: [{ day: 2, start: 14 * 60, end: 15 * 60 + 30, location: "TD 101" }],
      },
    ],
  },
  {
    code: "MAT1001",
    name: "微积分 I",
    credits: 3,
    language: "EN",
    quota: 120,
    school: "SSE",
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
        label: "L01",
        instructor: "Prof. Li",
        meetings: [{ day: 1, start: 10 * 60 + 30, end: 12 * 60, location: "TB 201" }],
      },
    ],
  },
];

afterEach(() => {
  cleanup();
});

describe("Personal blocks pure schedule logic", () => {
  it("creates, updates, and deletes personal blocks with zero selected courses", () => {
    const added = addPersonalBlock(
      EMPTY_STATE,
      {
        title: "实验室助教值班",
        days: [4, 2, 2],
        start: 14 * 60,
        end: 16 * 60,
        location: "道远楼 204",
        blocksConflict: true,
      },
      1_700_000_000_000,
    );

    expect(added.selections).toHaveLength(0);
    expect(added.personalBlocks).toHaveLength(1);
    const pb = added.personalBlocks![0]!;
    expect(pb.title).toBe("实验室助教值班");
    expect(pb.days).toEqual([2, 4]);
    expect(pb.location).toBe("道远楼 204");
    expect(pb.blocksConflict).toBe(true);

    const blocks = resolveBlocks(added, TEST_COURSES);
    expect(blocks).toHaveLength(2);
    expect(blocks.every((b) => b.kind === "personal")).toBe(true);
    expect(blocks.map((b) => b.day)).toEqual([2, 4]);
    expect(blocks[0]!.code).toBe("实验室助教值班");

    const updated = updatePersonalBlock(added, {
      ...pb,
      title: "社团例会",
      days: [4],
      start: 19 * 60,
      end: 20 * 60 + 30,
      location: "学生活动中心",
      blocksConflict: false,
    });
    expect(updated.personalBlocks![0]!.title).toBe("社团例会");
    expect(updated.personalBlocks![0]!.blocksConflict).toBe(false);
    expect(resolveBlocks(updated, TEST_COURSES)).toHaveLength(1);

    const removed = removePersonalBlock(updated, pb.id);
    expect(removed.personalBlocks).toBeUndefined();
    expect(resolveBlocks(removed, TEST_COURSES)).toHaveLength(0);
  });

  it("enforces sanitization, length caps, Mon-Sat day bounds, and calendar hours", () => {
    const longTitle = `${"A".repeat(MAX_PERSONAL_TITLE_LENGTH + 15)}\u0007\u202e`;
    const longLocation = `${"B".repeat(MAX_PERSONAL_LOCATION_LENGTH + 10)}\u0000`;
    const sanitized = sanitizePersonalBlock({
      id: "pb-1",
      title: longTitle,
      days: [0, 1, 6, 7, 3],
      start: 8 * 60 + 30,
      end: 21 * 60 + 30,
      location: longLocation,
    });

    expect(sanitized).not.toBeNull();
    expect(sanitized!.title).toHaveLength(MAX_PERSONAL_TITLE_LENGTH);
    expect(sanitized!.location).toHaveLength(MAX_PERSONAL_LOCATION_LENGTH);
    expect(sanitized!.days).toEqual([1, 3, 6]);

    // Rejects Sunday-only, start >= end, or outside calendar hours
    expect(
      sanitizePersonalBlock({
        id: "pb-sun",
        title: "周日活动",
        days: [7],
        start: 10 * 60,
        end: 11 * 60,
      }),
    ).toBeNull();
    expect(
      sanitizePersonalBlock({
        id: "pb-bad-time",
        title: "无效时间",
        days: [2],
        start: 15 * 60,
        end: 14 * 60,
      }),
    ).toBeNull();
    expect(
      sanitizePersonalBlock({
        id: "pb-early",
        title: "太早",
        days: [2],
        start: 7 * 60,
        end: 9 * 60,
      }),
    ).toBeNull();
  });

  it("never deletes personal blocks when removing a catalog course", () => {
    let state = addCourse(EMPTY_STATE, TEST_COURSES[0]!);
    state = addPersonalBlock(state, {
      title: "实验室值班",
      days: [2, 4],
      start: 14 * 60,
      end: 16 * 60,
    });
    const afterRemove = removeCourse(state, "CSC1001");
    expect(afterRemove.selections).toHaveLength(0);
    expect(afterRemove.personalBlocks).toHaveLength(1);
    expect(afterRemove.personalBlocks![0]!.title).toBe("实验室值班");
  });

  it("respects blocksConflict in findConflicts and resolveOccupiedByDayFromSignature", () => {
    const blockingState = addPersonalBlock(addCourse(EMPTY_STATE, TEST_COURSES[0]!), {
      title: "实验室值班",
      days: [2],
      start: 14 * 60,
      end: 16 * 60,
      blocksConflict: true,
    });
    const blockingBlocks = resolveBlocks(blockingState, TEST_COURSES);
    expect(findConflicts(blockingBlocks)).toHaveLength(1);

    const occupiedBlocking = resolveOccupiedByDayFromSignature(
      "",
      {},
      TEST_COURSES,
      "ALL",
      blockingState.personalBlocks,
    );
    expect(occupiedBlocking.byDay[2]).toEqual([{ start: 14 * 60, end: 16 * 60 }]);

    const nonBlockingState = addPersonalBlock(addCourse(EMPTY_STATE, TEST_COURSES[0]!), {
      title: "可选讲座",
      days: [2],
      start: 14 * 60,
      end: 16 * 60,
      blocksConflict: false,
    });
    const nonBlockingBlocks = resolveBlocks(nonBlockingState, TEST_COURSES);
    expect(findConflicts(nonBlockingBlocks)).toHaveLength(0);

    const occupiedNonBlocking = resolveOccupiedByDayFromSignature(
      "",
      {},
      TEST_COURSES,
      "ALL",
      nonBlockingState.personalBlocks,
    );
    expect(occupiedNonBlocking.byDay[2]).toEqual([]);
  });
});

describe("Personal blocks persistence, cloning, sharing, and ICS export", () => {
  it("deep-clones personal blocks across plan duplication so edits stay isolated", () => {
    const planAState = addPersonalBlock(EMPTY_STATE, {
      id: "pb-ta",
      title: "助教值班",
      days: [2, 4],
      start: 14 * 60,
      end: 16 * 60,
      location: "道远楼 204",
    });
    const store = createDefaultPlansStore(planAState);
    const duplicated = duplicatePlan(store, "plan-a");
    expect(duplicated.plans).toHaveLength(2);

    const planA = duplicated.plans[0]!;
    const planB = getActivePlan(duplicated);
    expect(planB.id).not.toBe(planA.id);
    expect(planB.state.personalBlocks).toEqual(planA.state.personalBlocks);

    // Mutate Plan B personal block and confirm Plan A is unchanged
    planB.state.personalBlocks![0]!.days.push(5);
    planB.state.personalBlocks![0]!.title = "修改后的值班";
    expect(planA.state.personalBlocks![0]!.days).toEqual([2, 4]);
    expect(planA.state.personalBlocks![0]!.title).toBe("助教值班");

    const cloned = clonePlanState(planAState);
    expect(arePlanStatesEqual(cloned, planAState)).toBe(true);
  });

  it("roundtrips personal blocks through sanitizePlanState, url-state, and shareLink while keeping legacy tokens compatible", () => {
    const stateWithBoth = addPersonalBlock(addCourse(EMPTY_STATE, TEST_COURSES[1]!), {
      id: "pb-lab",
      title: "实验室例会",
      days: [2, 4],
      start: 14 * 60,
      end: 16 * 60,
      location: "道远楼 204",
      blocksConflict: true,
    });

    // Storage sanitization preserves valid blocks and drops malformed ones
    const sanitized = sanitizePlanState(
      {
        ...stateWithBoth,
        personalBlocks: [
          ...stateWithBoth.personalBlocks!,
          { id: "bad", title: "", days: [2], start: 600, end: 700 },
          { id: "bad-day", title: "Sunday", days: [7], start: 600, end: 700 },
        ],
      },
      TEST_COURSES,
    );
    expect(sanitized.personalBlocks).toHaveLength(1);
    expect(sanitized.personalBlocks![0]!.title).toBe("实验室例会");

    // URL encode/decode roundtrip (with courses & standalone personal-only)
    const encodedSearch = encodeState(stateWithBoth);
    expect(encodedSearch.p).toBeTruthy();
    const decodedFromUrl = decodeState(encodedSearch, TEST_COURSES);
    expect(arePlanStatesEqual(decodedFromUrl, stateWithBoth)).toBe(true);

    const personalOnly = addPersonalBlock(EMPTY_STATE, {
      id: "pb-only",
      title: "社团排练",
      days: [5],
      start: 19 * 60,
      end: 21 * 60,
      blocksConflict: false,
    });
    const personalOnlySearch = encodeState(personalOnly);
    expect(personalOnlySearch.s).toBeUndefined();
    expect(personalOnlySearch.p).toBeTruthy();
    expect(arePlanStatesEqual(decodeState(personalOnlySearch, TEST_COURSES), personalOnly)).toBe(
      true,
    );

    // Share link roundtrip (both & personal-only)
    const shareToken = encodeSharePlan(stateWithBoth, "Plan A");
    const decodedShare = decodeSharePlan(shareToken, TEST_COURSES);
    expect(decodedShare).not.toBeNull();
    expect(decodedShare!.state.personalBlocks).toEqual(stateWithBoth.personalBlocks);

    const personalOnlyToken = encodeSharePlan(personalOnly, "仅个人时间");
    const decodedPersonalOnlyShare = decodeSharePlan(personalOnlyToken, TEST_COURSES);
    expect(decodedPersonalOnlyShare).not.toBeNull();
    expect(decodedPersonalOnlyShare!.courseCount).toBe(0);
    expect(decodedPersonalOnlyShare!.state.personalBlocks).toEqual(personalOnly.personalBlocks);

    // Legacy course-only share token (no `p` property) still parses cleanly
    const legacyPayload = btoa(
      JSON.stringify({
        v: 1,
        n: "Legacy Plan",
        s: encodeState(addCourse(EMPTY_STATE, TEST_COURSES[1]!)).s,
      }),
    )
      .replace(/\+/g, "-")
      .replace(/\//g, "_")
      .replace(/=+$/, "");
    const decodedLegacy = decodeSharePlan(legacyPayload, TEST_COURSES);
    expect(decodedLegacy).not.toBeNull();
    expect(decodedLegacy!.name).toBe("Legacy Plan");
    expect(decodedLegacy!.state.selections.map((s) => s.code)).toEqual(["MAT1001"]);
    expect(decodedLegacy!.state.personalBlocks).toBeUndefined();
  });

  it("exports personal blocks in .ics as weekly recurring VEVENTs with clean title summaries", () => {
    const state = addPersonalBlock(addCourse(EMPTY_STATE, TEST_COURSES[1]!), {
      id: "pb-ics",
      title: "实验室助教值班",
      days: [2, 4],
      start: 14 * 60,
      end: 16 * 60,
      location: "道远楼 204",
    });
    const blocks = resolveBlocks(state, TEST_COURSES);
    const ics = generateScheduleIcs(blocks, TEST_COURSES, {
      semesterStart: "2026-09-07",
      weeks: 16,
      dtStamp: new Date("2026-09-01T00:00:00Z"),
    });

    const unfolded = ics.replace(/\r\n /g, "");
    expect(unfolded).toContain("SUMMARY:实验室助教值班\r\n");
    expect(unfolded).not.toContain("SUMMARY:实验室助教值班 (个人时间)");
    expect(unfolded).toContain("RRULE:FREQ=WEEKLY;BYDAY=TU;COUNT=16");
    expect(unfolded).toContain("RRULE:FREQ=WEEKLY;BYDAY=TH;COUNT=16");
    expect(unfolded).toContain("LOCATION:道远楼 204");
    expect(unfolded).toContain("UID:personal-pb-ics-d2-840-960-20260907@cuhksz-timetable");
  });
});

describe("Personal blocks UI & conflict filter integration", () => {
  function CalendarHarness({ initialState = EMPTY_STATE }: { initialState?: PlanState }) {
    const [state, setState] = useState<PlanState>(initialState);
    const blocks = resolveBlocks(state, TEST_COURSES);
    const conflicts = findConflicts(blocks);
    const slots = layoutBlocks(blocks);
    const conflictKeys = new Set(conflicts.flatMap((c) => [c.a.key, c.b.key]));

    const handleSave = (draft: PersonalBlockDraft) => {
      setState((prev) =>
        draft.id
          ? updatePersonalBlock(prev, { ...draft, id: draft.id })
          : addPersonalBlock(prev, draft),
      );
    };

    const handleDelete = (id: string) => {
      setState((prev) => removePersonalBlock(prev, id));
    };

    return (
      <WeekCalendar
        blocks={blocks}
        slots={slots}
        conflictKeys={conflictKeys}
        conflicts={conflicts}
        hasSelections={state.selections.length > 0}
        courses={TEST_COURSES}
        state={state}
        onSavePersonalBlock={handleSave}
        onDeletePersonalBlock={handleDelete}
      />
    );
  }

  it("creates, edits, and deletes a personal block via the calendar header button and modal", async () => {
    render(<CalendarHarness />);

    // Open modal from calendar header button
    fireEvent.click(screen.getByTestId("add-personal-block-trigger"));
    const modal = await screen.findByTestId("personal-block-modal");
    expect(within(modal).getByText("添加个人时间段")).toBeInTheDocument();

    // Fill title and location, keep default Tue/Thu 14:00-16:00, save
    fireEvent.change(within(modal).getByLabelText("事项名称"), {
      target: { value: "实验室助教值班" },
    });
    fireEvent.change(within(modal).getByLabelText("地点（选填）"), {
      target: { value: "道远楼 204" },
    });
    fireEvent.click(within(modal).getByTestId("personal-block-save"));

    // Modal closes and dashed personal blocks appear on Tue & Thu
    expect(screen.queryByTestId("personal-block-modal")).not.toBeInTheDocument();
    const personalBlocks = screen
      .getAllByTestId("cal-block")
      .filter((el) => el.getAttribute("data-kind") === "personal");
    expect(personalBlocks).toHaveLength(2);
    expect(personalBlocks[0]).toHaveTextContent("实验室助教值班");
    expect(personalBlocks[0]).toHaveTextContent("道远楼 204");

    // Click existing personal block to edit
    fireEvent.click(personalBlocks[0]!);
    const editModal = await screen.findByTestId("personal-block-modal");
    expect(within(editModal).getByText("编辑个人时间段")).toBeInTheDocument();
    expect(within(editModal).getByLabelText("事项名称")).toHaveValue("实验室助教值班");

    // Rename and save
    fireEvent.change(within(editModal).getByLabelText("事项名称"), {
      target: { value: "社团例会" },
    });
    fireEvent.click(within(editModal).getByTestId("personal-block-save"));
    expect(screen.queryByTestId("personal-block-modal")).not.toBeInTheDocument();
    expect(screen.getAllByText("社团例会")).toHaveLength(2);

    // Click again and delete
    fireEvent.click(screen.getAllByTestId("cal-block")[0]!);
    fireEvent.click(await screen.findByTestId("personal-block-delete"));
    expect(screen.queryByTestId("cal-block")).not.toBeInTheDocument();
  });

  it("hides catalog courses overlapping an active personal block when 仅看无冲突可选课 is enabled", () => {
    const stateWithPersonal = addPersonalBlock(EMPTY_STATE, {
      id: "pb-tue",
      title: "周二实验值班",
      days: [2],
      start: 14 * 60,
      end: 16 * 60,
      blocksConflict: true,
    });

    const noop = () => {};
    render(
      <ControlPanel
        courses={TEST_COURSES}
        allCourses={TEST_COURSES}
        selectedTerm="ALL"
        onSelectTerm={noop}
        selectedLevel="ALL"
        onSelectLevel={noop}
        state={stateWithPersonal}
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

    // Toggle no-conflict filter on
    fireEvent.click(screen.getByRole("button", { name: "仅看无冲突可选课" }));

    // CSC1001 meets Tue 14:00-15:30 -> overlaps personal block -> hidden
    expect(screen.queryByTestId("available-CSC1001")).not.toBeInTheDocument();
    // MAT1001 meets Mon 10:30-12:00 -> no overlap -> visible
    expect(screen.getByTestId("available-MAT1001")).toBeInTheDocument();
  });
});
