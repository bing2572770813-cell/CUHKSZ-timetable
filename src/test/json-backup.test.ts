import { describe, expect, it, vi } from "vitest";

import * as exportHelpers from "@/lib/schedule/exportHelpers";
import {
  DEGREE_PROGRESS_STORAGE_KEY,
  MAX_BACKUP_BYTES,
  PLANNER_BACKUP_SCHEMA,
  PLANNER_BACKUP_VERSION,
  buildBackupFilename,
  buildPlannerBackup,
  downloadPlannerBackupJson,
  restorePlannerBackup,
  serializePlannerBackup,
  validateAndParsePlannerBackup,
} from "@/lib/schedule/jsonBackup";
import { PLAN_STORAGE_KEY, type PlansStore } from "@/lib/schedule/plans";
import type { StorageLike } from "@/lib/schedule/storage";
import type { Course } from "@/lib/schedule/types";

const COURSES: Course[] = [
  {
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
        instructor: "Prof. Chen",
        meetings: [{ day: 1, start: 540, end: 620, location: "TB 201" }],
      },
    ],
  },
  {
    code: "STA2001",
    name: "Probability and Statistics I",
    credits: 3,
    language: "English",
    quota: 80,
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
        instructor: "Prof. Li",
        meetings: [{ day: 2, start: 630, end: 710, location: "TC 101" }],
      },
    ],
  },
];

function createMemoryStorage(initial: Record<string, string> = {}): StorageLike & {
  map: Map<string, string>;
} {
  const map = new Map<string, string>(Object.entries(initial));
  return {
    map,
    getItem(key: string) {
      return map.get(key) ?? null;
    },
    setItem(key: string, value: string) {
      map.set(key, value);
    },
  };
}

