import { safeJsonParse, sanitizePlainText } from "../security";
import { isHexColor, presetAt } from "./palette";
import { MAX_PERSONAL_BLOCKS, sanitizePersonalBlocks } from "./state";
import {
  CUSTOM_SECTION_ID,
  isCourseMap,
  SECTION_TYPES,
  type Course,
  type CourseLookup,
  type Meeting,
  type Overrides,
  type PersonalBlock,
  type PlanState,
  type SectionType,
} from "./types";

/**
 * Query parameters carrying the whole timetable.
 * s: courses joined by "~", each "CODE-L1.T2-bgHex-fgHex" with optional "-h" when hidden.
 * Section ids look like "SPRING_L01", so the course separator must not be "_"; "~" is the one
 * separator character that appears in neither course codes nor section ids.
 * o: present only after the user edits time slots; base64url of {code: {sectionId: [[day,start,end,location]]}}.
 * p: present only when the plan has personal blocks; base64url of [[id,title,days,start,end,location,blocksConflict]].
 */
export interface PlanSearch {
  s?: string;
  o?: string;
  p?: string;
}

const MAX_MEETINGS = 12;
const MAX_LOCATION = 40;
const MAX_SELECTIONS = 60;
const MAX_S_PARAM_LENGTH = 4096;
export const MAX_O_PARAM_LENGTH = 16384;
const MAX_P_PARAM_LENGTH = 16384;
const BASE64URL_RE = /^[A-Za-z0-9_-]+$/;

/** Separates selections in `s`; "~" survives URLs untouched and occurs in no code or section id. */
const SELECTION_SEPARATOR = "~";
/** Links made before the course data moved to "SPRING_L01" ids joined selections with "_". */
const LEGACY_SELECTION_SEPARATOR = "_";

/**
 * Splits `s` into one chunk per course. Section ids contain "_", so a single-course link has no
 * "~" yet still contains "_": the legacy "_" split is only used when every piece it produces
 * starts with a known course code, which legacy (synthetic "L1"/"T2" ids) always does and a
 * modern single-course chunk never does.
 */
function splitSelections(raw: string, byCode: ReadonlyMap<string, Course>): string[] {
  if (raw === "") return [];
  if (raw.includes(SELECTION_SEPARATOR)) return raw.split(SELECTION_SEPARATOR);
  if (!raw.includes(LEGACY_SELECTION_SEPARATOR)) return [raw];
  const legacy = raw.split(LEGACY_SELECTION_SEPARATOR);
  const looksLegacy = legacy.every((chunk) => byCode.has(chunk.split("-")[0] ?? ""));
  return looksLegacy ? legacy : [raw];
}

