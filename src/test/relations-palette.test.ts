import { describe, expect, it } from "vitest";
import { COURSES } from "@/lib/schedule/courses";
import {
  DARK_TEXT_COLOR,
  FALLBACK_PRESET,
  LIGHT_TEXT_COLOR,
  PRESETS,
  PURE_DARK_TEXT_COLOR,
  WCAG_AA_LARGE_CONTRAST,
  WCAG_AA_NORMAL_CONTRAST,
  getAccessibleTextColor,
  getContrastRatio,
  isHexColor,
  meetsWcagAA,
  normalizeHexColor,
  pickNextPreset,
  presetAt,
  relativeLuminance,
  resolveCourseColors,
} from "@/lib/schedule/palette";
import {
  CURATED_EXCLUSIONS,
  applyCuratedRelations,
  areCoursesMutuallyExclusive,
  buildCourseRelationIndex,
  getCourseExclusions,
  getCoursePrerequisites,
  getCourseRelationIndex,
  getCourseRelations,
  invalidateCourseRelationIndex,
  normalizeCourseCode,
} from "@/lib/schedule/relations";
import type { Course } from "@/lib/schedule/types";

function makeCourse(
  code: string,
  overrides: Partial<Pick<Course, "exclusions" | "prerequisites">> = {},
): Course {
  return {
    code,
    name: `${code} Course`,
    credits: 3,
    language: "English",
    quota: 60,
    school: "SDS",
    level: "UG",
    terms: ["FALL"],
    prerequisites: overrides.prerequisites ? [...overrides.prerequisites] : [],
    exclusions: overrides.exclusions ? [...overrides.exclusions] : [],
    note: "",
    sections: [],
  };
}

