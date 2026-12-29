import { describe, expect, it } from "vitest";

import {
  DEMO_PROGRESS_PRESET,
  MAJOR_PLANS,
  MINOR_PLANS,
  findProgramsForCourse,
  getActiveProgramPlans,
  getAllProgramSummaryStats,
  getCoursesByCategory,
  getMajorPlanById,
  getMinorPlanById,
  getProgramCourseCodes,
  getProgramPlanById,
  getProgramSummaryStats,
  isCompleteProgramPlan,
  normalizeRequirementCourseCode,
  programIncludesCourse,
  type CourseRequirementItem,
  type ModuleCategory,
  type ProgramPlan,
} from "@/lib/degreeRequirements";
import { cn, type ClassValue } from "@/lib/utils";

describe("degreeRequirements existing exports", () => {
  it("preserves MAJOR_PLANS, MINOR_PLANS, and DEMO_PROGRESS_PRESET", () => {
    expect(MAJOR_PLANS.length).toBeGreaterThanOrEqual(3);
    expect(MINOR_PLANS.length).toBeGreaterThanOrEqual(2);

    const majorIds = MAJOR_PLANS.map((plan) => plan.id);
    expect(majorIds).toEqual(
      expect.arrayContaining(["cse-2026", "econ-biz-2026", "econ-sci-2026"]),
    );

    const minorIds = MINOR_PLANS.map((plan) => plan.id);
    expect(minorIds).toEqual(expect.arrayContaining(["none", "urm-2023"]));

    expect(DEMO_PROGRESS_PRESET.majorId).toBe("econ-biz-2026");
    expect(DEMO_PROGRESS_PRESET.minorId).toBe("urm-2023");
    expect(DEMO_PROGRESS_PRESET.completedCodes.length).toBeGreaterThan(0);
  });
});

describe("normalizeRequirementCourseCode", () => {
  it("trims, collapses internal whitespace, and uppercases course codes", () => {
    expect(normalizeRequirementCourseCode("csc1001")).toBe("CSC1001");
    expect(normalizeRequirementCourseCode("  csc 1001  ")).toBe("CSC1001");
    expect(normalizeRequirementCourseCode("\tsta\t2001 h\n")).toBe("STA2001H");
    expect(normalizeRequirementCourseCode("MAT   1002b")).toBe("MAT1002B");
  });

  it("returns empty string safely for blank, malformed, or non-string inputs", () => {
    expect(normalizeRequirementCourseCode("")).toBe("");
    expect(normalizeRequirementCourseCode("   \t\n  ")).toBe("");
    expect(normalizeRequirementCourseCode(null)).toBe("");
    expect(normalizeRequirementCourseCode(undefined)).toBe("");
    expect(normalizeRequirementCourseCode(1001)).toBe("");
    expect(normalizeRequirementCourseCode({})).toBe("");
    expect(normalizeRequirementCourseCode(["CSC1001"])).toBe("");
  });
});

describe("isCompleteProgramPlan", () => {
  it("returns true for complete plans and false for placeholder or TODO plans", () => {
    const cse = getMajorPlanById("cse-2026");
    expect(isCompleteProgramPlan(cse)).toBe(true);

    const placeholderPlan: ProgramPlan = {
      id: "placeholder-test",
      name: "Placeholder Plan",
      type: "major",
      schemeCreditsRequired: 70,
      placeholder: true,
      modules: [],
      courses: [],
    };
    expect(isCompleteProgramPlan(placeholderPlan)).toBe(false);

    const todoPlan: ProgramPlan = {
      id: "todo-test",
      name: "TODO Plan",
      type: "major",
      schemeCreditsRequired: 70,
      modules: [],
      courses: [
        {
          code: " todo-1001 ",
          nameEn: "TBD",
          nameZh: "待定",
          credits: 3,
          category: "major-core",
        },
      ],
    };
    expect(isCompleteProgramPlan(todoPlan)).toBe(false);
    expect(isCompleteProgramPlan(null)).toBe(false);
    expect(isCompleteProgramPlan(undefined)).toBe(false);
  });
});

