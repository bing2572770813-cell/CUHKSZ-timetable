import { describe, expect, it } from "vitest";

import {
  buildShareUrl,
  decodeSharePlan,
  encodeSharePlan,
  extractShareTokenFromUrl,
  MAX_SHARE_TOKEN_LENGTH,
  SHARE_PARAM_KEY,
  SHARE_PAYLOAD_VERSION,
} from "@/lib/schedule/shareLink";
import {
  addCourse,
  addPersonalBlock,
  EMPTY_STATE,
  setColors,
  setMeetings,
  setPick,
  toggleCourseHidden,
} from "@/lib/schedule/state";
import {
  CUSTOM_SECTION_ID,
  type Course,
  type PlanState,
  type Section,
  type SectionType,
} from "@/lib/schedule/types";
import {
  decodeState,
  encodeState,
  fromBase64Url,
  MAX_O_PARAM_LENGTH,
  toBase64Url,
  type PlanSearch,
} from "@/lib/schedule/url-state";

function makeSection(id: string, type: SectionType, day: number, start = 540): Section {
  return {
    id,
    term: "FALL",
    type,
    label: `${type} ${id.slice(-2)}`,
    instructor: "Prof. Test",
    meetings: [{ day, start, end: start + 80, location: "TB 201" }],
  };
}

const CSC3050: Course = {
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
    makeSection("FALL_L01", "LEC", 1, 510),
    makeSection("FALL_L02", "LEC", 2, 630),
    makeSection("FALL_T01", "TUT", 3, 810),
  ],
};

const MAT2041: Course = {
  ...CSC3050,
  code: "MAT2041",
  name: "Linear Algebra",
  credits: 4,
  sections: [makeSection("FALL_L01", "LEC", 2, 510), makeSection("FALL_L02", "LEC", 4, 510)],
};

const LEGACY_CSC: Course = {
  ...CSC3050,
  code: "CSC1001",
  sections: [makeSection("L1", "LEC", 1, 510), makeSection("T2", "TUT", 3, 810)],
};

const LEGACY_MAT: Course = {
  ...MAT2041,
  code: "MAT1001",
  sections: [makeSection("L1", "LEC", 2, 510)],
};

const FIXTURES: readonly Course[] = [CSC3050, MAT2041, LEGACY_CSC, LEGACY_MAT];
const FIXTURE_MAP: ReadonlyMap<string, Course> = new Map(FIXTURES.map((c) => [c.code, c]));

function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === "object" && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const entry of Object.values(value as Record<string, unknown>)) {
      deepFreeze(entry);
    }
  }
  return value;
}