describe("schedule/relations", () => {
  it("normalizes course codes safely and rejects empty or malformed values", () => {
    expect(normalizeCourseCode("  csc1001 ")).toBe("CSC1001");
    expect(normalizeCourseCode("STA2001H")).toBe("STA2001H");
    expect(normalizeCourseCode("")).toBe("");
    expect(normalizeCourseCode("   \t\n ")).toBe("");
    expect(normalizeCourseCode(null as unknown as string)).toBe("");
    expect(normalizeCourseCode(undefined as unknown as string)).toBe("");
  });

  it("applies curated exclusions symmetrically, idempotently, and skips missing courses", () => {
    const fixtures = [
      makeCourse("CSC1001"),
      makeCourse("CSC1003"),
      makeCourse("STA2001"), // partner STA2001H intentionally absent
    ];

    applyCuratedRelations(fixtures);
    applyCuratedRelations(fixtures); // idempotent second call

    expect(fixtures[0]?.exclusions).toEqual(["CSC1003"]);
    expect(fixtures[1]?.exclusions).toEqual(["CSC1001"]);
    expect(fixtures[2]?.exclusions).toEqual([]);
  });

  it("exposes curated exclusions on the real COURSES catalog via memoized lookups", () => {
    for (const [left, right] of CURATED_EXCLUSIONS) {
      expect(getCourseExclusions(COURSES, left)).toContain(right);
      expect(getCourseExclusions(COURSES, right)).toContain(left);
      expect(areCoursesMutuallyExclusive(COURSES, left, right)).toBe(true);
      expect(areCoursesMutuallyExclusive(COURSES, right.toLowerCase(), ` ${left} `)).toBe(true);
    }
  });

  it("deduplicates, strips self-references, and sorts exclusions and prerequisites deterministically", () => {
    const fixtures = [
      makeCourse("CSC2001", {
        exclusions: [" csc2002 ", "CSC2001", "", "   ", "CSC2002", "AAA1000"],
        prerequisites: ["CSC1002", "csc1001", "CSC2001", "CSC1001", ""],
      }),
      makeCourse("CSC2002", {
        exclusions: ["CSC2001", "CSC2002"],
        prerequisites: ["CSC1001"],
      }),
      makeCourse("AAA1000"),
    ];

    expect(getCourseExclusions(fixtures, "CSC2001")).toEqual(["AAA1000", "CSC2002"]);
    expect(getCourseExclusions(fixtures, "AAA1000")).toEqual(["CSC2001"]);
    expect(getCoursePrerequisites(fixtures, "CSC2001")).toEqual(["CSC1001", "CSC1002"]);

    const relations = getCourseRelations(fixtures, " csc2001 ");
    expect(relations).toEqual({
      code: "CSC2001",
      exclusions: ["AAA1000", "CSC2002"],
      prerequisites: ["CSC1001", "CSC1002"],
    });
    expect(areCoursesMutuallyExclusive(fixtures, "CSC2001", "CSC2001")).toBe(false);
    expect(areCoursesMutuallyExclusive(fixtures, "CSC2001", "AAA1000")).toBe(true);
    expect(getCourseRelationIndex(fixtures).hasPrerequisite("CSC2001", "CSC1001")).toBe(true);
    expect(getCourseRelationIndex(fixtures).hasPrerequisite("CSC2001", "CSC2001")).toBe(false);
  });

  it("handles unknown, empty, and malformed query codes safely", () => {
    const fixtures = [makeCourse("CSC1001", { exclusions: ["CSC1003"] }), makeCourse("CSC1003")];

    expect(getCourseExclusions(fixtures, "UNKNOWN9999")).toEqual([]);
    expect(getCourseExclusions(fixtures, "")).toEqual([]);
    expect(getCourseExclusions(fixtures, "   ")).toEqual([]);
    expect(getCoursePrerequisites(fixtures, "UNKNOWN9999")).toEqual([]);
    expect(getCourseRelations(fixtures, "")).toEqual({
      code: "",
      exclusions: [],
      prerequisites: [],
    });
    expect(areCoursesMutuallyExclusive(fixtures, "", "CSC1001")).toBe(false);
    expect(areCoursesMutuallyExclusive(fixtures, "CSC1001", "UNKNOWN9999")).toBe(false);
  });

  it("supports both Course[] and ReadonlyMap<string, Course> lookups identically", () => {
    const list = [
      makeCourse("DDA3020", { exclusions: ["DDA3020H"], prerequisites: ["STA2001"] }),
      makeCourse("DDA3020H", { prerequisites: ["STA2001H"] }),
    ];
    const map = new Map<string, Course>(list.map((c) => [c.code, c]));

    expect(getCourseRelations(list, "DDA3020")).toEqual(getCourseRelations(map, "DDA3020"));
    expect(getCourseRelations(list, "DDA3020H")).toEqual(getCourseRelations(map, "DDA3020H"));
    expect(areCoursesMutuallyExclusive(map, "DDA3020", "DDA3020H")).toBe(true);
  });

  it("memoizes CourseRelationIndex per catalog reference and invalidates when mutated", () => {
    const catalogA = [makeCourse("CSC1001"), makeCourse("CSC1003")];
    const catalogB = [makeCourse("CSC1001"), makeCourse("CSC1003")];

    const indexA1 = getCourseRelationIndex(catalogA);
    const indexA2 = getCourseRelationIndex(catalogA);
    const indexB = getCourseRelationIndex(catalogB);

    expect(indexA1).toBe(indexA2);
    expect(indexA1).not.toBe(indexB);
    expect(getCourseExclusions(catalogA, "CSC1001")).toEqual([]);

    // applyCuratedRelations mutates catalogA and invalidates its cached index.
    applyCuratedRelations(catalogA);
    const indexA3 = getCourseRelationIndex(catalogA);
    expect(indexA3).not.toBe(indexA1);
    expect(getCourseExclusions(catalogA, "CSC1001")).toEqual(["CSC1003"]);
    expect(getCourseExclusions(catalogB, "CSC1001")).toEqual([]);

    // Explicit invalidation forces a fresh index build.
    invalidateCourseRelationIndex(catalogA);
    expect(getCourseRelationIndex(catalogA)).not.toBe(indexA3);

    // Direct build always produces a fresh, consistent index.
    const standalone = buildCourseRelationIndex(catalogA);
    expect(standalone.getExclusions("CSC1001")).toEqual(["CSC1003"]);
  });

  it("merges duplicate course entries without duplicating relation targets", () => {
    const fixtures = [
      makeCourse("MAT1001", { exclusions: ["MAT1002"], prerequisites: ["PRE1"] }),
      makeCourse("mat1001", {
        exclusions: ["MAT1002", "MAT1003"],
        prerequisites: ["PRE1", "PRE2"],
      }),
      makeCourse("MAT1002"),
      makeCourse("MAT1003"),
    ];

    expect(getCourseExclusions(fixtures, "MAT1001")).toEqual(["MAT1002", "MAT1003"]);
    expect(getCoursePrerequisites(fixtures, "MAT1001")).toEqual(["PRE1", "PRE2"]);
  });
});

