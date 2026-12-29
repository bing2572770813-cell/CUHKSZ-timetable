import { describe, expect, it } from "vitest";

import {
  DEMO_PROGRESS_PRESET,
  MAJOR_PLANS,
  MINOR_PLANS,
  evaluateModuleConstraints,
  partitionPlannedCourses,
  type CourseRequirementItem,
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

describe("evaluateModuleConstraints", () => {
  it("enforces URM minor-elective 3000+ and 4000 level credit minimums", () => {
    const urm = MINOR_PLANS.find((p) => p.id === "urm-2023")!;
    const mod = urm.modules.find((m) => m.id === "minor-elective")!;
    const courses = urm.courses.filter((c) => c.category === "minor-elective");

    // 3 x 2000-level courses = 9 credits, but fails both 3000+ (>=6) and 4000 (>=3)
    const only2000 = evaluateModuleConstraints(
      mod,
      courses,
      new Set(["GEB2503", "GEC2111", "GEC2114"]),
    );
    expect(only2000.satisfied).toBe(false);
    expect(only2000.needsManualVerification).toBe(false);
    expect(only2000.unmetChecks).toHaveLength(2);

    // 2 x 2000-level + 1 x 4000-level = 9 credits, satisfies 4000 (>=3) but fails 3000+ (>=6)
    const one4000Only = evaluateModuleConstraints(
      mod,
      courses,
      new Set(["GEB2503", "GEC2111", "URM4010"]),
    );
    expect(one4000Only.satisfied).toBe(false);
    expect(one4000Only.unmetChecks).toHaveLength(1);

    // 3 x 3000-level = 9 credits, satisfies 3000+ (>=6) but fails 4000 (>=3)
    const only3000 = evaluateModuleConstraints(
      mod,
      courses,
      new Set(["GEB3201", "GEC3104", "URM3020"]),
    );
    expect(only3000.satisfied).toBe(false);
    expect(only3000.unmetChecks).toHaveLength(1);

    // 1 x 2000 + 1 x 3000 + 1 x 4000 = 9 credits -> satisfied
    const validMix = evaluateModuleConstraints(
      mod,
      courses,
      new Set(["GEB2503", "GEB3201", "URM4010"]),
    );
    expect(validMix.satisfied).toBe(true);
    expect(validMix.unmetChecks).toHaveLength(0);
  });

  it("enforces CSE paired intro courses, honours equivalents in major-core, and Group (a) minimums", () => {
    const cse = MAJOR_PLANS.find((p) => p.id === "cse-2026")!;
    const schoolMod = cse.modules.find((m) => m.id === "school-package")!;
    const schoolCourses = cse.courses.filter((c) => c.category === "school-package");

    // Mismatched CSC1001 + CSC1004 fails paired constraint
    const mismatchedPair = evaluateModuleConstraints(
      schoolMod,
      schoolCourses,
      new Set(["CSC1001", "CSC1004"]),
    );
    expect(mismatchedPair.satisfied).toBe(false);

    // Properly paired CSC1003 + CSC1004 passes
    const validPair = evaluateModuleConstraints(
      schoolMod,
      schoolCourses,
      new Set(["CSC1003", "CSC1004"]),
    );
    expect(validPair.satisfied).toBe(true);

    // Major core passes when honours equivalents (CSC4120H, DDA3020H) are used
    const coreMod = cse.modules.find((m) => m.id === "major-core")!;
    const coreCourses = cse.courses.filter((c) => c.category === "major-core");
    const honoursCore = evaluateModuleConstraints(
      coreMod,
      coreCourses,
      new Set(["CSC3001", "CSC3060", "CSC3150", "CSC3200", "CSC4120H", "DDA3020H"]),
    );
    expect(honoursCore.satisfied).toBe(true);

    // Major elective Group (a) >= 18 credits
    const electiveMod = cse.modules.find((m) => m.id === "major-elective")!;
    const electiveCourses = cse.courses.filter((c) => c.category === "major-elective");
    const belowGroupA = evaluateModuleConstraints(
      electiveMod,
      electiveCourses,
      new Set(["CSC2003", "CSC3002", "FIN3380", "STA3005"]),
    );
    expect(belowGroupA.satisfied).toBe(false);
  });

  it("enforces Econ-Biz ECO prefix minimum and flags unmodeled ruleHints for manual verification", () => {
    const econBiz = MAJOR_PLANS.find((p) => p.id === "econ-biz-2026")!;
    const electiveMod = econBiz.modules.find((m) => m.id === "major-elective")!;
    const electiveCourses = econBiz.courses.filter((c) => c.category === "major-elective");

    const insufficientEco = evaluateModuleConstraints(
      electiveMod,
      electiveCourses,
      new Set(["FIN4210", "MAT2040", "STA3010", "ECO3110", "ECO3150"]),
    );
    expect(insufficientEco.satisfied).toBe(false);

    const enoughEco = evaluateModuleConstraints(
      electiveMod,
      electiveCourses,
      new Set(["ECO3110", "ECO3150", "ECO3160", "ECO3211"]),
    );
    expect(enoughEco.satisfied).toBe(true);

    const sampleCourses: CourseRequirementItem[] = [];
    const unmodeled = evaluateModuleConstraints(
      { ruleHint: "需经学院审批" },
      sampleCourses,
      new Set(),
    );
    expect(unmodeled.satisfied).toBe(false);
    expect(unmodeled.needsManualVerification).toBe(true);
  });
});

describe("partitionPlannedCourses", () => {
  it("separates matched (including equivalents) and unmatched planned courses while excluding completed ones", () => {
    const cse = MAJOR_PLANS.find((p) => p.id === "cse-2026")!;
    const result = partitionPlannedCourses(
      [cse],
      ["csc3001", "DDA3020H", "GEA2000", "CHI1000", "CSC1001", "gea2000"],
      new Set(["CSC1001"]),
    );

    expect(result.matchedCodes).toEqual(["CSC3001", "DDA3020H"]);
    expect(result.unmatchedCodes).toEqual(["GEA2000", "CHI1000"]);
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
