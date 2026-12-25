import { escapeHtml, sanitizePlainText, sanitizeUrl } from "./security";

export interface ErrorPageOptions {
  title?: string;
  message?: string;
  requestId?: string;
  returnUrl?: string;
  reloadUrl?: string;
  statusCode?: number;
  homeLabel?: string;
  reloadLabel?: string;
}

const DEFAULT_TITLE = "页面加载失败";
const DEFAULT_MESSAGE = "服务器处理请求时遇到异常，请尝试重新加载或返回选课试排器首页。";
const DEFAULT_RELOAD_LABEL = "重新加载";
const DEFAULT_HOME_LABEL = "返回首页";
const APP_TITLE_SUFFIX = "选课试排器";

const MAX_TITLE_LENGTH = 120;
const MAX_MESSAGE_LENGTH = 300;
const MAX_REQUEST_ID_LENGTH = 64;
const MAX_LABEL_LENGTH = 40;

function sanitizeCopy(value: string | undefined, fallback: string, maxLength: number): string {
  if (typeof value !== "string") return fallback;
  const cleaned = sanitizePlainText(value, maxLength).trim();
  return cleaned.length > 0 ? cleaned : fallback;
}

function resolveSafeRelativeUrl(rawUrl: string | undefined, fallback: string): string {
  if (typeof rawUrl !== "string") return fallback;
  const trimmed = rawUrl.trim();
  if (trimmed.length === 0) return fallback;
  // Restrict to same-origin absolute-path relative URLs ("/...") to prevent XSS and open redirects.
  const sanitized = sanitizeUrl(trimmed, {
    allowRelative: true,
    allowedProtocols: [],
  });
  if (!sanitized || !sanitized.startsWith("/")) {
    return fallback;
  }
  return sanitized;
}

function formatStatusCode(statusCode: number | undefined): number | undefined {
  if (
    typeof statusCode === "number" &&
    Number.isInteger(statusCode) &&
    statusCode >= 400 &&
    statusCode <= 599
  ) {
    return statusCode;
  }
  return undefined;
}

