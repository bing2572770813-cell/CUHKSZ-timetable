// Captures the original Error out-of-band so server.ts can recover the stack
// when h3 has already swallowed the throw into a generic 500 Response.

const TTL_MS = 5_000;
const CAUSE_DEPTH_LIMIT = 5;
const DESCRIPTION_LENGTH_LIMIT = 8_000;
const SIGNATURE_LENGTH_LIMIT = 256;
const MAX_TRACKED_SIGNATURES = 64;
const DEDUP_WINDOW_MS = 2_000;
const BURST_WINDOW_MS = 1_000;
const MAX_EVENTS_PER_BURST_WINDOW = 20;
const MAX_LISTENERS = 16;

const SENSITIVE_QUERY_PARAM_RE =
  /^(?:token|access_?token|refresh_?token|id_?token|api_?key|key|secret|client_?secret|password|passwd|pwd|auth|authorization|session|session_?id|sid|cookie|jwt|code|sig|signature|credential|credentials|oauth|csrf|xsrf|nonce)$/i;

export interface NormalizedError {
  name: string;
  message: string;
  stack?: string;
  status?: number;
  description: string;
}

export interface CapturedErrorEvent {
  error: unknown;
  normalized: NormalizedError;
  signature: string;
  timestamp: number;
  url?: string;
}

export interface CaptureErrorOptions {
  now?: number;
  url?: string;
}

export interface CaptureResult {
  accepted: boolean;
  deduplicated: boolean;
  rateLimited: boolean;
  event: CapturedErrorEvent;
}

export type ErrorCaptureListener = (event: CapturedErrorEvent) => void;

interface SignatureRecord {
  lastSeenAt: number;
  suppressedCount: number;
}

let lastCapturedError: { error: unknown; at: number } | undefined;
const recentSignatures = new Map<string, SignatureRecord>();
let burstWindowStart = 0;
let burstEventCount = 0;
const captureListeners = new Set<ErrorCaptureListener>();

function safeReadProperty(target: unknown, key: string): unknown {
  if (target == null || (typeof target !== "object" && typeof target !== "function")) {
    return undefined;
  }
  try {
    return (target as Record<string, unknown>)[key];
  } catch {
    return undefined;
  }
}

function safeToString(value: unknown): string {
  if (typeof value === "string") return value;
  if (value === null) return "null";
  if (value === undefined) return "undefined";
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if (typeof value === "bigint") return `${value.toString()}n`;
  if (typeof value === "symbol") {
    try {
      return value.toString();
    } catch {
      return "Symbol()";
    }
  }
  if (typeof value === "function") {
    try {
      const fnName = (value as { name?: unknown }).name;
      return typeof fnName === "string" && fnName.length > 0
        ? `[Function: ${fnName}]`
        : "[Function]";
    } catch {
      return "[Function]";
    }
  }
  try {
    return String(value);
  } catch {
    return "[Unserializable value]";
  }
}

function safeStringify(value: unknown): string {
  if (typeof value === "string") return value;
  if (value === null || value === undefined) return safeToString(value);
  if (typeof value !== "object") return safeToString(value);

  const seen = new WeakSet<object>();
  try {
    const serialized = JSON.stringify(value, (_key, current: unknown) => {
      if (typeof current === "bigint") {
        return `${current.toString()}n`;
      }
      if (typeof current === "symbol") {
        return safeToString(current);
      }
      if (typeof current === "function") {
        return safeToString(current);
      }
      if (current !== null && typeof current === "object") {
        if (seen.has(current)) {
          return "[Circular]";
        }
        seen.add(current);
      }
      return current;
    });
    if (typeof serialized === "string") {
      return serialized;
    }
  } catch {
    // Fall through to safe string conversion when getters or toJSON throw.
  }

  return safeToString(value);
}

function readStatusCode(value: unknown): number | undefined {
  const status = safeReadProperty(value, "status");
  if (typeof status === "number" && Number.isFinite(status)) return status;
  const statusCode = safeReadProperty(value, "statusCode");
  if (typeof statusCode === "number" && Number.isFinite(statusCode)) return statusCode;
  return undefined;
}

