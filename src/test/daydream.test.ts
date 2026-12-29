import { describe, expect, it, vi } from "vitest";

import { buildCourseIndex } from "@/lib/schedule/catalog";
import { COURSES } from "@/lib/schedule/courses";
import {
  analyzeSemesterPersona,
  buildRpgWeek,
  clearAllCompletedQuestIdsForSchedule,
  clearCompletedQuestIds,
  computeFreeIntervals,
  DAYDREAM_QUESTS_STORAGE_KEY,
  findFriendSerendipity,
  findSerendipityWindows,
  generateTimeTravelPostcard,
  intersectIntervals,
  loadCompletedQuestIds,
  mergeIntervals,
  parseFriendScheduleInput,
  questProgressBucketKey,
  saveCompletedQuestIds,
  type QuestStorageLike,
} from "@/lib/schedule/daydream";
import { drawPostcardCanvas } from "@/lib/schedule/postcard";
import { encodeSharePlan } from "@/lib/schedule/shareLink";
import { SoundscapeEngine } from "@/lib/schedule/soundscape";
import { addCourse, EMPTY_STATE } from "@/lib/schedule/state";
import type { Block, Course } from "@/lib/schedule/types";
import { encodeState } from "@/lib/schedule/url-state";

const courseByCode = buildCourseIndex(COURSES);

function makeBlock(
  overrides: Partial<Block> & Pick<Block, "code" | "day" | "start" | "end">,
): Block {
  return {
    key: `${overrides.code}:${overrides.day}:${overrides.start}`,
    sectionId: "FALL_L01",
    term: "FALL",
    label: "LEC 01",
    location: "Teaching B 201",
    instructor: "Prof. Lin",
    bg: "#2f6f5e",
    fg: "#ffffff",
    ...overrides,
  };
}

function makeCourse(code: string, school: string, credits = 3): Course {
  return {
    code,
    name: `${code} 测试课程`,
    credits,
    language: "English",
    quota: 60,
    school,
    level: "UG",
    terms: ["FALL"],
    prerequisites: [],
    exclusions: [],
    note: "",
    sections: [],
  };
}

describe("interval helpers", () => {
  it("merges overlapping, touching, and nested intervals into sorted disjoint intervals", () => {
    const merged = mergeIntervals([
      { start: 600, end: 700 },
      { start: 620, end: 660 }, // nested
      { start: 540, end: 610 },
      { start: 700, end: 760 }, // touching
      { start: 900, end: 960 },
      { start: 800, end: 800 }, // empty
    ]);
    expect(merged).toEqual([
      { start: 540, end: 760 },
      { start: 900, end: 960 },
    ]);
    expect(mergeIntervals([])).toEqual([]);
  });

  it("computes free intervals and intersects two schedules cleanly", () => {
    const myFree = computeFreeIntervals([{ start: 600, end: 720 }], 540, 900);
    const friendFree = computeFreeIntervals([{ start: 660, end: 780 }], 540, 900);
    expect(myFree).toEqual([
      { start: 540, end: 600 },
      { start: 720, end: 900 },
    ]);
    expect(intersectIntervals(myFree, friendFree)).toEqual([
      { start: 540, end: 600 },
      { start: 780, end: 900 },
    ]);
  });
});