describe("O(1) indexed program lookups", () => {
  it("looks up major and minor plans by ID with case/whitespace normalization", () => {
    expect(getMajorPlanById("cse-2026")?.id).toBe("cse-2026");
    expect(getMajorPlanById("  CSE-2026  ")?.id).toBe("cse-2026");
    expect(getMajorPlanById("urm-2023")).toBeUndefined();

    expect(getMinorPlanById("urm-2023")?.id).toBe("urm-2023");
    expect(getMinorPlanById("  URM-2023\t")?.id).toBe("urm-2023");
    expect(getMinorPlanById("cse-2026")).toBeUndefined();
  });

  it("looks up any program plan with optional type restriction", () => {
    expect(getProgramPlanById("cse-2026")?.type).toBe("major");
    expect(getProgramPlanById("urm-2023")?.type).toBe("minor");
    expect(getProgramPlanById("ECON-BIZ-2026", "major")?.id).toBe("econ-biz-2026");
    expect(getProgramPlanById("ECON-BIZ-2026", "minor")).toBeUndefined();
    expect(getProgramPlanById("NONE", "minor")?.id).toBe("none");
  });

  it("handles empty, unknown, and malformed inputs without throwing", () => {
    expect(getMajorPlanById("")).toBeUndefined();
    expect(getMajorPlanById("   ")).toBeUndefined();
    expect(getMajorPlanById("unknown-major")).toBeUndefined();
    expect(getMajorPlanById(null)).toBeUndefined();
    expect(getMajorPlanById(undefined)).toBeUndefined();
    expect(getMajorPlanById(123)).toBeUndefined();

    expect(getMinorPlanById(null)).toBeUndefined();
    expect(getProgramPlanById("cse-2026", "invalid" as ProgramPlan["type"])).toBeUndefined();
    expect(getActiveProgramPlans("invalid" as ProgramPlan["type"])).toEqual([]);
  });

  it("returns active (non-placeholder) program plans by type", () => {
    const activeMajors = getActiveProgramPlans("major");
    const activeMinors = getActiveProgramPlans("minor");
    const allActive = getActiveProgramPlans();

    expect(activeMajors.every((plan) => plan.type === "major" && isCompleteProgramPlan(plan))).toBe(
      true,
    );
    expect(activeMinors.every((plan) => plan.type === "minor" && isCompleteProgramPlan(plan))).toBe(
      true,
    );
    expect(allActive.length).toBe(activeMajors.length + activeMinors.length);
  });
});

