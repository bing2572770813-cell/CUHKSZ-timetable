const VALID_CSP_NONCE_PATTERN = /^[A-Za-z0-9+/_-]+={0,2}$/;

/**
 * Builds the strict Content-Security-Policy tailored to CUHKSZ-timetable:
 * - No `'unsafe-eval'` anywhere and no `'unsafe-inline'` in `script-src`.
 * - When a per-request cryptographic `nonce` is supplied (SSR HTML responses), `script-src`
 *   permits `'self'` and `'nonce-<nonce>'` for TanStack Start hydration/scroll-restoration scripts.
 * - When no `nonce` is supplied (static assets, script-free error pages), `script-src` is `'self'`.
 * - `style-src` permits self-hosted CSS, Google Fonts stylesheets, and inline course-color styles.
 * - `font-src` permits self-hosted fonts and `https://fonts.gstatic.com`.
 * - `object-src 'none'`, `base-uri 'self'`, `form-action 'self'`, `frame-ancestors 'none'` lock down
 *   legacy plugins, base-tag hijacking, form exfiltration, and clickjacking.
 */
export function buildContentSecurityPolicy(nonce?: string): string {
  if (nonce !== undefined) {
    if (!nonce || !VALID_CSP_NONCE_PATTERN.test(nonce)) {
      throw new RangeError("Invalid CSP nonce value");
    }
  }

  const scriptSrc = nonce ? `script-src 'self' 'nonce-${nonce}'` : "script-src 'self'";

  return [
    "default-src 'self'",
    scriptSrc,
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com",
    "img-src 'self' data: blob:",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    "upgrade-insecure-requests",
  ].join("; ");
}

/**
 * Static base Content-Security-Policy without a per-request nonce (`script-src 'self'`).
 * Used for static assets (`public/_headers`) and script-free fallback error pages.
 */
export const CONTENT_SECURITY_POLICY = buildContentSecurityPolicy();

/** Disables browser capabilities unused by this timetable planner. */
export const PERMISSIONS_POLICY = [
  "camera=()",
  "microphone=()",
  "geolocation=()",
  "payment=()",
  "usb=()",
  "interest-cohort=()",
].join(", ");

/**
 * Canonical HTTP security headers enforced across both Cloudflare Workers SSR responses
 * (`src/server.ts`) and Cloudflare static assets (`public/_headers`).
 */
export const SECURITY_HEADERS: Readonly<Record<string, string>> = Object.freeze({
  "Content-Security-Policy": CONTENT_SECURITY_POLICY,
  "X-Frame-Options": "DENY",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Permissions-Policy": PERMISSIONS_POLICY,
  "Strict-Transport-Security": "max-age=31536000; includeSubDomains",
  "Cross-Origin-Opener-Policy": "same-origin",
});

export interface ApplySecurityHeadersOptions {
  /** Per-request cryptographic nonce for SSR HTML responses. */
  readonly nonce?: string | undefined;
}

/**
 * Returns a new Response with all strict security headers enforced while preserving
 * the original status, statusText, body stream, and non-security headers.
 * When a per-request `nonce` is supplied, `Content-Security-Policy` includes `'nonce-<nonce>'`
 * and `Cache-Control` is set to `private, no-store` so shared caches never pair stale HTML
 * script nonces with a different response header nonce.
 */
export function applySecurityHeaders(
  response: Response,
  options?: ApplySecurityHeadersOptions,
): Response {
  const headers = new Headers(response.headers);
  for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
    headers.set(name, value);
  }
  if (options?.nonce !== undefined) {
    headers.set("Content-Security-Policy", buildContentSecurityPolicy(options.nonce));
    headers.set("Cache-Control", "private, no-store");
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}