describe("schedule/palette", () => {
  it("preserves palette integrity and ensures every preset satisfies WCAG 2.2 AA contrast", () => {
    expect(PRESETS.length).toBeGreaterThanOrEqual(8);
    expect(isHexColor(FALLBACK_PRESET.bg)).toBe(true);
    expect(isHexColor(FALLBACK_PRESET.fg)).toBe(true);
    expect(meetsWcagAA(FALLBACK_PRESET.fg, FALLBACK_PRESET.bg)).toBe(true);

    const names = new Set<string>();
    const backgrounds = new Set<string>();

    for (const preset of PRESETS) {
      expect(preset.name.trim().length).toBeGreaterThan(0);
      expect(isHexColor(preset.bg)).toBe(true);
      expect(isHexColor(preset.fg)).toBe(true);
      names.add(preset.name);
      backgrounds.add(preset.bg.toLowerCase());

      const ratio = getContrastRatio(preset.fg, preset.bg);
      expect(ratio).not.toBeNull();
      expect(ratio!).toBeGreaterThanOrEqual(WCAG_AA_NORMAL_CONTRAST);
      expect(meetsWcagAA(preset.fg, preset.bg)).toBe(true);
    }

    expect(names.size).toBe(PRESETS.length);
    expect(backgrounds.size).toBe(PRESETS.length);
  });

  it("handles presetAt wrap-around deterministically for positive, negative, and invalid indices", () => {
    expect(presetAt(0)).toEqual(PRESETS[0]);
    expect(presetAt(PRESETS.length)).toEqual(PRESETS[0]);
    expect(presetAt(PRESETS.length + 3)).toEqual(PRESETS[3]);
    expect(presetAt(-1)).toEqual(PRESETS[PRESETS.length - 1]);
    expect(presetAt(-PRESETS.length)).toEqual(PRESETS[0]);
    expect(presetAt(2.9)).toEqual(PRESETS[2]);
    expect(presetAt(Number.NaN)).toEqual(FALLBACK_PRESET);
    expect(presetAt(Number.POSITIVE_INFINITY)).toEqual(FALLBACK_PRESET);
    expect(presetAt(Number.NEGATIVE_INFINITY)).toEqual(FALLBACK_PRESET);
  });

  it("validates and normalizes hex colors safely", () => {
    expect(isHexColor("#2f6f5e")).toBe(true);
    expect(isHexColor("#ABCDEF")).toBe(true);
    expect(isHexColor("#fff")).toBe(false);
    expect(isHexColor("2f6f5e")).toBe(false);
    expect(isHexColor("#gggggg")).toBe(false);
    expect(isHexColor("")).toBe(false);
    expect(isHexColor(null as unknown as string)).toBe(false);

    expect(normalizeHexColor(" #2F6F5E ")).toBe("#2f6f5e");
    expect(normalizeHexColor("#zzzzzz")).toBeNull();
    expect(normalizeHexColor("")).toBeNull();
  });

  it("picks unused presets first and minimizes collisions when cycling past palette size", () => {
    // Empty or invalid inputs fall back to the first preset deterministically.
    expect(pickNextPreset()).toEqual(PRESETS[0]);
    expect(pickNextPreset([])).toEqual(PRESETS[0]);
    expect(pickNextPreset(["", "invalid", null, undefined])).toEqual(PRESETS[0]);

    // Case-insensitive collision avoidance: skips already-used presets.
    expect(pickNextPreset([PRESETS[0]!.bg.toUpperCase()])).toEqual(PRESETS[1]);
    expect(pickNextPreset([PRESETS[0]!.bg, PRESETS[2]!.bg])).toEqual(PRESETS[1]);

    // Filling all presets sequentially yields every distinct preset once before repeating.
    const used: string[] = [];
    for (let i = 0; i < PRESETS.length; i += 1) {
      const picked = pickNextPreset(used, i);
      expect(picked).toEqual(PRESETS[i]);
      used.push(picked.bg);
    }

    // Once all presets are used once, cycling wraps deterministically by fallbackIndex.
    expect(pickNextPreset(used, 0)).toEqual(PRESETS[0]);
    expect(pickNextPreset(used, 3)).toEqual(PRESETS[3]);

    // When some presets are used more than others, picks the least-used preset to minimize collisions.
    const imbalanced = [...used, PRESETS[0]!.bg, PRESETS[1]!.bg];
    expect(pickNextPreset(imbalanced, 0)).toEqual(PRESETS[2]);
  });

  it("computes WCAG 2.2 luminance and contrast ratios accurately", () => {
    expect(relativeLuminance("#000000")).toBeCloseTo(0, 5);
    expect(relativeLuminance("#ffffff")).toBeCloseTo(1, 5);
    expect(relativeLuminance("not-a-color")).toBeNull();

    expect(getContrastRatio("#ffffff", "#000000")).toBeCloseTo(21, 5);
    expect(getContrastRatio("#2f6f5e", "#2f6f5e")).toBeCloseTo(1, 5);
    expect(getContrastRatio("#ffffff", "bad")).toBeNull();

    // Large text threshold (3.0) vs normal text threshold (4.5).
    expect(WCAG_AA_LARGE_CONTRAST).toBe(3.0);
    expect(WCAG_AA_NORMAL_CONTRAST).toBe(4.5);
    // #767676 on #ffffff is ~4.54:1 (passes both); #8f8f8f on #ffffff is ~3.26:1 (large only).
    expect(meetsWcagAA("#767676", "#ffffff")).toBe(true);
    expect(meetsWcagAA("#8f8f8f", "#ffffff", false)).toBe(false);
    expect(meetsWcagAA("#8f8f8f", "#ffffff", true)).toBe(true);
  });

  it("guarantees WCAG 2.2 AA text contrast across dark, light, mid-tone, and invalid backgrounds", () => {
    expect(getAccessibleTextColor("#111827")).toBe(LIGHT_TEXT_COLOR);
    expect(getAccessibleTextColor("#f8fafc")).toBe(DARK_TEXT_COLOR);
    expect(getAccessibleTextColor("invalid")).toBe(FALLBACK_PRESET.fg);

    // Mid-luminance edge tones where #111827 and #ffffff both sit near ~4.3:1:
    // helper falls back to #000000/#ffffff to guarantee >= 4.5:1.
    const midTones = ["#777777", "#7a7a7a", "#7c7c7c", "#7f7f7f", "#c95b0c", "#1b8a6b"];
    for (const bg of midTones) {
      const fg = getAccessibleTextColor(bg);
      expect([LIGHT_TEXT_COLOR, DARK_TEXT_COLOR, PURE_DARK_TEXT_COLOR]).toContain(fg);
      expect(meetsWcagAA(fg, bg)).toBe(true);
    }

    // Custom preferred candidate is honored only when it passes WCAG 2.2 AA.
    expect(getAccessibleTextColor("#cfe6df", ["#ffffff", "#1f4a3f"])).toBe("#1f4a3f");
    expect(getAccessibleTextColor("#2f6f5e", ["#333333"])).toBe(LIGHT_TEXT_COLOR);
  });

  it("resolves course colors safely with deterministic fallback and contrast repair", () => {
    // Valid high-contrast custom pair is preserved and normalized.
    expect(resolveCourseColors(" #1E3A8A ", " #FFFFFF ")).toEqual({
      bg: "#1e3a8a",
      fg: "#ffffff",
    });

    // Low-contrast custom foreground is automatically repaired to pass WCAG 2.2 AA.
    const repaired = resolveCourseColors("#f1dfc8", "#ffffff");
    expect(repaired.bg).toBe("#f1dfc8");
    expect(meetsWcagAA(repaired.fg, repaired.bg)).toBe(true);

    // Empty or invalid background falls back deterministically.
    expect(resolveCourseColors("", "")).toEqual({
      bg: FALLBACK_PRESET.bg,
      fg: FALLBACK_PRESET.fg,
    });
    expect(resolveCourseColors("not-hex", "#000000", PRESETS[1])).toEqual({
      bg: PRESETS[1]!.bg,
      fg: PRESETS[1]!.fg,
    });
  });
});
