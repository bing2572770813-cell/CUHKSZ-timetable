import { describe, expect, it } from "vitest";

import {
  createInitialCollection,
  createPlan,
  DEFAULT_PLAN_NAME,
  deletePlan,
  duplicatePlan,
  getActivePlan,
  IMPORTED_PLAN_ID,
  IMPORTED_PLAN_NAME,
  MAX_PLAN_NAME_LENGTH,
  MAX_PLANS,
  parseStoredPlans,
  reconcilePlansWithUrl,
  renamePlan,
  switchPlan,
  updateActivePlanState,
} from "@/lib/schedule/plans";
import { addCourse, EMPTY_STATE, setColors, setMeetings, setPick } from "@/lib/schedule/state";
import {
  CUSTOM_SECTION_ID,
  type Course,
  type Section,
  type SectionType,
} from "@/lib/schedule/types";
import { encodeState } from "@/lib/schedule/url-state";

function makeSection(id: string, type: SectionType, day: number, start = 540): Section {
  return {
    id,
    term: "FALL",
    type,
    label: `${type} ${id.slice(-2)}`,
    instructor: "TBA",
    meetings: [{ day, start, end: start + 80, location: "LT-1" }],
  };
}

const ALPHA: Course = {
  code: "ALPHA1000",
  name: "Fixture Alpha",
  credits: 3,
  language: "English",
  quota: 40,
  school: "SDS",
  level: "UG",
  terms: ["FALL"],
  prerequisites: [],
  exclusions: [],
  note: "",
  sections: [
    makeSection("FALL_L01", "LEC", 1),
    makeSection("FALL_L02", "LEC", 1, 700),
    makeSection("FALL_T01", "TUT", 2),
  ],
};

const BETA: Course = {
  ...ALPHA,
  code: "BETA2000",
  name: "Fixture Beta",
  sections: [makeSection("FALL_L01", "LEC", 3)],
};

const FIXTURES: Course[] = [ALPHA, BETA];

describe("multi-plan collection operations", () => {
  it("starts with a single default plan named 方案 A", () => {
    const col = createInitialCollection();
    expect(col.plans).toHaveLength(1);
    expect(getActivePlan(col).name).toBe(DEFAULT_PLAN_NAME);
    expect(getActivePlan(col).state).toEqual(EMPTY_STATE);
  });

  it("creates new empty plans up to MAX_PLANS and enforces the cap", () => {
    let col = createInitialCollection();
    for (let i = 1; i < MAX_PLANS + 3; i += 1) {
      col = createPlan(col);
    }
    expect(col.plans).toHaveLength(MAX_PLANS);
    expect(col.plans.map((p) => p.name)).toEqual([
      "方案 A",
      "方案 B",
      "方案 C",
      "方案 D",
      "方案 E",
      "方案 F",
      "方案 G",
      "方案 H",
    ]);
  });

  it("duplicates the active plan with deep isolation so edits do not leak", () => {
    let stateA = addCourse(EMPTY_STATE, ALPHA);
    stateA = setPick(stateA, "ALPHA1000", "LEC", "FALL_L02");
    stateA = setColors(stateA, "ALPHA1000", { bg: "#112233", fg: "#ffffff" });
    stateA = setMeetings(stateA, "ALPHA1000", CUSTOM_SECTION_ID, [
      { day: 5, start: 600, end: 680, location: "Room 101" },
    ]);

    let col = createInitialCollection(stateA);
    col = duplicatePlan(col);

    expect(col.plans).toHaveLength(2);
    expect(col.plans[1]?.name).toBe("方案 B");
    expect(col.activePlanId).toBe(col.plans[1]?.id);
    expect(col.plans[1]?.state).toEqual(stateA);

    // Mutate Plan B and verify Plan A is untouched
    col = updateActivePlanState(col, (prev) => addCourse(prev, BETA));
    col = updateActivePlanState(col, (prev) => setPick(prev, "ALPHA1000", "LEC", "FALL_L01"));

    expect(col.plans[0]?.state.selections.map((s) => s.code)).toEqual(["ALPHA1000"]);
    expect(col.plans[0]?.state.selections[0]?.picks.LEC).toBe("FALL_L02");
    expect(col.plans[1]?.state.selections.map((s) => s.code)).toEqual(["ALPHA1000", "BETA2000"]);
    expect(col.plans[1]?.state.selections[0]?.picks.LEC).toBe("FALL_L01");
  });

  it("uses copy suffix when duplicating a custom-named plan", () => {
    let col = createInitialCollection();
    col = renamePlan(col, col.activePlanId, "冲刺课表");
    col = duplicatePlan(col);
    expect(col.plans[1]?.name).toBe("冲刺课表 副本");
  });

  it("renames plans with trimming and ignores blank names", () => {
    let col = createInitialCollection();
    const id = col.activePlanId;

    col = renamePlan(col, id, "   保底方案   ");
    expect(getActivePlan(col).name).toBe("保底方案");

    col = renamePlan(col, id, "   ");
    expect(getActivePlan(col).name).toBe("保底方案");

    col = renamePlan(col, id, "a".repeat(50));
    expect(getActivePlan(col).name).toHaveLength(MAX_PLAN_NAME_LENGTH);
  });

  it("deletes plans only when more than one exists and switches active plan safely", () => {
    let col = createInitialCollection();
    const idA = col.activePlanId;
    // Cannot delete the only plan
    expect(deletePlan(col, idA)).toBe(col);

    col = createPlan(col);
    const idB = col.activePlanId;
    col = createPlan(col);
    const idC = col.activePlanId;

    // Delete active plan C -> falls back to B
    col = deletePlan(col, idC);
    expect(col.plans.map((p) => p.id)).toEqual([idA, idB]);
    expect(col.activePlanId).toBe(idB);

    // Switch to A and delete B -> A stays active
    col = switchPlan(col, idA);
    col = deletePlan(col, idB);
    expect(col.plans.map((p) => p.id)).toEqual([idA]);
    expect(col.activePlanId).toBe(idA);
  });
});

