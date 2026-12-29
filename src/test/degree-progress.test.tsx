import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/degreeProgress", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/degreeProgress")>();
  return {
    ...actual,
    calculateProgramProgress: vi.fn(actual.calculateProgramProgress),
    enrichModuleStats: vi.fn(actual.enrichModuleStats),
  };
});

import { DegreeProgressPanel } from "@/components/DegreeProgressPanel";
import { Toaster, toast } from "@/components/ui/sonner";
import {
  buildRemainingPlanSummary,
  calculateCreditProgress,
  calculateProgramProgress,
  enrichModuleStats,
  filterModuleProgress,
  formatRemainingSummaryText,
  getCourseProgressStatus,
  getRequirementFilterCounts,
  normalizeCourseCode,
} from "@/lib/degreeProgress";
import {
  DEMO_PROGRESS_PRESET,
  MAJOR_PLANS,
  MINOR_PLANS,
  type CourseRequirementItem,
  type ProgramPlan,
} from "@/lib/degreeRequirements";

const SAMPLE_COURSES: CourseRequirementItem[] = [
  {
    code: "CSC1001",
    nameEn: "Intro to CS",
    nameZh: "计算机导论",
    credits: 3,
    category: "school-package",
  },
  {
    code: "CSC1002",
    nameEn: "Lab",
    nameZh: "实验",
    credits: 1,
    category: "school-package",
  },
  {
    code: "CSC3060",
    nameEn: "Computer Systems",
    nameZh: "计算机系统",
    credits: 4,
    category: "major-core",
  },
  {
    code: "CSC3150",
    nameEn: "Operating System",
    nameZh: "操作系统",
    credits: 3,
    category: "major-core",
  },
];