describe("analyzeSemesterPersona", () => {
  it("returns the blank-universe persona when no blocks exist", () => {
    const persona = analyzeSemesterPersona([], courseByCode, 0, 0);
    expect(persona.id).toBe("blank-universe");
    expect(persona.stats.courseCount).toBe(0);
    expect(persona.stats.freeDays).toEqual([1, 2, 3, 4, 5]);
  });

  it("counts only Monday-to-Friday free weekdays and does not trigger cloud-wanderer for Mon-Thu schedules", () => {
    const blocks = [
      makeBlock({ code: "STA2001", day: 1, start: 600, end: 690 }),
      makeBlock({ code: "MAT2040", day: 2, start: 600, end: 690 }),
      makeBlock({ code: "ACT2411", day: 3, start: 600, end: 690 }),
      makeBlock({ code: "DDA2001", day: 4, start: 600, end: 690 }),
    ];
    const persona = analyzeSemesterPersona(blocks, courseByCode, 12, 0);
    expect(persona.stats.freeDays).toEqual([5]);
    expect(persona.id).not.toBe("cloud-wanderer");

    const rpg = buildRpgWeek(blocks, courseByCode, 0);
    const freeBuff = rpg.modifiers.find((m) => m.id === "free-days");
    expect(freeBuff).toBeDefined();
    expect(freeBuff!.effect).toContain("周五");
    expect(freeBuff!.effect).not.toContain("周六");
  });

  it("includes Saturday hours in weeklyHours and busiestDay without altering weekday freeDays", () => {
    const blocks = [
      makeBlock({ code: "STA2001", day: 1, start: 600, end: 660 }),
      makeBlock({ code: "MAT2040", day: 6, start: 600, end: 780 }),
    ];
    const persona = analyzeSemesterPersona(blocks, courseByCode, 6, 0);
    expect(persona.stats.freeDays).toEqual([2, 3, 4, 5]);
    expect(persona.stats.weeklyHours).toBe(4);
    expect(persona.stats.busiestDay).toBe(6);
  });

  it("detects quantum-scholar archetype when conflicts exist", () => {
    const blocks = [
      makeBlock({ code: "CSC1001", day: 1, start: 540, end: 630 }),
      makeBlock({ code: "MAT1001", day: 1, start: 570, end: 660 }),
    ];
    const persona = analyzeSemesterPersona(blocks, courseByCode, 6, 1);
    expect(persona.id).toBe("quantum-scholar");
    expect(persona.badge).toBe("时空裂隙");
  });

  it("detects dawn-knight archetype when there are 3+ early morning days", () => {
    const blocks = [
      makeBlock({ code: "CSC1001", day: 1, start: 510, end: 600 }),
      makeBlock({ code: "CSC1001", day: 2, start: 510, end: 600 }),
      makeBlock({ code: "CSC1001", day: 3, start: 510, end: 600 }),
    ];
    const persona = analyzeSemesterPersona(blocks, courseByCode, 9, 0);
    expect(persona.id).toBe("dawn-knight");
    expect(persona.stats.earlyMorningCount).toBe(3);
  });

  it("detects cross-school alchemist when spanning 3+ schools", () => {
    const customMap = new Map<string, Course>([
      ["A1", makeCourse("A1", "SDS")],
      ["B1", makeCourse("B1", "SME")],
      ["C1", makeCourse("C1", "HSS")],
    ]);
    const blocks = [
      makeBlock({ code: "A1", day: 1, start: 600, end: 690 }),
      makeBlock({ code: "B1", day: 2, start: 600, end: 690 }),
      makeBlock({ code: "C1", day: 3, start: 600, end: 690 }),
    ];
    const persona = analyzeSemesterPersona(blocks, customMap, 9, 0);
    expect(persona.id).toBe("alchemist");
    expect(persona.stats.schools).toEqual(["SDS", "SME", "HSS"]);
  });
});

describe("buildRpgWeek", () => {
  it("calculates stamina drain for early mornings and marathons, and creates quests per course", () => {
    const blocks = [
      makeBlock({ code: "STA2001", day: 1, start: 510, end: 630, label: "LEC 01" }),
      makeBlock({ code: "MAT2040", day: 1, start: 640, end: 760, label: "TUT 02" }),
    ];
    const rpg = buildRpgWeek(blocks, courseByCode, 0);
    const monday = rpg.daily.find((d) => d.day === 1)!;
    const tuesday = rpg.daily.find((d) => d.day === 2)!;

    expect(monday.stamina).toBeLessThan(tuesday.stamina);
    expect(monday.modifiers.some((m) => m.includes("早八"))).toBe(true);
    expect(monday.modifiers.some((m) => m.includes("连堂"))).toBe(true);
    expect(tuesday.stamina).toBe(100);
    expect(rpg.quests).toHaveLength(2);
    expect(rpg.quests[0]!.questType).toBe("主线副本");
    expect(rpg.quests[1]!.questType).toBe("小队试炼");
    expect(rpg.totalXp).toBeGreaterThan(0);
  });
});

