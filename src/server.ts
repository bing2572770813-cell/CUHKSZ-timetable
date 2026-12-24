import "./lib/error-capture";

import { AsyncLocalStorage } from "node:async_hooks";

import { generateCspNonce, registerServerCspNonceGetter } from "./lib/csp-nonce";
import { consumeLastCapturedError } from "./lib/error-capture";
import { renderErrorPage } from "./lib/error-page";
import { safeJsonParse } from "./lib/security";
import { applySecurityHeaders, CONTENT_SECURITY_POLICY } from "./lib/security-headers";

const cspNonceStorage = new AsyncLocalStorage<string>();
registerServerCspNonceGetter(() => cspNonceStorage.getStore());

type ServerEntry = {
  fetch: (request: Request, env: unknown, ctx: unknown) => Promise<Response> | Response;
};

let serverEntryPromise: Promise<ServerEntry> | undefined;

async function getServerEntry(): Promise<ServerEntry> {
  if (!serverEntryPromise) {
    serverEntryPromise = import("@tanstack/react-start/server-entry").then(
      (m) => (m.default ?? m) as ServerEntry,
    );
  }
  return serverEntryPromise;
}

// h3 swallows in-handler throws into a normal 500 Response with body
// {"unhandled":true,"message":"HTTPError"} — try/catch alone never fires for those.
async function normalizeCatastrophicSsrResponse(
  response: Response,
): Promise<{ response: Response; isFallbackError: boolean }> {
  if (response.status < 500) return { response, isFallbackError: false };
  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("application/json")) return { response, isFallbackError: false };

  const body = await response.clone().text();
  if (!isH3SwallowedErrorBody(body)) return { response, isFallbackError: false };

  console.error(consumeLastCapturedError() ?? new Error(`h3 swallowed SSR error: ${body}`));
  return {
    response: new Response(renderErrorPage(), {
      status: 500,
      headers: { "content-type": "text/html; charset=utf-8" },
    }),
    isFallbackError: true,
  };
}

function isH3SwallowedErrorBody(body: string): boolean {
  const payload = safeJsonParse<{ unhandled?: unknown; message?: unknown }>(body);
  return payload !== null && payload.unhandled === true && payload.message === "HTTPError";
}

// Hosting compresses every response at the edge. Never compress a body (gzip, brotli,
// CompressionStream) or set content-encoding here or in a server route: the body gets encoded
// twice and renders garbled.
export default {
  async fetch(request: Request, env: unknown, ctx: unknown) {
    const nonce = generateCspNonce();
    return cspNonceStorage.run(nonce, async () => {
      try {
        const handler = await getServerEntry();
        const response = await handler.fetch(request, env, ctx);
        const { response: normalized, isFallbackError } =
          await normalizeCatastrophicSsrResponse(response);
        const isMiddlewareErrorFallback =
          normalized.status === 500 &&
          normalized.headers.get("content-security-policy") === CONTENT_SECURITY_POLICY;
        if (isFallbackError || isMiddlewareErrorFallback) {
          return applySecurityHeaders(normalized);
        }
        return applySecurityHeaders(normalized, { nonce });
      } catch (error) {
        console.error(error);
        return applySecurityHeaders(
          new Response(renderErrorPage(), {
            status: 500,
            headers: { "content-type": "text/html; charset=utf-8" },
          }),
        );
      }
    });
  },
};
