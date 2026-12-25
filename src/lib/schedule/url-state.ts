import { isDangerousKey, safeJsonParse, sanitizePlainText } from "../security";
import { isHexColor, normalizeHexColor, presetAt } from "./palette";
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
const BASE64_CHUNK_SIZE = 8192;

const UTF8_ENCODER = new TextEncoder();
const UTF8_DECODER = new TextDecoder("utf-8", { fatal: true });

/** Separates selections in `s`; "~" survives URLs untouched and occurs in no code or section id. */
const SELECTION_SEPARATOR = "~";
/** Links made before the course data moved to "SPRING_L01" ids joined selections with "_". */
const LEGACY_SELECTION_SEPARATOR = "_";

function compareAscii(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function isValidMeetingBounds(day: unknown, start: unknown, end: unknown): boolean {
  return (
    typeof day === "number" &&
    typeof start === "number" &&
    typeof end === "number" &&
    Number.isInteger(day) &&
    Number.isInteger(start) &&
    Number.isInteger(end) &&
    day >= 1 &&
    day <= 6 &&
    start >= 0 &&
    end <= 24 * 60 &&
    start < end
  );
}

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
  if (typeof text !== "string" || text.length === 0) return "";
  const bytes = UTF8_ENCODER.encode(text);
  let binary = "";
  for (let i = 0; i < bytes.length; i += BASE64_CHUNK_SIZE) {
    const chunk = bytes.subarray(i, Math.min(i + BASE64_CHUNK_SIZE, bytes.length));
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function fromBase64Url(
  value: string,
  maxLength: number = MAX_O_PARAM_LENGTH,
): string | null {
  if (
    typeof value !== "string" ||
    !Number.isFinite(maxLength) ||
    maxLength <= 0 ||
    value.length === 0 ||
    value.length > maxLength ||
    value.length % 4 === 1 ||
    !BASE64URL_RE.test(value)
  ) {
    return null;
  }
  try {
    const base64 = value.replace(/-/g, "+").replace(/_/g, "/");
    const padded = base64 + "=".repeat((4 - (base64.length % 4)) % 4);
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return UTF8_DECODER.decode(bytes);
  } catch {
    return null;
  }
}

export function encodeState(state: PlanState): PlanSearch {
  const search: PlanSearch = {};
  if (!state || typeof state !== "object") return search;

  const rawSelections = Array.isArray(state.selections) ? state.selections : [];
  if (rawSelections.length > 0) {
    const seenCodes = new Set<string>();
    const chunks: string[] = [];
    const compact: Record<string, Record<string, (number | string)[][]>> = {};
    const overrides =
      state.overrides && typeof state.overrides === "object" ? state.overrides : undefined;

    for (const sel of rawSelections) {
      if (chunks.length >= MAX_SELECTIONS) break;
      if (!sel || typeof sel !== "object" || typeof sel.code !== "string") continue;
      const code = sel.code;
      if (code.length === 0 || isDangerousKey(code) || seenCodes.has(code)) continue;
      seenCodes.add(code);

      const picks = sel.picks && typeof sel.picks === "object" ? sel.picks : {};
      const sectionIds: string[] = [];
      for (const type of SECTION_TYPES) {
        const id = picks[type];
        if (typeof id === "string" && id.length > 0) {
          sectionIds.push(id);
        }
      }

      const preset = presetAt(chunks.length);
      const bg = (normalizeHexColor(sel.bg) ?? preset.bg).slice(1);
      const fg = (normalizeHexColor(sel.fg) ?? preset.fg).slice(1);
      chunks.push([code, sectionIds.join("."), bg, fg, ...(sel.hidden ? ["h"] : [])].join("-"));

      if (!overrides || !Object.prototype.hasOwnProperty.call(overrides, code)) continue;
      const perCourse = overrides[code];
      if (!perCourse || typeof perCourse !== "object" || Array.isArray(perCourse)) continue;

      const sortedEntries = Object.entries(perCourse)
        .filter(
          ([sectionId, meetings]) =>
            sectionId.length > 0 && !isDangerousKey(sectionId) && Array.isArray(meetings),
        )
        .sort(([a], [b]) => compareAscii(a, b));

      const compactCourse: Record<string, (number | string)[][]> = {};
      for (const [sectionId, rawMeetings] of sortedEntries) {
        const compactMeetings: (number | string)[][] = [];
        for (const m of rawMeetings) {
          if (compactMeetings.length >= MAX_MEETINGS) break;
          if (!m || typeof m !== "object") continue;
          if (!isValidMeetingBounds(m.day, m.start, m.end)) continue;
          const location =
            typeof m.location === "string" ? sanitizePlainText(m.location, MAX_LOCATION) : "";
          compactMeetings.push([m.day, m.start, m.end, location]);
        }
        if (sectionId === CUSTOM_SECTION_ID && compactMeetings.length === 0) continue;
        compactCourse[sectionId] = compactMeetings;
      }

      if (Object.keys(compactCourse).length > 0) {
        compact[code] = compactCourse;
      }
    }

    if (chunks.length > 0) {
      search.s = chunks.join(SELECTION_SEPARATOR);
      if (Object.keys(compact).length > 0) {
        search.o = toBase64Url(JSON.stringify(compact));
      }
    }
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
  for (const item of raw) {
    if (meetings.length >= MAX_MEETINGS) break;
    if (!Array.isArray(item)) continue;
    const [day, start, end, location] = item as unknown[];
    if (!isValidMeetingBounds(day, start, end)) continue;
    meetings.push({
      day: day as number,
      start: start as number,
      end: end as number,
      location: typeof location === "string" ? sanitizePlainText(location, MAX_LOCATION) : "",
    });
  }
  return meetings;
}

function parseOverrides(value: string | undefined, selected: Course[]): Overrides {
  if (typeof value !== "string" || value.length === 0) return {};
  const decoded = fromBase64Url(value, MAX_O_PARAM_LENGTH);
  if (!decoded) return {};
  const raw = safeJsonParse<unknown>(decoded, { maxBytes: MAX_O_PARAM_LENGTH });
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return {};
  const data = raw as Record<string, unknown>;
  const overrides: Overrides = {};
  for (const course of selected) {
    if (isDangerousKey(course.code)) continue;
    if (!Object.prototype.hasOwnProperty.call(data, course.code)) continue;
    const perCourse = data[course.code];
    if (typeof perCourse !== "object" || perCourse === null || Array.isArray(perCourse)) continue;
    const knownSectionIds = new Set<string>(course.sections.map((s) => s.id));
    knownSectionIds.add(CUSTOM_SECTION_ID);
    const result: Record<string, Meeting[]> = {};
    for (const [sectionId, rawMeetings] of Object.entries(perCourse as Record<string, unknown>)) {
      if (isDangerousKey(sectionId) || !knownSectionIds.has(sectionId)) continue;
      const meetings = parseMeetings(rawMeetings);
      if (meetings) result[sectionId] = meetings;
    }
    if (Object.keys(result).length > 0) overrides[course.code] = result;
  }
  return overrides;
}

function parsePersonalBlocks(value: string | undefined): PersonalBlock[] {
  if (typeof value !== "string" || value.length === 0) return [];
  const decoded = fromBase64Url(value, MAX_P_PARAM_LENGTH);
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
    if (Array.isArray(days)) {
      candidate.days = days.filter(
        (day): day is number =>
          typeof day === "number" && Number.isInteger(day) && day >= 1 && day <= 6,
      );
    }
    if (typeof start === "number" && Number.isInteger(start)) candidate.start = start;
    if (typeof end === "number" && Number.isInteger(end)) candidate.end = end;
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

/** Normalizes raw `s` input without throwing on malformed percent-encoding or control characters. */
function normalizeSelectionParam(raw: unknown): string {
  if (typeof raw !== "string" || raw.length === 0) return "";
  // Cap raw input before URI decoding to bound work on oversized strings.
  const bounded = raw.slice(0, MAX_S_PARAM_LENGTH * 3);
  let decoded = bounded;
  if (bounded.includes("%")) {
    try {
      decoded = decodeURIComponent(bounded);
    } catch {
      decoded = bounded;
    }
  }
  return sanitizePlainText(decoded, MAX_S_PARAM_LENGTH);
}

/** Rebuilds the timetable from a link; unknown courses, sections and broken values are dropped. */
export function decodeState(search: PlanSearch, courses: CourseLookup): PlanState {
  const state: PlanState = { selections: [], overrides: {} };
  if (!search || typeof search !== "object") return state;

  const selected: Course[] = [];
  const selectedSet = new Set<string>();
  const raw = normalizeSelectionParam(search.s);
  if (raw !== "") {
    const byCode: ReadonlyMap<string, Course> = isCourseMap(courses)
      ? courses
      : new Map(courses.map((course) => [course.code, course]));
    const chunks = splitSelections(raw, byCode).slice(0, MAX_SELECTIONS);
    for (const chunk of chunks) {
      const [code, sectionPart, bgPart, fgPart, flagPart] = chunk.split("-");
      if (!code || isDangerousKey(code)) continue;
      const course = byCode.get(code);
      if (!course || selectedSet.has(course.code)) continue;
      const idSet = new Set((sectionPart ?? "").split("."));
      const picks: Partial<Record<SectionType, string>> = {};
      for (const type of SECTION_TYPES) {
        let firstOfType: string | undefined;
        let matched: string | undefined;
        for (const section of course.sections) {
          if (section.type !== type) continue;
          if (firstOfType === undefined) firstOfType = section.id;
          if (idSet.has(section.id)) {
            matched = section.id;
            break;
          }
        }
        const chosen = matched ?? firstOfType;
        if (chosen !== undefined) picks[type] = chosen;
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