describe("serendipity windows & friend matcher", () => {
  it("finds gaps between classes and full free days without producing negative gaps on overlaps", () => {
    const blocks = [
      makeBlock({ code: "STA2001", day: 1, start: 540, end: 630 }),
      makeBlock({ code: "MAT2040", day: 1, start: 600, end: 690 }), // overlaps STA2001
      makeBlock({ code: "DDA3020", day: 1, start: 780, end: 870 }), // 90 min gap after 690
    ];
    const windows = findSerendipityWindows(blocks);
    const mondayGap = windows.find((w) => w.day === 1 && !w.isFullDay && w.start === 690);
    expect(mondayGap).toBeDefined();
    expect(mondayGap!.end).toBe(780);
    expect(mondayGap!.durationMinutes).toBe(90);
    // Tuesday should be a full free day
    expect(windows.some((w) => w.day === 2 && w.isFullDay)).toBe(true);
  });

  it("computes overlapping free windows between two schedules", () => {
    const myBlocks = [makeBlock({ code: "STA2001", day: 1, start: 540, end: 720 })];
    const friendBlocks = [makeBlock({ code: "MAT2040", day: 1, start: 660, end: 840 })];
    const shared = findFriendSerendipity(myBlocks, friendBlocks);
    const mondayShared = shared.filter((w) => w.day === 1);
    expect(mondayShared).toHaveLength(1);
    expect(mondayShared[0]!.start).toBe(840);
    expect(mondayShared[0]!.end).toBe(1260);
  });

  it("parses valid share links and returns null for invalid input", () => {
    const sta = courseByCode.get("STA2001")!;
    const planState = addCourse(EMPTY_STATE, sta);
    const encoded = encodeState(planState);
    const url = `https://cuhksz-timetable.vercel.app/?s=${encodeURIComponent(encoded.s ?? "")}`;
    const parsed = parseFriendScheduleInput(url, courseByCode);
    expect(parsed).not.toBeNull();
    expect(parsed!.selections[0]!.code).toBe("STA2001");

    const planToken = encodeSharePlan(planState, "Plan A");
    const parsedQueryPlan = parseFriendScheduleInput(
      `https://cuhksz-timetable.vercel.app/?plan=${planToken}`,
      courseByCode,
    );
    expect(parsedQueryPlan).not.toBeNull();
    expect(parsedQueryPlan!.selections[0]!.code).toBe("STA2001");

    const parsedHashPlan = parseFriendScheduleInput(
      `https://cuhksz-timetable.vercel.app/#plan=${planToken}`,
      courseByCode,
    );
    expect(parsedHashPlan).not.toBeNull();
    expect(parsedHashPlan!.selections[0]!.code).toBe("STA2001");

    expect(parseFriendScheduleInput("not-a-valid-link", courseByCode)).toBeNull();
    expect(parseFriendScheduleInput("", courseByCode)).toBeNull();
  });
});

describe("generateTimeTravelPostcard", () => {
  it("generates a postcard weaving in schedule name, archetype, and stats", () => {
    const blocks = [makeBlock({ code: "STA2001", day: 1, start: 600, end: 690 })];
    const persona = analyzeSemesterPersona(blocks, courseByCode, 3, 0);
    const rpg = buildRpgWeek(blocks, courseByCode, 0);
    const windows = findSerendipityWindows(blocks);
    const postcard = generateTimeTravelPostcard(persona, rpg, windows, "秋季冲刺版", "秋季");
    expect(postcard).toContain("秋季冲刺版");
    expect(postcard).toContain("秋季学期");
    expect(postcard).toContain(persona.title);
    expect(postcard).toContain("3 学分");
  });
});

