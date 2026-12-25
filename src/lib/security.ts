export interface SafeParseSchema<T> {
  safeParse(input: unknown): { success: true; data: T } | { success: false };
}

const DANGEROUS_KEYS = new Set(["__proto__", "constructor", "prototype"]);

const DEFAULT_MAX_JSON_BYTES = 64 * 1024;
const DEFAULT_MAX_PARAM_LENGTH = 4096;
const DEFAULT_MAX_URL_LENGTH = 8192;
const MAX_STRIP_DEPTH = 64;
const MAX_CSS_COLOR_RAW_LENGTH = 256;
const DEFAULT_ALLOWED_URL_PROTOCOLS = ["https:", "http:"] as const;

const UTF8_ENCODER = new TextEncoder();

const HTML_ESCAPE_MAP: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
  "`": "&#96;",
};

const HTML_ESCAPE_RE = /[&<>"'`]/g;

/** Returns true if a UTF-16 code unit is an ASCII/C1 control char or Unicode bidi control. */
function isControlOrBidiCode(code: number): boolean {
  return (
    code <= 0x1f ||
    (code >= 0x7f && code <= 0x9f) ||
    (code >= 0x202a && code <= 0x202e) ||
    (code >= 0x2066 && code <= 0x2069)
  );
}

/** Returns true if a UTF-16 code unit is an invisible format char used for scheme obfuscation. */
function isInvisibleFormatCode(code: number): boolean {
  return (
    code === 0x00ad ||
    code === 0x200b ||
    code === 0x200c ||
    code === 0x200d ||
    code === 0x2060 ||
    code === 0xfeff
  );
}

/** Returns true if a string contains any ASCII control character (0x00-0x1F or 0x7F). */
function hasAsciiControlChar(input: string): boolean {
  for (let i = 0; i < input.length; i += 1) {
    const code = input.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) return true;
  }
  return false;
}

/** Returns true if a string contains ASCII/C1 control, bidi, or invisible format characters. */
function hasUnsafeUrlChar(input: string): boolean {
  for (let i = 0; i < input.length; i += 1) {
    const code = input.charCodeAt(i);
    if (isControlOrBidiCode(code) || isInvisibleFormatCode(code)) {
      return true;
    }
  }
  return false;
}

/**
 * Strips ASCII/C1 control characters and Unicode bidirectional override/isolate controls
 * in O(n) time, with a zero-copy fast path and optional early stop at `maxLength`.
 */
function stripControlAndBidiChars(input: string, maxLength?: number): string {
  const limit = maxLength !== undefined ? maxLength : Number.POSITIVE_INFINITY;
  if (limit <= 0) return "";

  let result = "";
  let segmentStart = 0;
  let kept = 0;
  let dirty = false;

  for (let i = 0; i < input.length; i += 1) {
    const code = input.charCodeAt(i);
    if (isControlOrBidiCode(code)) {
      dirty = true;
      if (i > segmentStart) {
        result += input.slice(segmentStart, i);
      }
      segmentStart = i + 1;
      continue;
    }
    kept += 1;
    if (kept >= limit) {
      if (!dirty && segmentStart === 0) {
        return input.slice(0, i + 1);
      }
      result += input.slice(segmentStart, i + 1);
      return result;
    }
  }

  if (!dirty) return input;
  if (segmentStart < input.length) {
    result += input.slice(segmentStart);
  }
  return result;
}

/** Strict CSS identifier: alphanumeric, underscore, or hyphen, starting with letter/underscore/hyphen. */
const CSS_IDENTIFIER_RE = /^[a-zA-Z_-][a-zA-Z0-9_-]{0,63}$/;

/** Strict CSS color formats: hex (#rgb/#rgba/#rrggbb/#rrggbbaa), functional rgb/rgba/hsl/hsla/oklch/oklab, CSS var(--name), or simple named color. */
const CSS_HEX_COLOR_RE = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;
const CSS_FUNC_COLOR_RE =
  /^(?:rgb|rgba|hsl|hsla|oklch|oklab|lab|lch|color-mix)\([a-zA-Z0-9\s.,%/+-]{1,120}\)$/;
const CSS_VAR_COLOR_RE = /^var\(--[a-zA-Z0-9_-]{1,64}\)$/;
const CSS_NAMED_COLOR_RE = /^[a-zA-Z]{3,24}$/;

/** Returns true if a property key could trigger prototype pollution. */
export function isDangerousKey(key: string): boolean {
  return typeof key === "string" && DANGEROUS_KEYS.has(key);
}

function stripDangerousKeysInternal(value: unknown, seen: WeakSet<object>, depth: number): unknown {
  if (value === null || typeof value !== "object") {
    return value;
  }
  if (depth >= MAX_STRIP_DEPTH || seen.has(value)) {
    return Array.isArray(value) ? [] : {};
  }
  seen.add(value);
  try {
    if (Array.isArray(value)) {
      return value.map((item) => stripDangerousKeysInternal(item, seen, depth + 1));
    }
    const clean: Record<string, unknown> = Object.create(null) as Record<string, unknown>;
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
      if (isDangerousKey(key)) continue;
      clean[key] = stripDangerousKeysInternal(entry, seen, depth + 1);
    }
    return Object.assign({}, clean);
  } finally {
    seen.delete(value);
  }
}