describe("calculateCreditProgress", () => {
  it("computes completed, planned, remaining credits and percentages", () => {
    const result = calculateCreditProgress(
      SAMPLE_COURSES,
      new Set(["CSC1001", "CSC1002"]),
      new Set(["CSC3060"]),
      10,
    );
    expect(result).toEqual({
      completedCredits: 4,
      plannedCredits: 4,
      targetCredits: 10,
      remainingCredits: 6,
      remainingAfterPlanned: 2,
      estimatedRemainingCourses: 2,
      completedPct: 40,
      plannedPct: 40,
    });
  });

  it("does not double-count a course present in both completed and planned sets", () => {
    const result = calculateCreditProgress(
      SAMPLE_COURSES,
      new Set(["CSC1001"]),
      new Set(["CSC1001", "CSC3150"]),
      9,
    );
    expect(result.completedCredits).toBe(3);
    expect(result.plannedCredits).toBe(3);
    expect(result.remainingCredits).toBe(6);
    expect(result.remainingAfterPlanned).toBe(3);
  });

  it("caps completed and planned percentages at 100% combined and clamps remaining at 0", () => {
    const result = calculateCreditProgress(
      SAMPLE_COURSES,
      new Set(["CSC1001", "CSC3060", "CSC3150"]),
      new Set(["CSC1002"]),
      8,
    );
    expect(result.completedCredits).toBe(10);
    expect(result.plannedCredits).toBe(1);
    expect(result.completedPct).toBe(100);
    expect(result.plannedPct).toBe(0);
    expect(result.remainingCredits).toBe(0);
    expect(result.remainingAfterPlanned).toBe(0);
    expect(result.estimatedRemainingCourses).toBe(0);
  });

  it("respects custom creditsPerCourse and handles zero requiredCredits safely", () => {
    const custom = calculateCreditProgress(SAMPLE_COURSES, new Set(), new Set(), 10, 4);
    expect(custom.estimatedRemainingCourses).toBe(3);

    const zeroReq = calculateCreditProgress(SAMPLE_COURSES, new Set(), new Set(), 0);
    expect(zeroReq.targetCredits).toBe(1);
    expect(zeroReq.remainingCredits).toBe(0);
    expect(zeroReq.completedPct).toBe(0);
    expect(zeroReq.plannedPct).toBe(0);
  });

  it("deduplicates repeated course entries in the courses array and normalizes code casing/whitespace", () => {
    const duplicatedCourses: CourseRequirementItem[] = [
      ...SAMPLE_COURSES,
      { ...SAMPLE_COURSES[0]! },
      { ...SAMPLE_COURSES[0]!, code: " csc1001 " },
    ];
    const result = calculateCreditProgress(
      duplicatedCourses,
      new Set(["  csc1001  ", "CSC1001"]),
      new Set([" csc3060 "]),
      10,
    );
    expect(result.completedCredits).toBe(3);
    expect(result.plannedCredits).toBe(4);
    expect(result.remainingCredits).toBe(7);
    expect(result.remainingAfterPlanned).toBe(3);
  });

  it("handles exact min-credit boundary (earned === required) and exact completed + planned boundary", () => {
    const exactCompleted = calculateCreditProgress(
      SAMPLE_COURSES,
      new Set(["CSC1001", "CSC1002", "CSC3060"]),
      new Set(["CSC3150"]),
      8,
    );
    expect(exactCompleted.completedCredits).toBe(8);
    expect(exactCompleted.remainingCredits).toBe(0);
    expect(exactCompleted.remainingAfterPlanned).toBe(0);
    expect(exactCompleted.estimatedRemainingCourses).toBe(0);
    expect(exactCompleted.completedPct).toBe(100);
    expect(exactCompleted.plannedPct).toBe(0);

    const exactWithPlanned = calculateCreditProgress(
      SAMPLE_COURSES,
      new Set(["CSC1001", "CSC1002"]),
      new Set(["CSC3060"]),
      8,
    );
    expect(exactWithPlanned.completedCredits).toBe(4);
    expect(exactWithPlanned.plannedCredits).toBe(4);
    expect(exactWithPlanned.remainingCredits).toBe(4);
    expect(exactWithPlanned.remainingAfterPlanned).toBe(0);
    expect(exactWithPlanned.completedPct).toBe(50);
    expect(exactWithPlanned.plannedPct).toBe(50);
  });

  it("ignores unknown/non-matching course codes, empty timetable, and invalid/non-positive credits", () => {
    const unknownOnly = calculateCreditProgress(
      SAMPLE_COURSES,
      new Set(["ZZZ9999", "UNKNOWN"]),
      new Set(["FAKE1000"]),
      12,
    );
    expect(unknownOnly.completedCredits).toBe(0);
    expect(unknownOnly.plannedCredits).toBe(0);
    expect(unknownOnly.remainingCredits).toBe(12);
    expect(unknownOnly.estimatedRemainingCourses).toBe(4);

    const invalidCredits: CourseRequirementItem[] = [
      { code: "BAD1", nameEn: "Neg", nameZh: "负学分", credits: -3, category: "major-core" },
      { code: "BAD2", nameEn: "NaN", nameZh: "无效", credits: Number.NaN, category: "major-core" },
      { code: "BAD3", nameEn: "Zero", nameZh: "零", credits: 0, category: "major-core" },
      { code: "GOOD", nameEn: "Partial", nameZh: "部分", credits: 2, category: "major-core" },
    ];
    const guarded = calculateCreditProgress(
      invalidCredits,
      new Set(["BAD1", "BAD2", "BAD3", "GOOD"]),
      new Set(),
      -5,
      -2,
    );
    expect(guarded.completedCredits).toBe(2);
    expect(guarded.targetCredits).toBe(1);
    expect(guarded.remainingCredits).toBe(0);
    expect(guarded.estimatedRemainingCourses).toBe(0);
  });

  it("credits cross-listed/equivalent courses without double-counting mutually-exclusive pairs", () => {
    const csePlan = MAJOR_PLANS.find((p) => p.id === "cse-2026")!;
    const schoolPkg = csePlan.courses.filter((c) => c.category === "school-package");
    const majorCore = csePlan.courses.filter((c) => c.category === "major-core");

    // Completing both CSC1001 and CSC1003 (二选一) must only credit 3 units, not 6
    const bothCompleted = calculateCreditProgress(
      schoolPkg,
      new Set(["CSC1001", "CSC1003", "CSC1002", "CSC1004", "STA2001", "STA2001H"]),
      new Set(),
      23,
    );
    expect(bothCompleted.completedCredits).toBe(7); // 3 + 1 + 3

    // Completed takes precedence over planned across an equivalence pair in either order
    const crossCompletedAndPlanned = calculateCreditProgress(
      schoolPkg,
      new Set(["CSC1003", "STA2001H"]),
      new Set(["CSC1001", "STA2001"]),
      23,
    );
    expect(crossCompletedAndPlanned.completedCredits).toBe(6);
    expect(crossCompletedAndPlanned.plannedCredits).toBe(0);

    // Planning both sides of an equivalence pair only counts once
    const bothPlanned = calculateCreditProgress(
      schoolPkg,
      new Set(),
      new Set(["STA2001", "STA2001H"]),
      23,
    );
    expect(bothPlanned.plannedCredits).toBe(3);

    // Unlisted honours equivalents (DDA3020H, CSC4120H) satisfy major-core requirements
    const honoursPlanned = calculateCreditProgress(
      majorCore,
      new Set(["CSC4120H"]),
      new Set(["DDA3020H"]),
      20,
    );
    expect(honoursPlanned.completedCredits).toBe(3);
    expect(honoursPlanned.plannedCredits).toBe(3);
  });
});

