const CSP_NONCE_GETTER_KEY = Symbol.for("cuhksz-timetable:csp-nonce-getter");
const NONCE_BYTE_LENGTH = 16;

type CspNonceGetter = () => string | undefined;

type GlobalWithCspNonceGetter = typeof globalThis & {
  [CSP_NONCE_GETTER_KEY]?: CspNonceGetter;
};

/**
 * Generates a cryptographically random 128-bit base64url CSP nonce using Web Crypto.
 * Base64url characters (`[A-Za-z0-9_-]`) are valid CSP3 `base64-value` tokens and require
 * no HTML attribute escaping.
 */
export function generateCspNonce(): string {
  const bytes = new Uint8Array(NONCE_BYTE_LENGTH);
  crypto.getRandomValues(bytes);
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

/**
 * Registers the server-side request-scoped nonce lookup function (backed by AsyncLocalStorage).
 * Keeping registration behind a global symbol avoids importing `node:async_hooks` in client bundles.
 */
export function registerServerCspNonceGetter(getter: CspNonceGetter): void {
  (globalThis as GlobalWithCspNonceGetter)[CSP_NONCE_GETTER_KEY] = getter;
}

/**
 * Returns the active SSR request's CSP nonce on the server, or `undefined` on the client
 * (where TanStack Router hydrates `router.options.ssr.nonce` from `<meta property="csp-nonce">`).
 */
export function getCspNonce(): string | undefined {
  return (globalThis as GlobalWithCspNonceGetter)[CSP_NONCE_GETTER_KEY]?.();
}
