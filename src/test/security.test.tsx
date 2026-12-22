import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { z } from "zod";

import { ChartStyle } from "@/components/ui/chart";
import { COURSES } from "@/lib/schedule/courses";
import { decodeState } from "@/lib/schedule/url-state";
import {
  buildSafeCookieHeader,
  escapeHtml,
  isDangerousKey,
  safeJsonParse,
  safeStorageGetJson,
  sanitizeCssColor,
  sanitizeCssIdentifier,
  sanitizePlainText,
  sanitizeSearchParam,
  sanitizeUrl,
  stripDangerousKeys,
} from "@/lib/security";

function toBase64Url(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = "";
  bytes.forEach((b) => {
    binary += String.fromCharCode(b);
  });
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

describe("Prototype pollution & JSON/storage deserialization defense", () => {
  it("identifies prototype-polluting keys", () => {
    expect(isDangerousKey("__proto__")).toBe(true);
    expect(isDangerousKey("constructor")).toBe(true);
    expect(isDangerousKey("prototype")).toBe(true);
    expect(isDangerousKey("courseCode")).toBe(false);
  });

  it("strips __proto__, constructor, and prototype recursively without polluting Object.prototype", () => {
    const payload =
      '{"__proto__":{"polluted":"yes"},"constructor":{"prototype":{"admin":true}},"nested":{"__proto__":{"x":1},"ok":"safe"}}';

    const parsed = safeJsonParse<Record<string, unknown>>(payload);
    expect(parsed).toEqual({ nested: { ok: "safe" } });
    expect(({} as Record<string, unknown>)["polluted"]).toBeUndefined();
    expect(({} as Record<string, unknown>)["admin"]).toBeUndefined();
    expect(({} as Record<string, unknown>)["x"]).toBeUndefined();
    expect(Object.prototype.hasOwnProperty.call(parsed, "__proto__")).toBe(false);
  });

  it("strips dangerous keys from already-constructed objects", () => {
    const dirty = JSON.parse('{"__proto__":{"p":1},"a":{"constructor":{"b":2},"c":3}}') as unknown;
    expect(stripDangerousKeys(dirty)).toEqual({ a: { c: 3 } });
  });

  it("rejects malformed, empty, oversized, and schema-invalid JSON cleanly", () => {
    const schema = z.object({ planId: z.string(), completed: z.array(z.string()) });

    expect(safeJsonParse("")).toBeNull();
    expect(safeJsonParse("{not-valid-json")).toBeNull();
    expect(safeJsonParse('{"planId":"cs","completed":["CSC1001"]}', { maxBytes: 8 })).toBeNull();
    expect(safeJsonParse('{"planId":123}', { schema })).toBeNull();
    expect(safeJsonParse('{"planId":"cs","completed":["CSC1001"]}', { schema })).toEqual({
      planId: "cs",
      completed: ["CSC1001"],
    });
  });

  it("recovers gracefully from corrupted, missing, or throwing Storage instances", () => {
    const schema = z.object({ count: z.number().int().min(0) });
    const fallback = { count: 0 };

    const brokenStorage = {
      getItem: () => "{corrupted",
    };
    expect(safeStorageGetJson(brokenStorage, "k", { schema, fallback })).toEqual(fallback);

    const throwingStorage = {
      getItem: () => {
        throw new Error("SecurityError: storage denied");
      },
    };
    expect(safeStorageGetJson(throwingStorage, "k", { schema, fallback })).toEqual(fallback);
    expect(safeStorageGetJson(null, "k", { schema, fallback })).toEqual(fallback);

    const validStorage = {
      getItem: () => '{"count":5,"__proto__":{"polluted":true}}',
    };
    expect(safeStorageGetJson(validStorage, "k", { schema, fallback })).toEqual({ count: 5 });
    expect(({} as Record<string, unknown>)["polluted"]).toBeUndefined();
  });
});

describe("URL, query parameter, HTML, cookie, and CSS sanitization", () => {
  it("rejects javascript:, data:, vbscript:, file:, obfuscated, and protocol-relative URLs", () => {
    const malicious = [
      "javascript:alert(1)",
      "JaVaScRiPt:alert(document.cookie)",
      "  javascript:alert(1)",
      "java\tscript:alert(1)",
      "java\nscript:alert(1)",
      "data:text/html,<script>alert(1)</script>",
      "vbscript:msgbox(1)",
      "file:///etc/passwd",
      "//evil.example/phish",
      "/\\evil.example/phish",
      "",
      "   ",
    ];
    for (const url of malicious) {
      expect(sanitizeUrl(url)).toBeNull();
    }
  });

  it("allows safe https, http, and relative URLs", () => {
    expect(sanitizeUrl("https://cuhk.edu.cn/path?a=1")).toBe("https://cuhk.edu.cn/path?a=1");
    expect(sanitizeUrl("http://localhost:5173/")).toBe("http://localhost:5173/");
    expect(sanitizeUrl("/?s=CSC1001")).toBe("/?s=CSC1001");
    expect(sanitizeUrl("#section")).toBe("#section");
    expect(sanitizeUrl("/?s=CSC1001", { allowRelative: false })).toBeNull();
  });

  it("escapes HTML special characters against XSS", () => {
    expect(escapeHtml(`<img src=x onerror="alert('xss')" data-x=\`1\`>&`)).toBe(
      "&lt;img src=x onerror=&quot;alert(&#39;xss&#39;)&quot; data-x=&#96;1&#96;&gt;&amp;",
    );
  });

  it("strips control and bidi characters and enforces length bounds in plain text and search params", () => {
    expect(sanitizePlainText("TD\u0000101\u202e\nRoom", 10)).toBe("TD101Room");
    expect(sanitizeSearchParam("abc\u0007def", { maxLength: 10 })).toBe("abcdef");
    expect(sanitizeSearchParam("a".repeat(20), { maxLength: 10 })).toBeUndefined();
    expect(sanitizeSearchParam("bad!chars", { pattern: /^[A-Za-z0-9_-]+$/ })).toBeUndefined();
    expect(sanitizeSearchParam(12345)).toBeUndefined();
  });

  it("blocks CSS injection payloads in sanitizeCssIdentifier, sanitizeCssColor, and ChartStyle", () => {
    expect(sanitizeCssIdentifier("chart-1")).toBe("chart-1");
    expect(sanitizeCssIdentifier("bad] { background: red }")).toBeNull();
    expect(sanitizeCssIdentifier("</style><script>alert(1)</script>")).toBeNull();

    expect(sanitizeCssColor("#1a2b3c")).toBe("#1a2b3c");
    expect(sanitizeCssColor("hsl(var(--primary))")).toBeNull();
    expect(sanitizeCssColor("var(--chart-1)")).toBe("var(--chart-1)");
    expect(sanitizeCssColor("rgb(12, 34, 56)")).toBe("rgb(12, 34, 56)");
    expect(sanitizeCssColor("red; } body { background: url(javascript:alert(1)) }")).toBeNull();
    expect(sanitizeCssColor("</style><script>alert(1)</script>")).toBeNull();
    expect(sanitizeCssColor("expression(alert(1))")).toBeNull();

    const { container: maliciousContainer } = render(
      <ChartStyle
        id="chart-evil] { background: red } /*"
        config={{
          safe: { color: "#123456" },
        }}
      />,
    );
    expect(maliciousContainer.querySelector("style")).toBeNull();

    const { container: mixedContainer } = render(
      <ChartStyle
        id="chart-demo"
        config={{
          validKey: { color: "#123456" },
          injectedColor: {
            color: "red; } body { display: none } </style><script>alert(1)</script>",
          },
          "bad;key": { color: "#ffffff" },
        }}
      />,
    );
    const styleEl = mixedContainer.querySelector("style");
    expect(styleEl).not.toBeNull();
    expect(styleEl?.textContent).toContain("--color-validKey: #123456;");
    expect(styleEl?.textContent).not.toContain("<script>");
    expect(styleEl?.textContent).not.toContain("injectedColor");
    expect(styleEl?.textContent).not.toContain("bad;key");
  });

  it("builds hardened cookies with SameSite and conditional Secure attributes", () => {
    expect(
      buildSafeCookieHeader("sidebar:state", "true", {
        path: "/",
        maxAge: 3600,
        sameSite: "Lax",
        secure: true,
      }),
    ).toBe("sidebarstate=true; path=/; max-age=3600; SameSite=Lax; Secure");

    expect(buildSafeCookieHeader("prefs", "a;b", { sameSite: "Strict", secure: false })).toBe(
      "prefs=a%3Bb; path=/; SameSite=Strict",
    );
  });
});

describe("URL timetable state decoding security", () => {
  it("defends decodeState against prototype pollution, control chars, and oversized payloads", () => {
    const sample = COURSES[0]!;
    const sectionId = sample.sections[0]!.id;

    const pollutedOverrides = toBase64Url(
      JSON.stringify({
        __proto__: { polluted: true },
        [sample.code]: {
          [sectionId]: [[1, 540, 600, "Room\u0000\u202e101<script>alert(1)</script>"]],
          __proto__: [[1, 540, 600, "bad"]],
        },
      }),
    );

    const state = decodeState(
      { s: `${sample.code}-${sectionId}-112233-ffffff`, o: pollutedOverrides },
      COURSES,
    );
    expect(state.selections).toHaveLength(1);
    expect(({} as Record<string, unknown>)["polluted"]).toBeUndefined();
    const meeting = state.overrides[sample.code]?.[sectionId]?.[0];
    expect(meeting?.location).not.toContain("\u0000");
    expect(meeting?.location).not.toContain("\u202e");

    // Rejects invalid base64url / oversized o param without throwing
    const huge = decodeState(
      { s: "A".repeat(10_000), o: "not!valid!base64url".repeat(2000) },
      COURSES,
    );
    expect(huge.selections).toEqual([]);
    expect(huge.overrides).toEqual({});
  });
});
