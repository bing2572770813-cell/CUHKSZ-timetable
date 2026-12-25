import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export type { ClassValue };

const MAX_CLASS_MERGE_CACHE_SIZE = 512;
const classMergeCache = new Map<string, string>();

/**
 * Merges conditional class names via `clsx` and resolves Tailwind utility conflicts via `twMerge`.
 * Uses fast paths for empty/falsy/whitespace-only inputs and a bounded cache for repeated inputs.
 */
export function cn(...inputs: ClassValue[]): string {
  if (inputs.length === 0) return "";
  const normalized = clsx(inputs).trim();
  if (!normalized) return "";

  const cached = classMergeCache.get(normalized);
  if (cached !== undefined) {
    return cached;
  }

  const merged = twMerge(normalized);
  if (classMergeCache.size >= MAX_CLASS_MERGE_CACHE_SIZE) {
    const oldestKey = classMergeCache.keys().next().value;
    if (oldestKey !== undefined) {
      classMergeCache.delete(oldestKey);
    }
  }
  classMergeCache.set(normalized, merged);
  return merged;
}
