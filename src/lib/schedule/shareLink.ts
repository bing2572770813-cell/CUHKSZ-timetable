import { safeJsonParse, sanitizePlainText } from "../security";
import { MAX_PLAN_NAME_LENGTH } from "./plans";
import { getCourse, hasPlanContent } from "./state";
import type { CourseLookup, PlanState } from "./types";
import {
  decodeState,
  encodeState,
  fromBase64Url,
  MAX_O_PARAM_LENGTH,
  toBase64Url,
  type PlanSearch,
} from "./url-state";

export const SHARE_PARAM_KEY = "plan";
export const SHARE_PAYLOAD_VERSION = 1 as const;
export const MAX_SHARE_TOKEN_LENGTH = MAX_O_PARAM_LENGTH;

const MAX_SHARE_URL_LENGTH = MAX_SHARE_TOKEN_LENGTH * 2 + 2048;

interface EncodedSharePayload {
  v: typeof SHARE_PAYLOAD_VERSION;
  n?: string;
  s: string;
  o?: string;
  p?: string;
}

export interface SharedPlanPayload {
  name: string;
  state: PlanState;
  courseCount: number;
  credits: number;
}

/**
 * Encodes a schedule plan (selected courses/sections, colors, custom overrides, and optional name)
 * into a compact URL-safe base64url token suitable for `?plan=...` or `#plan=...`.
 * Returns an empty string when the plan has no encodable content.
 */
export function encodeSharePlan(state: PlanState, name?: string): string {
  const encoded: PlanSearch = encodeState(state);
  if (!encoded.s && !encoded.p) return "";

  const payload: EncodedSharePayload = {
    v: SHARE_PAYLOAD_VERSION,
    s: encoded.s ?? "",
  };
  const cleanName =
    typeof name === "string" ? sanitizePlainText(name, MAX_PLAN_NAME_LENGTH).trim() : "";
  if (cleanName) payload.n = cleanName;
  if (encoded.o) payload.o = encoded.o;
  if (encoded.p) payload.p = encoded.p;

  return toBase64Url(JSON.stringify(payload));
}

/**
 * Decodes a `?plan=...` or `#plan=...` token back into a validated `SharedPlanPayload`.
 * Returns `null` on malformed, oversized, corrupted, or empty inputs without throwing.
 */
export function decodeSharePlan(
  token: string | null | undefined,
  courses: CourseLookup,
): SharedPlanPayload | null {
  if (!token || typeof token !== "string") return null;
  const trimmed = token.trim();
  const decodedJson = fromBase64Url(trimmed, MAX_SHARE_TOKEN_LENGTH);
  if (!decodedJson) return null;

  // safeJsonParse already strips prototype-polluting keys (__proto__, constructor, prototype).
  const parsed = safeJsonParse<unknown>(decodedJson, { maxBytes: MAX_SHARE_TOKEN_LENGTH });
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;

  const record = parsed as Record<string, unknown>;
  if (record["v"] !== SHARE_PAYLOAD_VERSION) return null;
  if (typeof record["s"] !== "string") return null;

  const search: PlanSearch = {};
  if (record["s"].length > 0) {
    search.s = record["s"];
  }
  if (typeof record["o"] === "string" && record["o"].length > 0) {
    search.o = record["o"];
  }
  if (typeof record["p"] === "string" && record["p"].length > 0) {
    search.p = record["p"];
  }
  if (!search.s && !search.p) return null;

  const state = decodeState(search, courses);
  if (!hasPlanContent(state)) return null;

  const rawName =
    typeof record["n"] === "string"
      ? sanitizePlainText(record["n"], MAX_PLAN_NAME_LENGTH).trim()
      : "";
  const name = rawName || "分享方案";

  let credits = 0;
  for (const sel of state.selections) {
    const courseCredits = getCourse(courses, sel.code)?.credits;
    if (typeof courseCredits === "number" && Number.isFinite(courseCredits) && courseCredits > 0) {
      credits += courseCredits;
    }
  }

  return {
    name,
    state,
    courseCount: state.selections.length,
    credits,
  };
}

/** Decodes a single `application/x-www-form-urlencoded` component, returning `null` on `URIError`. */
function safeDecodeParamComponent(raw: string): string | null {
  try {
    return decodeURIComponent(raw.replace(/\+/g, " "));
  } catch {
    return null;
  }
}

/**
 * Extracts `SHARE_PARAM_KEY` from a raw query/hash parameter segment without throwing on
 * malformed percent-encoding (`URIError`), rejecting control/bidi characters and oversized values.
 */
function extractPlanParam(rawSegment: string): string | null {
  if (rawSegment.length === 0 || rawSegment.length > MAX_SHARE_URL_LENGTH) return null;

  for (const pair of rawSegment.split("&")) {
    if (pair.length === 0) continue;
    const eqIdx = pair.indexOf("=");
    if (eqIdx <= 0) continue;
    const key = safeDecodeParamComponent(pair.slice(0, eqIdx));
    if (key !== SHARE_PARAM_KEY) continue;

    const decoded = safeDecodeParamComponent(pair.slice(eqIdx + 1));
    if (decoded === null) return null;
    const trimmed = decoded.trim();
    if (trimmed.length === 0 || trimmed.length > MAX_SHARE_TOKEN_LENGTH) return null;
    // Reject tokens containing embedded ASCII/C1 control or Unicode bidi override characters.
    if (sanitizePlainText(trimmed) !== trimmed) return null;
    return trimmed;
  }

  return null;
}

/**
 * Extracts a `plan` share token from either `?plan=...` query params or `#plan=...` hash fragment.
 * Supports full URL strings or `{ search, hash }` location objects.
 */
export function extractShareTokenFromUrl(
  input: string | { search?: string; hash?: string },
): string | null {
  if (!input) return null;

  let search = "";
  let hash = "";

  if (typeof input === "string") {
    if (input.length === 0 || input.length > MAX_SHARE_URL_LENGTH) return null;
    try {
      const parsed = new URL(input, "http://localhost");
      search = parsed.search;
      hash = parsed.hash;
    } catch {
      return null;
    }
  } else if (typeof input === "object") {
    search = typeof input.search === "string" ? input.search : "";
    hash = typeof input.hash === "string" ? input.hash : "";
  } else {
    return null;
  }

  if (search) {
    const rawQuery = search.startsWith("?") ? search.slice(1) : search;
    const fromQuery = extractPlanParam(rawQuery);
    if (fromQuery) return fromQuery;
  }

  if (hash) {
    const rawHash = hash.startsWith("#") ? hash.slice(1) : hash;
    const direct = extractPlanParam(rawHash);
    if (direct) return direct;
    const queryIdx = rawHash.indexOf("?");
    if (queryIdx !== -1) {
      const fromHashQuery = extractPlanParam(rawHash.slice(queryIdx + 1));
      if (fromHashQuery) return fromHashQuery;
    }
  }

  return null;
}

/**
 * Builds a complete shareable permalink URL (`?plan=...` by default, or `#plan=...`).
 */
export function buildShareUrl(
  origin: string,
  pathname: string,
  state: PlanState,
  name?: string,
  mode: "query" | "hash" = "query",
): string {
  const safeOrigin = typeof origin === "string" ? sanitizePlainText(origin) : "";
  const safePathname = typeof pathname === "string" ? sanitizePlainText(pathname) : "";
  const token = encodeSharePlan(state, name);
  if (!token) return `${safeOrigin}${safePathname}`;
  const prefix = mode === "hash" ? "#" : "?";
  return `${safeOrigin}${safePathname}${prefix}${SHARE_PARAM_KEY}=${token}`;
}
