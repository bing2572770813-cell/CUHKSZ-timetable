import { safeJsonParse, sanitizePlainText, stripDangerousKeys } from "../security";
import { MAX_PLAN_NAME_LENGTH } from "./plans";
import { getCourse, hasPlanContent } from "./state";
import type { CourseLookup, PlanState } from "./types";
import { decodeState, encodeState, type PlanSearch } from "./url-state";

export const SHARE_PARAM_KEY = "plan";
export const SHARE_PAYLOAD_VERSION = 1 as const;
export const MAX_SHARE_TOKEN_LENGTH = 16384;

const BASE64URL_RE = /^[A-Za-z0-9_-]+$/;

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

function toBase64Url(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(token: string): string | null {
  if (token.length === 0 || token.length > MAX_SHARE_TOKEN_LENGTH || !BASE64URL_RE.test(token)) {
    return null;
  }
  try {
    const base64 = token.replace(/-/g, "+").replace(/_/g, "/");
    const padded = base64 + "=".repeat((4 - (base64.length % 4)) % 4);
    const binary = atob(padded);
    return new TextDecoder().decode(Uint8Array.from(binary, (char) => char.charCodeAt(0)));
  } catch {
    return null;
  }
}

/**
 * Encodes a schedule plan (selected courses/sections, colors, custom overrides, and optional name)
 * into a compact URL-safe base64url token suitable for `?plan=...` or `#plan=...`.
 * Returns an empty string when the plan has no selected courses.
 */
export function encodeSharePlan(state: PlanState, name?: string): string {
  const encoded: PlanSearch = encodeState(state);
  if (!encoded.s && !encoded.p) return "";

  const payload: EncodedSharePayload = {
    v: SHARE_PAYLOAD_VERSION,
    s: encoded.s ?? "",
  };
  const cleanName = name ? sanitizePlainText(name, MAX_PLAN_NAME_LENGTH).trim() : "";
  if (cleanName) payload.n = cleanName;
  if (encoded.o) payload.o = encoded.o;
  if (encoded.p) payload.p = encoded.p;

  return toBase64Url(JSON.stringify(payload));
}

/**
 * Decodes a `?plan=...` or `#plan=...` token back into a validated `SharedPlanPayload`.
 * Safely returns `null` on malformed, oversized, corrupted, or empty inputs without throwing.
 */
export function decodeSharePlan(
  token: string | null | undefined,
  courses: CourseLookup,
): SharedPlanPayload | null {
  if (!token || typeof token !== "string") return null;
  const trimmed = token.trim();
  const decodedJson = fromBase64Url(trimmed);
  if (!decodedJson) return null;

  const parsed = safeJsonParse<unknown>(decodedJson, { maxBytes: MAX_SHARE_TOKEN_LENGTH });
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;

  const record = stripDangerousKeys(parsed) as Record<string, unknown>;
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
    credits += getCourse(courses, sel.code)?.credits ?? 0;
  }

  return {
    name,
    state,
    courseCount: state.selections.length,
    credits,
  };
}

/**
 * Extracts a `plan` share token from either `?plan=...` query params or `#plan=...` hash fragment.
 * Supports full URL strings or `{ search, hash }` location objects.
 */
export function extractShareTokenFromUrl(
  input: string | { search?: string; hash?: string },
): string | null {
  let search = "";
  let hash = "";

  if (typeof input === "string") {
    try {
      const parsed = new URL(input, "http://localhost");
      search = parsed.search;
      hash = parsed.hash;
    } catch {
      return null;
    }
  } else {
    search = input.search ?? "";
    hash = input.hash ?? "";
  }

  if (search) {
    const queryParams = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
    const fromQuery = queryParams.get(SHARE_PARAM_KEY)?.trim();
    if (fromQuery) return fromQuery;
  }

  if (hash) {
    const rawHash = hash.startsWith("#") ? hash.slice(1) : hash;
    if (rawHash.startsWith(`${SHARE_PARAM_KEY}=`)) {
      const hashParams = new URLSearchParams(rawHash);
      const fromHash = hashParams.get(SHARE_PARAM_KEY)?.trim();
      if (fromHash) return fromHash;
    } else if (rawHash.includes(`${SHARE_PARAM_KEY}=`)) {
      const hashParams = new URLSearchParams(rawHash);
      const fromHash = hashParams.get(SHARE_PARAM_KEY)?.trim();
      if (fromHash) return fromHash;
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
  const token = encodeSharePlan(state, name);
  if (!token) return `${origin}${pathname}`;
  const prefix = mode === "hash" ? "#" : "?";
  return `${origin}${pathname}${prefix}${SHARE_PARAM_KEY}=${token}`;
}
