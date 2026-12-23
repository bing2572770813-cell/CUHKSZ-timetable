import type { Slot } from "./conflicts";
import { DAY_END, DAY_START, dayLabel, formatRange, formatTime } from "./time";
import { isCourseMap, type Block, type Course, type CourseLookup } from "./types";

export type WallpaperPresetId = "desktop" | "phone";
export type WallpaperTheme = "light" | "dark";

export interface WallpaperPresetSpec {
  readonly id: WallpaperPresetId;
  readonly label: string;
  readonly aspectLabel: string;
  /** Physical output width in pixels. */
  readonly width: number;
  /** Physical output height in pixels. */
  readonly height: number;
  /** Logical drawing width in CSS/design points. */
  readonly logicalWidth: number;
  /** Logical drawing height in CSS/design points. */
  readonly logicalHeight: number;
  /** DPI scale factor (width / logicalWidth). */
  readonly scale: number;
  /** Top safe-area clearance in logical points (reserved for lock-screen clock on phone). */
  readonly topSafeArea: number;
  /** Bottom safe-area clearance in logical points. */
  readonly bottomSafeArea: number;
}

export const WALLPAPER_PRESETS: Readonly<Record<WallpaperPresetId, WallpaperPresetSpec>> = {
  desktop: {
    id: "desktop",
    label: "电脑 / iPad 横屏",
    aspectLabel: "16:9 · 2560×1440",
    width: 2560,
    height: 1440,
    logicalWidth: 1280,
    logicalHeight: 720,
    scale: 2,
    topSafeArea: 0,
    bottomSafeArea: 0,
  },
  phone: {
    id: "phone",
    label: "手机锁屏竖屏",
    aspectLabel: "9:19.5 · 1170×2532",
    width: 1170,
    height: 2532,
    logicalWidth: 390,
    logicalHeight: 844,
    scale: 3,
    topSafeArea: 224,
    bottomSafeArea: 42,
  },
};

export interface WallpaperOptions {
  preset?: WallpaperPresetId;
  theme?: WallpaperTheme;
  title?: string;
  semesterLabel?: string;
  credits?: number;
  courseCount?: number;
  courses?: CourseLookup;
}

interface ArchivalPalette {
  bg: string;
  bgAccent: string;
  cardBg: string;
  headerSurface: string;
  textPrimary: string;
  textSecondary: string;
  textMuted: string;
  accent: string;
  accentSoft: string;
  accentBorder: string;
  gridHour: string;
  gridHalf: string;
  frameBorder: string;
  blockStroke: string;
  conflictStroke: string;
  conflictBadgeBg: string;
  conflictBadgeFg: string;
  emptyCardBg: string;
  emptyCardBorder: string;
}

const ARCHIVAL_PALETTES: Readonly<Record<WallpaperTheme, ArchivalPalette>> = {
  light: {
    bg: "#f6f3ec",
    bgAccent: "#eee8dc",
    cardBg: "#fdfcf9",
    headerSurface: "#f3efe6",
    textPrimary: "#1d2d27",
    textSecondary: "#4b5f57",
    textMuted: "#74857e",
    accent: "#2f6f5e",
    accentSoft: "#e6f0ec",
    accentBorder: "#bfd8cf",
    gridHour: "#e4dfd3",
    gridHalf: "#efebe2",
    frameBorder: "#dcd6c8",
    blockStroke: "rgba(29, 45, 39, 0.14)",
    conflictStroke: "#dc2626",
    conflictBadgeBg: "#dc2626",
    conflictBadgeFg: "#ffffff",
    emptyCardBg: "#f9f7f2",
    emptyCardBorder: "#dfd9cc",
  },
  dark: {
    bg: "#0e1422",
    bgAccent: "#151e32",
    cardBg: "#141d2e",
    headerSurface: "#1a253a",
    textPrimary: "#f1f5f9",
    textSecondary: "#cbd5e1",
    textMuted: "#8494ac",
    accent: "#5eead4",
    accentSoft: "rgba(94, 234, 212, 0.12)",
    accentBorder: "rgba(94, 234, 212, 0.28)",
    gridHour: "rgba(148, 163, 184, 0.18)",
    gridHalf: "rgba(148, 163, 184, 0.08)",
    frameBorder: "rgba(148, 163, 184, 0.22)",
    blockStroke: "rgba(255, 255, 255, 0.16)",
    conflictStroke: "#f87171",
    conflictBadgeBg: "#ef4444",
    conflictBadgeFg: "#ffffff",
    emptyCardBg: "#182338",
    emptyCardBorder: "rgba(148, 163, 184, 0.24)",
  },
};