describe("category and course membership queries", () => {
  it("returns courses by category with O(1) lookup and handles invalid inputs", () => {
    const cseCore = getCoursesByCategory("  CSE-2026 ", "major-core");
    expect(cseCore.map((course) => course.code)).toEqual([
      "CSC3001",
      "CSC3060",
      "CSC3150",
      "CSC3200",
      "CSC4120",
      "DDA3020",
    ]);

    const urmCore = getCoursesByCategory("urm-2023", "minor-core");
    expect(urmCore.map((course) => course.code)).toEqual(["URM2010", "URM2040", "URM3010"]);

    expect(getCoursesByCategory("cse-2026", "minor-core")).toEqual([]);
    expect(getCoursesByCategory("cse-2026", "invalid-category")).toEqual([]);
    expect(getCoursesByCategory("unknown", "major-core")).toEqual([]);
    expect(getCoursesByCategory(null, "major-core")).toEqual([]);
    expect(getCoursesByCategory("cse-2026", undefined)).toEqual([]);
  });

  it("checks program course membership with direct and equivalent codes", () => {
    // Direct course in CSE
    expect(programIncludesCourse("cse-2026", "csc3150")).toBe(true);
    expect(programIncludesCourse(" CSE-2026 ", "  csc 3150 ")).toBe(true);

    // Equivalent-only course in CSE (CSC4120H is listed only in CSC4120.equivalentCodes)
    expect(programIncludesCourse("cse-2026", "csc4120h")).toBe(true);
    expect(programIncludesCourse("cse-2026", "csc 4120h", { includeEquivalents: false })).toBe(
      false,
    );

    // Equivalent-only course in econ-biz-2026 (STA2001 exempts ECO2121H)
    expect(programIncludesCourse("econ-biz-2026", "sta2001")).toBe(true);
    expect(programIncludesCourse("econ-biz-2026", "sta2001", { includeEquivalents: false })).toBe(
      false,
    );

    // Equivalent-only course in econ-sci-2026 (MAT1002 exempts MAT1002B)
    expect(programIncludesCourse("econ-sci-2026", "mat1002")).toBe(true);
    expect(programIncludesCourse("econ-sci-2026", "mat1002", { includeEquivalents: false })).toBe(
      false,
    );

    // Unknown / malformed inputs
    expect(programIncludesCourse("cse-2026", "NONEXISTENT9999")).toBe(false);
    expect(programIncludesCourse("unknown", "CSC1001")).toBe(false);
    expect(programIncludesCourse(null, "CSC1001")).toBe(false);
    expect(programIncludesCourse("cse-2026", null)).toBe(false);
    expect(programIncludesCourse("cse-2026", "   ")).toBe(false);
  });

  it("returns normalized program course code sets respecting includeEquivalents", () => {
    const withEquiv = getProgramCourseCodes("cse-2026");
    const directOnly = getProgramCourseCodes("cse-2026", { includeEquivalents: false });

    expect(withEquiv.has("CSC4120")).toBe(true);
    expect(withEquiv.has("CSC4120H")).toBe(true);
    expect(withEquiv.has("DDA3020H")).toBe(true);

    expect(directOnly.has("CSC4120")).toBe(true);
    expect(directOnly.has("CSC4120H")).toBe(false);
    expect(directOnly.has("DDA3020H")).toBe(false);

    expect(getProgramCourseCodes("unknown").size).toBe(0);
    expect(getProgramCourseCodes(undefined).size).toBe(0);
  });
});

describe("findProgramsForCourse reverse lookup", () => {
  it("finds all programs and categories containing a shared course code", () => {
    const mat1001Refs = findProgramsForCourse("  mat 1001 ");
    expect(mat1001Refs.map((ref) => `${ref.programId}:${ref.category}`)).toEqual([
      "cse-2026:school-package",
      "econ-biz-2026:major-core",
      "econ-sci-2026:major-core",
    ]);
    expect(mat1001Refs.every((ref) => ref.matchedViaEquivalent === false)).toBe(true);
  });

  it("supports filtering by type, category, and includeEquivalents", () => {
    const sta2001All = findProgramsForCourse("sta2001");
    expect(
      sta2001All.some((ref) => ref.programId === "econ-biz-2026" && ref.matchedViaEquivalent),
    ).toBe(true);

    const sta2001Direct = findProgramsForCourse("sta2001", { includeEquivalents: false });
    expect(sta2001Direct.every((ref) => ref.matchedViaEquivalent === false)).toBe(true);
    expect(sta2001Direct.map((ref) => ref.programId)).toEqual(["cse-2026", "econ-sci-2026"]);

    const matCoreOnly = findProgramsForCourse("MAT1001", { category: "major-core" });
    expect(matCoreOnly.map((ref) => ref.programId)).toEqual(["econ-biz-2026", "econ-sci-2026"]);

    const urmMinorOnly = findProgramsForCourse("urm2010", { type: "minor" });
    expect(urmMinorOnly).toHaveLength(1);
    expect(urmMinorOnly[0]?.programId).toBe("urm-2023");
    expect(urmMinorOnly[0]?.category).toBe("minor-core");

    expect(findProgramsForCourse("urm2010", { type: "major" })).toEqual([]);
  });

  it("returns empty array safely for unknown or malformed inputs", () => {
    expect(findProgramsForCourse("")).toEqual([]);
    expect(findProgramsForCourse("   ")).toEqual([]);
    expect(findProgramsForCourse(null)).toEqual([]);
    expect(findProgramsForCourse(42)).toEqual([]);
    expect(findProgramsForCourse("UNKNOWN9999")).toEqual([]);
    expect(findProgramsForCourse("MAT1001", { type: "bad" as ProgramPlan["type"] })).toEqual([]);
    expect(
      findProgramsForCourse("MAT1001", { category: "bad-category" as ModuleCategory }),
    ).toEqual([]);
  });
});

