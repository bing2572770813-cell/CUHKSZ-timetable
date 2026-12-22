export interface Preset {
  name: string;
  bg: string;
  fg: string;
}

/** Course block colors are user data, so they are hex values rather than design tokens. */
export const PRESETS: readonly Preset[] = [
  { name: "墨绿", bg: "#2f6f5e", fg: "#ffffff" },
  { name: "靛蓝", bg: "#3b5b92", fg: "#ffffff" },
  { name: "梅紫", bg: "#7a4f86", fg: "#ffffff" },
  { name: "石青", bg: "#4a5a66", fg: "#ffffff" },
  { name: "青瓷", bg: "#cfe6df", fg: "#1f4a3f" },
  { name: "天蓝", bg: "#d5e3f5", fg: "#24406e" },
  { name: "藕粉", bg: "#ead6ea", fg: "#55305e" },
  { name: "杏色", bg: "#f1dfc8", fg: "#5f3b1c" },
];

export const FALLBACK_PRESET: Preset = { name: "墨绿", bg: "#2f6f5e", fg: "#ffffff" };

export function presetAt(index: number): Preset {
  return PRESETS[index % PRESETS.length] ?? FALLBACK_PRESET;
}

export const WCAG_AA_TEXT_CONTRAST = 4.5;

export function isHexColor(value: string): boolean {
  return /^#[0-9a-f]{6}$/i.test(value);
}

function linearizeChannel(channel8Bit: number): number {
  const srgb = channel8Bit / 255;
  return srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
}

/** WCAG 2.2 relative luminance for a 6-digit sRGB hex color. */
export function relativeLuminance(hex: string): number {
  if (!isHexColor(hex)) {
    throw new RangeError(`Expected a 6-digit hex color, received "${hex}"`);
  }
  const r = linearizeChannel(Number.parseInt(hex.slice(1, 3), 16));
  const g = linearizeChannel(Number.parseInt(hex.slice(3, 5), 16));
  const b = linearizeChannel(Number.parseInt(hex.slice(5, 7), 16));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG 2.2 contrast ratio between two 6-digit sRGB hex colors (Technique G18). */
export function contrastRatio(hexA: string, hexB: string): number {
  const l1 = relativeLuminance(hexA);
  const l2 = relativeLuminance(hexB);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}