function describeStatus(error: unknown): string {
  const value = readStatusCode(error);
  return value !== undefined ? ` (status ${value})` : "";
}

function isErrorLike(value: unknown): value is Error {
  return value instanceof Error;
}

/**
 * Strips hash fragments, embedded credentials, and redacts sensitive query parameters
 * from a captured URL string without requiring DOM globals.
 */
export function sanitizeCapturedUrl(rawUrl: string): string {
  if (typeof rawUrl !== "string") return "";
  const trimmed = rawUrl.trim();
  if (trimmed.length === 0) return "";

  const isRelative = trimmed.startsWith("/") || trimmed.startsWith("?") || trimmed.startsWith("#");

  try {
    const base = "https://placeholder.invalid";
    const parsed = isRelative ? new URL(trimmed, base) : new URL(trimmed);

    // Strip embedded credentials and hash fragment unconditionally.
    parsed.username = "";
    parsed.password = "";
    parsed.hash = "";

    const redactedParams = new URLSearchParams();
    parsed.searchParams.forEach((value, key) => {
      if (SENSITIVE_QUERY_PARAM_RE.test(key)) {
        redactedParams.append(key, "[REDACTED]");
      } else {
        redactedParams.append(key, value);
      }
    });
    const queryString = redactedParams.toString();

    if (isRelative) {
      return `${parsed.pathname}${queryString.length > 0 ? `?${queryString}` : ""}`;
    }
    return `${parsed.origin}${parsed.pathname}${queryString.length > 0 ? `?${queryString}` : ""}`;
  } catch {
    // Fallback for malformed URL strings: strip hash fragment and query string.
    const hashIdx = trimmed.indexOf("#");
    const withoutHash = hashIdx === -1 ? trimmed : trimmed.slice(0, hashIdx);
    const queryIdx = withoutHash.indexOf("?");
    return queryIdx === -1 ? withoutHash : `${withoutHash.slice(0, queryIdx)}?[REDACTED]`;
  }
}

/** SSR-safe helper that reads and redacts the current browser location URL if available. */
export function getSafeLocationUrl(): string | undefined {
  try {
    if (typeof window === "undefined" || window == null) return undefined;
    const href = safeReadProperty(safeReadProperty(window, "location"), "href");
    if (typeof href !== "string" || href.length === 0) return undefined;
    const sanitized = sanitizeCapturedUrl(href);
    return sanitized.length > 0 ? sanitized : undefined;
  } catch {
    return undefined;
  }
}

// h3's HTTPError serializes to {"status":500,"unhandled":true,"message":"HTTPError"} —
// no stack, no cause — so a plain console.error(error) reaches the log pipeline with
// the failure detail stripped. Expand Error-like args into a string that keeps the
// message, stack, and the full cause chain.
export function describeError(error: unknown): string {
  try {
    if (error === null) return "Unknown error (null)";
    if (error === undefined) return "Unknown error (undefined)";

    const parts: string[] = [];
    const visited = new WeakSet<object>();
    let current: unknown = error;

    for (let depth = 0; depth < CAUSE_DEPTH_LIMIT && current != null; depth++) {
      const label = depth === 0 ? "" : "caused by: ";

      if (typeof current === "object") {
        if (visited.has(current)) {
          parts.push(`${label}[Circular cause]`);
          break;
        }
        visited.add(current);
      }

      if (!isErrorLike(current)) {
        const text = typeof current === "string" ? current : safeStringify(current);
        parts.push(`${label}${text}`);
        break;
      }

      const rawName = safeReadProperty(current, "name");
      const rawMessage = safeReadProperty(current, "message");
      const rawStack = safeReadProperty(current, "stack");
      const name = typeof rawName === "string" && rawName.length > 0 ? rawName : "Error";
      const message = typeof rawMessage === "string" ? rawMessage : safeToString(rawMessage ?? "");
      const body =
        typeof rawStack === "string" && rawStack.length > 0 ? rawStack : `${name}: ${message}`;
      const status = describeStatus(current);

      parts.push(`${label}${body}${status}`);
      current = safeReadProperty(current, "cause");
    }

    return parts.join("\n").slice(0, DESCRIPTION_LENGTH_LIMIT);
  } catch {
    return "Unknown error";
  }
}