describe("calculateProgramProgress", () => {
  it("caps each module's contribution to the overall degree total so excess electives cannot offset missing core", () => {
    const csePlan = MAJOR_PLANS.find((p) => p.id === "cse-2026")!;
    const allElectives = csePlan.courses
      .filter((c) => c.category === "major-elective")
      .map((c) => c.code);
    // 12 electives * 3 credits = 36 earned, but major-elective only requires 27
    expect(allElectives.length).toBe(12);

    const { summary, moduleStats } = calculateProgramProgress(
      [csePlan],
      new Set(allElectives),
      new Set(["CSC3001"]), // 3 planned in major-core
    );

    const electiveMod = moduleStats.find((m) => m.id === "major-elective")!;
    expect(electiveMod.doneCredits).toBe(36);
    expect(electiveMod.needCredits).toBe(0);
    expect(electiveMod.donePct).toBe(100);

    // Overall summary caps major-elective at 27, so remaining = 23 (school-package) + 20 (major-core) = 43
    expect(summary.targetCredits).toBe(70);
    expect(summary.completedCredits).toBe(27);
    expect(summary.plannedCredits).toBe(3);
    expect(summary.remainingCredits).toBe(43);
    expect(summary.remainingAfterPlanned).toBe(40);
  });

  it("prevents double-counting when the same course code appears across multiple requirement groups or plans", () => {
    const planA: ProgramPlan = {
      id: "test-major",
      name: "Test Major",
      type: "major",
      schemeCreditsRequired: 6,
      modules: [
        { id: "major-core", label: "Core", requiredCredits: 3 },
        { id: "major-elective", label: "Elective", requiredCredits: 3 },
      ],
      courses: [
        {
          code: "MAT1001",
          nameEn: "Calculus I",
          nameZh: "微积分(一)",
          credits: 3,
          category: "major-core",
        },
        {
          code: "MAT1001",
          nameEn: "Calculus I",
          nameZh: "微积分(一)",
          credits: 3,
          category: "major-elective",
        },
      ],
    };
    const planB: ProgramPlan = {
      id: "test-minor",
      name: "Test Minor",
      type: "minor",
      schemeCreditsRequired: 3,
      modules: [{ id: "minor-core", label: "Minor Core", requiredCredits: 3 }],
      courses: [
        {
          code: "MAT1001",
          nameEn: "Calculus I",
          nameZh: "微积分(一)",
          credits: 3,
          category: "minor-core",
        },
      ],
    };

    const { summary } = calculateProgramProgress([planA, planB], new Set(["MAT1001"]), new Set());
    expect(summary.completedCredits).toBe(3);
    expect(summary.remainingCredits).toBe(6);
  });

  it("caps excess planned credits at remaining module capacity and handles empty/none plans", () => {
    const noneMinor = MINOR_PLANS.find((p) => p.id === "none")!;
    const emptyResult = calculateProgramProgress([noneMinor], new Set(["CSC1001"]), new Set());
    expect(emptyResult.summary.completedCredits).toBe(0);
    expect(emptyResult.summary.targetCredits).toBe(1);
    expect(emptyResult.summary.remainingCredits).toBe(0);
    expect(emptyResult.moduleStats).toHaveLength(0);

    // URM minor-elective requires 9 credits; planning 12 credits of electives only contributes 9 to summary
    const urmMinor = MINOR_PLANS.find((p) => p.id === "urm-2023")!;
    const fourMinorElectives = urmMinor.courses
      .filter((c) => c.category === "minor-elective")
      .slice(0, 4)
      .map((c) => c.code);
    const { summary, moduleStats } = calculateProgramProgress(
      [urmMinor],
      new Set(),
      new Set(fourMinorElectives),
    );
    const minorElective = moduleStats.find((m) => m.id === "minor-elective")!;
    expect(minorElective.planCredits).toBe(12);
    expect(summary.plannedCredits).toBe(9);
    expect(summary.remainingAfterPlanned).toBe(9); // minor-core still needs 9
  });

  it("matches exempting courses in econ-biz-2026 and econ-sci-2026", () => {
    const econBiz = MAJOR_PLANS.find((p) => p.id === "econ-biz-2026")!;
    const bizRes = calculateProgramProgress([econBiz], new Set(["STA2001H"]), new Set());
    expect(bizRes.summary.completedCredits).toBe(3);

    const econSci = MAJOR_PLANS.find((p) => p.id === "econ-sci-2026")!;
    const sciRes = calculateProgramProgress(
      [econSci],
      new Set(["MAT1002", "STA2001H"]),
      new Set(["STA2002H"]),
    );
    expect(sciRes.summary.completedCredits).toBe(6);
    expect(sciRes.summary.plannedCredits).toBe(3);
  });
});

