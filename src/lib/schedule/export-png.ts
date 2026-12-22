import type { Slot } from "./conflicts";
import { DAYS, DAY_END, DAY_START, dayLabel, formatRange, formatTime } from "./time";
import type { Block, TermFilter } from "./types";

const SNAP = 30;
const SCALE = 2;

const CANVAS_WIDTH = 1120;
const OUTER_PAD = 24;
const CARD_PAD_X = 20;
const CARD_PAD_TOP = 18;
const CARD_PAD_BOTTOM = 20;
const TITLE_BAR_HEIGHT = 36;
const DAY_HEADER_HEIGHT = 36;
const TIME_AXIS_WIDTH = 64;
const MIN_GRID_HEIGHT = 520;
const MAX_GRID_HEIGHT = 820;

const FONT_SANS =
  '"IBM Plex Sans", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Noto Sans SC", system-ui, sans-serif';
const FONT_DISPLAY = '"Fraunces", "Noto Serif SC", "Songti SC", "STSong", "PingFang SC", serif';

export interface CanvasThemeColors {
  background: string;
  card: string;
  foreground: string;
  mutedForeground: string;
  border: string;
  gridLine: string;
  conflict: string;
  blockBorder: string;
}

const LIGHT_FALLBACK: CanvasThemeColors = {
  background: "#f8f7f2",
  card: "#fdfcf9",
  foreground: "#1e2e2a",
  mutedForeground: "#5e706a",
  border: "#e2dfd5",
  gridLine: "#e6e3da",
  conflict: "#d93829",
  blockBorder: "rgba(30, 46, 42, 0.14)",
};

const DARK_FALLBACK: CanvasThemeColors = {
  background: "#0f172a",
  card: "#1e293b",
  foreground: "#f8fafc",
  mutedForeground: "#94a3b8",
  border: "rgba(255, 255, 255, 0.12)",
  gridLine: "rgba(255, 255, 255, 0.14)",
  conflict: "#ef4444",
  blockBorder: "rgba(255, 255, 255, 0.18)",
};

export interface PngExportOptions {
  term?: TermFilter;
  termLabel?: string;
}

export function pngFilename(term: TermFilter): string {
  if (term === "FALL") return "cuhksz-timetable-fall.png";
  if (term === "SPRING") return "cuhksz-timetable-spring.png";
  return "cuhksz-timetable.png";
}

/** Computes the snapped visible time window for the exported PNG, matching WeekCalendar. */
export function computeCanvasRange(blocks: readonly Block[]): { start: number; end: number } {
  if (blocks.length === 0) return { start: DAY_START, end: DAY_END };
  const first = Math.min(...blocks.map((b) => b.start));
  const last = Math.max(...blocks.map((b) => b.end));
  const start = Math.max(DAY_START, Math.floor((first - SNAP) / SNAP) * SNAP);
  const end = Math.min(DAY_END, Math.ceil((last + SNAP) / SNAP) * SNAP);
  return { start, end: Math.max(end, start + 2 * SNAP) };
}

/**
 * Wraps and truncates CJK or Latin text to fit within `maxWidth` and `maxLines`,
 * appending an ellipsis ("…") when truncated.
 */
export function wrapCanvasText(
  measureWidth: (text: string) => number,
  text: string,
  maxWidth: number,
  maxLines: number,
): string[] {
  const cleaned = text.trim();
  if (!cleaned || maxWidth <= 0 || maxLines <= 0) return [];

  const chars = Array.from(cleaned);
  const lines: string[] = [];
  let index = 0;

  while (index < chars.length && lines.length < maxLines) {
    const isLastLine = lines.length === maxLines - 1;
    let line = "";

    while (index < chars.length) {
      const next = line + chars[index];
      if (measureWidth(next) <= maxWidth) {
        line = next;
        index++;
      } else {
        break;
      }
    }

    if (line === "" && index < chars.length) {
      // Even a single character is wider than maxWidth; take one to guarantee progress.
      line = chars[index]!;
      index++;
    }

    if (isLastLine && index < chars.length) {
      const ellipsis = "…";
      let truncated = line;
      while (truncated.length > 0 && measureWidth(truncated + ellipsis) > maxWidth) {
        truncated = truncated.slice(0, -1);
      }
      lines.push(truncated ? truncated + ellipsis : ellipsis);
      break;
    }

    lines.push(line.trimEnd());
    while (index < chars.length && chars[index] === " ") {
      index++;
    }
  }

  return lines;
}