describe("getProgramSummaryStats and getAllProgramSummaryStats", () => {
  it("computes and memoizes accurate summary stats per program", () => {
    const cseStats = getProgramSummaryStats("  CSE-2026 ");
    expect(cseStats).toBeDefined();
    expect(cseStats?.programId).toBe("cse-2026");
    expect(cseStats?.type).toBe("major");
    expect(cseStats?.schemeCreditsRequired).toBe(70);
    expect(cseStats?.universityTotalReference).toBe(120);
    expect(cseStats?.isPlaceholder).toBe(false);
    expect(cseStats?.moduleCount).toBe(3);
    expect(cseStats?.totalCourses).toBe(30);
    expect(cseStats?.uniqueCourseCount).toBe(30);
    expect(cseStats?.categories).toHaveLength(3);
    expect(cseStats?.categories[0]).toMatchObject({
      id: "school-package",
      requiredCredits: 23,
      courseCount: 12,
    });
    expect(cseStats?.categories[1]).toMatchObject({
      id: "major-core",
      requiredCredits: 20,
      courseCount: 6,
      totalListedCredits: 20,
    });

    // Second call returns equivalent data from memoization cache
    expect(getProgramSummaryStats("cse-2026")).toEqual(cseStats);

    // Minor with zero modules/courses
    const noneStats = getProgramSummaryStats("none");
    expect(noneStats).toMatchObject({
      programId: "none",
      type: "minor",
      schemeCreditsRequired: 0,
      universityTotalReference: undefined,
      moduleCount: 0,
      totalCourses: 0,
      uniqueCourseCount: 0,
      totalListedCredits: 0,
      categories: [],
    });

    expect(getProgramSummaryStats("unknown")).toBeUndefined();
    expect(getProgramSummaryStats(null)).toBeUndefined();
  });

  it("returns summary stats for all programs or filtered by type", () => {
    const majorStats = getAllProgramSummaryStats("major");
    const minorStats = getAllProgramSummaryStats("minor");
    const allStats = getAllProgramSummaryStats();

    expect(majorStats).toHaveLength(MAJOR_PLANS.length);
    expect(minorStats).toHaveLength(MINOR_PLANS.length);
    expect(allStats).toHaveLength(MAJOR_PLANS.length + MINOR_PLANS.length);
    expect(getAllProgramSummaryStats("invalid" as ProgramPlan["type"])).toEqual([]);
  });
});

describe("immutability and no cross-call mutation", () => {
  it("isolates returned arrays, sets, and objects from caller mutation", () => {
    const coreCourses = getCoursesByCategory("cse-2026", "major-core");
    const originalCount = coreCourses.length;
    const originalFirstCode = coreCourses[0]?.code;
    coreCourses.push({
      code: "FAKE9999",
      nameEn: "Fake",
      nameZh: "假课",
      credits: 99,
      category: "major-core",
    });
    if (coreCourses[0]) {
      coreCourses[0].code = "MUTATED";
    }

    const coreCoursesAgain = getCoursesByCategory("cse-2026", "major-core");
    expect(coreCoursesAgain).toHaveLength(originalCount);
    expect(coreCoursesAgain[0]?.code).toBe(originalFirstCode);

    const codes = getProgramCourseCodes("cse-2026");
    codes.add("FAKE9999");
    codes.delete("CSC1001");
    expect(programIncludesCourse("cse-2026", "FAKE9999")).toBe(false);
    expect(programIncludesCourse("cse-2026", "CSC1001")).toBe(true);

    const refs = findProgramsForCourse("STA2001");
    const originalRefCount = refs.length;
    refs.pop();
    if (refs[0]) {
      refs[0].course.code = "MUTATED";
      if (refs[0].course.equivalentCodes) {
        (refs[0].course.equivalentCodes as string[]).push("FAKE1111");
      }
    }
    const refsAgain = findProgramsForCourse("STA2001");
    expect(refsAgain).toHaveLength(originalRefCount);
    expect(refsAgain[0]?.course.code).not.toBe("MUTATED");
    expect(refsAgain[0]?.course.equivalentCodes).not.toContain("FAKE1111");

    const stats = getProgramSummaryStats("cse-2026");
    if (stats) {
      (stats.categories as unknown as CourseRequirementItem[]).length = 0;
    }
    const statsAgain = getProgramSummaryStats("cse-2026");
    expect(statsAgain?.categories).toHaveLength(3);
  });
});