/**
 * Safely normalizes any thrown value (Error, string, plain/circular object, null/undefined)
 * into a structured representation without ever throwing.
 */
export function normalizeError(error: unknown): NormalizedError {
  try {
    const description = describeError(error);

    if (isErrorLike(error)) {
      const rawName = safeReadProperty(error, "name");
      const rawMessage = safeReadProperty(error, "message");
      const rawStack = safeReadProperty(error, "stack");
      const status = readStatusCode(error);

      const normalized: NormalizedError = {
        name: typeof rawName === "string" && rawName.length > 0 ? rawName : "Error",
        message: typeof rawMessage === "string" ? rawMessage : safeToString(rawMessage ?? ""),
        description,
      };
      if (typeof rawStack === "string" && rawStack.length > 0) {
        normalized.stack = rawStack.slice(0, DESCRIPTION_LENGTH_LIMIT);
      }
      if (status !== undefined) {
        normalized.status = status;
      }
      return normalized;
    }

    if (typeof error === "string") {
      return {
        name: "Error",
        message: error.slice(0, DESCRIPTION_LENGTH_LIMIT),
        description,
      };
    }

    if (error !== null && typeof error === "object") {
      const rawName = safeReadProperty(error, "name");
      const rawMessage = safeReadProperty(error, "message");
      const rawStack = safeReadProperty(error, "stack");
      const status = readStatusCode(error);

      const normalized: NormalizedError = {
        name: typeof rawName === "string" && rawName.length > 0 ? rawName : "NonError",
        message:
          typeof rawMessage === "string" && rawMessage.length > 0
            ? rawMessage.slice(0, DESCRIPTION_LENGTH_LIMIT)
            : description,
        description,
      };
      if (typeof rawStack === "string" && rawStack.length > 0) {
        normalized.stack = rawStack.slice(0, DESCRIPTION_LENGTH_LIMIT);
      }
      if (status !== undefined) {
        normalized.status = status;
      }
      return normalized;
    }

    return {
      name: "NonError",
      message: description,
      description,
    };
  } catch {
    return {
      name: "UnknownError",
      message: "Unknown error",
      description: "Unknown error",
    };
  }
}

function buildSignature(normalized: NormalizedError): string {
  const firstLine = normalized.description.split("\n", 1)[0] ?? normalized.message;
  const statusPart = normalized.status !== undefined ? `#${normalized.status}` : "";
  return `${normalized.name}:${normalized.message}:${firstLine}${statusPart}`.slice(
    0,
    SIGNATURE_LENGTH_LIMIT,
  );
}

function pruneAndRecordSignature(signature: string, now: number): { deduplicated: boolean } {
  const existing = recentSignatures.get(signature);
  if (existing && now - existing.lastSeenAt < DEDUP_WINDOW_MS) {
    existing.suppressedCount += 1;
    // Refresh insertion order for LRU eviction.
    recentSignatures.delete(signature);
    recentSignatures.set(signature, existing);
    return { deduplicated: true };
  }

  recentSignatures.delete(signature);
  recentSignatures.set(signature, { lastSeenAt: now, suppressedCount: 0 });

  while (recentSignatures.size > MAX_TRACKED_SIGNATURES) {
    const oldestKey = recentSignatures.keys().next().value;
    if (oldestKey === undefined) break;
    recentSignatures.delete(oldestKey);
  }

  return { deduplicated: false };
}

function checkBurstLimit(now: number): boolean {
  if (now - burstWindowStart >= BURST_WINDOW_MS) {
    burstWindowStart = now;
    burstEventCount = 0;
  }
  if (burstEventCount >= MAX_EVENTS_PER_BURST_WINDOW) {
    return true;
  }
  burstEventCount += 1;
  return false;
}