/**
 * Recursively clones plain JSON-compatible data while dropping prototype-polluting keys
 * (`__proto__`, `constructor`, `prototype`). Guards against cycles and excessive nesting depth.
 */
export function stripDangerousKeys<T>(value: T): T {
  return stripDangerousKeysInternal(value, new WeakSet<object>(), 0) as T;
}

export interface SafeJsonParseOptions<T> {
  maxBytes?: number;
  schema?: SafeParseSchema<T>;
}

/**
 * Parses untrusted JSON with a payload size cap, prototype-pollution key stripping,
 * and optional Zod schema validation. Returns `null` on any malformed or invalid input.
 */
export function safeJsonParse<T = unknown>(
  raw: string,
  options: SafeJsonParseOptions<T> = {},
): T | null {
  if (typeof raw !== "string" || raw.length === 0) return null;
  const maxBytes = options.maxBytes ?? DEFAULT_MAX_JSON_BYTES;
  if (!Number.isFinite(maxBytes) || maxBytes <= 0) return null;

  // O(1) fast rejection: UTF-8 byte length is always >= UTF-16 code unit length for valid strings.
  if (raw.length > maxBytes) return null;
  // Only encode when UTF-8 expansion could push byte length over maxBytes.
  if (raw.length * 3 > maxBytes && UTF8_ENCODER.encode(raw).byteLength > maxBytes) {
    return null;
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw, (key, value: unknown) => (isDangerousKey(key) ? undefined : value));
  } catch {
    return null;
  }

  const sanitized = stripDangerousKeys(parsed);

  if (options.schema) {
    try {
      const validated = options.schema.safeParse(sanitized);
      return validated.success ? validated.data : null;
    } catch {
      return null;
    }
  }

  return sanitized as T;
}

export interface SafeStorageOptions<T> extends SafeJsonParseOptions<T> {
  fallback?: T;
}

/**
 * Reads and safely deserializes JSON from `localStorage`/`sessionStorage`.
 * Recovers gracefully from missing storage, security/quota exceptions, corrupted JSON,
 * prototype-pollution payloads, and schema mismatches.
 */
export function safeStorageGetJson<T = unknown>(
  storage: Pick<Storage, "getItem"> | null | undefined,
  key: string,
  options: SafeStorageOptions<T> = {},
): T | null {
  const fallback = options.fallback ?? null;
  if (
    !storage ||
    typeof storage.getItem !== "function" ||
    typeof key !== "string" ||
    key.length === 0 ||
    hasAsciiControlChar(key)
  ) {
    return fallback;
  }
  let raw: string | null;
  try {
    raw = storage.getItem(key);
  } catch {
    return fallback;
  }
  if (raw === null) return fallback;
  const parsed = safeJsonParse<T>(raw, options);
  return parsed ?? fallback;
}

export interface SanitizeUrlOptions {
  allowedProtocols?: readonly string[];
  allowRelative?: boolean;
  maxLength?: number;
}

/**
 * Validates and normalizes a URL string, rejecting dangerous schemes such as
 * `javascript:`, `data:`, `vbscript:`, `file:`, and control/bidi/zero-width obfuscation.
 */