describe("localStorage parsing and URL reconciliation", () => {
  it("falls back to null when stored data is missing or malformed", () => {
    expect(parseStoredPlans(null, FIXTURES)).toBeNull();
    expect(parseStoredPlans("{not json", FIXTURES)).toBeNull();
    expect(parseStoredPlans(JSON.stringify({ plans: [] }), FIXTURES)).toBeNull();
    expect(parseStoredPlans(JSON.stringify({ plans: "bad" }), FIXTURES)).toBeNull();
  });

  it("sanitizes stored plans by dropping unknown courses and fixing invalid activePlanId", () => {
    const raw = JSON.stringify({
      activePlanId: "missing-id",
      plans: [
        {
          id: "plan-1",
          name: "主方案",
          state: {
            selections: [
              { code: "ALPHA1000", picks: { LEC: "NOPE" }, bg: "not-hex", fg: "#ffffff" },
              { code: "UNKNOWN9999", picks: {}, bg: "#000000", fg: "#ffffff" },
            ],
            overrides: {
              ALPHA1000: {
                FALL_L01: [{ day: 1, start: 540, end: 620, location: "A101" }],
                INVALID_SEC: [{ day: 1, start: 540, end: 620, location: "bad" }],
              },
            },
          },
        },
      ],
    });

    const parsed = parseStoredPlans(raw, FIXTURES);
    expect(parsed).not.toBeNull();
    expect(parsed?.activePlanId).toBe("plan-1");
    expect(parsed?.plans[0]?.state.selections).toHaveLength(1);
    expect(parsed?.plans[0]?.state.selections[0]?.code).toBe("ALPHA1000");
    expect(parsed?.plans[0]?.state.selections[0]?.picks.LEC).toBe("FALL_L01");
    expect(parsed?.plans[0]?.state.overrides).toEqual({
      ALPHA1000: {
        FALL_L01: [{ day: 1, start: 540, end: 620, location: "A101" }],
      },
    });
  });

  it("initializes a single default plan from URL when no stored plans exist", () => {
    const shared = encodeState(addCourse(EMPTY_STATE, ALPHA));
    const { collection, importedFromUrl } = reconcilePlansWithUrl(null, shared, FIXTURES);
    expect(importedFromUrl).toBe(false);
    expect(collection.plans).toHaveLength(1);
    expect(collection.plans[0]?.name).toBe(DEFAULT_PLAN_NAME);
    expect(collection.plans[0]?.state.selections.map((s) => s.code)).toEqual(["ALPHA1000"]);
  });

  it("restores stored plans and active plan on reload without URL params", () => {
    let stored = createInitialCollection(addCourse(EMPTY_STATE, ALPHA));
    stored = createPlan(stored);
    stored = updateActivePlanState(stored, (prev) => addCourse(prev, BETA));

    const { collection, importedFromUrl } = reconcilePlansWithUrl(stored, {}, FIXTURES);
    expect(importedFromUrl).toBe(false);
    expect(collection).toEqual(stored);
  });

  it("does not create a duplicate imported plan when reloading the active plan URL", () => {
    const stateA = addCourse(EMPTY_STATE, ALPHA);
    const stored = createInitialCollection(stateA);
    const activeSearch = encodeState(stateA);

    const { collection, importedFromUrl } = reconcilePlansWithUrl(stored, activeSearch, FIXTURES);
    expect(importedFromUrl).toBe(false);
    expect(collection.plans).toHaveLength(1);
    expect(collection.activePlanId).toBe(stored.activePlanId);
  });

  it("imports a shared URL into a dedicated tab without overwriting existing plans", () => {
    const stateA = addCourse(EMPTY_STATE, ALPHA);
    const stored = createInitialCollection(stateA);
    const sharedBeta = encodeState(addCourse(EMPTY_STATE, BETA));

    const first = reconcilePlansWithUrl(stored, sharedBeta, FIXTURES);
    expect(first.importedFromUrl).toBe(true);
    expect(first.collection.plans).toHaveLength(2);
    expect(first.collection.plans[0]?.state.selections.map((s) => s.code)).toEqual(["ALPHA1000"]);
    expect(first.collection.activePlanId).toBe(IMPORTED_PLAN_ID);
    expect(getActivePlan(first.collection).name).toBe(IMPORTED_PLAN_NAME);
    expect(getActivePlan(first.collection).state.selections.map((s) => s.code)).toEqual([
      "BETA2000",
    ]);

    // Opening another shared link updates the dedicated imported plan instead of duplicating it
    const sharedBoth = encodeState(addCourse(addCourse(EMPTY_STATE, ALPHA), BETA));
    const second = reconcilePlansWithUrl(first.collection, sharedBoth, FIXTURES);
    expect(second.importedFromUrl).toBe(true);
    expect(second.collection.plans).toHaveLength(2);
    expect(second.collection.plans[0]?.state.selections.map((s) => s.code)).toEqual(["ALPHA1000"]);
    expect(getActivePlan(second.collection).id).toBe(IMPORTED_PLAN_ID);
    expect(getActivePlan(second.collection).state.selections.map((s) => s.code)).toEqual([
      "ALPHA1000",
      "BETA2000",
    ]);
  });
});
