/**
 * Strict Content-Security-Policy tailored to CUHKSZ-timetable:
 * - No `'unsafe-eval'` anywhere.
 * - `script-src 'self' 'unsafe-inline'` permits TanStack Start's SSR hydration/scroll-restoration
 *   bootstrap scripts while blocking external scripts, `eval`, and `data:`/`blob:` script execution.
 * - `style-src` permits self-hosted CSS, Google Fonts stylesheets, and inline course-color styles.
 * - `font-src` permits self-hosted fonts and `https://fonts.gstatic.com`.
 * - `object-src 'none'`, `base-uri 'self'`, `form-action 'self'`, `frame-ancestors 'none'` lock down
 *   legacy plugins, base-tag hijacking, form exfiltration, and clickjacking.
 */
export const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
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

/**
 * Returns a new Response with all strict security headers enforced while preserving
 * the original status, statusText, body stream, and non-security headers.
 */
export function applySecurityHeaders(response: Response): Response {
  const headers = new Headers(response.headers);
  for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
    headers.set(name, value);
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}