const FONT_DISPLAY =
  '"Fraunces", "Noto Serif SC", "Songti SC", "STSong", "Source Han Serif SC", Georgia, serif';
const FONT_SANS =
  '"IBM Plex Sans", -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", "Segoe UI", sans-serif';

const ENGLISH_DAYS: readonly string[] = ["MON", "TUE", "WED", "THU", "FRI", "SAT"];

function drawRoundedRect(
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

function compactPhoneLocation(location: string): string {
  return location
    .trim()
    .replace(/^Teaching\s+Complex\s+/i, "TC ")
    .replace(/^Teaching\s+([A-Z])\s+Bldg\.?\s*/i, "T$1 ")
    .replace(/^Teaching\s+Building\s+([A-Z])\s*/i, "T$1 ")
    .replace(/^Dao\s+Yuan\s+Bldg\.?\s*/i, "DY ")
    .replace(/^Cheng\s+Dao\s+Bldg\.?\s*/i, "CD ")
    .replace(/^Zhixin\s+Bldg\.?\s*/i, "ZX ")
    .replace(/^Research\s+A\s+Bldg\.?\s*/i, "RA ")
    .replace(/^Research\s+B\s+Bldg\.?\s*/i, "RB ");
}

function truncateText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (maxWidth <= 0) return "";
  if (ctx.measureText(text).width <= maxWidth) return text;
  const ellipsis = "…";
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
  return low > 0 ? text.slice(0, low) + ellipsis : "";
}

function resolveTimeRange(blocks: readonly Block[]): { start: number; end: number } {
  if (blocks.length === 0) {
    return { start: DAY_START, end: 18 * 60 + 30 };
  }
  const snap = 30;
  const minStart = Math.min(...blocks.map((b) => b.start));
  const maxEnd = Math.max(...blocks.map((b) => b.end));
  const start = Math.max(7 * 60, Math.min(DAY_START, Math.floor((minStart - snap) / snap) * snap));
  const clampedStart =
    minStart >= DAY_START
      ? Math.max(DAY_START, Math.floor((minStart - snap) / snap) * snap)
      : start;
  const end = Math.min(23 * 60, Math.max(DAY_END, Math.ceil((maxEnd + snap) / snap) * snap));
  const clampedEnd =
    maxEnd <= DAY_END ? Math.min(DAY_END, Math.ceil((maxEnd + snap) / snap) * snap) : end;
  return {
    start: clampedStart,
    end: Math.max(clampedEnd, clampedStart + 180),
  };
}

export interface WallpaperRenderResult {
  preset: WallpaperPresetId;
  theme: WallpaperTheme;
  /** Physical pixel dimensions. */
  width: number;
  height: number;
  /** Logical layout dimensions. */
  logicalWidth: number;
  logicalHeight: number;
  /** Day columns rendered (Mon–Fri by default, Mon–Sat if Saturday has classes). */
  days: readonly number[];
  /** Grid top Y coordinate in logical points (reflects safe-area clearance on phone). */
  gridTop: number;
}

/**
 * Pure Canvas 2D archival wallpaper renderer. Draws in logical coordinates
 * (caller applies `ctx.scale(scale, scale)` for 2x/3x physical resolution).
 */