export function sanitizeUrl(rawUrl: string, options: SanitizeUrlOptions = {}): string | null {
  if (typeof rawUrl !== "string") return null;

  const maxLength = options.maxLength ?? DEFAULT_MAX_URL_LENGTH;
  if (!Number.isFinite(maxLength) || maxLength <= 0 || rawUrl.length > maxLength) {
    return null;
  }

  // Reject any embedded ASCII/C1 control, bidi, or invisible format characters used to bypass scheme checks.
  if (hasUnsafeUrlChar(rawUrl)) return null;

  const trimmed = rawUrl.trim();
  if (trimmed.length === 0) return null;

  const allowRelative = options.allowRelative ?? true;
  const rawAllowedProtocols = options.allowedProtocols ?? DEFAULT_ALLOWED_URL_PROTOCOLS;

  // Reject protocol-relative and leading-backslash URLs like "//evil.com" or "\\evil.com".
  if (trimmed.startsWith("//") || trimmed.startsWith("\\")) return null;

  if (
    allowRelative &&
    (trimmed.startsWith("/") || trimmed.startsWith("#") || trimmed.startsWith("?"))
  ) {
    // Reject backslashes in relative paths which some browsers normalize as "//host".
    if (trimmed.startsWith("/")) {
      const pathEnd = Math.min(
        trimmed.indexOf("?") === -1 ? trimmed.length : trimmed.indexOf("?"),
        trimmed.indexOf("#") === -1 ? trimmed.length : trimmed.indexOf("#"),
      );
      if (trimmed.slice(0, pathEnd).includes("\\")) return null;
    }
    return trimmed;
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  const protocol = parsed.protocol.toLowerCase();
  let protocolAllowed = false;
  for (let i = 0; i < rawAllowedProtocols.length; i += 1) {
    if (rawAllowedProtocols[i]?.toLowerCase() === protocol) {
      protocolAllowed = true;
      break;
    }
  }
  if (!protocolAllowed) {
    return null;
  }

  return parsed.toString();
}

export interface SanitizeSearchParamOptions {
  maxLength?: number;
  pattern?: RegExp;
}

/**
 * Validates and bounds an untrusted URL query parameter value.
 * Drops non-strings, empty strings, control-character payloads, oversized strings,
 * and values failing the optional character allowlist pattern.
 */
export function sanitizeSearchParam(
  raw: unknown,
  options: SanitizeSearchParamOptions = {},
): string | undefined {
  if (typeof raw !== "string") return undefined;
  const maxLength = options.maxLength ?? DEFAULT_MAX_PARAM_LENGTH;
  if (!Number.isFinite(maxLength) || maxLength <= 0) return undefined;

  // O(1) guard against extreme control-character-padded DoS payloads.
  const maxRawLength = Math.max(maxLength * 4, 65_536);
  if (raw.length > maxRawLength) return undefined;

  // Scan at most maxLength + 1 clean chars so oversized payloads bail early.
  const cleaned = stripControlAndBidiChars(raw, maxLength + 1);
  if (cleaned.length === 0 || cleaned.length > maxLength) return undefined;
  if (options.pattern && !options.pattern.test(cleaned)) return undefined;
  return cleaned;
}

/** Escapes HTML special characters to neutralize untrusted text before HTML interpolation. */
export function escapeHtml(input: string): string {
  if (typeof input !== "string" || input.length === 0) return "";
  return input.replace(HTML_ESCAPE_RE, (ch) => HTML_ESCAPE_MAP[ch] ?? ch);
}

/** Strips ASCII/C1 control characters and Unicode bidi overrides, and enforces an optional length cap. */
export function sanitizePlainText(input: string, maxLength?: number): string {
  if (typeof input !== "string" || input.length === 0) return "";
  if (maxLength !== undefined) {
    if (!Number.isFinite(maxLength) || maxLength <= 0) return "";
    return stripControlAndBidiChars(input, Math.floor(maxLength));
  }
  return stripControlAndBidiChars(input);
}

/** Validates a CSS identifier (selector token or custom property name) to prevent CSS injection. */
export function sanitizeCssIdentifier(input: string): string | null {
  if (typeof input !== "string" || input.length === 0 || input.length > 64) return null;
  return CSS_IDENTIFIER_RE.test(input) ? input : null;
}

/** Validates a CSS color value to prevent CSS rule breakout or `url()`/`expression()` injection. */
export function sanitizeCssColor(input: string): string | null {
  if (typeof input !== "string" || input.length === 0 || input.length > MAX_CSS_COLOR_RAW_LENGTH) {
    return null;
  }
  const trimmed = input.trim();
  if (trimmed.length === 0 || trimmed.length > 140) return null;
  if (/[;{}<>\\"']/.test(trimmed) || hasUnsafeUrlChar(trimmed)) return null;
  if (/url\s*\(|expression\s*\(|@import/i.test(trimmed)) return null;

  if (
    CSS_HEX_COLOR_RE.test(trimmed) ||
    CSS_FUNC_COLOR_RE.test(trimmed) ||
    CSS_VAR_COLOR_RE.test(trimmed) ||
    CSS_NAMED_COLOR_RE.test(trimmed)
  ) {
    return trimmed;
  }
  return null;
}

export interface SafeCookieOptions {
  path?: string;
  maxAge?: number;
  sameSite?: "Lax" | "Strict" | "None";
  secure?: boolean;
}

const VALID_SAME_SITE = new Set<string>(["Lax", "Strict", "None"]);

function sanitizeCookiePath(rawPath: string | undefined): string {
  if (typeof rawPath !== "string" || rawPath.length === 0 || rawPath.length > 256) {
    return "/";
  }
  if (!rawPath.startsWith("/") || /[;\s\\]/.test(rawPath) || hasUnsafeUrlChar(rawPath)) {
    return "/";
  }
  return rawPath;
}

/** Builds a hardened `document.cookie` string with `SameSite` and optional `Secure` attributes. */
export function buildSafeCookieHeader(
  name: string,
  value: string,
  options: SafeCookieOptions = {},
): string {
  const safeName = typeof name === "string" ? name.replace(/[^a-zA-Z0-9._-]/g, "") : "";
  const safeValue = encodeURIComponent(typeof value === "string" ? value : "");
  const path = sanitizeCookiePath(options.path);
  const sameSite =
    typeof options.sameSite === "string" && VALID_SAME_SITE.has(options.sameSite)
      ? options.sameSite
      : "Lax";
  const parts = [`${safeName}=${safeValue}`, `path=${path}`];
  if (options.maxAge !== undefined && Number.isFinite(options.maxAge)) {
    parts.push(`max-age=${Math.max(0, Math.floor(options.maxAge))}`);
  }
  parts.push(`SameSite=${sameSite}`);
  if (options.secure || sameSite === "None") {
    parts.push("Secure");
  }
  return parts.join("; ");
}