describe("RPG quest progress persistence", () => {
  function makeMemoryStorage(): QuestStorageLike & { map: Map<string, string> } {
    const map = new Map<string, string>();
    return {
      map,
      getItem: (key) => map.get(key) ?? null,
      setItem: (key, value) => {
        map.set(key, value);
      },
    };
  }

  it("saves, loads, isolates per schedule/term bucket, and resets cleanly", () => {
    const storage = makeMemoryStorage();
    expect(questProgressBucketKey("plan-a", "FALL")).toBe("plan-a::FALL");

    const savedA = saveCompletedQuestIds("plan-a", "FALL", new Set(["quest-STA2001"]), storage);
    const savedB = saveCompletedQuestIds("plan-a", "SPRING", new Set(["quest-MAT2040"]), storage);
    expect(savedA).toBe(true);
    expect(savedB).toBe(true);

    expect(Array.from(loadCompletedQuestIds("plan-a", "FALL", storage))).toEqual(["quest-STA2001"]);
    expect(Array.from(loadCompletedQuestIds("plan-a", "SPRING", storage))).toEqual([
      "quest-MAT2040",
    ]);
    expect(Array.from(loadCompletedQuestIds("plan-b", "FALL", storage))).toEqual([]);

    expect(clearCompletedQuestIds("plan-a", "FALL", storage)).toBe(true);
    expect(Array.from(loadCompletedQuestIds("plan-a", "FALL", storage))).toEqual([]);
    expect(Array.from(loadCompletedQuestIds("plan-a", "SPRING", storage))).toEqual([
      "quest-MAT2040",
    ]);

    saveCompletedQuestIds("plan-b", "ALL", new Set(["quest-CSC1001"]), storage);
    expect(clearAllCompletedQuestIdsForSchedule("plan-a", storage)).toBe(true);
    expect(Array.from(loadCompletedQuestIds("plan-a", "SPRING", storage))).toEqual([]);
    expect(Array.from(loadCompletedQuestIds("plan-b", "ALL", storage))).toEqual(["quest-CSC1001"]);
  });

  it("falls back safely when storage is unavailable, throws, or contains corrupted JSON", () => {
    expect(Array.from(loadCompletedQuestIds("plan-a", "ALL", null))).toEqual([]);
    expect(saveCompletedQuestIds("plan-a", "ALL", new Set(["quest-1"]), null)).toBe(false);

    const throwingStorage: QuestStorageLike = {
      getItem: () => {
        throw new Error("SecurityError");
      },
      setItem: () => {
        throw new Error("QuotaExceededError");
      },
    };
    expect(Array.from(loadCompletedQuestIds("plan-a", "ALL", throwingStorage))).toEqual([]);
    expect(saveCompletedQuestIds("plan-a", "ALL", new Set(["quest-1"]), throwingStorage)).toBe(
      false,
    );

    const corruptStorage = makeMemoryStorage();
    corruptStorage.setItem(DAYDREAM_QUESTS_STORAGE_KEY, "{not valid json");
    expect(Array.from(loadCompletedQuestIds("plan-a", "ALL", corruptStorage))).toEqual([]);
  });
});

describe("drawPostcardCanvas", () => {
  it("draws persona stamp, couplet, stamina curve, and best free window onto a 2D canvas", () => {
    const drawnTexts: string[] = [];
    const gradient = { addColorStop: () => undefined };
    const mockCtx = {
      fillStyle: "",
      strokeStyle: "",
      lineWidth: 1,
      font: "",
      textAlign: "left",
      textBaseline: "top",
      save: () => undefined,
      restore: () => undefined,
      beginPath: () => undefined,
      closePath: () => undefined,
      moveTo: () => undefined,
      lineTo: () => undefined,
      arc: () => undefined,
      arcTo: () => undefined,
      quadraticCurveTo: () => undefined,
      bezierCurveTo: () => undefined,
      fill: () => undefined,
      stroke: () => undefined,
      fillRect: () => undefined,
      strokeRect: () => undefined,
      setLineDash: () => undefined,
      createLinearGradient: () => gradient,
      createRadialGradient: () => gradient,
      measureText: (text: string) => ({ width: text.length * 10 }),
      fillText: (text: string) => {
        drawnTexts.push(text);
      },
    } as unknown as CanvasRenderingContext2D;

    const blocks = [
      makeBlock({ code: "STA2001", day: 1, start: 510, end: 600 }),
      makeBlock({ code: "MAT2040", day: 1, start: 720, end: 810 }),
    ];
    const persona = analyzeSemesterPersona(blocks, courseByCode, 6, 0);
    const rpg = buildRpgWeek(blocks, courseByCode, 0);
    const windows = findSerendipityWindows(blocks);

    const dims = drawPostcardCanvas(mockCtx, {
      persona,
      rpg,
      windows,
      scheduleName: "秋季冲刺版",
      termLabel: "秋季",
    });

    expect(dims).toEqual({ width: 1200, height: 780 });
    expect(drawnTexts.some((t) => t.includes(persona.title))).toBe(true);
    expect(drawnTexts.some((t) => t.includes(persona.badge))).toBe(true);
    expect(drawnTexts.some((t) => t.includes(persona.poem[0]))).toBe(true);
    expect(drawnTexts.some((t) => t.includes("每周精力曲线"))).toBe(true);
    expect(drawnTexts.some((t) => t.includes("最珍贵的校园留白"))).toBe(true);
  });
});