describe("getCourseProgressStatus", () => {
  it("handles direct matches, unlisted equivalents, and listed mutually-exclusive alternatives", () => {
    const csePlan = MAJOR_PLANS.find((p) => p.id === "cse-2026")!;
    const schoolPkg = csePlan.courses.filter((c) => c.category === "school-package");
    const schoolListed = new Set(schoolPkg.map((c) => normalizeCourseCode(c.code)));
    const csc1001 = schoolPkg.find((c) => c.code === "CSC1001")!;
    const csc1003 = schoolPkg.find((c) => c.code === "CSC1003")!;

    // When CSC1001 is completed and CSC1003 is planned, CSC1003 is not marked planned
    expect(
      getCourseProgressStatus(csc1001, new Set(["CSC1001"]), new Set(["CSC1003"]), schoolListed),
    ).toBe("completed");
    expect(
      getCourseProgressStatus(csc1003, new Set(["CSC1001"]), new Set(["CSC1003"]), schoolListed),
    ).toBe("none");

    // Unlisted equivalent DDA3020H marks DDA3020 as planned or completed
    const majorCore = csePlan.courses.filter((c) => c.category === "major-core");
    const coreListed = new Set(majorCore.map((c) => normalizeCourseCode(c.code)));
    const dda3020 = majorCore.find((c) => c.code === "DDA3020")!;
    expect(getCourseProgressStatus(dda3020, new Set(), new Set(["DDA3020H"]), coreListed)).toBe(
      "planned",
    );
    expect(getCourseProgressStatus(dda3020, new Set(["DDA3020H"]), new Set(), coreListed)).toBe(
      "completed",
    );
  });
});

describe("degree requirements data integrity invariants", () => {
  it("contains only curated plans with real course codes (no TODO placeholders)", () => {
    for (const plan of [...MAJOR_PLANS, ...MINOR_PLANS]) {
      expect(plan.courses.some((c) => c.code.startsWith("TODO-"))).toBe(false);
    }
  });

  it("enforces unique plan IDs, valid credits, valid module mappings, and no duplicate courses per plan", () => {
    const allPlans = [...MAJOR_PLANS, ...MINOR_PLANS];
    const planIds = new Set<string>();

    for (const plan of allPlans) {
      expect(plan.id.trim().length, "plan.id must be non-empty").toBeGreaterThan(0);
      expect(planIds.has(plan.id), `duplicate plan id: ${plan.id}`).toBe(false);
      planIds.add(plan.id);

      expect(Number.isFinite(plan.schemeCreditsRequired), plan.id).toBe(true);
      expect(plan.schemeCreditsRequired, plan.id).toBeGreaterThanOrEqual(0);

      const moduleIds = new Set<string>();
      let moduleRequiredSum = 0;
      for (const mod of plan.modules) {
        expect(moduleIds.has(mod.id), `${plan.id} duplicate module ${mod.id}`).toBe(false);
        moduleIds.add(mod.id);
        expect(Number.isFinite(mod.requiredCredits) && mod.requiredCredits > 0, mod.id).toBe(true);
        moduleRequiredSum += mod.requiredCredits;

        const modCourses = plan.courses.filter((c) => c.category === mod.id);
        expect(modCourses.length, `${plan.id}/${mod.id} must have courses`).toBeGreaterThan(0);
        const availCredits = modCourses.reduce((sum, c) => sum + c.credits, 0);
        expect(
          availCredits,
          `${plan.id}/${mod.id} available credits must meet requiredCredits`,
        ).toBeGreaterThanOrEqual(mod.requiredCredits);
      }

      expect(moduleRequiredSum, `${plan.id} module credits must sum to schemeCreditsRequired`).toBe(
        plan.schemeCreditsRequired,
      );

      const seenCodes = new Set<string>();
      for (const course of plan.courses) {
        const clean = normalizeCourseCode(course.code);
        expect(clean, `${plan.id} normalized code`).toBe(course.code);
        expect(seenCodes.has(clean), `${plan.id} duplicate course ${clean}`).toBe(false);
        seenCodes.add(clean);

        expect(Number.isFinite(course.credits) && course.credits > 0, `${plan.id}/${clean}`).toBe(
          true,
        );
        expect(moduleIds.has(course.category), `${plan.id}/${clean} invalid category`).toBe(true);
        expect(course.nameEn.trim().length, `${plan.id}/${clean} nameEn`).toBeGreaterThan(0);
        expect(course.nameZh.trim().length, `${plan.id}/${clean} nameZh`).toBeGreaterThan(0);
        expect(course.nameZh, `${plan.id}/${clean} Simplified Chinese`).not.toMatch(/[風學]/);

        if (course.equivalentCodes) {
          expect(
            course.equivalentCodes.length,
            `${plan.id}/${clean} equivalentCodes`,
          ).toBeGreaterThan(0);
          for (const eq of course.equivalentCodes) {
            const cleanEq = normalizeCourseCode(eq);
            expect(cleanEq, `${plan.id}/${clean} equivalentCode ${eq}`).toBe(eq);
            expect(cleanEq, `${plan.id}/${clean} self-equivalent`).not.toBe(clean);
          }
        }
      }
    }
  });

  it("ensures DEMO_PROGRESS_PRESET references valid plans and course codes", () => {
    const major = MAJOR_PLANS.find((p) => p.id === DEMO_PROGRESS_PRESET.majorId);
    const minor = MINOR_PLANS.find((p) => p.id === DEMO_PROGRESS_PRESET.minorId);
    expect(major).toBeDefined();
    expect(minor).toBeDefined();

    const validCodes = new Set(
      [...major!.courses, ...minor!.courses].map((c) => normalizeCourseCode(c.code)),
    );
    for (const code of DEMO_PROGRESS_PRESET.completedCodes) {
      expect(validCodes.has(normalizeCourseCode(code)), `preset code ${code}`).toBe(true);
    }
  });
});

