import type { RpgWeek, SemesterPersona, SerendipityWindow } from "./daydream";
import { dayLabel, formatRange } from "./time";

export interface PostcardRenderInput {
  persona: SemesterPersona;
  rpg: RpgWeek;
  windows: readonly SerendipityWindow[];
  scheduleName: string;
  termLabel?: string | undefined;
}

export interface PostcardPngOptions {
  scale?: number;
}

const CARD_WIDTH = 1200;
const CARD_HEIGHT = 780;

const FONT_DISPLAY =
  '"Fraunces", "Noto Serif SC", "Songti SC", "STSong", "Source Han Serif SC", Georgia, serif';
const FONT_SANS =
  '"IBM Plex Sans", -apple-system, BlinkMacSystemFont, "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Noto Sans SC", system-ui, sans-serif';

const STARS: readonly (readonly [number, number, number, number])[] = [
  [78, 64, 1.6, 0.85],
  [142, 112, 1.1, 0.6],
  [215, 58, 1.8, 0.78],
  [298, 92, 1.2, 0.55],
  [386, 48, 1.5, 0.72],
  [474, 86, 1.1, 0.5],
  [548, 52, 2.0, 0.82],
  [640, 104, 1.3, 0.62],
  [712, 66, 1.6, 0.7],
  [796, 118, 1.2, 0.52],
  [868, 58, 1.9, 0.86],
  [936, 94, 1.1, 0.58],
  [1024, 62, 1.4, 0.65],
  [1112, 128, 1.2, 0.48],
  [168, 188, 1.0, 0.45],
  [332, 152, 1.4, 0.58],
  [608, 146, 1.1, 0.48],
  [828, 168, 1.3, 0.55],
];

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
): void {
  const r = Math.min(radius, width / 2, height / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + width, y, x + width, y + height, r);
  ctx.arcTo(x + width, y + height, x, y + height, r);
  ctx.arcTo(x, y + height, x, y, r);
  ctx.arcTo(x, y, x + width, y, r);
  ctx.closePath();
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

function safeFilename(name: string): string {
  const cleaned = name
    .trim()
    .replace(/[\\/:*?"<>|]+/g, "-")
    .replace(/\s+/g, "-")
    .slice(0, 48);
  return `${cleaned || "cuhksz-daydream"}-postcard.png`;
}

function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.style.display = "none";
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function drawTwilightBackdrop(ctx: CanvasRenderingContext2D): void {
  // Twilight sky gradient (deep indigo -> amethyst -> rose dusk -> warm amber horizon)
  const skyGrad = ctx.createLinearGradient(0, 0, 0, CARD_HEIGHT);
  skyGrad.addColorStop(0, "#12132b");
  skyGrad.addColorStop(0.32, "#241e47");
  skyGrad.addColorStop(0.58, "#4c3564");
  skyGrad.addColorStop(0.73, "#9c5e6b");
  skyGrad.addColorStop(0.81, "#d99272");
  skyGrad.addColorStop(0.84, "#312d54");
  skyGrad.addColorStop(1, "#12162c");
  ctx.fillStyle = skyGrad;
  ctx.fillRect(0, 0, CARD_WIDTH, CARD_HEIGHT);

  // Soft sunset radial glow behind Shenxian Lake hills
  const glow = ctx.createRadialGradient(840, 610, 20, 840, 610, 420);
  glow.addColorStop(0, "rgba(255, 206, 152, 0.34)");
  glow.addColorStop(0.5, "rgba(217, 134, 128, 0.16)");
  glow.addColorStop(1, "rgba(18, 19, 43, 0)");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, CARD_WIDTH, CARD_HEIGHT);

  // Twinkling stars
  for (const [x, y, r, alpha] of STARS) {
    ctx.save();
    ctx.fillStyle = `rgba(255, 248, 232, ${alpha})`;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
    if (r >= 1.7) {
      ctx.strokeStyle = `rgba(255, 248, 232, ${alpha * 0.45})`;
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      ctx.moveTo(x - r * 3, y);
      ctx.lineTo(x + r * 3, y);
      ctx.moveTo(x, y - r * 3);
      ctx.lineTo(x, y + r * 3);
      ctx.stroke();
    }
    ctx.restore();
  }

  // Soft crescent moon
  ctx.save();
  const moonX = 955;
  const moonY = 122;
  const moonHalo = ctx.createRadialGradient(moonX, moonY, 8, moonX, moonY, 64);
  moonHalo.addColorStop(0, "rgba(255, 241, 204, 0.32)");
  moonHalo.addColorStop(1, "rgba(255, 241, 204, 0)");
  ctx.fillStyle = moonHalo;
  ctx.beginPath();
  ctx.arc(moonX, moonY, 64, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = "#fff3d1";
  ctx.beginPath();
  ctx.arc(moonX, moonY, 20, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#221d43";
  ctx.beginPath();
  ctx.arc(moonX + 8, moonY - 5, 18, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Distant Dayun / Longgang mountain ridge
  ctx.fillStyle = "rgba(38, 29, 64, 0.72)";
  ctx.beginPath();
  ctx.moveTo(0, 642);
  ctx.quadraticCurveTo(160, 560, 340, 610);
  ctx.quadraticCurveTo(540, 540, 740, 602);
  ctx.quadraticCurveTo(960, 535, 1200, 608);
  ctx.lineTo(1200, 650);
  ctx.lineTo(0, 650);
  ctx.closePath();
  ctx.fill();

  // Closer Shenxian Lake shoreline hills
  ctx.fillStyle = "rgba(23, 22, 48, 0.9)";
  ctx.beginPath();
  ctx.moveTo(0, 652);
  ctx.quadraticCurveTo(220, 604, 460, 638);
  ctx.quadraticCurveTo(720, 608, 970, 636);
  ctx.quadraticCurveTo(1100, 620, 1200, 644);
  ctx.lineTo(1200, 662);
  ctx.lineTo(0, 662);
  ctx.closePath();
  ctx.fill();

  // Shimmering Shenxian Lake water ripples
  const lakeGrad = ctx.createLinearGradient(0, 652, 0, CARD_HEIGHT);
  lakeGrad.addColorStop(0, "rgba(49, 43, 86, 0.92)");
  lakeGrad.addColorStop(0.45, "rgba(24, 27, 56, 0.96)");
  lakeGrad.addColorStop(1, "rgba(15, 18, 38, 0.99)");
  ctx.fillStyle = lakeGrad;
  ctx.fillRect(0, 652, CARD_WIDTH, CARD_HEIGHT - 652);

  const ripples: readonly (readonly [number, number, number, number])[] = [
    [680, 666, 210, 0.28],
    [735, 678, 165, 0.24],
    [770, 690, 120, 0.2],
    [160, 674, 150, 0.12],
    [390, 686, 180, 0.14],
    [940, 672, 130, 0.16],
    [810, 704, 92, 0.15],
  ];
  for (const [rx, ry, rw, alpha] of ripples) {
    ctx.strokeStyle = `rgba(255, 214, 174, ${alpha})`;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(rx, ry);
    ctx.lineTo(rx + rw, ry);
    ctx.stroke();
  }
}

function drawPostageStamp(ctx: CanvasRenderingContext2D, persona: SemesterPersona): void {
  const x = 1004;
  const y = 52;
  const w = 136;
  const h = 152;

  ctx.save();
  // Soft shadow behind stamp
  ctx.fillStyle = "rgba(10, 10, 26, 0.35)";
  drawRoundedRect(ctx, x + 4, y + 6, w, h, 8);
  ctx.fill();

  // Stamp paper body
  ctx.fillStyle = "rgba(252, 245, 232, 0.95)";
  drawRoundedRect(ctx, x, y, w, h, 6);
  ctx.fill();

  // Inner twilight stamp art frame
  const innerGrad = ctx.createLinearGradient(x + 10, y + 10, x + 10, y + h - 42);
  innerGrad.addColorStop(0, "#2c2455");
  innerGrad.addColorStop(1, "#7c4c7a");
  ctx.fillStyle = innerGrad;
  drawRoundedRect(ctx, x + 10, y + 10, w - 20, h - 54, 4);
  ctx.fill();

  // Decorative inner border
  ctx.strokeStyle = "rgba(255, 232, 188, 0.65)";
  ctx.lineWidth = 1;
  ctx.strokeRect(x + 14.5, y + 14.5, w - 29, h - 63);

  // Stamp badge label inside art frame
  ctx.fillStyle = "#fce7b8";
  ctx.font = `600 11px ${FONT_SANS}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("PARALLEL POST", x + w / 2, y + 36);

  ctx.fillStyle = "#ffffff";
  ctx.font = `700 18px ${FONT_DISPLAY}`;
  ctx.fillText(truncateText(ctx, persona.badge, w - 34), x + w / 2, y + 68);

  // Bottom stamp caption
  ctx.fillStyle = "#382c54";
  ctx.font = `600 11px ${FONT_SANS}`;
  ctx.fillText("龙大 · 平行邮戳", x + w / 2, y + h - 22);

  // Circular postmark cancellation seal kissing bottom-left corner of stamp
  const cx = x - 10;
  const cy = y + h - 12;
  ctx.fillStyle = "rgba(24, 19, 48, 0.78)";
  ctx.beginPath();
  ctx.arc(cx, cy, 34, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = "rgba(246, 206, 152, 0.78)";
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.arc(cx, cy, 34, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(cx, cy, 26, 0, Math.PI * 2);
  ctx.stroke();

  ctx.fillStyle = "#fce2b4";
  ctx.font = `600 9.5px ${FONT_SANS}`;
  ctx.fillText("16 WEEKS", cx, cy - 5);
  ctx.fillText("神仙湖", cx, cy + 9);
  ctx.restore();
}

function drawStaminaMiniCurve(
  ctx: CanvasRenderingContext2D,
  rpg: RpgWeek,
  x: number,
  y: number,
  w: number,
  h: number,
): void {
  ctx.save();
  drawRoundedRect(ctx, x, y, w, h, 18);
  ctx.fillStyle = "rgba(20, 19, 44, 0.58)";
  ctx.fill();
  ctx.strokeStyle = "rgba(222, 204, 255, 0.24)";
  ctx.lineWidth = 1.2;
  ctx.stroke();

  // Header
  ctx.fillStyle = "#f7f3eb";
  ctx.font = `600 17px ${FONT_SANS}`;
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillText("每周精力曲线 (HP)", x + 22, y + 30);

  // Average stamina pill
  const avgText = `周均 ${rpg.averageStamina}%`;
  ctx.font = `600 13px ${FONT_SANS}`;
  const pillW = Math.max(82, ctx.measureText(avgText).width + 22);
  drawRoundedRect(ctx, x + w - pillW - 20, y + 17, pillW, 26, 13);
  ctx.fillStyle = "rgba(181, 146, 255, 0.24)";
  ctx.fill();
  ctx.fillStyle = "#eadcff";
  ctx.textAlign = "center";
  ctx.fillText(avgText, x + w - pillW / 2 - 20, y + 30);

  // Chart area
  const chartLeft = x + 36;
  const chartRight = x + w - 36;
  const chartTop = y + 70;
  const chartBottom = y + h - 42;
  const chartW = chartRight - chartLeft;
  const chartH = chartBottom - chartTop;

  // Subtle horizontal reference lines (50% and 100%)
  ctx.strokeStyle = "rgba(255, 255, 255, 0.1)";
  ctx.lineWidth = 1;
  ctx.setLineDash([4, 4]);
  for (const ratio of [0, 0.5, 1]) {
    const gy = chartBottom - ratio * chartH;
    ctx.beginPath();
    ctx.moveTo(chartLeft - 8, gy);
    ctx.lineTo(chartRight + 8, gy);
    ctx.stroke();
  }
  ctx.setLineDash([]);

  const points = rpg.daily.map((day, idx) => {
    const px =
      rpg.daily.length > 1
        ? chartLeft + (idx / (rpg.daily.length - 1)) * chartW
        : chartLeft + chartW / 2;
    const py = chartBottom - (Math.max(0, Math.min(100, day.stamina)) / 100) * chartH;
    return { px, py, day };
  });

  if (points.length > 0) {
    // Translucent area under curve
    const areaGrad = ctx.createLinearGradient(0, chartTop, 0, chartBottom);
    areaGrad.addColorStop(0, "rgba(196, 160, 255, 0.36)");
    areaGrad.addColorStop(1, "rgba(196, 160, 255, 0.02)");

    ctx.beginPath();
    ctx.moveTo(points[0]!.px, chartBottom);
    ctx.lineTo(points[0]!.px, points[0]!.py);
    for (let i = 1; i < points.length; i += 1) {
      const prev = points[i - 1]!;
      const curr = points[i]!;
      const midX = (prev.px + curr.px) / 2;
      ctx.bezierCurveTo(midX, prev.py, midX, curr.py, curr.px, curr.py);
    }
    ctx.lineTo(points[points.length - 1]!.px, chartBottom);
    ctx.closePath();
    ctx.fillStyle = areaGrad;
    ctx.fill();

    // Smooth curve stroke
    ctx.beginPath();
    ctx.moveTo(points[0]!.px, points[0]!.py);
    for (let i = 1; i < points.length; i += 1) {
      const prev = points[i - 1]!;
      const curr = points[i]!;
      const midX = (prev.px + curr.px) / 2;
      ctx.bezierCurveTo(midX, prev.py, midX, curr.py, curr.px, curr.py);
    }
    ctx.strokeStyle = "#dfc5ff";
    ctx.lineWidth = 3;
    ctx.stroke();

    // Nodes + labels
    for (const pt of points) {
      ctx.fillStyle =
        pt.day.stamina >= 75 ? "#9bf0c9" : pt.day.stamina >= 50 ? "#dfc5ff" : "#f8c57c";
      ctx.beginPath();
      ctx.arc(pt.px, pt.py, 5.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "#191836";
      ctx.lineWidth = 2;
      ctx.stroke();

      ctx.fillStyle = "#f7f3eb";
      ctx.font = `600 11.5px ${FONT_SANS}`;
      ctx.textAlign = "center";
      ctx.textBaseline = "bottom";
      ctx.fillText(`${pt.day.stamina}%`, pt.px, pt.py - 9);

      ctx.fillStyle = "rgba(235, 228, 248, 0.82)";
      ctx.font = `500 12px ${FONT_SANS}`;
      ctx.textBaseline = "top";
      ctx.fillText(pt.day.label, pt.px, chartBottom + 12);
    }
  }

  ctx.restore();
}

function drawBestWindowCard(
  ctx: CanvasRenderingContext2D,
  windows: readonly SerendipityWindow[],
  x: number,
  y: number,
  w: number,
  h: number,
): void {
  const bestWindow = windows.find((win) => !win.isFullDay) ?? windows[0];

  ctx.save();
  drawRoundedRect(ctx, x, y, w, h, 18);
  ctx.fillStyle = "rgba(38, 26, 56, 0.62)";
  ctx.fill();
  ctx.strokeStyle = "rgba(247, 203, 155, 0.34)";
  ctx.lineWidth = 1.2;
  ctx.stroke();

  ctx.fillStyle = "#f8d4a6";
  ctx.font = `600 14px ${FONT_SANS}`;
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillText("最珍贵的校园留白", x + 22, y + 28);

  if (bestWindow) {
    // Vibe tag pill
    ctx.font = `600 12px ${FONT_SANS}`;
    const tagW = Math.max(66, ctx.measureText(bestWindow.vibeTag).width + 20);
    drawRoundedRect(ctx, x + w - tagW - 20, y + 16, tagW, 24, 12);
    ctx.fillStyle = "rgba(248, 212, 166, 0.18)";
    ctx.fill();
    ctx.fillStyle = "#fde6c4";
    ctx.textAlign = "center";
    ctx.fillText(bestWindow.vibeTag, x + w - tagW / 2 - 20, y + 28);

    const timeText = `${dayLabel(bestWindow.day)} · ${
      bestWindow.isFullDay ? "全天留白" : formatRange(bestWindow.start, bestWindow.end)
    }`;
    ctx.fillStyle = "#fffaf0";
    ctx.font = `700 22px ${FONT_SANS}`;
    ctx.textAlign = "left";
    ctx.fillText(truncateText(ctx, timeText, w - 44), x + 22, y + 70);

    ctx.fillStyle = "rgba(245, 232, 214, 0.9)";
    ctx.font = `500 14px ${FONT_SANS}`;
    ctx.fillText(truncateText(ctx, `坐标：${bestWindow.spot}`, w - 44), x + 22, y + 104);
  } else {
    ctx.fillStyle = "#fffaf0";
    ctx.font = `600 18px ${FONT_SANS}`;
    ctx.fillText("课余的每一阵大运晚风", x + 22, y + 72);
    ctx.fillStyle = "rgba(245, 232, 214, 0.85)";
    ctx.font = `400 13.5px ${FONT_SANS}`;
    ctx.fillText("把空白格子留给神仙湖畔的日落与慢步", x + 22, y + 104);
  }
  ctx.restore();
}

/**
 * Renders an atmospheric high-DPI CUHK-Shenzhen twilight Time-Traveler's Postcard
 * onto a 2D canvas so students can save and share it on Moments or WeChat.
 */
export function drawPostcardCanvas(
  ctx: CanvasRenderingContext2D,
  input: PostcardRenderInput,
): { width: number; height: number } {
  const { persona, rpg, windows, scheduleName, termLabel } = input;
  const termText = termLabel ? `${termLabel}学期` : "本学期";

  drawTwilightBackdrop(ctx);

  // Editorial double postcard border
  ctx.save();
  drawRoundedRect(ctx, 22, 22, CARD_WIDTH - 44, CARD_HEIGHT - 44, 24);
  ctx.strokeStyle = "rgba(255, 238, 214, 0.26)";
  ctx.lineWidth = 1.5;
  ctx.stroke();

  drawRoundedRect(ctx, 30, 30, CARD_WIDTH - 60, CARD_HEIGHT - 60, 18);
  ctx.strokeStyle = "rgba(255, 238, 214, 0.12)";
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.restore();

  // Top eyebrow & schedule metadata
  ctx.save();
  drawRoundedRect(ctx, 56, 54, 268, 30, 15);
  ctx.fillStyle = "rgba(255, 240, 214, 0.14)";
  ctx.fill();
  ctx.strokeStyle = "rgba(255, 232, 194, 0.3)";
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.fillStyle = "#fce7c2";
  ctx.font = `600 12.5px ${FONT_SANS}`;
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillText("CUHK-SHENZHEN · 平行学期明信片", 72, 69);

  ctx.fillStyle = "rgba(237, 229, 250, 0.85)";
  ctx.font = `500 14px ${FONT_SANS}`;
  ctx.fillText(truncateText(ctx, `方案「${scheduleName}」· ${termText}`, 520), 56, 108);
  ctx.restore();

  // Parallel-universe persona postage stamp (top-right)
  drawPostageStamp(ctx, persona);

  // Left Column: Persona Title, Campus Coordinate, Poetic Couplet, Stats
  const leftX = 56;
  const leftW = 590;

  ctx.save();
  ctx.fillStyle = "#fffaf2";
  ctx.font = `700 40px ${FONT_DISPLAY}`;
  ctx.textAlign = "left";
  ctx.textBaseline = "top";
  ctx.fillText(truncateText(ctx, persona.title, leftW), leftX, 146);

  ctx.fillStyle = "#f2d6b3";
  ctx.font = `500 16px ${FONT_SANS}`;
  ctx.fillText(truncateText(ctx, `◎ 时空坐标：${persona.campusCoordinate}`, leftW), leftX, 206);
  ctx.restore();

  // Poetic Couplet Card
  const poemY = 258;
  const poemH = 186;
  ctx.save();
  drawRoundedRect(ctx, leftX, poemY, leftW, poemH, 18);
  ctx.fillStyle = "rgba(20, 19, 44, 0.56)";
  ctx.fill();
  ctx.strokeStyle = "rgba(235, 212, 255, 0.24)";
  ctx.lineWidth = 1.2;
  ctx.stroke();

  // Gold accent bar on the left
  drawRoundedRect(ctx, leftX + 24, poemY + 62, 4, 92, 2);
  ctx.fillStyle = "#f0c98d";
  ctx.fill();

  ctx.fillStyle = "#dec6ff";
  ctx.font = `600 13px ${FONT_SANS}`;
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillText("本周龙大签诗 · PARALLEL FORTUNE", leftX + 24, poemY + 32);

  ctx.fillStyle = "#fff9ef";
  ctx.font = `600 24px ${FONT_DISPLAY}`;
  ctx.fillText(truncateText(ctx, persona.poem[0], leftW - 64), leftX + 44, poemY + 86);
  ctx.fillText(truncateText(ctx, persona.poem[1], leftW - 64), leftX + 44, poemY + 132);
  ctx.restore();

  // Stats Row (4 compact tiles)
  const statsY = 474;
  const statsH = 98;
  const statGap = 14;
  const statW = (leftW - statGap * 3) / 4;
  const statItems: readonly (readonly [string, string])[] = [
    ["已选课程", `${persona.stats.courseCount} 门`],
    ["学期学分", `${persona.stats.credits} 分`],
    ["每周课时", `${persona.stats.weeklyHours} h`],
    ["神仙空日", `${persona.stats.freeDays.length} 天`],
  ];

  statItems.forEach(([label, value], idx) => {
    const sx = leftX + idx * (statW + statGap);
    ctx.save();
    drawRoundedRect(ctx, sx, statsY, statW, statsH, 14);
    ctx.fillStyle = "rgba(22, 21, 48, 0.54)";
    ctx.fill();
    ctx.strokeStyle = "rgba(255, 240, 220, 0.16)";
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.fillStyle = "rgba(232, 224, 246, 0.78)";
    ctx.font = `500 12.5px ${FONT_SANS}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(label, sx + statW / 2, statsY + 30);

    ctx.fillStyle = "#fffaf0";
    ctx.font = `700 22px ${FONT_SANS}`;
    ctx.fillText(value, sx + statW / 2, statsY + 64);
    ctx.restore();
  });

  // Right Column: Weekly Stamina Mini-Curve + Best Free Window
  const rightX = 678;
  const rightW = 466;
  drawStaminaMiniCurve(ctx, rpg, rightX, 234, rightW, 212);
  drawBestWindowCard(ctx, windows, rightX, 466, rightW, 128);

  // Footer over Shenxian Lake reflection
  ctx.save();
  ctx.fillStyle = "rgba(252, 244, 232, 0.92)";
  ctx.font = `500 16px ${FONT_DISPLAY}`;
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillText(
    "致 16 周后的自己：愿期末走出考场那天，神仙湖的晚风依然温柔。",
    leftX,
    CARD_HEIGHT - 58,
  );

  ctx.fillStyle = "rgba(235, 224, 248, 0.72)";
  ctx.font = `500 13px ${FONT_SANS}`;
  ctx.textAlign = "right";
  ctx.fillText("CUHKSZ Timetable · 白日梦境", CARD_WIDTH - 56, CARD_HEIGHT - 58);
  ctx.restore();

  return { width: CARD_WIDTH, height: CARD_HEIGHT };
}

/**
 * Generates and downloads a high-DPI PNG image of the Time-Traveler's Postcard.
 * Returns true if the download was triggered, or false if Canvas 2D is unavailable.
 */
export async function downloadPostcardPng(
  input: PostcardRenderInput,
  options: PostcardPngOptions = {},
): Promise<boolean> {
  if (typeof document === "undefined") return false;
  const scale = options.scale ?? 2;

  const canvas = document.createElement("canvas");
  canvas.width = Math.round(CARD_WIDTH * scale);
  canvas.height = Math.round(CARD_HEIGHT * scale);
  const ctx = canvas.getContext("2d");
  if (!ctx) return false;

  ctx.scale(scale, scale);
  drawPostcardCanvas(ctx, input);

  const filename = safeFilename(input.scheduleName || input.persona.title);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  if (blob) {
    triggerBlobDownload(blob, filename);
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