export function toBase64Url(text: string): string {
  let binary = "";
  new TextEncoder().encode(text).forEach((byte) => {
    binary += String.fromCharCode(byte);
  });
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function fromBase64Url(
  value: string,
  maxLength: number = MAX_O_PARAM_LENGTH,
): string | null {
  if (value.length === 0 || value.length > maxLength || !BASE64URL_RE.test(value)) {
    return null;
  }
  try {
    const base64 = value.replace(/-/g, "+").replace(/_/g, "/");
    const binary = atob(base64 + "=".repeat((4 - (base64.length % 4)) % 4));
    return new TextDecoder().decode(Uint8Array.from(binary, (char) => char.charCodeAt(0)));
  } catch {
    return null;
  }
}

export function encodeState(state: PlanState): PlanSearch {
  const search: PlanSearch = {};
  if (state.selections.length > 0) {
    search.s = state.selections
      .map((sel) =>
        [
          sel.code,
          SECTION_TYPES.map((type) => sel.picks[type])
            .filter((id) => id !== undefined)
            .join("."),
          sel.bg.replace("#", "").toLowerCase(),
          sel.fg.replace("#", "").toLowerCase(),
          ...(sel.hidden ? ["h"] : []),
        ].join("-"),
      )
      .join(SELECTION_SEPARATOR);

    const compact: Record<string, Record<string, (number | string)[][]>> = {};
    for (const sel of state.selections) {
      const entries = Object.entries(state.overrides[sel.code] ?? {}).filter(
        ([sectionId, meetings]) => sectionId !== CUSTOM_SECTION_ID || meetings.length > 0,
      );
      if (entries.length === 0) continue;
      compact[sel.code] = Object.fromEntries(
        entries.map(([sectionId, meetings]) => [
          sectionId,
          meetings.map((m) => [m.day, m.start, m.end, m.location]),
        ]),
      );
    }
    if (Object.keys(compact).length > 0) search.o = toBase64Url(JSON.stringify(compact));
  }

  const sanitizedPersonal = sanitizePersonalBlocks(state.personalBlocks);
  if (sanitizedPersonal.length > 0) {
    const compactPersonal = sanitizedPersonal.map((pb) => [
      pb.id,
      pb.title,
      pb.days,
      pb.start,
      pb.end,
      pb.location ?? "",
      pb.blocksConflict !== false ? 1 : 0,
    ]);
    search.p = toBase64Url(JSON.stringify(compactPersonal));
  }
  return search;
}

function parseMeetings(raw: unknown): Meeting[] | null {
  if (!Array.isArray(raw)) return null;
  const meetings: Meeting[] = [];
  for (const item of raw.slice(0, MAX_MEETINGS)) {
    if (!Array.isArray(item)) continue;
    const [day, start, end, location] = item as unknown[];
    if (typeof day !== "number" || typeof start !== "number" || typeof end !== "number") continue;
    if (!Number.isInteger(day) || !Number.isInteger(start) || !Number.isInteger(end)) continue;
    if (day < 1 || day > 6 || start < 0 || end > 24 * 60 || start >= end) continue;
    meetings.push({
      day,
      start,
      end,
      location: typeof location === "string" ? sanitizePlainText(location, MAX_LOCATION) : "",
    });
  }
  return meetings;
}

function parseOverrides(value: string | undefined, selected: Course[]): Overrides {
  if (!value) return {};
  const decoded = fromBase64Url(value);
  if (!decoded) return {};
  const raw = safeJsonParse<unknown>(decoded, { maxBytes: MAX_O_PARAM_LENGTH });
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return {};
  const data = raw as Record<string, unknown>;
  const overrides: Overrides = {};
  for (const course of selected) {
    if (!Object.prototype.hasOwnProperty.call(data, course.code)) continue;
    const perCourse = data[course.code];
    if (typeof perCourse !== "object" || perCourse === null || Array.isArray(perCourse)) continue;
    const result: Record<string, Meeting[]> = {};
    for (const [sectionId, rawMeetings] of Object.entries(perCourse as Record<string, unknown>)) {
      const known =
        sectionId === CUSTOM_SECTION_ID || course.sections.some((s) => s.id === sectionId);
      const meetings = parseMeetings(rawMeetings);
      if (known && meetings) result[sectionId] = meetings;
    }
    if (Object.keys(result).length > 0) overrides[course.code] = result;
  }
  return overrides;
}

function parsePersonalBlocks(value: string | undefined): PersonalBlock[] {
  if (!value) return [];
  const decoded = fromBase64Url(value);
  if (!decoded) return [];
  const raw = safeJsonParse<unknown>(decoded, { maxBytes: MAX_P_PARAM_LENGTH });
  if (!Array.isArray(raw)) return [];
  const candidates: Partial<PersonalBlock>[] = [];
  for (const item of raw.slice(0, MAX_PERSONAL_BLOCKS)) {
    if (!Array.isArray(item)) continue;
    const [id, title, days, start, end, location, blocksConflict] = item as unknown[];
    const candidate: Partial<PersonalBlock> = {};
    if (typeof id === "string") candidate.id = id;
    if (typeof title === "string") candidate.title = title;
    if (Array.isArray(days)) candidate.days = days as number[];
    if (typeof start === "number") candidate.start = start;
    if (typeof end === "number") candidate.end = end;
    if (typeof location === "string") candidate.location = location;
    if (blocksConflict === 0 || blocksConflict === false) {
      candidate.blocksConflict = false;
    } else {
      candidate.blocksConflict = true;
    }
    candidates.push(candidate);
  }
  return sanitizePersonalBlocks(candidates);
}

/** Rebuilds the timetable from a link; unknown courses, sections and broken values are dropped. */
export function decodeState(search: PlanSearch, courses: CourseLookup): PlanState {
  const state: PlanState = { selections: [], overrides: {} };
  const selected: Course[] = [];
  const selectedSet = new Set<string>();
  const raw = typeof search.s === "string" ? search.s.slice(0, MAX_S_PARAM_LENGTH) : "";
  if (raw !== "") {
    const byCode: ReadonlyMap<string, Course> = isCourseMap(courses)
      ? courses
      : new Map(courses.map((course) => [course.code, course]));
    const chunks = splitSelections(raw, byCode).slice(0, MAX_SELECTIONS);
    for (const chunk of chunks) {
      const [code, sectionPart, bgPart, fgPart, flagPart] = chunk.split("-");
      const course = code ? byCode.get(code) : undefined;
      if (!course || selectedSet.has(course.code)) continue;
      const ids = (sectionPart ?? "").split(".");
      const picks: Partial<Record<SectionType, string>> = {};
      for (const type of SECTION_TYPES) {
        const ofType = course.sections.filter((s) => s.type === type);
        const section = ofType.find((s) => ids.includes(s.id)) ?? ofType[0];
        if (section) picks[type] = section.id;
      }
      const preset = presetAt(selected.length);
      const bg = `#${bgPart ?? ""}`.toLowerCase();
      const fg = `#${fgPart ?? ""}`.toLowerCase();
      const hidden = flagPart === "h";
      selected.push(course);
      selectedSet.add(course.code);
      state.selections.push({
        code: course.code,
        picks,
        bg: isHexColor(bg) ? bg : preset.bg,
        fg: isHexColor(fg) ? fg : preset.fg,
        ...(hidden ? { hidden: true } : {}),
      });
    }
    state.overrides = parseOverrides(search.o, selected);
  }
  const personalBlocks = parsePersonalBlocks(search.p);
  if (personalBlocks.length > 0) {
    state.personalBlocks = personalBlocks;
  }
  return state;
}
