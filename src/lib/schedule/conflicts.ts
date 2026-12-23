import { isCourseMap, type Block, type Course, type CourseLookup } from "./types";

interface TimeSpan {
  day: number;
  start: number;
  end: number;
}

/** Two spans clash only when they share time: one ending as the other starts is fine. */
export function overlaps(a: TimeSpan, b: TimeSpan): boolean {
  return a.day === b.day && a.start < b.end && b.start < a.end;
}

export interface Conflict {
  a: Block;
  b: Block;
  day: number;
  start: number;
  end: number;
}

export interface BlockConflictDetail {
  other: Block;
  day: number;
  start: number;
  end: number;
}

/**
 * Indexes an already-computed list of pairwise conflicts by each participating block's unique key,
 * avoiding redundant `findConflicts` scans when callers already hold the conflict list.
 */
export function indexConflictsFromList(
  conflicts: readonly Conflict[],
): Map<string, BlockConflictDetail[]> {
  const byKey = new Map<string, BlockConflictDetail[]>();
  for (const conflict of conflicts) {
    let forA = byKey.get(conflict.a.key);
    if (!forA) {
      forA = [];
      byKey.set(conflict.a.key, forA);
    }
    forA.push({
      other: conflict.b,
      day: conflict.day,
      start: conflict.start,
      end: conflict.end,
    });

    let forB = byKey.get(conflict.b.key);
    if (!forB) {
      forB = [];
      byKey.set(conflict.b.key, forB);
    }
    forB.push({
      other: conflict.a,
      day: conflict.day,
      start: conflict.start,
      end: conflict.end,
    });
  }
  return byKey;
}

/**
 * Indexes all pairwise conflicts by each participating block's unique key,
 * preserving the exact overlapping time window [start, end] for fast tooltip & popover rendering.
 */
export function indexConflictsByBlockKey(
  blocks: readonly Block[],
): Map<string, BlockConflictDetail[]> {
  return indexConflictsFromList(findConflicts(blocks));
}

export function findConflicts(blocks: readonly Block[]): Conflict[] {
  const byDay: Block[][] = [[], [], [], [], [], [], []];
  for (const block of blocks) {
    if (block.blocksConflict === false) continue;
    if (block.day >= 1 && block.day <= 6) {
      byDay[block.day]!.push(block);
    }
  }
  const conflicts: Conflict[] = [];
  for (let day = 1; day <= 6; day += 1) {
    const dayBlocks = byDay[day]!;
    if (dayBlocks.length < 2) continue;
    dayBlocks.sort((a, b) => a.start - b.start || a.end - b.end);
    for (let i = 0; i < dayBlocks.length; i += 1) {
      const a = dayBlocks[i]!;
      for (let j = i + 1; j < dayBlocks.length; j += 1) {
        const b = dayBlocks[j]!;
        if (b.start >= a.end) break;
        conflicts.push({
          a,
          b,
          day,
          start: b.start,
          end: Math.min(a.end, b.end),
        });
      }
    }
  }
  return conflicts.sort((x, y) => x.day - y.day || x.start - y.start);
}

export interface ExclusionPair {
  a: string;
  b: string;
}

/** Pairs of selected courses where either one lists the other as an exclusion. */
export function findExclusions(
  codes: readonly string[],
  courses: CourseLookup,
  exclusionIndex?: ReadonlyMap<string, ReadonlySet<string>>,
): ExclusionPair[] {
  if (codes.length < 2) return [];
  const pairs: ExclusionPair[] = [];
  if (exclusionIndex) {
    for (let i = 0; i < codes.length; i += 1) {
      const a = codes[i]!;
      const related = exclusionIndex.get(a);
      if (!related) continue;
      for (let j = i + 1; j < codes.length; j += 1) {
        const b = codes[j]!;
        if (related.has(b)) {
          pairs.push({ a, b });
        }
      }
    }
    return pairs;
  }

  const byCode: ReadonlyMap<string, Course> = isCourseMap(courses)
    ? courses
    : new Map(courses.map((course) => [course.code, course]));
  const selected = codes.map((code) => byCode.get(code));
  for (let i = 0; i < codes.length; i += 1) {
    const a = codes[i]!;
    const courseA = selected[i];
    for (let j = i + 1; j < codes.length; j += 1) {
      const b = codes[j]!;
      const courseB = selected[j];
      if (courseA?.exclusions.includes(b) || courseB?.exclusions.includes(a)) {
        pairs.push({ a, b });
      }
    }
  }
  return pairs;
}

export interface Slot {
  col: number;
  cols: number;
}

/**
 * Side-by-side layout: blocks that overlap (directly or through a chain) form a cluster, and
 * every block in a cluster gets an equal share of the day column, so two clashing blocks
 * take half each.
 */
export function layoutBlocks(blocks: readonly Block[]): Map<string, Slot> {
  const slots = new Map<string, Slot>();
  if (blocks.length === 0) return slots;
  const byDay: Block[][] = [[], [], [], [], [], [], []];
  for (const block of blocks) {
    if (block.day >= 1 && block.day <= 6) {
      byDay[block.day]!.push(block);
    }
  }
  for (let day = 1; day <= 6; day += 1) {
    const sorted = byDay[day]!;
    if (sorted.length === 0) continue;
    if (sorted.length === 1) {
      slots.set(sorted[0]!.key, { col: 0, cols: 1 });
      continue;
    }
    sorted.sort((a, b) => a.start - b.start || a.end - b.end);
    let cluster: { key: string; col: number }[] = [];
    let columnEnds: number[] = [];
    let clusterEnd = -1;
    const flush = () => {
      const cols = columnEnds.length;
      for (let i = 0; i < cluster.length; i += 1) {
        const item = cluster[i]!;
        slots.set(item.key, { col: item.col, cols });
      }
      cluster = [];
      columnEnds = [];
    };
    for (const block of sorted) {
      if (block.start >= clusterEnd) flush();
      let col = -1;
      for (let c = 0; c < columnEnds.length; c += 1) {
        if (columnEnds[c]! <= block.start) {
          col = c;
          break;
        }
      }
      if (col === -1) col = columnEnds.length;
      columnEnds[col] = block.end;
      cluster.push({ key: block.key, col });
      if (block.end > clusterEnd) clusterEnd = block.end;
    }
    flush();
  }
  return slots;
}