export function drawWallpaperCanvas(
  ctx: CanvasRenderingContext2D,
  blocks: readonly Block[],
  slots: ReadonlyMap<string, Slot>,
  conflictKeys: ReadonlySet<string>,
  options: WallpaperOptions = {},
): WallpaperRenderResult {
  const presetId: WallpaperPresetId = options.preset ?? "desktop";
  const theme: WallpaperTheme = options.theme ?? "light";
  const spec = WALLPAPER_PRESETS[presetId];
  const palette = ARCHIVAL_PALETTES[theme];
  const isPhone = presetId === "phone";

  const W = spec.logicalWidth;
  const H = spec.logicalHeight;

  const drawable = blocks.filter((b) => b.end > b.start && b.day >= 1 && b.day <= 6);
  const hasSaturday = drawable.some((b) => b.day === 6);
  const activeDays: readonly number[] = hasSaturday ? [1, 2, 3, 4, 5, 6] : [1, 2, 3, 4, 5];
  const { start: rangeStart, end: rangeEnd } = resolveTimeRange(drawable);
  const span = rangeEnd - rangeStart;

  const courseByCode: ReadonlyMap<string, Course> = options.courses
    ? isCourseMap(options.courses)
      ? options.courses
      : new Map(options.courses.map((course) => [course.code, course]))
    : new Map();
  const distinctCodes = Array.from(new Set(drawable.map((b) => b.code)));
  const courseCount = options.courseCount ?? distinctCodes.length;
  const credits =
    options.credits ??
    distinctCodes.reduce((sum, code) => sum + (courseByCode.get(code)?.credits ?? 0), 0);

  // 1. Background canvas + subtle archival atmospheric glow
  ctx.fillStyle = palette.bg;
  ctx.fillRect(0, 0, W, H);

  // Subtle top archival rule band (desktop only; phone keeps top safe area clean for lock-screen clock)
  if (!isPhone) {
    ctx.fillStyle = palette.bgAccent;
    ctx.fillRect(0, 0, W, 6);
    ctx.fillStyle = palette.accent;
    ctx.fillRect(0, 0, 180, 6);
  }

  // 2. Layout geometry
  const padX = isPhone ? 14 : 44;
  const headerTop = isPhone ? spec.topSafeArea : 28;
  const headerHeight = isPhone ? 46 : 62;
  const footerHeight = isPhone ? 24 : 30;
  const cardTop = headerTop + headerHeight;
  const cardBottom = H - spec.bottomSafeArea - footerHeight;
  const cardHeight = Math.max(160, cardBottom - cardTop);
  const cardWidth = W - padX * 2;
  const dayHeaderHeight = isPhone ? 28 : 38;
  const timeColWidth = isPhone ? 34 : 62;
  const gridLeft = padX + timeColWidth;
  const gridWidth = cardWidth - timeColWidth;
  const gridTop = cardTop + dayHeaderHeight;
  const gridHeight = Math.max(120, cardHeight - dayHeaderHeight);
  const colWidth = gridWidth / activeDays.length;

  // 3. Header (Title, Semester badge, Credits summary)
  const titleText = options.title?.trim() || "CUHKSZ 周课表";
  const semesterText = options.semesterLabel?.trim() || "CUHK-Shenzhen";
  const metaText = `${courseCount} 门课程 · ${credits} 学分`;

  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  ctx.fillStyle = palette.textPrimary;
  ctx.font = isPhone ? `600 17px ${FONT_DISPLAY}` : `600 26px ${FONT_DISPLAY}`;
  const titleMaxW = isPhone ? cardWidth * 0.56 : cardWidth * 0.52;
  ctx.fillText(truncateText(ctx, titleText, titleMaxW), padX, headerTop + (isPhone ? 14 : 20));

  ctx.fillStyle = palette.textMuted;
  ctx.font = isPhone ? `500 10px ${FONT_SANS}` : `500 12px ${FONT_SANS}`;
  ctx.fillText(
    truncateText(
      ctx,
      `${semesterText} · ${formatTime(rangeStart)}–${formatTime(rangeEnd)}`,
      titleMaxW,
    ),
    padX,
    headerTop + (isPhone ? 32 : 44),
  );

  // Right-aligned archival metadata pill
  ctx.font = isPhone ? `600 10px ${FONT_SANS}` : `600 12px ${FONT_SANS}`;
  const pillText = truncateText(ctx, metaText, isPhone ? 140 : 240);
  const pillTextW = ctx.measureText(pillText).width;
  const pillPadX = isPhone ? 10 : 14;
  const pillH = isPhone ? 22 : 28;
  const pillW = pillTextW + pillPadX * 2;
  const pillX = W - padX - pillW;
  const pillY = headerTop + (headerHeight - pillH) / 2 - (isPhone ? 2 : 0);

  drawRoundedRect(ctx, pillX, pillY, pillW, pillH, pillH / 2);
  ctx.fillStyle = palette.accentSoft;
  ctx.fill();
  ctx.strokeStyle = palette.accentBorder;
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.fillStyle = palette.accent;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(pillText, pillX + pillW / 2, pillY + pillH / 2 + 0.5);

  // 4. Main timetable card container
  const cardRadius = isPhone ? 14 : 16;
  ctx.save();
  drawRoundedRect(ctx, padX, cardTop, cardWidth, cardHeight, cardRadius);
  ctx.fillStyle = palette.cardBg;
  ctx.fill();
  ctx.clip();

  // Day header strip
  ctx.fillStyle = palette.headerSurface;
  ctx.fillRect(padX, cardTop, cardWidth, dayHeaderHeight);

  // Header bottom border
  ctx.strokeStyle = palette.gridHour;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(padX, gridTop + 0.5);
  ctx.lineTo(padX + cardWidth, gridTop + 0.5);
  ctx.stroke();

  // Day labels
  activeDays.forEach((day, idx) => {
    const cx = gridLeft + idx * colWidth + colWidth / 2;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    if (isPhone) {
      ctx.fillStyle = palette.textPrimary;
      ctx.font = `600 11px ${FONT_SANS}`;
      ctx.fillText(dayLabel(day), cx, cardTop + dayHeaderHeight / 2);
    } else {
      ctx.fillStyle = palette.textPrimary;
      ctx.font = `600 13px ${FONT_SANS}`;
      const eng = ENGLISH_DAYS[day - 1] ?? "";
      ctx.fillText(`${dayLabel(day)}  ${eng}`, cx, cardTop + dayHeaderHeight / 2);
    }
  });

  // Vertical column dividers
  ctx.strokeStyle = palette.gridHour;
  ctx.lineWidth = 1;
  for (let i = 0; i <= activeDays.length; i += 1) {
    const x = Math.round(gridLeft + i * colWidth) + 0.5;
    ctx.beginPath();
    ctx.moveTo(x, cardTop);
    ctx.lineTo(x, cardTop + cardHeight);
    ctx.stroke();
  }

  // Horizontal time lines
  const yForMinute = (minute: number) => gridTop + ((minute - rangeStart) / span) * gridHeight;
  ctx.font = isPhone ? `500 8.5px ${FONT_SANS}` : `500 11px ${FONT_SANS}`;
  ctx.textAlign = "right";
  ctx.textBaseline = "middle";

  for (let minute = Math.ceil(rangeStart / 30) * 30; minute <= rangeEnd; minute += 30) {
    const y = Math.round(yForMinute(minute)) + 0.5;
    const isHour = minute % 60 === 0;
    if (y > gridTop + 2 && y < cardTop + cardHeight - 2) {
      ctx.save();
      ctx.strokeStyle = isHour ? palette.gridHour : palette.gridHalf;
      if (!isHour) ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(gridLeft, y);
      ctx.lineTo(gridLeft + gridWidth, y);
      ctx.stroke();
      ctx.restore();
    }

    if (isHour && y >= gridTop + 6 && y <= cardTop + cardHeight - 6) {
      ctx.fillStyle = palette.textMuted;
      ctx.fillText(formatTime(minute), gridLeft - (isPhone ? 5 : 10), y);
    }
  }

  // 5. Course blocks OR graceful empty state
  if (drawable.length === 0) {
    const boxW = isPhone ? gridWidth - 28 : Math.min(440, gridWidth - 80);
    const boxH = isPhone ? 96 : 112;
    const boxX = gridLeft + (gridWidth - boxW) / 2;
    const boxY = gridTop + (gridHeight - boxH) / 2;

    drawRoundedRect(ctx, boxX, boxY, boxW, boxH, 12);
    ctx.fillStyle = palette.emptyCardBg;
    ctx.fill();
    ctx.strokeStyle = palette.emptyCardBorder;
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = palette.textPrimary;
    ctx.font = isPhone ? `600 13px ${FONT_DISPLAY}` : `600 17px ${FONT_DISPLAY}`;
    ctx.fillText("暂未排入课程", boxX + boxW / 2, boxY + boxH * 0.38);

    ctx.fillStyle = palette.textMuted;
    ctx.font = isPhone ? `400 10px ${FONT_SANS}` : `400 12px ${FONT_SANS}`;
    ctx.fillText("在排课表添加课程后即可生成专属高清壁纸", boxX + boxW / 2, boxY + boxH * 0.66);
  } else {
    const dayIndexMap = new Map(activeDays.map((day, index) => [day, index]));

    for (const block of drawable) {
      const start = Math.max(block.start, rangeStart);
      const end = Math.min(block.end, rangeEnd);
      if (end <= start) continue;

      const dayIndex = dayIndexMap.get(block.day);
      if (dayIndex === undefined) continue;

      const slot = slots.get(block.key) ?? { col: 0, cols: 1 };
      const subColWidth = colWidth / slot.cols;
      const gapX = isPhone ? 1.5 : 3;
      const gapY = isPhone ? 1.5 : 2;
      const x = gridLeft + dayIndex * colWidth + slot.col * subColWidth + gapX;
      const y = yForMinute(start) + gapY;
      const w = Math.max(8, subColWidth - gapX * 2);
      const h = Math.max(isPhone ? 14 : 20, yForMinute(end) - yForMinute(start) - gapY * 2);
      const conflict = conflictKeys.has(block.key);
      const courseName = courseByCode.get(block.code)?.name;
      const blockRadius = isPhone ? 5 : 8;

      drawRoundedRect(ctx, x, y, w, h, blockRadius);
      ctx.fillStyle = block.bg;
      ctx.fill();

      ctx.lineWidth = conflict ? (isPhone ? 1.8 : 2.5) : 1;
      ctx.strokeStyle = conflict ? palette.conflictStroke : palette.blockStroke;
      ctx.stroke();

      // Clipped text content inside block
      ctx.save();
      drawRoundedRect(ctx, x, y, w, h, blockRadius);
      ctx.clip();

      const padInnerX = isPhone ? 4 : 8;
      const textX = x + padInnerX;
      const maxTextW = w - padInnerX * 2;
      ctx.fillStyle = block.fg;
      ctx.textAlign = "left";
      ctx.textBaseline = "top";

      if (isPhone) {
        let cursorY = y + 3.5;
        ctx.font = `700 9px ${FONT_SANS}`;
        ctx.fillText(truncateText(ctx, block.code, maxTextW), textX, cursorY);
        cursorY += 11;

        if (block.location && cursorY + 9 <= y + h - 2) {
          ctx.globalAlpha = 0.94;
          ctx.font = `600 8px ${FONT_SANS}`;
          ctx.fillText(
            truncateText(ctx, compactPhoneLocation(block.location), maxTextW),
            textX,
            cursorY,
          );
          cursorY += 10;
        }
        if (cursorY + 8 <= y + h - 2) {
          ctx.globalAlpha = 0.84;
          ctx.font = `400 7.5px ${FONT_SANS}`;
          ctx.fillText(
            truncateText(ctx, formatRange(block.start, block.end), maxTextW),
            textX,
            cursorY,
          );
          cursorY += 10;
        }
        if (courseName && cursorY + 8 <= y + h - 2) {
          ctx.globalAlpha = 0.8;
          ctx.font = `400 7.5px ${FONT_SANS}`;
          ctx.fillText(truncateText(ctx, courseName, maxTextW), textX, cursorY);
        }
        if (conflict && w >= 22 && h >= 14) {
          ctx.globalAlpha = 1;
          drawRoundedRect(ctx, x + w - 7, y + 3, 4, 4, 2);
          ctx.fillStyle = palette.conflictBadgeBg;
          ctx.fill();
        }
      } else {
        let cursorY = y + 6;
        const showConflictBadge = conflict && w >= 92;
        const badgeW = showConflictBadge ? 34 : 0;
        const headerMaxW = maxTextW - (badgeW > 0 ? badgeW + 4 : 0);

        ctx.font = `700 12px ${FONT_SANS}`;
        ctx.fillText(truncateText(ctx, `${block.code} ${block.label}`, headerMaxW), textX, cursorY);

        if (showConflictBadge) {
          drawRoundedRect(ctx, x + w - badgeW - 6, y + 5, badgeW, 15, 4);
          ctx.fillStyle = palette.conflictBadgeBg;
          ctx.fill();
          ctx.fillStyle = palette.conflictBadgeFg;
          ctx.font = `600 9.5px ${FONT_SANS}`;
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillText("冲突", x + w - badgeW / 2 - 6, y + 12.5);
          ctx.fillStyle = block.fg;
          ctx.textAlign = "left";
          ctx.textBaseline = "top";
        }
        cursorY += 15.5;

        if (cursorY + 12 <= y + h - 3) {
          ctx.globalAlpha = 0.92;
          ctx.font = `500 10.5px ${FONT_SANS}`;
          ctx.fillText(
            truncateText(ctx, formatRange(block.start, block.end), maxTextW),
            textX,
            cursorY,
          );
          cursorY += 14;
        }
        if (block.location && cursorY + 12 <= y + h - 3) {
          ctx.globalAlpha = 0.9;
          ctx.font = `500 10.5px ${FONT_SANS}`;
          ctx.fillText(truncateText(ctx, block.location, maxTextW), textX, cursorY);
          cursorY += 14;
        }
        if (courseName && cursorY + 12 <= y + h - 3) {
          ctx.globalAlpha = 0.86;
          ctx.font = `400 10.5px ${FONT_SANS}`;
          ctx.fillText(truncateText(ctx, courseName, maxTextW), textX, cursorY);
          cursorY += 13.5;
        }
        if (block.instructor && cursorY + 11 <= y + h - 3) {
          ctx.globalAlpha = 0.78;
          ctx.font = `400 10px ${FONT_SANS}`;
          ctx.fillText(truncateText(ctx, block.instructor, maxTextW), textX, cursorY);
        }
      }

      ctx.restore();
    }
  }

  ctx.restore();

  // Crisp outer card border
  drawRoundedRect(ctx, padX + 0.5, cardTop + 0.5, cardWidth - 1, cardHeight - 1, cardRadius);
  ctx.strokeStyle = palette.frameBorder;
  ctx.lineWidth = 1;
  ctx.stroke();

  // 6. Subtle archival footer
  const footerY = cardBottom + footerHeight / 2 + 1;
  ctx.fillStyle = palette.textMuted;
  ctx.font = isPhone ? `400 9px ${FONT_SANS}` : `400 11px ${FONT_SANS}`;
  ctx.textBaseline = "middle";
  if (isPhone) {
    ctx.textAlign = "center";
    ctx.fillText("CUHKSZ Timetable · 实际开课以教务系统为准", W / 2, footerY);
  } else {
    ctx.textAlign = "left";
    ctx.fillText("CUHK-Shenzhen Timetable Export Studio", padX, footerY);
    ctx.textAlign = "right";
    ctx.fillText("实际开课与时间以学校教务系统为准", W - padX, footerY);
  }

  return {
    preset: presetId,
    theme,
    width: spec.width,
    height: spec.height,
    logicalWidth: spec.logicalWidth,
    logicalHeight: spec.logicalHeight,
    days: activeDays,
    gridTop,
  };
}

