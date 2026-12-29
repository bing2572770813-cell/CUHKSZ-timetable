import { clsx, type ClassValue } from "clsx";

export type { ClassValue };

const TEXT_SIZE_RE = /^text-(?:xs|sm|base|lg|xl|[2-9]xl|\[(?:\d|\.)[^\]]*\])$/;
const TEXT_ALIGN_RE = /^text-(?:left|center|right|justify|start|end)$/;
const TEXT_NON_COLOR_RE = /^text-(?:wrap|nowrap|balance|pretty|ellipsis|clip)$/;
const BG_NON_COLOR_RE =
  /^bg-(?:clip-|origin-|repeat|no-repeat|cover|contain|auto|fixed|local|scroll|center|top|bottom|left|right|none|gradient-|linear-|radial-|conic-|blend-)/;
const BORDER_NON_COLOR_RE =
  /^border-(?:(?:0|2|4|8)$|[xytrblse](?:-|$)|(?:solid|dashed|dotted|double|hidden|none|collapse|separate)$|spacing-)/;
const ROUNDED_ALL_RE = /^rounded(?:-(?:none|xs|sm|md|lg|xl|2xl|3xl|4xl|full|\[[^\]]+\]))?$/;
const DISPLAY_RE =
  /^(?:block|inline-block|inline|flex|inline-flex|table|inline-table|table-caption|table-cell|table-column|table-column-group|table-footer-group|table-header-group|table-row-group|table-row|flow-root|grid|inline-grid|contents|list-item|hidden)$/;
const JUSTIFY_CONTENT_RE = /^justify-(?:normal|start|end|center|between|around|evenly|stretch)$/;
const ITEMS_RE = /^items-(?:start|end|center|baseline|stretch)$/;
const FONT_WEIGHT_RE =
  /^font-(?:thin|extralight|light|normal|medium|semibold|bold|extrabold|black)$/;
const WHITESPACE_RE = /^whitespace-(?:normal|nowrap|pre|pre-line|pre-wrap|break-spaces)$/;
const SHADOW_SIZE_RE = /^shadow(?:-(?:2xs|xs|sm|md|lg|xl|2xl|inner|none))?$/;

interface ConflictSpec {
  own: string;
  blocks?: readonly string[];
}

function splitVariant(token: string): [variant: string, utility: string] {
  let bracketDepth = 0;
  let lastColon = -1;
  for (let i = 0; i < token.length; i += 1) {
    const ch = token[i];
    if (ch === "[") bracketDepth += 1;
    else if (ch === "]" && bracketDepth > 0) bracketDepth -= 1;
    else if (ch === ":" && bracketDepth === 0) lastColon = i;
  }
  if (lastColon === -1) return ["", token];
  return [token.slice(0, lastColon + 1), token.slice(lastColon + 1)];
}

function getConflictSpec(rawUtility: string): ConflictSpec | null {
  const utility = rawUtility.startsWith("-") ? rawUtility.slice(1) : rawUtility;

  if (utility.startsWith("p-")) {
    return { own: "p", blocks: ["p", "px", "py", "pt", "pr", "pb", "pl"] };
  }
  if (utility.startsWith("px-")) return { own: "px", blocks: ["px", "pl", "pr"] };
  if (utility.startsWith("py-")) return { own: "py", blocks: ["py", "pt", "pb"] };
  if (utility.startsWith("pt-")) return { own: "pt" };
  if (utility.startsWith("pr-")) return { own: "pr" };
  if (utility.startsWith("pb-")) return { own: "pb" };
  if (utility.startsWith("pl-")) return { own: "pl" };

  if (utility.startsWith("m-")) {
    return { own: "m", blocks: ["m", "mx", "my", "mt", "mr", "mb", "ml"] };
  }
  if (utility.startsWith("mx-")) return { own: "mx", blocks: ["mx", "ml", "mr"] };
  if (utility.startsWith("my-")) return { own: "my", blocks: ["my", "mt", "mb"] };
  if (utility.startsWith("mt-")) return { own: "mt" };
  if (utility.startsWith("mr-")) return { own: "mr" };
  if (utility.startsWith("mb-")) return { own: "mb" };
  if (utility.startsWith("ml-")) return { own: "ml" };

  if (utility.startsWith("gap-x-")) return { own: "gap-x" };
  if (utility.startsWith("gap-y-")) return { own: "gap-y" };
  if (utility.startsWith("gap-")) return { own: "gap", blocks: ["gap", "gap-x", "gap-y"] };

  if (utility.startsWith("size-")) return { own: "size", blocks: ["size", "w", "h"] };
  if (utility.startsWith("w-")) return { own: "w" };
  if (utility.startsWith("h-")) return { own: "h" };
  if (utility.startsWith("min-w-")) return { own: "min-w" };
  if (utility.startsWith("max-w-")) return { own: "max-w" };
  if (utility.startsWith("min-h-")) return { own: "min-h" };
  if (utility.startsWith("max-h-")) return { own: "max-h" };

  if (utility.startsWith("bg-") && !BG_NON_COLOR_RE.test(utility)) {
    return { own: "bg" };
  }

  if (utility.startsWith("text-")) {
    if (TEXT_SIZE_RE.test(utility)) return { own: "text-size" };
    if (TEXT_ALIGN_RE.test(utility)) return { own: "text-align" };
    if (!TEXT_NON_COLOR_RE.test(utility)) return { own: "text-color" };
  }

  if (DISPLAY_RE.test(utility)) return { own: "display" };
  if (JUSTIFY_CONTENT_RE.test(utility)) return { own: "justify-content" };
  if (ITEMS_RE.test(utility)) return { own: "items" };
  if (FONT_WEIGHT_RE.test(utility)) return { own: "font-weight" };
  if (WHITESPACE_RE.test(utility)) return { own: "whitespace" };
  if (SHADOW_SIZE_RE.test(utility)) return { own: "shadow" };

  if (utility.startsWith("border-") && !BORDER_NON_COLOR_RE.test(utility)) {
    return { own: "border-color" };
  }

  if (ROUNDED_ALL_RE.test(utility)) return { own: "rounded" };

  return null;
}

/**
 * Joins conditional class names via `clsx` and resolves common last-wins Tailwind utility
 * conflicts without pulling in `tailwind-merge`.
 */
export function cn(...inputs: ClassValue[]): string {
  if (inputs.length === 0) return "";
  const raw = clsx(inputs).trim();
  if (!raw) return "";

  const tokens = raw.split(/\s+/);
  if (tokens.length === 1) return tokens[0]!;

  const seenExact = new Set<string>();
  const seenGroups = new Set<string>();
  const kept: string[] = [];

  for (let i = tokens.length - 1; i >= 0; i -= 1) {
    const token = tokens[i]!;
    if (seenExact.has(token)) continue;

    const [variant, utility] = splitVariant(token);
    const spec = getConflictSpec(utility);
    if (spec) {
      const ownKey = `${variant}${spec.own}`;
      if (seenGroups.has(ownKey)) continue;
      if (spec.blocks) {
        for (const group of spec.blocks) {
          seenGroups.add(`${variant}${group}`);
        }
      } else {
        seenGroups.add(ownKey);
      }
    }

    seenExact.add(token);
    kept.push(token);
  }

  kept.reverse();
  return kept.join(" ");
}