describe("study scheme picker", () => {
  it("offers all curated plans and surfaces honest coverage scope", () => {
    render(<DegreeProgressPanel plannedCourseCodes={[]} />);
    const [major, minor] = screen.getAllByRole("combobox") as HTMLSelectElement[];
    expect(major!.options.length).toBe(MAJOR_PLANS.length);
    expect(minor!.options.length).toBe(MINOR_PLANS.length);
    expect(major!.options.length).toBeGreaterThan(0);

    const coverage = screen.getByTestId("degree-coverage-scope");
    expect(coverage.textContent).toContain(`${MAJOR_PLANS.length} 个主修方案`);
    expect(coverage.textContent).toContain("暂未收录");
  });

  it("uses Simplified Chinese UI copy and unified semantic theme tokens", () => {
    const { container } = render(<DegreeProgressPanel plannedCourseCodes={[]} />);
    expect(screen.getByText(/方案修读进度/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "一键载入示例档案" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "清空已修记录" })).toBeTruthy();
    expect(container.textContent).not.toContain("學分");
    expect(container.textContent).not.toContain("一鍵載入");
    expect(container.textContent).not.toContain("学習");
    expect(container.innerHTML).not.toMatch(/\b(slate|indigo|amber|emerald)-\d+\b/);

    // Verify expand/collapse all modules toggle works
    const toggleAll = screen.getByRole("button", { name: /全部收起/ });
    fireEvent.click(toggleAll);
    expect(screen.getByRole("button", { name: /全部展开/ })).toBeTruthy();
  });

  it("reflects unlisted equivalent planned courses and avoids double-counting mutually-exclusive courses in the UI", () => {
    localStorage.clear();
    render(<DegreeProgressPanel plannedCourseCodes={["DDA3020H"]} />);

    // DDA3020H in timetable should credit +3 planned units for DDA3020
    const liveRegion = screen.getByTestId("degree-live-region");
    expect(liveRegion.textContent).toContain("本学期拟选 3 学分");
    const dda3020Button = screen.getByRole("button", { name: /DDA3020/ });
    expect(dda3020Button.textContent).toContain("拟选");

    // Clicking both CSC1001 and CSC1003 (二选一) should count 3 completed credits, not 6
    fireEvent.click(screen.getByRole("button", { name: /^CSC1001\b/ }));
    expect(liveRegion.textContent).toContain("已修 3 / 70 学分");
    fireEvent.click(screen.getByRole("button", { name: /^CSC1003\b/ }));
    expect(liveRegion.textContent).toContain("已修 3 / 70 学分");
  });
});

describe("requirement filtering, enrichment, and remaining summary helpers", () => {
  it("enriches module stats with course counts, equivalent hints, and filter counts", () => {
    const csePlan = MAJOR_PLANS.find((p) => p.id === "cse-2026")!;
    const completed = new Set(["CSC1001", "MAT1001", "CSC3001"]);
    const planned = new Set(["DDA3020H"]);

    const { moduleStats } = calculateProgramProgress([csePlan], completed, planned);
    const enriched = enrichModuleStats(moduleStats, completed, planned);
    const schoolPkg = enriched.find((m) => m.id === "school-package")!;
    const majorCore = enriched.find((m) => m.id === "major-core")!;

    expect(schoolPkg.completedCount).toBe(2);
    expect(schoolPkg.remainingAfterPlanned).toBe(17);
    expect(schoolPkg.completionPct).toBe(Math.round((6 / 23) * 100));

    // STA2001H has equivalentCodes: ["STA2001"] and no note -> exposes equivalentLabel
    const sta2001H = schoolPkg.courseEntries.find((e) => e.course.code === "STA2001H")!;
    expect(sta2001H.equivalentLabel).toBe("等效 STA2001");
    // STA2001 already mentions STA2001H in note -> no redundant equivalentLabel
    const sta2001 = schoolPkg.courseEntries.find((e) => e.course.code === "STA2001")!;
    expect(sta2001.equivalentLabel).toBeNull();

    // DDA3020H planned counts as planned for DDA3020
    expect(majorCore.plannedCount).toBe(1);
    expect(majorCore.remainingAfterPlanned).toBe(14);

    const counts = getRequirementFilterCounts(enriched);
    expect(counts.all).toBe(csePlan.courses.length);
    expect(counts.completed).toBe(3);
    expect(counts.remaining).toBe(csePlan.courses.length - 3);
    expect(counts.remainingModules).toBe(3);
    expect(counts.completedModules).toBe(2);
  });

  it("filters modules by all, remaining, and completed without hiding planned courses in remaining", () => {
    const csePlan = MAJOR_PLANS.find((p) => p.id === "cse-2026")!;
    const allElectives = csePlan.courses
      .filter((c) => c.category === "major-elective")
      .slice(0, 9) // 9 * 3 = 27 credits -> satisfies major-elective completely
      .map((c) => c.code);
    const completed = new Set(allElectives);
    const planned = new Set(["CSC3001"]);

    const { moduleStats } = calculateProgramProgress([csePlan], completed, planned);
    const enriched = enrichModuleStats(moduleStats, completed, planned);

    const remainingMods = filterModuleProgress(enriched, "remaining");
    expect(remainingMods.map((m) => m.id)).toEqual(["school-package", "major-core"]);
    const coreMod = remainingMods.find((m) => m.id === "major-core")!;
    expect(coreMod.visibleCourses.some((e) => e.course.code === "CSC3001")).toBe(true);

    const completedMods = filterModuleProgress(enriched, "completed");
    expect(completedMods.map((m) => m.id)).toEqual(["major-elective"]);
    expect(completedMods[0]!.visibleCourses).toHaveLength(9);
  });

  it("builds and formats remaining requirement summaries for both unmet and completed states", () => {
    const csePlan = MAJOR_PLANS.find((p) => p.id === "cse-2026")!;
    const completed = new Set(["CSC1001", "MAT1001"]);
    const planned = new Set(["CSC3001"]);
    const { summary, moduleStats } = calculateProgramProgress([csePlan], completed, planned);
    const enriched = enrichModuleStats(moduleStats, completed, planned);

    const breakdown = buildRemainingPlanSummary([csePlan], summary, enriched);
    expect(breakdown.remainingModules).toHaveLength(3);
    const text = formatRemainingSummaryText(breakdown);
    expect(text).toContain("培养方案待修清单");
    expect(text).toContain("本学期拟选 +3 学分");
    expect(text).toContain("规则：");
    expect(text).toContain("待选参考：");

    const allCompletedCodes = new Set(csePlan.courses.map((c) => c.code));
    const fullResult = calculateProgramProgress([csePlan], allCompletedCodes, new Set());
    const fullEnriched = enrichModuleStats(fullResult.moduleStats, allCompletedCodes, new Set());
    const fullBreakdown = buildRemainingPlanSummary([csePlan], fullResult.summary, fullEnriched);
    expect(fullBreakdown.remainingModules).toHaveLength(0);
    expect(formatRemainingSummaryText(fullBreakdown)).toContain("所选方案学分要求已全部满足");
  });
});