function isCanvasColorValid(ctx: CanvasRenderingContext2D, color: string): boolean {
  if (!color) return false;
  ctx.fillStyle = "#010203";
  ctx.fillStyle = color;
  // If invalid, Canvas ignores the assignment and keeps "#010203"
  return ctx.fillStyle !== "#010203" || color.toLowerCase() === "#010203";
}

/**
 * Resolves theme CSS custom properties (including oklch tokens in light/dark mode)
 * via computed styles into Canvas-safe color strings.
 */
export function resolveThemeColors(
  doc: Document | undefined = typeof document !== "undefined" ? document : undefined,
  ctx?: CanvasRenderingContext2D,
): CanvasThemeColors {
  const isDark = doc?.documentElement?.classList.contains("dark") ?? false;
  const fallback = isDark ? DARK_FALLBACK : LIGHT_FALLBACK;

  if (!doc || !doc.body || typeof window === "undefined" || !window.getComputedStyle) {
    return fallback;
  }

  const probe = doc.createElement("span");
  probe.style.position = "fixed";
  probe.style.visibility = "hidden";
  probe.style.pointerEvents = "none";
  doc.body.appendChild(probe);

  const readToken = (varName: string, fb: string): string => {
    probe.style.color = "";
    probe.style.color = `var(${varName})`;
    const computed = window.getComputedStyle(probe).color;
    if (!computed) return fb;
    if (ctx && !isCanvasColorValid(ctx, computed)) return fb;
    return computed;
  };

  try {
    return {
      background: readToken("--background", fallback.background),
      card: readToken("--card", fallback.card),
      foreground: readToken("--foreground", fallback.foreground),
      mutedForeground: readToken("--muted-foreground", fallback.mutedForeground),
      border: readToken("--border", fallback.border),
      gridLine: readToken("--grid-line", fallback.gridLine),
      conflict: readToken("--conflict", fallback.conflict),
      blockBorder: fallback.blockBorder,
    };
  } finally {
    probe.remove();
  }
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
): void {
  const r = Math.max(0, Math.min(radius, width / 2, height / 2));
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + width, y, x + width, y + height, r);
  ctx.arcTo(x + width, y + height, x, y + height, r);
  ctx.arcTo(x, y + height, x, y, r);
  ctx.arcTo(x, y, x + width, y, r);
  ctx.closePath();
}

/**
 * Renders the weekly timetable onto an offscreen 2x resolution HTML5 Canvas.
 */