describe("SoundscapeEngine resource lifecycle", () => {
  it("caches the pink-noise AudioBuffer across mood switches and stops active breeze oscillators", () => {
    let createBufferCalls = 0;
    let oscStopped = 0;
    let oscDisconnected = 0;
    let ctxClosed = 0;

    class MockAudioContext {
      sampleRate = 44100;
      currentTime = 0;
      state: AudioContextState = "running";
      destination = {};

      resume() {
        return Promise.resolve();
      }
      close() {
        ctxClosed += 1;
        this.state = "closed";
        return Promise.resolve();
      }
      createBuffer(_channels: number, length: number) {
        createBufferCalls += 1;
        const data = new Float32Array(length);
        return { getChannelData: () => data };
      }
      createBufferSource() {
        return {
          buffer: null,
          loop: false,
          connect: () => undefined,
          start: () => undefined,
          stop: () => undefined,
          disconnect: () => undefined,
        };
      }
      createBiquadFilter() {
        return {
          type: "lowpass",
          frequency: { value: 0, setValueAtTime: () => undefined },
          Q: { value: 0, setValueAtTime: () => undefined },
          connect: () => undefined,
          disconnect: () => undefined,
        };
      }
      createGain() {
        return {
          gain: {
            value: 0,
            setValueAtTime: () => undefined,
            linearRampToValueAtTime: () => undefined,
            exponentialRampToValueAtTime: () => undefined,
            setTargetAtTime: () => undefined,
          },
          connect: () => undefined,
          disconnect: () => undefined,
        };
      }
      createOscillator() {
        return {
          type: "sine",
          frequency: { value: 0, setValueAtTime: () => undefined },
          onended: null as (() => void) | null,
          connect: () => undefined,
          start: () => undefined,
          stop: () => {
            oscStopped += 1;
          },
          disconnect: () => {
            oscDisconnected += 1;
          },
        };
      }
    }

    const originalAudioContext = window.AudioContext;
    vi.useFakeTimers();
    (window as unknown as { AudioContext: typeof MockAudioContext }).AudioContext =
      MockAudioContext;
    try {
      const engine = new SoundscapeEngine();
      engine.start("rain", 0.4);
      engine.start("library", 0.5);
      engine.start("breeze", 0.5);
      // Pink-noise buffer should be generated only once for the AudioContext lifetime.
      expect(createBufferCalls).toBe(1);

      // Advance timer so a pentatonic breeze chime oscillator is scheduled and active.
      vi.advanceTimersByTime(4000);

      engine.stop();
      // Active breeze chime oscillator should be immediately stopped and disconnected.
      expect(oscStopped).toBeGreaterThanOrEqual(1);
      expect(oscDisconnected).toBeGreaterThanOrEqual(1);

      engine.dispose();
      engine.dispose(); // Double-dispose is safe and does not call close() twice.
      expect(ctxClosed).toBe(1);
    } finally {
      vi.useRealTimers();
      (window as unknown as { AudioContext: typeof originalAudioContext }).AudioContext =
        originalAudioContext;
    }
  });
});