describe("DegreeProgressPanel upgraded filter, summary breakdown, and accessibility", () => {
  it("supports All / Remaining / Completed quick-filter switching, keyboard navigation, and empty-state reset", () => {
    localStorage.clear();
    render(<DegreeProgressPanel plannedCourseCodes={["CSC3001"]} />);

    const filterGroup = screen.getByRole("group", { name: "课程修读状态筛选" });
    const allBtn = within(filterGroup).getByRole("button", { name: /^全部/ });
    const remainingBtn = within(filterGroup).getByRole("button", { name: /^待修/ });
    const completedBtn = within(filterGroup).getByRole("button", { name: /^已修/ });

    expect(allBtn.getAttribute("aria-pressed")).toBe("true");
    expect(remainingBtn.getAttribute("aria-pressed")).toBe("false");
    expect(completedBtn.getAttribute("aria-pressed")).toBe("false");

    // Switching to Completed with 0 completed courses shows empty state with reset action
    fireEvent.click(completedBtn);
    expect(completedBtn.getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByTestId("degree-filter-empty")).toBeTruthy();
    expect(screen.getByTestId("degree-action-live-region").textContent).toContain("已修");

    fireEvent.click(screen.getByRole("button", { name: "查看全部课程" }));
    expect(allBtn.getAttribute("aria-pressed")).toBe("true");

    // Keyboard ArrowRight / ArrowLeft / End / Home navigation across filter controls
    allBtn.focus();
    fireEvent.keyDown(allBtn, { key: "ArrowRight" });
    expect(document.activeElement).toBe(remainingBtn);
    expect(remainingBtn.getAttribute("aria-pressed")).toBe("true");

    fireEvent.keyDown(remainingBtn, { key: "End" });
    expect(document.activeElement).toBe(completedBtn);
    expect(completedBtn.getAttribute("aria-pressed")).toBe("true");

    fireEvent.keyDown(completedBtn, { key: "Home" });
    expect(document.activeElement).toBe(allBtn);
    expect(allBtn.getAttribute("aria-pressed")).toBe("true");

    // Mark CSC1001 completed and verify Remaining hides it while Completed shows only it
    fireEvent.click(screen.getByRole("button", { name: /^CSC1001\b/ }));
    fireEvent.click(remainingBtn);
    expect(screen.queryByRole("button", { name: /^CSC1001\b/ })).toBeNull();
    expect(screen.getByRole("button", { name: /^CSC3001\b/ })).toBeTruthy();

    fireEvent.click(completedBtn);
    expect(screen.getByRole("button", { name: /^CSC1001\b/ })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^CSC3001\b/ })).toBeNull();
  });

  it("displays per-category credit summaries, highlighted rule hints, course notes, and aria-controls", () => {
    localStorage.clear();
    render(<DegreeProgressPanel plannedCourseCodes={["CSC3001"]} />);

    const schoolModule = screen.getByTestId("degree-module-school-package");
    expect(schoolModule.textContent).toContain("已修");
    expect(schoolModule.textContent).toContain("拟选");
    expect(schoolModule.textContent).toContain("待修");
    expect(schoolModule.textContent).toContain("规则提示：");
    // Course note & equivalent hint are visibly rendered
    expect(within(schoolModule).getByText("与 CSC1003 二选一")).toBeTruthy();
    expect(within(schoolModule).getByText("等效 STA2001")).toBeTruthy();

    const toggleBtn = within(schoolModule).getByRole("button", { name: /收起.*School Package/ });
    expect(toggleBtn.getAttribute("aria-expanded")).toBe("true");
    expect(toggleBtn.getAttribute("aria-controls")).toBe("degree-module-panel-school-package");
  });

  it("renders remaining planning breakdown and copies formatted summary to clipboard with live announcement", async () => {
    localStorage.clear();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });

    render(<DegreeProgressPanel plannedCourseCodes={["CSC3001"]} />);

    const summaryCard = screen.getByTestId("remaining-plan-summary");
    expect(summaryCard.textContent).toContain("待修规划摘要");
    expect(summaryCard.textContent).toContain("本学期已拟选 +3 学分");

    const copyBtn = within(summaryCard).getByRole("button", { name: "复制待修清单" });
    await act(async () => {
      fireEvent.click(copyBtn);
    });

    expect(writeText).toHaveBeenCalledTimes(1);
    const copiedText = writeText.mock.calls[0]?.[0] as string;
    expect(copiedText).toContain("培养方案待修清单");
    expect(copiedText).toContain("本学期拟选 +3 学分");

    await waitFor(() => {
      expect(within(summaryCard).getByRole("button", { name: "已复制清单" })).toBeTruthy();
      expect(screen.getByTestId("degree-action-live-region").textContent).toContain(
        "已复制待修学分清单",
      );
    });
  });

  it("memoizes degree progress calculation and module enrichment across filter and collapse toggles", () => {
    localStorage.clear();
    vi.mocked(calculateProgramProgress).mockClear();
    vi.mocked(enrichModuleStats).mockClear();

    render(<DegreeProgressPanel plannedCourseCodes={["CSC3001"]} />);

    expect(calculateProgramProgress).toHaveBeenCalledTimes(1);
    expect(enrichModuleStats).toHaveBeenCalledTimes(1);

    // Toggling filters and expanding/collapsing modules must not recompute progress or enrichment
    const filterGroup = screen.getByRole("group", { name: "课程修读状态筛选" });
    fireEvent.click(within(filterGroup).getByRole("button", { name: /^待修/ }));
    fireEvent.click(within(filterGroup).getByRole("button", { name: /^已修/ }));
    fireEvent.click(within(filterGroup).getByRole("button", { name: /^全部/ }));
    fireEvent.click(screen.getByRole("button", { name: /全部收起/ }));
    fireEvent.click(screen.getByRole("button", { name: /全部展开/ }));

    expect(calculateProgramProgress).toHaveBeenCalledTimes(1);
    expect(enrichModuleStats).toHaveBeenCalledTimes(1);

    // Changing actual completed state should recompute once
    fireEvent.click(screen.getByRole("button", { name: /^CSC1001\b/ }));
    expect(calculateProgramProgress).toHaveBeenCalledTimes(2);
    expect(enrichModuleStats).toHaveBeenCalledTimes(2);
  });
});

