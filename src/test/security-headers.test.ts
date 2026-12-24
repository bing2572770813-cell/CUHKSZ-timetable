import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";

import { generateCspNonce, getCspNonce } from "@/lib/csp-nonce";
import { renderErrorPage } from "@/lib/error-page";
import {
  applySecurityHeaders,
  buildContentSecurityPolicy,
  CONTENT_SECURITY_POLICY,
  PERMISSIONS_POLICY,
  SECURITY_HEADERS,
} from "@/lib/security-headers";

const mockServerEntryFetch =
  vi.fn<(request: Request, env: unknown, ctx: unknown) => Promise<Response> | Response>();

vi.mock("@tanstack/react-start/server-entry", () => ({
  default: {
    fetch: (request: Request, env: unknown, ctx: unknown) =>
      mockServerEntryFetch(request, env, ctx),
  },
}));

function getDirectiveValue(csp: string, directiveName: string): string | undefined {
  return csp
    .split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${directiveName} `));
}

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

  it("enforces a strict base CSP without unsafe-eval or script-src unsafe-inline", () => {
    const scriptSrc = getDirectiveValue(CONTENT_SECURITY_POLICY, "script-src");
    expect(scriptSrc).toBe("script-src 'self'");
    expect(scriptSrc).not.toContain("unsafe-inline");
    expect(CONTENT_SECURITY_POLICY).not.toContain("unsafe-eval");
    expect(CONTENT_SECURITY_POLICY).toContain("default-src 'self'");
    expect(CONTENT_SECURITY_POLICY).toContain(
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    );
    expect(CONTENT_SECURITY_POLICY).toContain("object-src 'none'");
    expect(CONTENT_SECURITY_POLICY).toContain("frame-ancestors 'none'");
    expect(CONTENT_SECURITY_POLICY).toContain("base-uri 'self'");
    expect(CONTENT_SECURITY_POLICY).toContain("form-action 'self'");
    expect(CONTENT_SECURITY_POLICY).toContain("connect-src 'self'");
    expect(CONTENT_SECURITY_POLICY).toContain("upgrade-insecure-requests");
    expect(CONTENT_SECURITY_POLICY).toContain("https://fonts.googleapis.com");
    expect(CONTENT_SECURITY_POLICY).toContain("https://fonts.gstatic.com");
  });

  it("builds nonce-scoped CSP headers and rejects malformed nonces", () => {
    const nonce = generateCspNonce();
    const csp = buildContentSecurityPolicy(nonce);
    const scriptSrc = getDirectiveValue(csp, "script-src");

    expect(scriptSrc).toBe(`script-src 'self' 'nonce-${nonce}'`);
    expect(scriptSrc).not.toContain("unsafe-inline");
    expect(() => buildContentSecurityPolicy("")).toThrow(RangeError);
    expect(() => buildContentSecurityPolicy("bad nonce; script-src *")).toThrow(RangeError);
  });

  it("generates distinct cryptographically random 128-bit base64url nonces", () => {
    const first = generateCspNonce();
    const second = generateCspNonce();

    expect(first).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(second).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(first).not.toBe(second);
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

  it("keeps public/_headers synchronized with SECURITY_HEADERS and omits script-src unsafe-inline", () => {
    const headersPath = path.resolve(process.cwd(), "public/_headers");
    const contents = readFileSync(headersPath, "utf8");
    const parsed = parseCloudflareHeadersFile(contents);

    const wildcardHeaders = parsed.get("/*");
    expect(wildcardHeaders).toBeDefined();

    for (const [name, expectedValue] of Object.entries(SECURITY_HEADERS)) {
      expect(wildcardHeaders?.get(name)).toBe(expectedValue);
    }

    const staticCsp = wildcardHeaders?.get("Content-Security-Policy") ?? "";
    expect(getDirectiveValue(staticCsp, "script-src")).toBe("script-src 'self'");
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

  it("attaches per-request CSP nonce and private no-store caching when nonce is supplied", async () => {
    const nonce = generateCspNonce();
    const original = new Response("<html></html>", {
      status: 200,
      headers: {
        "content-type": "text/html; charset=utf-8",
        "cache-control": "public, max-age=3600",
      },
    });

    const hardened = applySecurityHeaders(original, { nonce });

    expect(hardened.headers.get("content-security-policy")).toBe(buildContentSecurityPolicy(nonce));
    expect(hardened.headers.get("cache-control")).toBe("private, no-store");
    expect(await hardened.text()).toBe("<html></html>");
  });

  it("emits distinct per-request nonces in server.ts and matches inline script nonces", async () => {
    const { default: server } = await import("@/server");

    mockServerEntryFetch.mockImplementation(() => {
      const activeNonce = getCspNonce();
      return new Response(
        `<!doctype html><html><body><script nonce="${activeNonce ?? ""}">window.__ok=1;</script></body></html>`,
        {
          status: 200,
          headers: { "content-type": "text/html; charset=utf-8" },
        },
      );
    });

    const res1 = await server.fetch(new Request("https://example.com/"), {}, {});
    const body1 = await res1.text();
    const res2 = await server.fetch(new Request("https://example.com/"), {}, {});
    const body2 = await res2.text();

    const csp1 = res1.headers.get("content-security-policy") ?? "";
    const csp2 = res2.headers.get("content-security-policy") ?? "";
    const scriptSrc1 = getDirectiveValue(csp1, "script-src") ?? "";
    const scriptSrc2 = getDirectiveValue(csp2, "script-src") ?? "";

    expect(scriptSrc1).not.toContain("unsafe-inline");
    expect(scriptSrc2).not.toContain("unsafe-inline");

    const nonce1 = scriptSrc1.match(/'nonce-([A-Za-z0-9+/_-]+={0,2})'/)?.[1];
    const nonce2 = scriptSrc2.match(/'nonce-([A-Za-z0-9+/_-]+={0,2})'/)?.[1];

    expect(nonce1).toBeDefined();
    expect(nonce2).toBeDefined();
    expect(nonce1).not.toBe(nonce2);
    expect(res1.headers.get("cache-control")).toBe("private, no-store");
    expect(res2.headers.get("cache-control")).toBe("private, no-store");
    expect(body1).toContain(`<script nonce="${nonce1}">`);
    expect(body2).toContain(`<script nonce="${nonce2}">`);
  });

  it("omits unsafe-inline and nonces on catastrophic 500 fallback responses in server.ts", async () => {
    const { default: server } = await import("@/server");
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    mockServerEntryFetch.mockImplementationOnce(() => {
      throw new Error("boom");
    });

    try {
      const res = await server.fetch(new Request("https://example.com/"), {}, {});
      expect(res.status).toBe(500);
      const csp = res.headers.get("content-security-policy") ?? "";
      expect(getDirectiveValue(csp, "script-src")).toBe("script-src 'self'");
      expect(await res.text()).not.toMatch(/<script\b/i);
    } finally {
      errorSpy.mockRestore();
    }
  });

  it("renders the fallback error page without inline scripts or event handlers", () => {
    const html = renderErrorPage();
    expect(html).not.toMatch(/<script\b/i);
    expect(html).not.toMatch(/\son[a-z]+\s*=/i);
    expect(html).toContain('href="/"');
  });
});