/**
 * Captures an error with bounded deduplication and burst rate-limiting.
 * Never throws, even on hostile inputs or throwing listeners.
 */
export function captureError(error: unknown, options: CaptureErrorOptions = {}): CaptureResult {
  const now =
    typeof options.now === "number" && Number.isFinite(options.now) ? options.now : Date.now();
  const normalized = normalizeError(error);
  const signature = buildSignature(normalized);

  const rawUrl = options.url ?? getSafeLocationUrl();
  const safeUrl = typeof rawUrl === "string" ? sanitizeCapturedUrl(rawUrl) : "";

  const event: CapturedErrorEvent = {
    error,
    normalized,
    signature,
    timestamp: now,
  };
  if (safeUrl.length > 0) {
    event.url = safeUrl;
  }

  const { deduplicated } = pruneAndRecordSignature(signature, now);
  if (deduplicated) {
    return { accepted: false, deduplicated: true, rateLimited: false, event };
  }

  if (checkBurstLimit(now)) {
    return { accepted: false, deduplicated: false, rateLimited: true, event };
  }

  lastCapturedError = { error, at: now };

  for (const listener of captureListeners) {
    try {
      listener(event);
    } catch {
      // Never let a telemetry listener throw inside the error handler.
    }
  }

  return { accepted: true, deduplicated: false, rateLimited: false, event };
}

/** Registers a bounded error capture listener and returns an unsubscribe callback. */
export function addErrorCaptureListener(listener: ErrorCaptureListener): () => void {
  if (typeof listener !== "function") {
    return () => undefined;
  }
  if (captureListeners.size >= MAX_LISTENERS && !captureListeners.has(listener)) {
    const oldest = captureListeners.values().next().value;
    if (oldest !== undefined) {
      captureListeners.delete(oldest);
    }
  }
  captureListeners.add(listener);
  return () => {
    captureListeners.delete(listener);
  };
}

/** Resets internal deduplication, burst, listener, and last-error state (useful in tests). */
export function resetErrorCaptureState(): void {
  lastCapturedError = undefined;
  recentSignatures.clear();
  burstWindowStart = 0;
  burstEventCount = 0;
  captureListeners.clear();
}

function record(error: unknown): CaptureResult {
  return captureError(error);
}

// Wrap console.error so errors logged by any layer — including h3's internal
// unhandled-error logging, which this file cannot hook directly — are both
// recorded for consumeLastCapturedError and expanded before serialization.
const originalConsoleError = console.error.bind(console);
console.error = (...args: unknown[]) => {
  try {
    let anySuppressed = false;
    let hasErrorArg = false;

    const expanded = args.map((arg) => {
      if (!isErrorLike(arg)) return arg;
      hasErrorArg = true;
      const result = record(arg);
      if (!result.accepted) {
        anySuppressed = true;
      }
      return result.event.normalized.description;
    });

    if (hasErrorArg && anySuppressed) {
      return;
    }

    originalConsoleError(...expanded);
  } catch {
    try {
      originalConsoleError(...args);
    } catch {
      // Never throw from console.error wrapper.
    }
  }
};

if (typeof globalThis !== "undefined" && typeof globalThis.addEventListener === "function") {
  try {
    globalThis.addEventListener("error", (event) => {
      try {
        const errorValue = safeReadProperty(event, "error");
        record(errorValue !== undefined ? errorValue : event);
      } catch {
        // Swallow handler failures.
      }
    });
    globalThis.addEventListener("unhandledrejection", (event) => {
      try {
        record(safeReadProperty(event, "reason"));
      } catch {
        // Swallow handler failures.
      }
    });
  } catch {
    // SSR / restricted global environments may disallow addEventListener.
  }
}

export function consumeLastCapturedError(): unknown {
  if (!lastCapturedError) return undefined;
  if (Date.now() - lastCapturedError.at > TTL_MS) {
    lastCapturedError = undefined;
    return undefined;
  }
  const { error } = lastCapturedError;
  lastCapturedError = undefined;
  return error;
}