/**
 * Creates an offscreen/detached HTMLCanvasElement rendered at full physical DPI
 * (`2560×1440` for desktop, `1170×2532` for phone).
 */
export function renderWallpaperCanvas(
  blocks: readonly Block[],
  slots: ReadonlyMap<string, Slot>,
  conflictKeys: ReadonlySet<string>,
  options: WallpaperOptions = {},
): HTMLCanvasElement | null {
  if (typeof document === "undefined") return null;
  const spec = WALLPAPER_PRESETS[options.preset ?? "desktop"];
  const canvas = document.createElement("canvas");
  canvas.width = spec.width;
  canvas.height = spec.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.scale(spec.scale, spec.scale);
  drawWallpaperCanvas(ctx, blocks, slots, conflictKeys, options);
  return canvas;
}

function safeWallpaperFilename(
  title: string,
  preset: WallpaperPresetId,
  theme: WallpaperTheme,
): string {
  const cleaned = title
    .trim()
    .replace(/[\\/:*?"<>|]+/g, "-")
    .replace(/\s+/g, "-")
    .slice(0, 48);
  return `${cleaned || "cuhksz-timetable"}-${preset}-${theme}.png`;
}

export async function downloadWallpaperPng(
  blocks: readonly Block[],
  slots: ReadonlyMap<string, Slot>,
  conflictKeys: ReadonlySet<string>,
  options: WallpaperOptions = {},
): Promise<boolean> {
  const canvas = renderWallpaperCanvas(blocks, slots, conflictKeys, options);
  if (!canvas) return false;

  const preset = options.preset ?? "desktop";
  const theme = options.theme ?? "light";
  const filename = safeWallpaperFilename(options.title ?? "cuhksz-timetable", preset, theme);

  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  if (blob) {
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    link.style.display = "none";
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    return true;
  }

  const dataUrl = canvas.toDataURL("image/png");
  const link = document.createElement("a");
  link.href = dataUrl;
  link.download = filename;
  link.style.display = "none";
  document.body.appendChild(link);
  link.click();
  link.remove();
  return true;
}
