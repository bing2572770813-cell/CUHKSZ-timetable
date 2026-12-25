import { SECTION_TYPES, type Course, type Meeting, type Section, type Term } from "./types";

export type CompactMeetingTuple = readonly [
  day: number,
  start: number,
  end: number,
  locationIdx: number,
];

export type CompactSectionTuple = readonly [
  idIdx: number,
  termBit: 0 | 1,
  typeIdx: number,
  labelIdx: number,
  instructorIdx: number,
  meetings: readonly CompactMeetingTuple[],
];

export type CompactCourseTuple =
  | readonly [
      code: string,
      name: string,
      credits: number,
      langIdx: number,
      quota: number,
      schoolIdx: number,
      levelBit: 0 | 1,
      termsCode: number,
      sections: readonly CompactSectionTuple[],
    ]
  | readonly [
      code: string,
      name: string,
      credits: number,
      langIdx: number,
      quota: number,
      schoolIdx: number,
      levelBit: 0 | 1,
      termsCode: number,
      sections: readonly CompactSectionTuple[],
      noteIdx: number,
      prerequisites?: readonly string[],
      exclusions?: readonly string[],
    ];

export interface CompactCourseCatalog {
  readonly v: 1;
  readonly s: readonly string[];
  readonly c: readonly CompactCourseTuple[];
}

const LEVELS = ["UG", "PG"] as const;
const TERMS = ["FALL", "SPRING"] as const;
const TERMS_COMBOS: readonly (readonly Term[])[] = [
  [],
  ["FALL"],
  ["SPRING"],
  ["FALL", "SPRING"],
  ["SPRING", "FALL"],
];

function encodeTerms(terms: readonly Term[]): number {
  if (terms.length === 0) return 0;
  if (terms.length === 1) return terms[0] === "FALL" ? 1 : 2;
  return terms[0] === "FALL" ? 3 : 4;
}

function decodeTerms(code: number): Term[] {
  const combo = TERMS_COMBOS[code];
  return combo ? [...combo] : [];
}

/**
 * Encodes `Course[]` into a deterministic compact tuple payload backed by an interned string pool.
 */
export function encodeCourseCatalog(courses: readonly Course[]): CompactCourseCatalog {
  const pool: string[] = [];
  const poolIndex = new Map<string, number>();

  const intern = (value: string): number => {
    const existing = poolIndex.get(value);
    if (existing !== undefined) return existing;
    const idx = pool.length;
    pool.push(value);
    poolIndex.set(value, idx);
    return idx;
  };

  const encodedCourses: CompactCourseTuple[] = courses.map((course) => {
    const langIdx = intern(course.language);
    const schoolIdx = intern(course.school);
    const levelBit: 0 | 1 = course.level === "PG" ? 1 : 0;
    const termsCode = encodeTerms(course.terms);

    const sections: CompactSectionTuple[] = course.sections.map((section) => {
      const idIdx = intern(section.id);
      const termBit: 0 | 1 = section.term === "SPRING" ? 1 : 0;
      const typeIdx = Math.max(0, SECTION_TYPES.indexOf(section.type));
      const labelIdx = intern(section.label);
      const instructorIdx = intern(section.instructor);
      const meetings: CompactMeetingTuple[] = section.meetings.map((meeting) => [
        meeting.day,
        meeting.start,
        meeting.end,
        intern(meeting.location),
      ]);
      return [idIdx, termBit, typeIdx, labelIdx, instructorIdx, meetings];
    });

    const hasNote = course.note.length > 0;
    const hasPrereq = course.prerequisites.length > 0;
    const hasExcl = course.exclusions.length > 0;

    if (!hasNote && !hasPrereq && !hasExcl) {
      return [
        course.code,
        course.name,
        course.credits,
        langIdx,
        course.quota,
        schoolIdx,
        levelBit,
        termsCode,
        sections,
      ];
    }

    const noteIdx = intern(course.note);
    if (!hasPrereq && !hasExcl) {
      return [
        course.code,
        course.name,
        course.credits,
        langIdx,
        course.quota,
        schoolIdx,
        levelBit,
        termsCode,
        sections,
        noteIdx,
      ];
    }

    if (!hasExcl) {
      return [
        course.code,
        course.name,
        course.credits,
        langIdx,
        course.quota,
        schoolIdx,
        levelBit,
        termsCode,
        sections,
        noteIdx,
        [...course.prerequisites],
      ];
    }

    return [
      course.code,
      course.name,
      course.credits,
      langIdx,
      course.quota,
      schoolIdx,
      levelBit,
      termsCode,
      sections,
      noteIdx,
      [...course.prerequisites],
      [...course.exclusions],
    ];
  });

  return {
    v: 1,
    s: pool,
    c: encodedCourses,
  };
}

/**
 * Decodes a compact tuple catalog payload back into mutable `Course[]` objects.
 */
export function decodeCourseCatalog(payload: CompactCourseCatalog): Course[] {
  const pool = payload.s;
  const rawCourses = payload.c;
  const result: Course[] = new Array<Course>(rawCourses.length);

  for (let i = 0; i < rawCourses.length; i++) {
    const tuple = rawCourses[i]!;
    const rawSections = tuple[8];
    const sections: Section[] = new Array<Section>(rawSections.length);

    for (let j = 0; j < rawSections.length; j++) {
      const sTuple = rawSections[j]!;
      const rawMeetings = sTuple[5];
      const meetings: Meeting[] = new Array<Meeting>(rawMeetings.length);

      for (let k = 0; k < rawMeetings.length; k++) {
        const mTuple = rawMeetings[k]!;
        meetings[k] = {
          day: mTuple[0],
          start: mTuple[1],
          end: mTuple[2],
          location: pool[mTuple[3]] ?? "",
        };
      }

      sections[j] = {
        id: pool[sTuple[0]] ?? "",
        term: TERMS[sTuple[1]] ?? "FALL",
        type: SECTION_TYPES[sTuple[2]] ?? "LEC",
        label: pool[sTuple[3]] ?? "",
        instructor: pool[sTuple[4]] ?? "",
        meetings,
      };
    }

    const noteIdx = tuple.length > 9 ? tuple[9] : undefined;
    const rawPrereq = tuple.length > 10 ? tuple[10] : undefined;
    const rawExcl = tuple.length > 11 ? tuple[11] : undefined;

    result[i] = {
      code: tuple[0],
      name: tuple[1],
      credits: tuple[2],
      language: pool[tuple[3]] ?? "",
      quota: tuple[4],
      school: pool[tuple[5]] ?? "",
      level: LEVELS[tuple[6]] ?? "UG",
      terms: decodeTerms(tuple[7]),
      prerequisites: rawPrereq ? [...rawPrereq] : [],
      exclusions: rawExcl ? [...rawExcl] : [],
      note: noteIdx !== undefined ? (pool[noteIdx] ?? "") : "",
      sections,
    };
  }

  return result;
}
