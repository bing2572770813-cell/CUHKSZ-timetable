/**
 * Shared Canvas 2D drawing primitives and sanitized browser download helpers
 * used across wallpaper, postcard, and ICS export modules.
 */

const WINDOWS_RESERVED_STEM_RE = /^(?:CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\..*)?$/i;
const DEFAULT_MAX_FILENAME_LENGTH = 64;
const DEFAULT_FALLBACK_STEM = "export";

function isDisallowedFilenameControl(code: number, keepWhitespace: boolean): boolean {
  if (code === 0x7f) return true;
  // Strip Unicode BiDi override/isolate controls to prevent filename spoofing.
  if ((code >= 0x202a && code <= 0x202e) || (code >= 0x2066 && code <= 0x2069)) return true;
  if (code >= 0x20) return false;
  if (keepWhitespace && (code === 0x09 || code === 0x0a || code === 0x0d)) return false;
  return true;
}

function stripFilenameControls(value: string, keepWhitespace: boolean): string {
  let out = "";
  let sliceStart = 0;
  for (let i = 0; i < value.length; i += 1) {
    if (isDisallowedFilenameControl(value.charCodeAt(i), keepWhitespace)) {
      if (i > sliceStart) out += value.slice(sliceStart, i);
      sliceStart = i + 1;
    }
  }
  if (sliceStart === 0) return value;
  return sliceStart < value.length ? out + value.slice(sliceStart) : out;
}

function sliceUtf16Safe(value: string, maxLength: number): string {
  if (value.length <= maxLength) return value;
  let end = maxLength;
  // Avoid splitting a UTF-16 surrogate pair across the truncation boundary.
  if (end > 0) {
    const lastCode = value.charCodeAt(end - 1);
    if (lastCode >= 0xd800 && lastCode <= 0xdbff) {
      end -= 1;
    }
  }
  return value.slice(0, end);
}

function cleanStemCandidate(raw: string, maxLength: number): string {
  const withoutControls = stripFilenameControls(raw, true);
  const replaced = withoutControls
    .trim()
    .replace(/[\\/:*?"<>|]+/g, "-")
    .replace(/\s+/g, "-")
    .replace(/^\.+|\.+$/g, "");
  const sliced = sliceUtf16Safe(replaced, maxLength).replace(/\.+$/g, "");
  if (!sliced || /^[-.]+$/.test(sliced) || WINDOWS_RESERVED_STEM_RE.test(sliced)) {
    return "";
  }
  return sliced;
}

function sanitizeDownloadFilename(filename: string): string {
  const raw = typeof filename === "string" ? filename : "";
  const cleaned = stripFilenameControls(raw, false)
    .replace(/[\\/]+/g, "")
    .trim();
  return cleaned || "download";
}

function triggerUrlDownload(href: string, filename: string): void {
  const link = document.createElement("a");
  link.href = href;
  link.download = sanitizeDownloadFilename(filename);
  link.style.display = "none";
  document.body.appendChild(link);
  try {
    link.click();
  } finally {
    link.remove();
  }
}

export function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
): void {
  if (
    !ctx ||
    !Number.isFinite(x) ||
    !Number.isFinite(y) ||
    !Number.isFinite(width) ||
    !Number.isFinite(height) ||
    width <= 0 ||
    height <= 0
  ) {
    return;
  }
  const safeRadius = Number.isNaN(radius) ? 0 : radius;
  const r = Math.max(0, Math.min(safeRadius, width / 2, height / 2));
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + width, y, x + width, y + height, r);
  ctx.arcTo(x + width, y + height, x, y + height, r);
  ctx.arcTo(x, y + height, x, y, r);
  ctx.arcTo(x, y, x + width, y, r);
  ctx.closePath();
}

export function truncateText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
): string {
  if (!ctx || typeof text !== "string" || text.length === 0) return "";
  if (!Number.isFinite(maxWidth) || maxWidth <= 0) return "";
  if (ctx.measureText(text).width <= maxWidth) return text;
  const ellipsis = "…";
  if (ctx.measureText(ellipsis).width > maxWidth) return "";
  let low = 0;
  let high = text.length;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if (ctx.measureText(text.slice(0, mid) + ellipsis).width <= maxWidth) {
      low = mid;
    } else {
      high = mid - 1;
    }
  }
  if (low <= 0) return "";
  const prefix = sliceUtf16Safe(text, low);
  return prefix.length > 0 ? prefix + ellipsis : "";
}

export function sanitizeFilenameStem(name: string, fallback: string, maxLength: number): string {
  const limit =
    typeof maxLength === "number" && Number.isFinite(maxLength) && maxLength > 0
      ? Math.floor(maxLength)
      : DEFAULT_MAX_FILENAME_LENGTH;
  const safeFallback =
    (typeof fallback === "string" ? cleanStemCandidate(fallback, limit) : "") ||
    DEFAULT_FALLBACK_STEM;
  if (typeof name !== "string") return safeFallback;
  return cleanStemCandidate(name, limit) || safeFallback;
}

export function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  try {
    triggerUrlDownload(url, filename);
  } finally {
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}

export async function downloadCanvasPng(
  canvas: HTMLCanvasElement,
  filename: string,
): Promise<boolean> {
  if (!canvas) return false;
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  if (blob) {
    triggerBlobDownload(blob, filename);
    return true;
  }

  const dataUrl = canvas.toDataURL("image/png");
  triggerUrlDownload(dataUrl, filename);
  return true;
}
