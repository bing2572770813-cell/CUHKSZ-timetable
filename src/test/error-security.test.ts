import { afterEach, describe, expect, it, vi } from "vitest";

import {
  addErrorCaptureListener,
  captureError,
  consumeLastCapturedError,
  describeError,
  getSafeLocationUrl,
  normalizeError,
  resetErrorCaptureState,
  sanitizeCapturedUrl,
} from "@/lib/error-capture";
import { renderErrorPage } from "@/lib/error-page";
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
  type SafeParseSchema,
} from "@/lib/security";

afterEach(() => {
  resetErrorCaptureState();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("error-capture: normalization, deduplication, burst-capping, URL redaction, and SSR safety", () => {
  it("describes Error instances with stack, status codes, and bounded cause chains", () => {
    const root = new Error("db timeout");
    const middle = new Error("query failed", { cause: root });
    Object.assign(middle, { statusCode: 503 });
    const top = new Error("render crashed", { cause: middle });
    Object.assign(top, { status: 500 });

    const text = describeError(top);
    expect(text).toContain("render crashed");
    expect(text).toContain("(status 500)");
    expect(text).toContain("caused by:");
    expect(text).toContain("query failed");
    expect(text).toContain("(status 503)");
    expect(text).toContain("db timeout");
  });

  it("handles circular cause chains without infinite loops", () => {
    const a = new Error("error A");
    const b = new Error("error B", { cause: a });
    Object.defineProperty(a, "cause", { value: b, configurable: true });

    const text = describeError(a);
    expect(text).toContain("error A");
    expect(text).toContain("error B");
    expect(text).toContain("[Circular cause]");
  });

  it("safely normalizes non-Error throwables without ever throwing", () => {
    expect(describeError(null)).toBe("Unknown error (null)");
    expect(describeError(undefined)).toBe("Unknown error (undefined)");
    expect(describeError("plain string failure")).toBe("plain string failure");
    expect(describeError(42)).toBe("42");
    expect(describeError(123n)).toBe("123n");

    const circular: Record<string, unknown> = { code: "E_CIRC" };
    circular["self"] = circular;
    const circularDesc = describeError(circular);
    expect(circularDesc).toContain("E_CIRC");
    expect(circularDesc).toContain("[Circular]");

    // Object with null prototype (String(obj) would throw TypeError)
    const nullProto = Object.create(null) as Record<string, unknown>;
    nullProto["detail"] = "no prototype";
    expect(describeError(nullProto)).toContain("no prototype");

    // Hostile object with throwing getters and throwing toString / toJSON
    const hostile = {
      get message(): string {
        throw new Error("getter exploded");
      },
      get name(): string {
        throw new Error("name exploded");
      },
      toJSON(): never {
        throw new Error("toJSON exploded");
      },
      toString(): never {
        throw new Error("toString exploded");
      },
    };
    expect(() => describeError(hostile)).not.toThrow();
    expect(() => normalizeError(hostile)).not.toThrow();
    expect(normalizeError(hostile).description).toBe("[Unserializable value]");

    // BigInt inside plain object
    expect(describeError({ id: 999n })).toContain("999n");

    // Oversized message truncation
    const huge = new Error("x".repeat(20_000));
    expect(describeError(huge).length).toBeLessThanOrEqual(8_000);
  });

  it("deduplicates identical errors within the dedup window and accepts again after window expires", () => {
    const listener = vi.fn();
    addErrorCaptureListener(listener);

    const err = new Error("duplicate boom");
    const first = captureError(err, { now: 1_000 });
    const second = captureError(new Error("duplicate boom"), { now: 1_500 });
    const third = captureError(new Error("duplicate boom"), { now: 3_500 });

    expect(first.accepted).toBe(true);
    expect(first.deduplicated).toBe(false);
    expect(second.accepted).toBe(false);
    expect(second.deduplicated).toBe(true);
    expect(third.accepted).toBe(true);
    expect(third.deduplicated).toBe(false);
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it("enforces burst rate-limiting for distinct errors and recovers in the next window", () => {
    const listener = vi.fn();
    addErrorCaptureListener(listener);

    let acceptedCount = 0;
    let rateLimitedCount = 0;

    for (let i = 0; i < 40; i += 1) {
      const result = captureError(new Error(`burst error #${i}`), { now: 10_000 + i });
      if (result.accepted) acceptedCount += 1;
      if (result.rateLimited) rateLimitedCount += 1;
    }

    expect(acceptedCount).toBe(20);
    expect(rateLimitedCount).toBe(20);
    expect(listener).toHaveBeenCalledTimes(20);

    // Next burst window allows events again
    const afterWindow = captureError(new Error("post-burst error"), { now: 12_000 });
    expect(afterWindow.accepted).toBe(true);
    expect(afterWindow.rateLimited).toBe(false);
  });

  it("isolates throwing listeners and bounds listener count", () => {
    const throwingListener = vi.fn(() => {
      throw new Error("listener crashed");
    });
    const healthyListener = vi.fn();

    addErrorCaptureListener(throwingListener);
    const unsubscribe = addErrorCaptureListener(healthyListener);

    expect(() => captureError(new Error("safe capture"), { now: 5_000 })).not.toThrow();
    expect(throwingListener).toHaveBeenCalledTimes(1);
    expect(healthyListener).toHaveBeenCalledTimes(1);

    unsubscribe();
    captureError(new Error("after unsubscribe"), { now: 5_100 });
    expect(healthyListener).toHaveBeenCalledTimes(1);

    // Register more than max listeners (16) and verify oldest are evicted cleanly
    resetErrorCaptureState();
    const calls: number[] = [];
    for (let i = 0; i < 20; i += 1) {
      addErrorCaptureListener(() => {
        calls.push(i);
      });
    }
    captureError(new Error("fanout test"), { now: 6_000 });
    expect(calls).toHaveLength(16);
    expect(calls[0]).toBe(4);
    expect(calls[calls.length - 1]).toBe(19);
  });

  it("consumes last captured error once and expires stale entries past TTL", () => {
    vi.useFakeTimers();
    vi.setSystemTime(100_000);

    const err = new Error("swallowed by h3");
    captureError(err, { now: Date.now() });
    expect(consumeLastCapturedError()).toBe(err);
    expect(consumeLastCapturedError()).toBeUndefined();

    const stale = new Error("stale error");
    captureError(stale, { now: Date.now() });
    vi.advanceTimersByTime(6_000);
    expect(consumeLastCapturedError()).toBeUndefined();
  });

  it("redacts sensitive query parameters, strips hash fragments and credentials from URLs", () => {
    const raw =
      "https://user:supersecret@timetable.cuhksz.edu.cn/plan?term=2026&token=abc123&api_key=xyz&password=pw&course=CSC1001#access_token=fragsecret";
    const redacted = sanitizeCapturedUrl(raw);

    expect(redacted).toContain("https://timetable.cuhksz.edu.cn/plan");
    expect(redacted).toContain("term=2026");
    expect(redacted).toContain("course=CSC1001");
    expect(redacted).not.toContain("user");
    expect(redacted).not.toContain("supersecret");
    expect(redacted).not.toContain("abc123");
    expect(redacted).not.toContain("xyz");
    expect(redacted).not.toContain("pw");
    expect(redacted).not.toContain("#");
    expect(redacted).not.toContain("fragsecret");

    // Relative URL redaction
    const relative = sanitizeCapturedUrl("/share?s=CSC1001&session_id=s999#section");
    expect(relative).toBe("/share?s=CSC1001&session_id=%5BREDACTED%5D");

    // Malformed URL fallback
    expect(sanitizeCapturedUrl("http://[::1:bad?secret=1#hash")).toBe("http://[::1:bad?[REDACTED]");
  });

  it("handles SSR environments safely when window and document are absent", () => {
    vi.stubGlobal("window", undefined);
    vi.stubGlobal("document", undefined);

    expect(getSafeLocationUrl()).toBeUndefined();
    const res = captureError(new Error("ssr error"), { now: 20_000 });
    expect(res.accepted).toBe(true);
    expect(res.event.url).toBeUndefined();

    // Explicit URL is still redacted in SSR
    const withUrl = captureError(new Error("ssr with url"), {
      now: 20_100,
      url: "https://example.edu/app?jwt=secret.jwt.val#frag",
    });
    expect(withUrl.event.url).toBe("https://example.edu/app?jwt=%5BREDACTED%5D");
  });
});

describe("error-page: HTML escaping, safe URLs, dark/light theme, and accessibility", () => {
  it("preserves default Simplified Chinese markup and semantic landmarks", () => {
    const html = renderErrorPage();
    expect(html).toContain('lang="zh-CN"');
    expect(html).toContain('<main class="card">');
    expect(html).toContain("</main>");
    expect(html).toContain("<h1>页面加载失败</h1>");
    expect(html).toContain('href="/"');
    expect(html).toContain("重新加载");
    expect(html).toContain("color-scheme: light dark");
    expect(html).toContain("@media (prefers-color-scheme: dark)");
    expect(html).toContain("@media (prefers-reduced-motion: reduce)");
    expect(html).not.toMatch(/<script\b/i);
    expect(html).not.toMatch(/\son[a-z]+\s*=/i);
  });

  it("strictly HTML-escapes all dynamic fields against XSS injection", () => {
    const html = renderErrorPage({
      title: `<script>alert("xss")</script>`,
      message: `<img src=x onerror="alert('msg')">`,
      requestId: `req-"'><svg/onload=alert(1)>`,
      homeLabel: `<b>Home</b>`,
      reloadLabel: `" onclick="evil()"`,
      statusCode: 502,
    });

    expect(html).not.toContain("<script>");
    expect(html).not.toContain("<img ");
    expect(html).not.toContain("<svg");
    expect(html).toContain("&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;");
    expect(html).toContain("&lt;img src=x onerror=&quot;alert(&#39;msg&#39;)&quot;&gt;");
    expect(html).toContain("HTTP 502");
    expect(html).toContain("请求编号：");

    const doc = new DOMParser().parseFromString(html, "text/html");
    expect(doc.querySelectorAll("script, img, svg, b")).toHaveLength(0);
    for (const el of Array.from(doc.querySelectorAll("*"))) {
      for (const attr of Array.from(el.attributes)) {
        expect(attr.name.toLowerCase().startsWith("on")).toBe(false);
      }
    }
  });

  it("rejects dangerous and external returnUrl/reloadUrl values in favor of safe fallbacks", () => {
    const dangerousUrls = [
      "javascript:alert(1)",
      "  JaVaScRiPt:alert(1)",
      "java\tscript:alert(1)",
      "data:text/html,<script>alert(1)</script>",
      "vbscript:msgbox(1)",
      "//evil.example/phish",
      "/\\evil.example/phish",
      "https://evil.example/redirect",
      "http://evil.example/redirect",
      "\\evil.example",
    ];

    for (const badUrl of dangerousUrls) {
      const html = renderErrorPage({ returnUrl: badUrl, reloadUrl: badUrl });
      expect(html).toContain('<a class="primary" href="">');
      expect(html).toContain('<a class="secondary" href="/">');
    }

    // Allows safe same-origin relative paths and escapes special characters
    const safeHtml = renderErrorPage({
      returnUrl: '/schedule?term=2026&view="week"',
      reloadUrl: "/current?retry=1",
    });
    expect(safeHtml).toContain('href="/schedule?term=2026&amp;view=&quot;week&quot;"');
    expect(safeHtml).toContain('href="/current?retry=1"');
  });

  it("omits invalid status codes and strips control/bidi characters from dynamic text", () => {
    expect(renderErrorPage({ statusCode: 200 })).not.toContain("HTTP 200");
    expect(renderErrorPage({ statusCode: 999 })).not.toContain("HTTP 999");
    expect(renderErrorPage({ statusCode: 500.5 })).not.toContain("HTTP 500");

    const cleaned = renderErrorPage({
      title: "错误\u0000\u202e标题",
      requestId: "id\u0007\u202e123",
    });
    expect(cleaned).toContain("<h1>错误标题</h1>");
    expect(cleaned).toContain("<code>id123</code>");
    expect(cleaned).not.toContain("\u0000");
    expect(cleaned).not.toContain("\u202e");
  });
});

describe("security: edge-case hardening for prototype pollution, URLs, oversized inputs, CSS, and cookies", () => {
  it("guards isDangerousKey and stripDangerousKeys against non-strings, cycles, and deep nesting", () => {
    expect(isDangerousKey("__proto__")).toBe(true);
    expect(isDangerousKey("constructor")).toBe(true);
    expect(isDangerousKey("prototype")).toBe(true);
    expect(isDangerousKey(null as unknown as string)).toBe(false);

    // Circular object should not overflow call stack
    const cyclic: Record<string, unknown> = { ok: 1 };
    cyclic["self"] = cyclic;
    const cleanedCyclic = stripDangerousKeys(cyclic);
    expect(cleanedCyclic["ok"]).toBe(1);
    expect(cleanedCyclic["self"]).toEqual({});

    // Deeply nested object (depth 120) should cap cleanly without stack overflow
    let deep: Record<string, unknown> = { leaf: "ok" };
    for (let i = 0; i < 120; i += 1) {
      deep = { child: deep };
    }
    expect(() => stripDangerousKeys(deep)).not.toThrow();
  });

  it("handles oversized inputs, UTF-8 boundaries, invalid maxBytes, and throwing schemas in safeJsonParse", () => {
    expect(safeJsonParse('{"a":1}', { maxBytes: 0 })).toBeNull();
    expect(safeJsonParse('{"a":1}', { maxBytes: -10 })).toBeNull();
    expect(safeJsonParse('{"a":1}', { maxBytes: Number.NaN })).toBeNull();

    // Multi-byte UTF-8: 4 Chinese chars = 12 bytes + 2 quotes = 14 bytes
    const cjk = '"选课试排"';
    expect(safeJsonParse(cjk, { maxBytes: 13 })).toBeNull();
    expect(safeJsonParse(cjk, { maxBytes: 14 })).toBe("选课试排");

    // Huge string rejected in O(1)
    expect(safeJsonParse(`"${"a".repeat(200_000)}"`, { maxBytes: 1024 })).toBeNull();

    // Throwing schema returns null instead of throwing
    const throwingSchema: SafeParseSchema<unknown> = {
      safeParse() {
        throw new Error("schema crash");
      },
    };
    expect(safeJsonParse('{"ok":true}', { schema: throwingSchema })).toBeNull();
  });

  it("rejects control characters in storage keys and malformed storage objects", () => {
    const storage = { getItem: () => '{"ok":1}' };
    expect(safeStorageGetJson(storage, "bad\u0000key", { fallback: { ok: 0 } })).toEqual({ ok: 0 });
    expect(safeStorageGetJson(storage, "bad\nkey", { fallback: { ok: 0 } })).toEqual({ ok: 0 });
    expect(safeStorageGetJson({} as unknown as Storage, "valid", { fallback: { ok: 0 } })).toEqual({
      ok: 0,
    });
  });

  it("blocks obfuscated, whitespace-padded, zero-width, bidi, backslash, and oversized URLs", () => {
    const malicious = [
      "   JaVaScRiPt:alert(1)",
      "\u00A0javascript:alert(1)",
      "\uFEFFjavascript:alert(1)",
      "java\u200bscript:alert(1)",
      "java\u0000script:alert(1)",
      "java\u0085script:alert(1)",
      "https://example.com/\u202eevil",
      "\\\\evil.example/path",
      "\\evil.example/path",
      "/foo\\bar",
      `https://example.com/${"a".repeat(9_000)}`,
    ];

    for (const url of malicious) {
      expect(sanitizeUrl(url)).toBeNull();
    }

    // Case-insensitive allowedProtocols support
    expect(sanitizeUrl("https://cuhk.edu.cn/", { allowedProtocols: ["HTTPS:"] })).toBe(
      "https://cuhk.edu.cn/",
    );
    // Custom maxLength
    expect(sanitizeUrl("https://cuhk.edu.cn/longpath", { maxLength: 10 })).toBeNull();
  });

  it("bounds oversized and control-padded inputs in sanitizeSearchParam, sanitizePlainText, and escapeHtml", () => {
    // Huge control-character padded payload rejected in O(1)
    expect(sanitizeSearchParam("\u0000".repeat(100_000) + "ok", { maxLength: 16 })).toBeUndefined();
    expect(sanitizeSearchParam("valid", { maxLength: 0 })).toBeUndefined();
    expect(sanitizeSearchParam("valid", { maxLength: Number.NaN })).toBeUndefined();

    // sanitizePlainText stops early at maxLength
    expect(sanitizePlainText("abc\u0000def\u202eghi", 5)).toBe("abcde");
    expect(sanitizePlainText("abc", 0)).toBe("");
    expect(sanitizePlainText("abc", -3)).toBe("");
    expect(sanitizePlainText(null as unknown as string)).toBe("");

    expect(escapeHtml(undefined as unknown as string)).toBe("");
    expect(escapeHtml("")).toBe("");
  });

  it("rejects oversized and control-character CSS tokens and cookie path injection", () => {
    expect(sanitizeCssIdentifier("a".repeat(65))).toBeNull();
    expect(sanitizeCssColor(" ".repeat(300) + "#fff")).toBeNull();
    expect(sanitizeCssColor("#fff\u202e")).toBeNull();
    expect(sanitizeCssColor("#fff\u200b")).toBeNull();

    // Cookie path attribute injection falls back to "/"
    expect(
      buildSafeCookieHeader("prefs", "1", {
        path: "/; Domain=evil.example",
        sameSite: "Strict",
      }),
    ).toBe("prefs=1; path=/; SameSite=Strict");

    expect(
      buildSafeCookieHeader("prefs", "1", {
        path: "relative/path",
        sameSite: "None",
      }),
    ).toBe("prefs=1; path=/; SameSite=None; Secure");
  });
});
