export interface SafeParseSchema<T> {
  safeParse(input: unknown): { success: true; data: T } | { success: false };
}

const DANGEROUS_KEYS = new Set(["__proto__", "constructor", "prototype"]);

const DEFAULT_MAX_JSON_BYTES = 64 * 1024;
const DEFAULT_MAX_PARAM_LENGTH = 4096;
const DEFAULT_ALLOWED_URL_PROTOCOLS = ["https:", "http:"] as const;

const HTML_ESCAPE_MAP: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
  "`": "&#96;",
};

const HTML_ESCAPE_RE = /[&<>"'`]/g;

/** Returns true if a string contains any ASCII control character (0x00-0x1F or 0x7F). */
function hasAsciiControlChar(input: string): boolean {
  for (let i = 0; i < input.length; i += 1) {
    const code = input.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) return true;
  }
  return false;
}

/** Strips ASCII/C1 control characters and Unicode bidirectional override/isolate controls. */
function stripControlAndBidiChars(input: string): string {
  let result = "";
  for (let i = 0; i < input.length; i += 1) {
    const code = input.charCodeAt(i);
    const isControl = code <= 0x1f || (code >= 0x7f && code <= 0x9f);
    const isBidi = (code >= 0x202a && code <= 0x202e) || (code >= 0x2066 && code <= 0x2069);
    if (!isControl && !isBidi) {
      result += input[i];
    }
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
  return DANGEROUS_KEYS.has(key);
}

/**
 * Recursively clones plain JSON-compatible data while dropping prototype-polluting keys
 * (`__proto__`, `constructor`, `prototype`).
 */
export function stripDangerousKeys<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => stripDangerousKeys(item)) as T;
  }
  if (value !== null && typeof value === "object") {
    const clean: Record<string, unknown> = Object.create(null) as Record<string, unknown>;
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
      if (isDangerousKey(key)) continue;
      clean[key] = stripDangerousKeys(entry);
    }
    return Object.assign({}, clean) as T;
  }
  return value;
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
  if (typeof raw !== "string") return null;
  const maxBytes = options.maxBytes ?? DEFAULT_MAX_JSON_BYTES;
  if (raw.length === 0 || new TextEncoder().encode(raw).byteLength > maxBytes) {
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
    const validated = options.schema.safeParse(sanitized);
    return validated.success ? validated.data : null;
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
  if (!storage || typeof key !== "string" || key.length === 0) {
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
}

/**
 * Validates and normalizes a URL string, rejecting dangerous schemes such as
 * `javascript:`, `data:`, `vbscript:`, `file:`, and control-character obfuscation.
 */
export function sanitizeUrl(rawUrl: string, options: SanitizeUrlOptions = {}): string | null {
  if (typeof rawUrl !== "string") return null;

  // Reject any embedded ASCII control characters (tabs, newlines, NULs) used to bypass scheme checks.
  if (hasAsciiControlChar(rawUrl)) return null;

  const trimmed = rawUrl.trim();
  if (trimmed.length === 0) return null;

  const allowRelative = options.allowRelative ?? true;
  const allowedProtocols = options.allowedProtocols ?? DEFAULT_ALLOWED_URL_PROTOCOLS;

  // Reject protocol-relative URLs like "//evil.com" to prevent open-redirect / origin confusion.
  if (trimmed.startsWith("//")) return null;

  if (
    allowRelative &&
    (trimmed.startsWith("/") || trimmed.startsWith("#") || trimmed.startsWith("?"))
  ) {
    // Reject backslashes in relative paths which some browsers normalize as "//host".
    if (trimmed.startsWith("/\\")) return null;
    return trimmed;
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  const protocol = parsed.protocol.toLowerCase();
  if (!allowedProtocols.includes(protocol)) {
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
  const cleaned = stripControlAndBidiChars(raw);
  if (cleaned.length === 0 || cleaned.length > maxLength) return undefined;
  if (options.pattern && !options.pattern.test(cleaned)) return undefined;
  return cleaned;
}

/** Escapes HTML special characters to neutralize untrusted text before HTML interpolation. */
export function escapeHtml(input: string): string {
  return input.replace(HTML_ESCAPE_RE, (ch) => HTML_ESCAPE_MAP[ch] ?? ch);
}

/** Strips ASCII control characters and Unicode bidi overrides, and enforces an optional length cap. */
export function sanitizePlainText(input: string, maxLength?: number): string {
  const cleaned = stripControlAndBidiChars(input);
  if (maxLength !== undefined && maxLength >= 0) {
    return cleaned.slice(0, maxLength);
  }
  return cleaned;
}

/** Validates a CSS identifier (selector token or custom property name) to prevent CSS injection. */
export function sanitizeCssIdentifier(input: string): string | null {
  if (typeof input !== "string") return null;
  return CSS_IDENTIFIER_RE.test(input) ? input : null;
}

/** Validates a CSS color value to prevent CSS rule breakout or `url()`/`expression()` injection. */
export function sanitizeCssColor(input: string): string | null {
  if (typeof input !== "string") return null;
  const trimmed = input.trim();
  if (trimmed.length === 0 || trimmed.length > 140) return null;
  if (/[;{}<>\\"']/.test(trimmed) || hasAsciiControlChar(trimmed)) return null;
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

/** Builds a hardened `document.cookie` string with `SameSite` and optional `Secure` attributes. */
export function buildSafeCookieHeader(
  name: string,
  value: string,
  options: SafeCookieOptions = {},
): string {
  const safeName = name.replace(/[^a-zA-Z0-9._-]/g, "");
  const safeValue = encodeURIComponent(value);
  const path = options.path ?? "/";
  const sameSite = options.sameSite ?? "Lax";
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