describe("jsonBackup (full-planner export & schema-validated import)", () => {
  it("serializes and round-trips multiple plans, personal blocks, and degree progress", () => {
    const plansStore: PlansStore = {
      version: 1,
      activeId: "plan-b",
      plans: [
        {
          id: "plan-a",
          name: "主选方案",
          updatedAt: 1_700_000_000_000,
          state: {
            selections: [
              { code: "CSC3050", picks: { LEC: "FALL_L01" }, bg: "#2f6f5e", fg: "#ffffff" },
            ],
            overrides: {},
            personalBlocks: [
              {
                id: "pb-1",
                title: "实验室例会",
                days: [3],
                start: 840,
                end: 900,
                location: "TD 302",
              },
            ],
          },
        },
        {
          id: "plan-b",
          name: "备选方案",
          updatedAt: 1_700_000_050_000,
          state: {
            selections: [
              { code: "STA2001", picks: { LEC: "FALL_L01" }, bg: "#7c3aed", fg: "#ffffff" },
            ],
            overrides: {},
          },
        },
      ],
    };

    const degreeProgress = {
      majorId: "cs-2024",
      minorId: "none",
      completedCodes: ["CSC1001", "MAT1001"],
    };

    const storage = createMemoryStorage({
      [PLAN_STORAGE_KEY]: JSON.stringify(plansStore),
      [DEGREE_PROGRESS_STORAGE_KEY]: JSON.stringify(degreeProgress),
    });

    const now = Date.UTC(2026, 8, 1, 8, 0, 0);
    const backup = buildPlannerBackup(COURSES, storage, now);
    expect(backup.schema).toBe(PLANNER_BACKUP_SCHEMA);
    expect(backup.version).toBe(PLANNER_BACKUP_VERSION);
    expect(backup.exportedAt).toBe("2026-09-01T08:00:00.000Z");
    expect(backup.plansStore.plans).toHaveLength(2);
    expect(backup.degreeProgress).toEqual(degreeProgress);

    const serialized = serializePlannerBackup(backup);
    const parsed = validateAndParsePlannerBackup(serialized, COURSES, now);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    expect(parsed.summary).toEqual({
      planCount: 2,
      totalCourses: 2,
      totalPersonalBlocks: 1,
      hasDegreeProgress: true,
      completedCourseCount: 2,
      droppedUnknownCourses: 0,
    });

    const targetStorage = createMemoryStorage();
    const restored = restorePlannerBackup(parsed.backup, targetStorage);
    expect(restored.ok).toBe(true);
    expect(JSON.parse(targetStorage.getItem(PLAN_STORAGE_KEY) ?? "null")).toMatchObject({
      activeId: "plan-b",
      version: 1,
    });
    expect(JSON.parse(targetStorage.getItem(DEGREE_PROGRESS_STORAGE_KEY) ?? "null")).toEqual(
      degreeProgress,
    );
  });

  it("prunes unknown courses from older backups and reports droppedUnknownCourses count", () => {
    const raw = JSON.stringify({
      schema: PLANNER_BACKUP_SCHEMA,
      version: PLANNER_BACKUP_VERSION,
      exportedAt: "2026-09-01T00:00:00.000Z",
      plansStore: {
        version: 1,
        activeId: "plan-a",
        plans: [
          {
            id: "plan-a",
            name: "Plan A",
            updatedAt: 1000,
            state: {
              selections: [
                { code: "CSC3050", picks: { LEC: "FALL_L01" }, bg: "#2f6f5e", fg: "#ffffff" },
                { code: "LEGACY9999", picks: { LEC: "FALL_L01" }, bg: "#000000", fg: "#ffffff" },
              ],
              overrides: {},
            },
          },
        ],
      },
      degreeProgress: null,
    });

    const result = validateAndParsePlannerBackup(raw, COURSES);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.backup.plansStore.plans[0]?.state.selections.map((s) => s.code)).toEqual([
      "CSC3050",
    ]);
    expect(result.summary.droppedUnknownCourses).toBe(1);
    expect(result.summary.hasDegreeProgress).toBe(false);
  });

  it("rejects empty, oversized, malformed, wrong-schema, wrong-version, and invalid degreeProgress payloads", () => {
    expect(validateAndParsePlannerBackup("", COURSES).ok).toBe(false);
    expect(validateAndParsePlannerBackup("   ", COURSES).ok).toBe(false);

    const oversized = "a".repeat(MAX_BACKUP_BYTES + 10);
    const oversizedRes = validateAndParsePlannerBackup(oversized, COURSES);
    expect(oversizedRes.ok).toBe(false);
    if (!oversizedRes.ok) expect(oversizedRes.error).toContain("512 KB");

    const badJson = validateAndParsePlannerBackup("{broken", COURSES);
    expect(badJson.ok).toBe(false);

    const arrayRoot = validateAndParsePlannerBackup("[]", COURSES);
    expect(arrayRoot.ok).toBe(false);

    const wrongSchema = validateAndParsePlannerBackup(
      JSON.stringify({ schema: "nusmods-other", version: 1, plansStore: { plans: [] } }),
      COURSES,
    );
    expect(wrongSchema.ok).toBe(false);

    const wrongVersion = validateAndParsePlannerBackup(
      JSON.stringify({
        schema: PLANNER_BACKUP_SCHEMA,
        version: 99,
        plansStore: { version: 1, activeId: "plan-a", plans: [{ id: "plan-a" }] },
      }),
      COURSES,
    );
    expect(wrongVersion.ok).toBe(false);

    const emptyPlans = validateAndParsePlannerBackup(
      JSON.stringify({
        schema: PLANNER_BACKUP_SCHEMA,
        version: PLANNER_BACKUP_VERSION,
        plansStore: { version: 1, activeId: "plan-a", plans: [] },
        degreeProgress: null,
      }),
      COURSES,
    );
    expect(emptyPlans.ok).toBe(false);

    const badDegree = validateAndParsePlannerBackup(
      JSON.stringify({
        schema: PLANNER_BACKUP_SCHEMA,
        version: PLANNER_BACKUP_VERSION,
        plansStore: {
          version: 1,
          activeId: "plan-a",
          plans: [
            {
              id: "plan-a",
              name: "Plan A",
              updatedAt: 1,
              state: { selections: [], overrides: {} },
            },
          ],
        },
        degreeProgress: { majorId: "cs", minorId: "none", completedCodes: "not-an-array" },
      }),
      COURSES,
    );
    expect(badDegree.ok).toBe(false);
    if (!badDegree.ok) expect(badDegree.error).toContain("completedCodes");
  });

  it("strips prototype-pollution keys safely during validation", () => {
    const raw =
      '{"schema":"cuhksz-timetable-backup","version":1,"__proto__":{"polluted":true},"plansStore":{"version":1,"activeId":"plan-a","plans":[{"id":"plan-a","name":"Plan A","updatedAt":1,"state":{"selections":[],"overrides":{}}}]},"degreeProgress":{"majorId":"cs","minorId":"none","completedCodes":["csc1001","CSC1001"]}}';

    const result = validateAndParsePlannerBackup(raw, COURSES);
    expect(result.ok).toBe(true);
    expect(({} as Record<string, unknown>)["polluted"]).toBeUndefined();
    if (result.ok) {
      expect(result.backup.degreeProgress?.completedCodes).toEqual(["CSC1001"]);
    }
  });

  it("builds sanitized backup filenames and triggers JSON blob download", () => {
    const now = Date.UTC(2026, 8, 15);
    const sanitized = buildBackupFilename("Plan A / 秋季", now);
    expect(sanitized).not.toContain("/");
    expect(sanitized).toBe("Plan-A---秋季-backup-2026-09-15.json");
    expect(buildBackupFilename(undefined, now)).toBe("cuhksz-timetable-backup-2026-09-15.json");

    const downloadSpy = vi.spyOn(exportHelpers, "triggerBlobDownload").mockImplementation(() => {});
    const storage = createMemoryStorage();
    const { filename, summary } = downloadPlannerBackupJson(COURSES, {
      scheduleName: "主课表",
      storage,
      now,
    });
    expect(filename).toBe("主课表-backup-2026-09-15.json");
    expect(summary.planCount).toBe(1);
    expect(downloadSpy).toHaveBeenCalledTimes(1);
    downloadSpy.mockRestore();
  });

  it("returns an error when storage is unavailable or throws during restore", () => {
    const backup = buildPlannerBackup(COURSES, createMemoryStorage());
    expect(restorePlannerBackup(backup, null).ok).toBe(false);

    const throwingStorage: StorageLike = {
      getItem: () => null,
      setItem: () => {
        throw new Error("QuotaExceededError");
      },
    };
    const res = restorePlannerBackup(backup, throwingStorage);
    expect(res.ok).toBe(false);
    expect(res.error).toContain("本地存储");
  });
});