describe("DegreeProgressPanel accuracy and destructive safeguards", () => {
  it("always displays unmatched planned courses even when other planned courses match", () => {
    localStorage.clear();
    render(<DegreeProgressPanel plannedCourseCodes={["CSC3001", "GEA2000", "CHI1000"]} />);

    // CSC3001 matches CSE (+3 planned credits) while GEA2000 and CHI1000 are still surfaced clearly
    expect(screen.getByTestId("degree-live-region").textContent).toContain("本学期拟选 3 学分");
    const unmatched = screen.getByTestId("unmatched-planned-courses");
    expect(unmatched.textContent).toContain("2 门课程未在所选方案内列出");
    expect(unmatched.textContent).toContain("GEA2000");
    expect(unmatched.textContent).toContain("CHI1000");
    expect(unmatched.textContent).not.toContain("CSC3001");
  });

  it("does not mark a module complete from raw credits alone when ruleHint constraints are unsatisfied", () => {
    localStorage.clear();
    render(<DegreeProgressPanel plannedCourseCodes={[]} />);

    // Switch minor to URM (2023-24+)
    const [, minorSelect] = screen.getAllByRole("combobox") as HTMLSelectElement[];
    fireEvent.change(minorSelect!, { target: { value: "urm-2023" } });

    const clickCourseInModule = (moduleTestId: string, code: string) => {
      const mod = screen.getByTestId(moduleTestId);
      const btn = within(mod)
        .getByText(new RegExp(`^${code}\\b`))
        .closest("button");
      expect(btn).toBeTruthy();
      fireEvent.click(btn!);
    };

    // Check three 2000-level minor electives = 9/9 credits, violating 3000+ and 4000-level rules
    clickCourseInModule("degree-module-minor-elective", "GEB2503");
    clickCourseInModule("degree-module-minor-elective", "GEC2111");
    clickCourseInModule("degree-module-minor-elective", "GEC2114");

    const badge = screen.getByTestId("degree-module-badge-minor-elective");
    expect(badge.textContent).toContain("学分已满 · 规则未满足");
    expect(screen.getByTestId("degree-module-unmet-rules-minor-elective").textContent).toContain(
      "4000 程度课程不少于 3 学分",
    );

    // Module must stay visible under the "待修" filter until rules are satisfied
    const filterGroup = screen.getByRole("group", { name: "课程修读状态筛选" });
    fireEvent.click(within(filterGroup).getByRole("button", { name: /^待修/ }));
    expect(screen.getByTestId("degree-module-minor-elective")).toBeTruthy();

    // Replace two 2000-level courses with a 3000-level and 4000-level course
    fireEvent.click(within(filterGroup).getByRole("button", { name: /^全部/ }));
    clickCourseInModule("degree-module-minor-elective", "GEC2111");
    clickCourseInModule("degree-module-minor-elective", "GEC2114");
    clickCourseInModule("degree-module-minor-elective", "GEB3201");
    clickCourseInModule("degree-module-minor-elective", "URM4010");

    expect(screen.getByTestId("degree-module-badge-minor-elective").textContent).toContain(
      "已达修读要求",
    );
  });

  it("disables Clear when empty and protects both Clear and Load Demo Preset with confirmation and undo toast", () => {
    localStorage.clear();
    toast.dismiss();
    render(
      <>
        <DegreeProgressPanel plannedCourseCodes={[]} />
        <Toaster />
      </>,
    );

    const clearBtn = screen.getByText("清空已修记录").closest("button") as HTMLButtonElement;
    const demoBtn = screen.getByText("一键载入示例档案").closest("button") as HTMLButtonElement;
    expect(clearBtn.disabled).toBe(true);

    // Mark a course completed -> Clear becomes enabled
    const schoolGrid = document.getElementById("degree-module-panel-school-package")!;
    fireEvent.click(
      within(schoolGrid)
        .getByText(/^CSC1001\b/)
        .closest("button")!,
    );
    expect(clearBtn.disabled).toBe(false);
    expect(screen.getByTestId("degree-live-region").textContent).toContain("已修 3 / 70 学分");

    // Clicking Load Demo Preset with existing progress asks for confirmation instead of overwriting immediately
    fireEvent.click(demoBtn);
    const demoConfirm = screen.getByTestId("degree-confirm-bar");
    expect(demoConfirm.textContent).toContain("1 门已修记录");
    expect(screen.getByTestId("degree-live-region").textContent).toContain("已修 3 / 70 学分");

    // Cancelling keeps user's progress intact
    fireEvent.click(within(demoConfirm).getByText("取消").closest("button")!);
    expect(screen.queryByTestId("degree-confirm-bar")).toBeNull();
    expect(screen.getByTestId("degree-live-region").textContent).toContain("已修 3 / 70 学分");

    // Confirming Load Demo Preset replaces state and emits an undo toast restoring previous major/minor/courses
    fireEvent.click(demoBtn);
    fireEvent.click(
      within(screen.getByTestId("degree-confirm-bar")).getByText("确认载入示例").closest("button")!,
    );
    const [majorSelect, minorSelect] = screen.getAllByRole("combobox") as HTMLSelectElement[];
    expect(majorSelect!.value).toBe(DEMO_PROGRESS_PRESET.majorId);
    expect(minorSelect!.value).toBe(DEMO_PROGRESS_PRESET.minorId);

    fireEvent.click(screen.getByText("撤销").closest("button")!);
    expect(majorSelect!.value).toBe("cse-2026");
    expect(minorSelect!.value).toBe("none");
    expect(screen.getByTestId("degree-live-region").textContent).toContain("已修 3 / 70 学分");

    // Clicking Clear requires confirmation, clears on confirm, and restores via undo toast
    fireEvent.click(clearBtn);
    const clearConfirm = screen.getByTestId("degree-confirm-bar");
    expect(clearConfirm.textContent).toContain("确认清空");
    fireEvent.click(within(clearConfirm).getByText("确认清空").closest("button")!);
    expect(screen.getByTestId("degree-live-region").textContent).toContain("已修 0 / 70 学分");
    expect(clearBtn.disabled).toBe(true);

    fireEvent.click(screen.getByText("撤销").closest("button")!);
    expect(screen.getByTestId("degree-live-region").textContent).toContain("已修 3 / 70 学分");
    expect(clearBtn.disabled).toBe(false);

    toast.dismiss();
  });
});