describe("utils.ts cn()", () => {
  it("handles empty, falsy, and whitespace-only inputs cleanly", () => {
    expect(cn()).toBe("");
    expect(cn("")).toBe("");
    expect(cn("   ", "\t\n")).toBe("");
    expect(cn(false, null, undefined, 0, "", Number.NaN)).toBe("");
  });

  it("handles nested arrays, conditional objects, and duplicate classes", () => {
    const nested: ClassValue = [
      "flex",
      ["items-center", ["gap-2", false, null]],
      { "font-medium": true, hidden: false, "text-sm": 1, "opacity-0": 0 },
    ];
    expect(cn(nested)).toBe("flex items-center gap-2 font-medium text-sm");
    expect(cn("  flex   items-center  ", "flex")).toBe("items-center flex");
  });

  it("resolves conflicting Tailwind utility classes in last-wins order", () => {
    expect(cn("p-2", "p-4")).toBe("p-4");
    expect(cn("px-2 py-1", "p-4")).toBe("p-4");
    expect(cn("text-red-500", "text-blue-600")).toBe("text-blue-600");
    expect(cn("hover:bg-red-500", "hover:bg-blue-500")).toBe("hover:bg-blue-500");
    expect(cn("md:p-2", "md:p-6", "p-1")).toBe("md:p-6 p-1");
    expect(cn("w-72 p-4", "w-64 p-3")).toBe("w-64 p-3");
    expect(cn("h-9 w-9", "size-6 shrink-0")).toBe("size-6 shrink-0");
    expect(cn("bg-primary hover:bg-primary/90", "bg-daydream hover:bg-daydream/90")).toBe(
      "bg-daydream hover:bg-daydream/90",
    );
    expect(cn("text-sm text-foreground", "text-[11px]")).toBe("text-foreground text-[11px]");
    expect(
      cn("inline-flex items-center justify-center gap-2", "hidden gap-1.5 lg:inline-flex"),
    ).toBe("items-center justify-center hidden gap-1.5 lg:inline-flex");
    expect(cn("inline-flex gap-2", "hidden md:inline-flex")).toBe("gap-2 hidden md:inline-flex");
    expect(cn("justify-center items-center font-medium", "justify-start font-semibold")).toBe(
      "items-center justify-start font-semibold",
    );
    expect(cn("border border-input shadow-sm", "border-daydream/40 shadow-none")).toBe(
      "border border-daydream/40 shadow-none",
    );
    expect(cn("whitespace-nowrap", "whitespace-normal")).toBe("whitespace-normal");
  });

  it("produces consistent results across repeated cached calls and cache eviction", () => {
    const first = cn("p-2 text-sm", "p-4");
    const second = cn("p-2 text-sm", "p-4");
    expect(first).toBe("text-sm p-4");
    expect(second).toBe(first);

    // Exercise bounded cache eviction (> 512 distinct keys)
    for (let i = 0; i < 600; i += 1) {
      const value = cn(`custom-cls-${i}`, "p-2", "p-4");
      expect(value).toBe(`custom-cls-${i} p-4`);
    }
    expect(cn("p-2 text-sm", "p-4")).toBe("text-sm p-4");
  });
});
