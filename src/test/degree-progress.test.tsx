import fs from "node:fs";
import path from "node:path";

import { fireEvent, render, screen } from "@testing-library/react";
import { lazy, Suspense } from "react";
import { describe, expect, it } from "vitest";

import { DegreeProgressPanel } from "@/components/DegreeProgressPanel";
import { calculateCreditProgress } from "@/lib/degreeProgress";
import {
  isCompletePlan,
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
});

describe("study scheme picker", () => {
  it("excludes placeholder plans and TODO courses from runtime exports", () => {
    expect(MAJOR_PLANS.length).toBeGreaterThan(0);
    expect(MINOR_PLANS.length).toBeGreaterThan(0);

    for (const plan of [...MAJOR_PLANS, ...MINOR_PLANS]) {
      expect(plan.placeholder, plan.id).not.toBe(true);
      expect(
        plan.courses.some((course) => course.code.startsWith("TODO-")),
        plan.id,
      ).toBe(false);
    }
  });

  it("rejects placeholder and TODO plans via isCompletePlan", () => {
    const flaggedPlaceholder: ProgramPlan = {
      id: "placeholder-flag",
      name: "Flagged Placeholder",
      type: "major",
      placeholder: true,
      schemeCreditsRequired: 70,
      modules: [],
      courses: [
        {
          code: "CSC1001",
          nameEn: "Intro",
          nameZh: "導論",
          credits: 3,
          category: "major-core",
        },
      ],
    };

    const todoCoursePlan: ProgramPlan = {
      id: "todo-course",
      name: "Todo Course Plan",
      type: "minor",
      schemeCreditsRequired: 18,
      modules: [],
      courses: [
        {
          code: "TODO-1",
          nameEn: "Pending",
          nameZh: "待補充",
          credits: 3,
          category: "minor-elective",
        },
      ],
    };

    expect(isCompletePlan(flaggedPlaceholder)).toBe(false);
    expect(isCompletePlan(todoCoursePlan)).toBe(false);
    expect(isCompletePlan(MAJOR_PLANS[0]!)).toBe(true);
    expect(isCompletePlan(MINOR_PLANS[0]!)).toBe(true);
  });

  it("only offers plans that carry real course data", () => {
    render(<DegreeProgressPanel plannedCourseCodes={[]} />);
    const [major, minor] = screen.getAllByRole("combobox") as HTMLSelectElement[];
    expect(MAJOR_PLANS.every((plan) => plan.placeholder !== true)).toBe(true);
    expect(MINOR_PLANS.every((plan) => plan.placeholder !== true)).toBe(true);
    expect(major!.options.length).toBe(MAJOR_PLANS.length);
    expect(minor!.options.length).toBe(MINOR_PLANS.length);
    expect(major!.options.length).toBeGreaterThan(0);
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

  it("lazy-loads DegreeProgressPanel on the / route without static imports", async () => {
    const indexRouteSource = fs.readFileSync(
      path.resolve(process.cwd(), "src/routes/index.tsx"),
      "utf-8",
    );
    expect(indexRouteSource).not.toMatch(
      /^import\s+.*from\s+["']@\/components\/DegreeProgressPanel["']/m,
    );
    expect(indexRouteSource).not.toMatch(/^import\s+.*from\s+["']@\/lib\/degreeRequirements["']/m);
    expect(indexRouteSource).toContain('import("@/components/DegreeProgressPanel")');
    expect(indexRouteSource).toContain("<Suspense");

    const LazyPanel = lazy(() =>
      import("@/components/DegreeProgressPanel").then((module) => ({
        default: module.DegreeProgressPanel,
      })),
    );

    render(
      <Suspense fallback={<div role="status">Loading degree progress</div>}>
        <LazyPanel plannedCourseCodes={[]} />
      </Suspense>,
    );

    const comboboxes = await screen.findAllByRole("combobox");
    expect(comboboxes).toHaveLength(2);
  });

  it("excludes placeholder plan data from built client route chunks when present", () => {
    const assetsDir = path.resolve(process.cwd(), ".output/public/assets");
    if (!fs.existsSync(assetsDir)) {
      return;
    }

    const assetFiles = fs.readdirSync(assetsDir);
    const routeChunks = assetFiles.filter((file) => /^routes-.*\.js$/.test(file));
    const panelChunks = assetFiles.filter((file) => /^DegreeProgressPanel-.*\.js$/.test(file));

    expect(routeChunks.length).toBeGreaterThan(0);
    expect(panelChunks.length).toBeGreaterThan(0);

    for (const file of routeChunks) {
      const content = fs.readFileSync(path.join(assetsDir, file), "utf-8");
      expect(content).not.toContain("cuhksz_timetable_degree_progress_v2");
      expect(content).not.toContain("TODO-");
      expect(content).not.toContain("placeholder:!0");
    }

    for (const file of panelChunks) {
      const content = fs.readFileSync(path.join(assetsDir, file), "utf-8");
      expect(content).not.toMatch(/TODO-\d+/);
      expect(content).not.toContain("placeholder:!0");
      expect(content).not.toContain("待補充課程模組");
    }
  });
});