export function renderTimetableCanvas(
  blocks: readonly Block[],
  slots: ReadonlyMap<string, Slot>,
  conflictKeys: ReadonlySet<string>,
  options: PngExportOptions = {},
): HTMLCanvasElement {
  if (blocks.length === 0) {
    throw new Error("课表为空，无法导出图片");
  }

  const { start: rangeStart, end: rangeEnd } = computeCanvasRange(blocks);
  const span = rangeEnd - rangeStart;
  const gridHeight = Math.min(MAX_GRID_HEIGHT, Math.max(MIN_GRID_HEIGHT, Math.round(span * 1.15)));

  const cardWidth = CANVAS_WIDTH - OUTER_PAD * 2;
  const cardHeight =
    CARD_PAD_TOP + TITLE_BAR_HEIGHT + DAY_HEADER_HEIGHT + 12 + gridHeight + CARD_PAD_BOTTOM;
  const canvasHeight = cardHeight + OUTER_PAD * 2;

  const canvas = document.createElement("canvas");
  canvas.width = CANVAS_WIDTH * SCALE;
  canvas.height = canvasHeight * SCALE;

  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("浏览器不支持 Canvas 绘图，无法导出图片");
  }

  ctx.scale(SCALE, SCALE);
  const theme = resolveThemeColors(document, ctx);

  // Outer page background
  ctx.fillStyle = theme.background;
  ctx.fillRect(0, 0, CANVAS_WIDTH, canvasHeight);

  // Card container
  const cardX = OUTER_PAD;
  const cardY = OUTER_PAD;
  drawRoundedRectPath(ctx, cardX, cardY, cardWidth, cardHeight, 12);
  ctx.fillStyle = theme.card;
  ctx.fill();
  ctx.strokeStyle = theme.border;
  ctx.lineWidth = 1;
  ctx.stroke();

  // Title bar
  const titleY = cardY + CARD_PAD_TOP;
  const innerLeft = cardX + CARD_PAD_X;
  const innerRight = cardX + cardWidth - CARD_PAD_X;

  ctx.fillStyle = theme.foreground;
  ctx.font = `600 17px ${FONT_DISPLAY}`;
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  const titleText = options.termLabel
    ? `选课试排器 · ${options.termLabel}周课表`
    : "选课试排器 · 周课表";
  ctx.fillText(titleText, innerLeft, titleY + TITLE_BAR_HEIGHT / 2);

  ctx.fillStyle = theme.mutedForeground;
  ctx.font = `500 12px ${FONT_SANS}`;
  ctx.textAlign = "right";
  ctx.fillText(
    `${formatTime(rangeStart)}–${formatTime(rangeEnd)}`,
    innerRight,
    titleY + TITLE_BAR_HEIGHT / 2,
  );

  // Day headers
  const dayHeaderTop = titleY + TITLE_BAR_HEIGHT;
  const gridLeft = innerLeft + TIME_AXIS_WIDTH;
  const gridWidth = innerRight - gridLeft;
  const colWidth = gridWidth / DAYS.length;

  ctx.fillStyle = theme.foreground;
  ctx.font = `600 14px ${FONT_DISPLAY}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  DAYS.forEach((day, idx) => {
    const cx = gridLeft + colWidth * (idx + 0.5);
    ctx.fillText(dayLabel(day), cx, dayHeaderTop + DAY_HEADER_HEIGHT / 2);
  });

  // Separator line under day headers
  ctx.beginPath();
  ctx.moveTo(innerLeft, dayHeaderTop + DAY_HEADER_HEIGHT);
  ctx.lineTo(innerRight, dayHeaderTop + DAY_HEADER_HEIGHT);
  ctx.strokeStyle = theme.border;
  ctx.lineWidth = 1;
  ctx.stroke();

  const gridTop = dayHeaderTop + DAY_HEADER_HEIGHT + 12;
  const yForMinute = (minute: number) => gridTop + ((minute - rangeStart) / span) * gridHeight;

  // Hour and half-hour grid lines + time labels
  ctx.font = `400 11px ${FONT_SANS}`;
  ctx.textAlign = "right";
  ctx.textBaseline = "middle";

  for (let minute = rangeStart; minute <= rangeEnd; minute += SNAP) {
    const y = Math.round(yForMinute(minute)) + 0.5;
    if (minute % 60 === 0) {
      ctx.fillStyle = theme.mutedForeground;
      ctx.fillText(formatTime(minute), gridLeft - 10, y);

      ctx.beginPath();
      ctx.setLineDash([]);
      ctx.moveTo(gridLeft, y);
      ctx.lineTo(innerRight, y);
      ctx.strokeStyle = theme.gridLine;
      ctx.lineWidth = 1;
      ctx.stroke();
    } else if (minute % 60 === 30) {
      ctx.save();
      ctx.globalAlpha = 0.6;
      ctx.beginPath();
      ctx.setLineDash([4, 4]);
      ctx.moveTo(gridLeft, y);
      ctx.lineTo(innerRight, y);
      ctx.strokeStyle = theme.gridLine;
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.restore();
    }
  }

  // Vertical day dividers
  ctx.setLineDash([]);
  ctx.strokeStyle = theme.gridLine;
  ctx.lineWidth = 1;
  for (let i = 0; i < DAYS.length; i++) {
    const x = Math.round(gridLeft + i * colWidth) + 0.5;
    ctx.beginPath();
    ctx.moveTo(x, gridTop);
    ctx.lineTo(x, gridTop + gridHeight);
    ctx.stroke();
  }

  // Course blocks
  for (const block of blocks) {
    const dayIndex = DAYS.indexOf(block.day);
    if (dayIndex === -1) continue;

    const clampedStart = Math.max(block.start, rangeStart);
    const clampedEnd = Math.min(block.end, rangeEnd);
    if (clampedEnd <= clampedStart) continue;

    const slot = slots.get(block.key) ?? { col: 0, cols: 1 };
    const isConflict = conflictKeys.has(block.key);

    const pad = 2;
    const slotWidth = colWidth / slot.cols;
    const x = gridLeft + dayIndex * colWidth + slot.col * slotWidth + pad;
    const y = yForMinute(clampedStart) + pad;
    const w = Math.max(4, slotWidth - pad * 2);
    const h = Math.max(16, yForMinute(clampedEnd) - yForMinute(clampedStart) - pad * 2);

    // Block background
    drawRoundedRectPath(ctx, x, y, w, h, 6);
    ctx.fillStyle = block.bg;
    ctx.fill();

    // Block border (thick conflict outline when clashing)
    if (isConflict) {
      ctx.strokeStyle = theme.conflict;
      ctx.lineWidth = 3;
      drawRoundedRectPath(ctx, x + 1.5, y + 1.5, Math.max(1, w - 3), Math.max(1, h - 3), 5);
      ctx.stroke();
    } else {
      ctx.strokeStyle = theme.blockBorder;
      ctx.lineWidth = 1;
      ctx.stroke();
    }

    // Clipped text content
    ctx.save();
    drawRoundedRectPath(ctx, x + 2, y + 2, Math.max(1, w - 4), Math.max(1, h - 4), 4);
    ctx.clip();

    const textPadX = isConflict ? 7 : 6;
    const textPadY = isConflict ? 6 : 5;
    const textMaxWidth = Math.max(0, w - textPadX * 2);
    let cursorY = y + textPadY;
    const bottomLimit = y + h - 4;
    const lineHeight = 14.5;

    ctx.fillStyle = block.fg;
    ctx.textAlign = "left";
    ctx.textBaseline = "top";

    const measure = (value: string) => ctx.measureText(value).width;

    // 1. Course code + section label
    ctx.font = `600 11.5px ${FONT_SANS}`;
    const heading = block.label ? `${block.code} ${block.label}` : block.code;
    const headingLines = wrapCanvasText(measure, heading, textMaxWidth, h >= 58 ? 2 : 1);
    for (const line of headingLines) {
      if (cursorY + 12 > bottomLimit) break;
      ctx.fillText(line, x + textPadX, cursorY);
      cursorY += lineHeight;
    }

    // 2. Time range
    if (cursorY + 12 <= bottomLimit) {
      ctx.font = `400 10.5px ${FONT_SANS}`;
      const rangeLines = wrapCanvasText(
        measure,
        formatRange(block.start, block.end),
        textMaxWidth,
        1,
      );
      for (const line of rangeLines) {
        if (cursorY + 12 > bottomLimit) break;
        ctx.fillText(line, x + textPadX, cursorY);
        cursorY += lineHeight;
      }
    }

    // 3. Location
    if (block.location.trim() && cursorY + 12 <= bottomLimit) {
      ctx.save();
      ctx.globalAlpha = 0.92;
      ctx.font = `400 10.5px ${FONT_SANS}`;
      const remainingLines = Math.min(2, Math.floor((bottomLimit - cursorY) / lineHeight));
      const locLines = wrapCanvasText(
        measure,
        block.location,
        textMaxWidth,
        Math.max(1, remainingLines),
      );
      for (const line of locLines) {
        if (cursorY + 12 > bottomLimit) break;
        ctx.fillText(line, x + textPadX, cursorY);
        cursorY += lineHeight;
      }
      ctx.restore();
    }

    // 4. Instructor
    if (block.instructor.trim() && cursorY + 12 <= bottomLimit) {
      ctx.save();
      ctx.globalAlpha = 0.82;
      ctx.font = `400 10.5px ${FONT_SANS}`;
      const instLines = wrapCanvasText(measure, block.instructor, textMaxWidth, 1);
      for (const line of instLines) {
        if (cursorY + 12 > bottomLimit) break;
        ctx.fillText(line, x + textPadX, cursorY);
        cursorY += lineHeight;
      }
      ctx.restore();
    }

    ctx.restore();
  }

  return canvas;
}

/**
 * Renders the timetable to a 2x resolution PNG Blob.
 */
export async function exportTimetablePng(
  blocks: readonly Block[],
  slots: ReadonlyMap<string, Slot>,
  conflictKeys: ReadonlySet<string>,
  options: PngExportOptions = {},
): Promise<Blob> {
  const canvas = renderTimetableCanvas(blocks, slots, conflictKeys, options);
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) {
        resolve(blob);
      } else {
        reject(new Error("生成 PNG 图片失败"));
      }
    }, "image/png");
  });
}