describe("url-state & shareLink round-trips and determinism", () => {
  it("handles empty schedules cleanly across encodeState, decodeState, encodeSharePlan, and buildShareUrl", () => {
    expect(encodeState(EMPTY_STATE)).toEqual({});
    expect(decodeState({}, FIXTURES)).toEqual(EMPTY_STATE);
    expect(encodeSharePlan(EMPTY_STATE, "Empty")).toBe("");
    expect(buildShareUrl("https://cuhksz.example", "/plan", EMPTY_STATE, "Empty")).toBe(
      "https://cuhksz.example/plan",
    );
  });

  it("round-trips multi-course selections, hidden flags, overrides, and personal blocks with encode->decode->encode stability", () => {
    let state: PlanState = addCourse(addCourse(EMPTY_STATE, CSC3050), MAT2041);
    state = setPick(state, "CSC3050", "LEC", "FALL_L02");
    state = setColors(state, "MAT2041", { bg: "#123456", fg: "#fefefe" });
    state = toggleCourseHidden(state, "MAT2041");
    state = setMeetings(state, "CSC3050", "FALL_T01", []);
    state = setMeetings(state, "CSC3050", CUSTOM_SECTION_ID, [
      { day: 5, start: 900, end: 980, location: "道远楼 101" },
    ]);
    state = addPersonalBlock(
      state,
      {
        id: "pb-lab",
        title: "科研组会 🔬",
        days: [1, 3, 5],
        start: 1020,
        end: 1140,
        location: "知新楼 208",
        blocksConflict: true,
      },
      1000,
    );
    state = addPersonalBlock(
      state,
      {
        id: "pb-gym",
        title: "羽毛球 / Badminton",
        days: [6],
        start: 600,
        end: 720,
        blocksConflict: false,
      },
      2000,
    );

    const encodedOnce = encodeState(state);
    const decodedFromArray = decodeState(encodedOnce, FIXTURES);
    const decodedFromMap = decodeState(encodedOnce, FIXTURE_MAP);
    expect(decodedFromArray).toEqual(state);
    expect(decodedFromMap).toEqual(state);
    expect(encodeState(decodedFromArray)).toEqual(encodedOnce);

    const tokenOnce = encodeSharePlan(state, "秋季主选方案 🎓");
    const shared = decodeSharePlan(tokenOnce, FIXTURE_MAP);
    expect(shared).not.toBeNull();
    expect(shared?.name).toBe("秋季主选方案 🎓");
    expect(shared?.courseCount).toBe(2);
    expect(shared?.credits).toBe(7);
    expect(shared?.state).toEqual(state);
    expect(encodeSharePlan(shared!.state, shared!.name)).toBe(tokenOnce);
  });

  it("produces deterministic encoding regardless of override key insertion order or hex casing", () => {
    const base = addCourse(EMPTY_STATE, CSC3050);
    const stateA: PlanState = {
      selections: [{ ...base.selections[0]!, bg: "#2F6F5E", fg: "#FFFFFF" }],
      overrides: {
        CSC3050: {
          [CUSTOM_SECTION_ID]: [{ day: 5, start: 900, end: 980, location: "A" }],
          FALL_L01: [{ day: 1, start: 510, end: 590, location: "B" }],
          FALL_T01: [],
        },
      },
    };
    const stateB: PlanState = {
      selections: [{ ...base.selections[0]!, bg: "#2f6f5e", fg: "#ffffff" }],
      overrides: {
        CSC3050: {
          FALL_T01: [],
          FALL_L01: [{ day: 1, start: 510, end: 590, location: "B" }],
          [CUSTOM_SECTION_ID]: [{ day: 5, start: 900, end: 980, location: "A" }],
        },
      },
    };

    expect(encodeState(stateA)).toEqual(encodeState(stateB));
    expect(encodeSharePlan(stateA, "Plan A")).toBe(encodeSharePlan(stateB, "Plan A"));
  });

  it("preserves legacy underscore-separated selection links and personal-block-only plans", () => {
    const legacy = decodeState(
      { s: "CSC1001-L1.T2-2f6f5e-ffffff_MAT1001-L1-3b5b92-ffffff" },
      FIXTURES,
    );
    expect(legacy.selections.map((s) => s.code)).toEqual(["CSC1001", "MAT1001"]);

    const personalOnly = addPersonalBlock(
      EMPTY_STATE,
      {
        id: "pb-solo",
        title: "自习室刷题",
        days: [2, 4],
        start: 540,
        end: 660,
        location: "图书馆 4F",
        blocksConflict: true,
      },
      1000,
    );
    const token = encodeSharePlan(personalOnly, "仅个人安排");
    const decoded = decodeSharePlan(token, FIXTURES);
    expect(decoded?.name).toBe("仅个人安排");
    expect(decoded?.courseCount).toBe(0);
    expect(decoded?.credits).toBe(0);
    expect(decoded?.state).toEqual(personalOnly);
    expect(encodeSharePlan(decoded!.state, decoded!.name)).toBe(token);
  });

  it("extracts share tokens from query, hash, multi-param hash, and hash-route URLs", () => {
    const state = addCourse(EMPTY_STATE, CSC3050);
    const token = encodeSharePlan(state, "测试");
    expect(extractShareTokenFromUrl(`https://example.com/?${SHARE_PARAM_KEY}=${token}`)).toBe(
      token,
    );
    expect(extractShareTokenFromUrl(`https://example.com/#${SHARE_PARAM_KEY}=${token}`)).toBe(
      token,
    );
    expect(extractShareTokenFromUrl(`https://example.com/#tab=1&${SHARE_PARAM_KEY}=${token}`)).toBe(
      token,
    );
    expect(
      extractShareTokenFromUrl(`https://example.com/#/schedule?${SHARE_PARAM_KEY}=${token}`),
    ).toBe(token);
    expect(extractShareTokenFromUrl({ search: `?foo=%ZZ&${SHARE_PARAM_KEY}=${token}` })).toBe(
      token,
    );
  });
});