export function renderErrorPage(options: ErrorPageOptions = {}): string {
  const title = sanitizeCopy(options.title, DEFAULT_TITLE, MAX_TITLE_LENGTH);
  const message = sanitizeCopy(options.message, DEFAULT_MESSAGE, MAX_MESSAGE_LENGTH);
  const reloadLabel = sanitizeCopy(options.reloadLabel, DEFAULT_RELOAD_LABEL, MAX_LABEL_LENGTH);
  const homeLabel = sanitizeCopy(options.homeLabel, DEFAULT_HOME_LABEL, MAX_LABEL_LENGTH);
  const requestId =
    typeof options.requestId === "string"
      ? sanitizePlainText(options.requestId, MAX_REQUEST_ID_LENGTH).trim()
      : "";
  const statusCode = formatStatusCode(options.statusCode);

  const safeReturnUrl = resolveSafeRelativeUrl(options.returnUrl, "/");
  const safeReloadUrl = resolveSafeRelativeUrl(options.reloadUrl, "");

  const escapedTitle = escapeHtml(title);
  const escapedMessage = escapeHtml(message);
  const escapedReloadLabel = escapeHtml(reloadLabel);
  const escapedHomeLabel = escapeHtml(homeLabel);
  const escapedReturnUrl = escapeHtml(safeReturnUrl);
  const escapedReloadUrl = escapeHtml(safeReloadUrl);

  const statusMarkup =
    statusCode !== undefined
      ? `\n      <p class="badge" aria-label="错误状态码 ${statusCode}">HTTP ${statusCode}</p>`
      : "";

  const requestIdMarkup =
    requestId.length > 0
      ? `\n      <p class="meta">请求编号：<code>${escapeHtml(requestId)}</code></p>`
      : "";

  return `<!doctype html>
<html lang="zh-CN">
  <head>
    <meta charset="utf-8" />
    <title>${escapedTitle}｜${APP_TITLE_SUFFIX}</title>
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <style>
      :root {
        color-scheme: light dark;
        --bg: #f8f6f0;
        --card-bg: #fdfcf9;
        --card-border: #d6d0c4;
        --text: #1c2d27;
        --muted: #43544e;
        --meta-bg: #f1ede4;
        --badge-bg: #e7efe9;
        --badge-text: #1c4a3c;
        --primary-bg: #1f5747;
        --primary-bg-hover: #184639;
        --primary-text: #ffffff;
        --secondary-bg: #f8f6f0;
        --secondary-bg-hover: #ede8dc;
        --secondary-text: #1c2d27;
        --secondary-border: #72807a;
        --focus: #1a5444;
        --shadow: 0 2px 10px rgba(28, 45, 39, 0.08);
      }
      @media (prefers-color-scheme: dark) {
        :root {
          --bg: #121917;
          --card-bg: #1a2421;
          --card-border: #344640;
          --text: #f2f5f3;
          --muted: #bcc9c3;
          --meta-bg: #22302c;
          --badge-bg: #223832;
          --badge-text: #9ae0c8;
          --primary-bg: #7ed4b8;
          --primary-bg-hover: #96e0c8;
          --primary-text: #0f1f1a;
          --secondary-bg: #23302c;
          --secondary-bg-hover: #2c3d38;
          --secondary-text: #f2f5f3;
          --secondary-border: #6b8079;
          --focus: #7ed4b8;
          --shadow: 0 4px 16px rgba(0, 0, 0, 0.35);
        }
      }
      * { box-sizing: border-box; }
      body {
        font: 15px/1.6 "IBM Plex Sans", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", system-ui, sans-serif;
        background: var(--bg);
        color: var(--text);
        display: grid;
        place-items: center;
        min-height: 100vh;
        margin: 0;
        padding: 1.5rem;
      }
      .card {
        max-width: 27rem;
        width: 100%;
        text-align: center;
        background: var(--card-bg);
        border: 1px solid var(--card-border);
        border-radius: 0.75rem;
        padding: 2rem 1.75rem;
        box-shadow: var(--shadow);
      }
      .badge {
        display: inline-block;
        margin: 0 0 0.75rem;
        padding: 0.2rem 0.65rem;
        border-radius: 999px;
        background: var(--badge-bg);
        color: var(--badge-text);
        font-size: 0.75rem;
        font-weight: 600;
        letter-spacing: 0.04em;
      }
      h1 {
        font-size: 1.25rem;
        font-weight: 600;
        margin: 0 0 0.6rem;
        letter-spacing: -0.01em;
        color: var(--text);
      }
      p {
        color: var(--muted);
        font-size: 0.9rem;
        margin: 0 0 1.5rem;
        overflow-wrap: anywhere;
      }
      .meta {
        margin: -0.5rem 0 1.5rem;
        padding: 0.45rem 0.75rem;
        border-radius: 0.5rem;
        background: var(--meta-bg);
        color: var(--muted);
        font-size: 0.8rem;
      }
      .meta code {
        font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
        color: var(--text);
        word-break: break-all;
      }
      .actions {
        display: flex;
        gap: 0.625rem;
        justify-content: center;
        flex-wrap: wrap;
      }
      a, button {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        min-height: 2.75rem;
        min-width: 6.5rem;
        padding: 0.55rem 1.15rem;
        border-radius: 0.5rem;
        font: inherit;
        font-size: 0.875rem;
        font-weight: 600;
        cursor: pointer;
        text-decoration: none;
        border: 1px solid transparent;
        transition: background-color 0.15s ease, border-color 0.15s ease;
      }
      a:focus-visible, button:focus-visible {
        outline: 2px solid var(--focus);
        outline-offset: 2px;
      }
      .primary {
        background: var(--primary-bg);
        color: var(--primary-text);
      }
      .primary:hover { background: var(--primary-bg-hover); }
      .secondary {
        background: var(--secondary-bg);
        color: var(--secondary-text);
        border-color: var(--secondary-border);
      }
      .secondary:hover { background: var(--secondary-bg-hover); }
      @media (prefers-reduced-motion: reduce) {
        a, button { transition: none; }
      }
    </style>
  </head>
  <body>
    <main class="card">${statusMarkup}
      <h1>${escapedTitle}</h1>
      <p>${escapedMessage}</p>${requestIdMarkup}
      <div class="actions">
        <a class="primary" href="${escapedReloadUrl}">${escapedReloadLabel}</a>
        <a class="secondary" href="${escapedReturnUrl}">${escapedHomeLabel}</a>
      </div>
    </main>
  </body>
</html>`;
}
