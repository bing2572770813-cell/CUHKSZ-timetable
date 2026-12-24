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

/** WCAG 2.2 AA minimum contrast ratios for normal and large text. */
export const WCAG_AA_NORMAL_CONTRAST = 4.5;
export const WCAG_AA_LARGE_CONTRAST = 3.0;

/** High-contrast foreground candidates for dark and light course blocks. */
export const LIGHT_TEXT_COLOR = "#ffffff";
export const DARK_TEXT_COLOR = "#111827";
export const PURE_DARK_TEXT_COLOR = "#000000";

const HEX_COLOR_RE = /^#[0-9a-f]{6}$/i;

function normalizePresetIndex(index: number): number | null {
  if (!Number.isFinite(index) || PRESETS.length === 0) return null;
  const truncated = Math.trunc(index);
  return ((truncated % PRESETS.length) + PRESETS.length) % PRESETS.length;
}

export function presetAt(index: number): Preset {
  const normalized = normalizePresetIndex(index);
  if (normalized === null) return FALLBACK_PRESET;
  return PRESETS[normalized] ?? FALLBACK_PRESET;
}

export function isHexColor(value: string): boolean {
  return typeof value === "string" && HEX_COLOR_RE.test(value);
}

/** Trims and lowercases a 6-digit hex color string, or returns null when invalid. */
export function normalizeHexColor(value: string): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!HEX_COLOR_RE.test(trimmed)) return null;
  return trimmed.toLowerCase();
}

/**
 * Picks the next course color preset while minimizing visual collisions among active courses.
 * Prefers unused palette colors first; once all presets are in use, selects the least-used
 * preset with deterministic tie-breaking. Safely ignores empty or invalid color entries.
 */
export function pickNextPreset(
  usedBackgrounds?: Iterable<string | null | undefined>,
  fallbackIndex = 0,
): Preset {
  if (PRESETS.length === 0) return FALLBACK_PRESET;

  const usageByBg = new Map<string, number>();
  if (usedBackgrounds) {
    for (const raw of usedBackgrounds) {
      if (typeof raw !== "string") continue;
      const normalized = normalizeHexColor(raw);
      if (!normalized) continue;
      usageByBg.set(normalized, (usageByBg.get(normalized) ?? 0) + 1);
    }
  }

  // First pass: always prefer an unused preset in canonical palette order.
  for (const preset of PRESETS) {
    if ((usageByBg.get(preset.bg.toLowerCase()) ?? 0) === 0) {
      return preset;
    }
  }

  // All presets are currently used: choose the least-used preset starting from fallbackIndex.
  const startOffset = normalizePresetIndex(fallbackIndex) ?? 0;
  let bestPreset: Preset = PRESETS[startOffset] ?? FALLBACK_PRESET;
  let minUsage = Number.POSITIVE_INFINITY;

  for (let step = 0; step < PRESETS.length; step += 1) {
    const candidate = PRESETS[(startOffset + step) % PRESETS.length];
    if (!candidate) continue;
    const count = usageByBg.get(candidate.bg.toLowerCase()) ?? 0;
    if (count < minUsage) {
      minUsage = count;
      bestPreset = candidate;
    }
  }

  return bestPreset;
}

function linearizeChannel(channel255: number): number {
  const srgb = channel255 / 255;
  return srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
}

/** Computes WCAG 2.2 relative luminance in [0, 1] for a 6-digit hex color, or null if invalid. */
export function relativeLuminance(hex: string): number | null {
  const normalized = normalizeHexColor(hex);
  if (!normalized) return null;
  const r = Number.parseInt(normalized.slice(1, 3), 16);
  const g = Number.parseInt(normalized.slice(3, 5), 16);
  const b = Number.parseInt(normalized.slice(5, 7), 16);
  return 0.2126 * linearizeChannel(r) + 0.7152 * linearizeChannel(g) + 0.0722 * linearizeChannel(b);
}

/** Computes WCAG 2.2 contrast ratio in [1, 21] between two 6-digit hex colors, or null if invalid. */
export function getContrastRatio(hexA: string, hexB: string): number | null {
  const lumA = relativeLuminance(hexA);
  const lumB = relativeLuminance(hexB);
  if (lumA === null || lumB === null) return null;
  const lighter = Math.max(lumA, lumB);
  const darker = Math.min(lumA, lumB);
  return (lighter + 0.05) / (darker + 0.05);
}

/** Checks whether a foreground/background hex pair meets WCAG 2.2 AA contrast requirements. */
export function meetsWcagAA(fg: string, bg: string, largeText = false): boolean {
  const ratio = getContrastRatio(fg, bg);
  if (ratio === null) return false;
  const threshold = largeText ? WCAG_AA_LARGE_CONTRAST : WCAG_AA_NORMAL_CONTRAST;
  return ratio >= threshold;
}

/**
 * Selects a WCAG 2.2 AA contrast-safe foreground hex color for the given background hex.
 * Checks optional preferred candidates first, then selects between light and dark text tokens,
 * falling back to pure black/white in mid-luminance bands to guarantee >= 4.5:1 across all sRGB.
 */
export function getAccessibleTextColor(bg: string, candidates?: readonly string[]): string {
  const normalizedBg = normalizeHexColor(bg);
  if (!normalizedBg) return FALLBACK_PRESET.fg;

  if (candidates) {
    for (const candidate of candidates) {
      const normalizedCandidate = normalizeHexColor(candidate);
      if (normalizedCandidate && meetsWcagAA(normalizedCandidate, normalizedBg)) {
        return normalizedCandidate;
      }
    }
  }

  const lightRatio = getContrastRatio(LIGHT_TEXT_COLOR, normalizedBg) ?? 0;
  const darkRatio = getContrastRatio(DARK_TEXT_COLOR, normalizedBg) ?? 0;

  if (Math.max(lightRatio, darkRatio) >= WCAG_AA_NORMAL_CONTRAST) {
    return lightRatio >= darkRatio ? LIGHT_TEXT_COLOR : DARK_TEXT_COLOR;
  }

  // Narrow mid-luminance band: #ffffff vs #000000 mathematically guarantees >= sqrt(21) (~4.58:1).
  const pureDarkRatio = getContrastRatio(PURE_DARK_TEXT_COLOR, normalizedBg) ?? 0;
  return lightRatio >= pureDarkRatio ? LIGHT_TEXT_COLOR : PURE_DARK_TEXT_COLOR;
}

/**
 * Resolves arbitrary or user-supplied course colors into a normalized, WCAG 2.2 AA contrast-safe
 * `{ bg, fg }` pair with deterministic fallback on empty or malformed inputs.
 */
export function resolveCourseColors(
  bg?: string,
  fg?: string,
  fallback: Preset = FALLBACK_PRESET,
): { bg: string; fg: string } {
  const normalizedBg = typeof bg === "string" ? normalizeHexColor(bg) : null;

  if (!normalizedBg) {
    const fallbackBg = normalizeHexColor(fallback.bg) ?? FALLBACK_PRESET.bg;
    const fallbackFg = normalizeHexColor(fallback.fg);
    return {
      bg: fallbackBg,
      fg:
        fallbackFg && meetsWcagAA(fallbackFg, fallbackBg)
          ? fallbackFg
          : getAccessibleTextColor(fallbackBg),
    };
  }

  const normalizedFg = typeof fg === "string" ? normalizeHexColor(fg) : null;
  if (normalizedFg && meetsWcagAA(normalizedFg, normalizedBg)) {
    return { bg: normalizedBg, fg: normalizedFg };
  }

  return {
    bg: normalizedBg,
    fg: getAccessibleTextColor(normalizedBg),
  };
}
