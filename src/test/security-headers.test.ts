import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { renderErrorPage } from "@/lib/error-page";
import {
  applySecurityHeaders,
  CONTENT_SECURITY_POLICY,
  PERMISSIONS_POLICY,
  SECURITY_HEADERS,
} from "@/lib/security-headers";

function parseCloudflareHeadersFile(contents: string): Map<string, Map<string, string>> {
  const routes = new Map<string, Map<string, string>>();
  let currentRoute: string | null = null;

  for (const rawLine of contents.split(/\r?\n/)) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;

    if (!rawLine.startsWith(" ") && !rawLine.startsWith("\t")) {
      currentRoute = trimmed;
      if (!routes.has(currentRoute)) {
        routes.set(currentRoute, new Map());
      }
      continue;
    }

    if (currentRoute) {
      const colonIndex = trimmed.indexOf(":");
      if (colonIndex > 0) {
        const key = trimmed.slice(0, colonIndex).trim();
        const value = trimmed.slice(colonIndex + 1).trim();
        routes.get(currentRoute)!.set(key, value);
      }
    }
  }

  return routes;
}

describe("HTTP security headers configuration", () => {
  it("defines all required strict security headers", () => {
    expect(SECURITY_HEADERS["Content-Security-Policy"]).toBe(CONTENT_SECURITY_POLICY);
    expect(SECURITY_HEADERS["X-Frame-Options"]).toBe("DENY");
    expect(SECURITY_HEADERS["X-Content-Type-Options"]).toBe("nosniff");
    expect(SECURITY_HEADERS["Referrer-Policy"]).toBe("strict-origin-when-cross-origin");
    expect(SECURITY_HEADERS["Permissions-Policy"]).toBe(PERMISSIONS_POLICY);
    expect(SECURITY_HEADERS["Strict-Transport-Security"]).toContain("max-age=31536000");
    expect(SECURITY_HEADERS["Cross-Origin-Opener-Policy"]).toBe("same-origin");
  });

  it("enforces a strict CSP without unsafe-eval and with tight directive boundaries", () => {
    expect(CONTENT_SECURITY_POLICY).not.toContain("unsafe-eval");
    expect(CONTENT_SECURITY_POLICY).toContain("default-src 'self'");
    expect(CONTENT_SECURITY_POLICY).toContain("object-src 'none'");
    expect(CONTENT_SECURITY_POLICY).toContain("frame-ancestors 'none'");
    expect(CONTENT_SECURITY_POLICY).toContain("base-uri 'self'");
    expect(CONTENT_SECURITY_POLICY).toContain("form-action 'self'");
    expect(CONTENT_SECURITY_POLICY).toContain("connect-src 'self'");
    expect(CONTENT_SECURITY_POLICY).toContain("https://fonts.googleapis.com");
    expect(CONTENT_SECURITY_POLICY).toContain("https://fonts.gstatic.com");
  });

  it("disables sensitive browser features in Permissions-Policy", () => {
    for (const feature of [
      "camera=()",
      "microphone=()",
      "geolocation=()",
      "payment=()",
      "usb=()",
    ]) {
      expect(PERMISSIONS_POLICY).toContain(feature);
    }
  });

  it("keeps public/_headers synchronized with SECURITY_HEADERS for all routes", () => {
    const headersPath = path.resolve(process.cwd(), "public/_headers");
    const contents = readFileSync(headersPath, "utf8");
    const parsed = parseCloudflareHeadersFile(contents);

    const wildcardHeaders = parsed.get("/*");
    expect(wildcardHeaders).toBeDefined();

    for (const [name, expectedValue] of Object.entries(SECURITY_HEADERS)) {
      expect(wildcardHeaders?.get(name)).toBe(expectedValue);
    }
  });

  it("applies all security headers while preserving response status, body, and existing headers", async () => {
    const original = new Response("<h1>Hello</h1>", {
      status: 201,
      statusText: "Created",
      headers: {
        "content-type": "text/html; charset=utf-8",
        "cache-control": "public, max-age=60",
      },
    });

    const hardened = applySecurityHeaders(original);

    expect(hardened.status).toBe(201);
    expect(hardened.statusText).toBe("Created");
    expect(await hardened.text()).toBe("<h1>Hello</h1>");
    expect(hardened.headers.get("content-type")).toBe("text/html; charset=utf-8");
    expect(hardened.headers.get("cache-control")).toBe("public, max-age=60");

    for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
      expect(hardened.headers.get(name)).toBe(value);
    }
  });

  it("renders the fallback error page without inline scripts or event handlers", () => {
    const html = renderErrorPage();
    expect(html).not.toMatch(/<script\b/i);
    expect(html).not.toMatch(/\son[a-z]+\s*=/i);
    expect(html).toContain('href="/"');
  });
});