describe("url-state & shareLink hardening against malformed and adversarial inputs", () => {
  it("guards against malformed percent-encoding (URIError) in extractShareTokenFromUrl and decodeState", () => {
    const malformedUrls = [
      "https://example.com/?plan=%E0%A4%A",
      "https://example.com/?plan=%ZZ",
      "https://example.com/?plan=abc%2",
      "https://example.com/#plan=%E0%A4%A",
      "https://example.com/#foo=1&plan=%ZZ",
      "https://example.com/#/schedule?plan=%E0%A4%A",
      "?plan=%E0%A4%A",
      "#plan=%ZZ",
      "http://[::1",
    ];
    for (const url of malformedUrls) {
      expect(() => extractShareTokenFromUrl(url)).not.toThrow();
      expect(extractShareTokenFromUrl(url)).toBeNull();
    }

    expect(extractShareTokenFromUrl({ search: "?plan=%E0%A4%A" })).toBeNull();
    expect(extractShareTokenFromUrl({ hash: "#plan=%ZZ" })).toBeNull();

    // decodeState must not throw on malformed percent-encoding and drops invalid chunks gracefully
    expect(() => decodeState({ s: "%E0%A4%A" }, FIXTURES)).not.toThrow();
    expect(decodeState({ s: "%E0%A4%A" }, FIXTURES)).toEqual(EMPTY_STATE);

    const mixed = decodeState({ s: "CSC3050-FALL_L01-2f6f5e-ffffff~BAD%ZZ" }, FIXTURES);
    expect(mixed.selections.map((s) => s.code)).toEqual(["CSC3050"]);

    // Valid percent-encoded "~" (%7E) decodes cleanly
    const pctEncoded = decodeState(
      { s: "CSC3050-FALL_L01-2f6f5e-ffffff%7EMAT2041-FALL_L01-3b5b92-ffffff" },
      FIXTURES,
    );
    expect(pctEncoded.selections.map((s) => s.code)).toEqual(["CSC3050", "MAT2041"]);
  });

  it("rejects truncated/corrupted base64url, invalid UTF-8 byte streams, oversized payloads, and bad versions", () => {
    // Invalid base64url lengths (len % 4 === 1) and invalid chars
    expect(fromBase64Url("a")).toBeNull();
    expect(fromBase64Url("abcde")).toBeNull();
    expect(fromBase64Url("abc+def")).toBeNull();
    expect(fromBase64Url("abc", 0)).toBeNull();
    expect(fromBase64Url("abc", Number.NaN)).toBeNull();
    expect(fromBase64Url(null as unknown as string)).toBeNull();

    // Valid base64url encoding of invalid UTF-8 bytes (0xff, 0xfe) must be rejected by fatal TextDecoder
    const invalidUtf8B64Url = btoa("\xff\xfe")
      .replace(/\+/g, "-")
      .replace(/\//g, "_")
      .replace(/=+$/, "");
    expect(fromBase64Url(invalidUtf8B64Url)).toBeNull();
    expect(decodeSharePlan(invalidUtf8B64Url, FIXTURES)).toBeNull();

    // Truncated JSON inside base64url
    const truncatedJsonToken = toBase64Url('{"v":1,"s":"CSC3050-FALL_L01');
    expect(decodeSharePlan(truncatedJsonToken, FIXTURES)).toBeNull();
    expect(
      decodeState({ s: "CSC3050-FALL_L01-2f6f5e-ffffff", o: truncatedJsonToken }, FIXTURES)
        .overrides,
    ).toEqual({});
    expect(decodeState({ p: truncatedJsonToken }, FIXTURES).personalBlocks).toBeUndefined();

    // Oversized payloads
    expect(fromBase64Url("a".repeat(MAX_O_PARAM_LENGTH + 4))).toBeNull();
    expect(decodeSharePlan("a".repeat(MAX_SHARE_TOKEN_LENGTH + 4), FIXTURES)).toBeNull();
    expect(
      extractShareTokenFromUrl(
        `https://example.com/?plan=${"a".repeat(MAX_SHARE_TOKEN_LENGTH + 1)}`,
      ),
    ).toBeNull();

    // Invalid payload versions
    for (const badVersion of [0, 2, "1", null, undefined]) {
      const token = toBase64Url(
        JSON.stringify({ v: badVersion, s: "CSC3050-FALL_L01-2f6f5e-ffffff" }),
      );
      expect(decodeSharePlan(token, FIXTURES)).toBeNull();
    }
    expect(SHARE_PAYLOAD_VERSION).toBe(1);
  });

  it("strips control and bidi characters and blocks prototype-pollution keys across all entry points", () => {
    const pollutedOverrides = toBase64Url(
      '{"__proto__":{"p1":1},"constructor":{"prototype":{"p2":2}},"CSC3050":{"__proto__":[[1,540,600,"x"]],"FALL_L01":[[1,540,600,"TD\\u0000\\u202e101"]]}}',
    );
    const pollutedPersonal = toBase64Url(
      JSON.stringify([["id\u00001", "自习\u202e\n计划", [1, 2], 540, 660, "Room\u0007A", 1]]),
    );

    const decoded = decodeState(
      {
        s: "CSC3050-FALL_L01-2f6f5e-ffffff\u0000\u202e~__proto__-L1-000000-ffffff",
        o: pollutedOverrides,
        p: pollutedPersonal,
      },
      FIXTURES,
    );
    expect(decoded.selections.map((s) => s.code)).toEqual(["CSC3050"]);
    expect(decoded.overrides["CSC3050"]?.["FALL_L01"]?.[0]?.location).toBe("TD101");
    expect(decoded.personalBlocks?.[0]?.title).toBe("自习计划");
    expect(decoded.personalBlocks?.[0]?.location).toBe("RoomA");

    // Share token with prototype-pollution keys and control chars in plan name
    const pollutedToken = toBase64Url(
      '{"v":1,"__proto__":{"p3":3},"constructor":{"prototype":{"p4":4}},"n":"课表\\u0000\\u202e名称","s":"CSC3050-FALL_L01-2f6f5e-ffffff"}',
    );
    const shared = decodeSharePlan(pollutedToken, FIXTURES);
    expect(shared?.name).toBe("课表名称");
    expect(shared?.courseCount).toBe(1);

    // Embedded control/bidi chars in URL share token are rejected
    expect(extractShareTokenFromUrl("https://example.com/?plan=abc%00def")).toBeNull();
    expect(extractShareTokenFromUrl("https://example.com/?plan=abc%E2%80%AEdef")).toBeNull();

    // buildShareUrl strips control characters from origin/pathname
    const cleanUrl = buildShareUrl(
      "https://example.com\r\n",
      "/app\u0000",
      addCourse(EMPTY_STATE, CSC3050),
      "Plan\u0000A",
    );
    expect(cleanUrl).not.toContain("\r");
    expect(cleanUrl).not.toContain("\n");
    expect(cleanUrl).not.toContain("\u0000");
    expect(cleanUrl.startsWith("https://example.com/app?plan=")).toBe(true);

    const proto = Object.prototype as Record<string, unknown>;
    expect(proto["p1"]).toBeUndefined();
    expect(proto["p2"]).toBeUndefined();
    expect(proto["p3"]).toBeUndefined();
    expect(proto["p4"]).toBeUndefined();
  });

  it("degrades out-of-range fields, NaN/Infinity, and invalid metadata safely without throwing", () => {
    const dirtyState: PlanState = {
      selections: [
        {
          code: "CSC3050",
          picks: { LEC: "FALL_L01" },
          bg: "not-a-hex",
          fg: "#xyz",
        },
        // Duplicate code should be deduplicated deterministically
        {
          code: "CSC3050",
          picks: { LEC: "FALL_L02" },
          bg: "#111111",
          fg: "#222222",
        },
      ],
      overrides: {
        CSC3050: {
          [CUSTOM_SECTION_ID]: [
            { day: 0, start: 540, end: 600, location: "bad day 0" },
            { day: 7, start: 540, end: 600, location: "bad day 7" },
            { day: Number.NaN, start: 540, end: 600, location: "nan day" },
            { day: 1, start: Number.POSITIVE_INFINITY, end: 600, location: "inf start" },
            { day: 1, start: 600, end: 600, location: "zero len" },
            { day: 1, start: 540, end: 1500, location: "past midnight" },
            { day: 1.5, start: 540, end: 600, location: "float day" },
          ],
        },
      },
      personalBlocks: [
        {
          id: "bad-pb",
          title: "Invalid",
          days: [0, 7, Number.NaN],
          start: Number.NaN,
          end: Number.POSITIVE_INFINITY,
        },
      ],
    };

    const encoded = encodeState(dirtyState);
    expect(encoded.o).toBeUndefined();
    expect(encoded.p).toBeUndefined();
    const restored = decodeState(encoded, FIXTURES);
    expect(restored.selections).toHaveLength(1);
    expect(restored.selections[0]?.bg).toMatch(/^#[0-9a-f]{6}$/);
    expect(restored.selections[0]?.fg).toMatch(/^#[0-9a-f]{6}$/);
    expect(restored.overrides).toEqual({});
    expect(restored.personalBlocks).toBeUndefined();

    // Non-finite course credits must not produce NaN or Infinity in decodeSharePlan
    const weirdCourse: Course = { ...CSC3050, credits: Number.NaN };
    const infCourse: Course = { ...MAT2041, credits: Number.POSITIVE_INFINITY };
    const token = encodeSharePlan(addCourse(addCourse(EMPTY_STATE, CSC3050), MAT2041), "Test");
    const shared = decodeSharePlan(token, [weirdCourse, infCourse]);
    expect(shared?.courseCount).toBe(2);
    expect(shared?.credits).toBe(0);
    expect(Number.isFinite(shared?.credits)).toBe(true);

    // Null/malformed runtime arguments never throw
    expect(decodeState(null as unknown as PlanSearch, FIXTURES)).toEqual(EMPTY_STATE);
    expect(extractShareTokenFromUrl(null as unknown as string)).toBeNull();
  });

  it("never mutates deeply frozen caller inputs during encode or decode", () => {
    let rawState = addCourse(addCourse(EMPTY_STATE, CSC3050), MAT2041);
    rawState = setMeetings(rawState, "CSC3050", CUSTOM_SECTION_ID, [
      { day: 5, start: 900, end: 980, location: "Room 101" },
    ]);
    rawState = addPersonalBlock(
      rawState,
      {
        id: "pb-frozen",
        title: "Frozen Block",
        days: [4, 2],
        start: 600,
        end: 720,
        location: "Library",
      },
      1000,
    );

    const frozenState = deepFreeze(rawState);
    const frozenSearch = deepFreeze(encodeState(frozenState));
    const frozenLocation = deepFreeze({
      search: `?${SHARE_PARAM_KEY}=${encodeSharePlan(frozenState, "Frozen Plan")}`,
      hash: "#ignored",
    });

    expect(() => encodeState(frozenState)).not.toThrow();
    expect(() => encodeSharePlan(frozenState, "Frozen Plan")).not.toThrow();
    expect(() =>
      buildShareUrl("https://example.com", "/", frozenState, "Frozen Plan"),
    ).not.toThrow();
    expect(() => decodeState(frozenSearch, FIXTURES)).not.toThrow();
    expect(() => extractShareTokenFromUrl(frozenLocation)).not.toThrow();
  });
});
