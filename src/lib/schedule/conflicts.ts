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
 * Indexes all pairwise conflicts by each participating block's unique key,
 * preserving the exact overlapping time window [start, end] for fast tooltip & popover rendering.
 */
export function indexConflictsByBlockKey(
  blocks: readonly Block[],
): Map<string, BlockConflictDetail[]> {
  const byKey = new Map<string, BlockConflictDetail[]>();
  const conflicts = findConflicts(blocks);
  for (const conflict of conflicts) {
    const forA = byKey.get(conflict.a.key) ?? [];
    forA.push({
      other: conflict.b,
      day: conflict.day,
      start: conflict.start,
      end: conflict.end,
    });
    byKey.set(conflict.a.key, forA);

    const forB = byKey.get(conflict.b.key) ?? [];
    forB.push({
      other: conflict.a,
      day: conflict.day,
      start: conflict.start,
      end: conflict.end,
    });
    byKey.set(conflict.b.key, forB);
  }
  return byKey;
}

export function findConflicts(blocks: readonly Block[]): Conflict[] {
  const byDay: Block[][] = [[], [], [], [], [], [], []];
  for (const block of blocks) {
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
export function findExclusions(codes: string[], courses: CourseLookup): ExclusionPair[] {
  const byCode: ReadonlyMap<string, Course> = isCourseMap(courses)
    ? courses
    : new Map(courses.map((course) => [course.code, course]));
  const selected = codes.map((code) => byCode.get(code));
  const pairs: ExclusionPair[] = [];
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
export function layoutBlocks(blocks: Block[]): Map<string, Slot> {
  const slots = new Map<string, Slot>();
  const days = new Set(blocks.map((b) => b.day));
  for (const day of days) {
    const sorted = blocks
      .filter((b) => b.day === day)
      .sort((a, b) => a.start - b.start || a.end - b.end);
    let cluster: { key: string; col: number }[] = [];
    let columnEnds: number[] = [];
    let clusterEnd = -1;
    const flush = () => {
      for (const item of cluster) slots.set(item.key, { col: item.col, cols: columnEnds.length });
      cluster = [];
      columnEnds = [];
    };
    for (const block of sorted) {
      if (block.start >= clusterEnd) flush();
      let col = columnEnds.findIndex((end) => end <= block.start);
      if (col === -1) col = columnEnds.length;
      columnEnds[col] = block.end;
      cluster.push({ key: block.key, col });
      clusterEnd = Math.max(clusterEnd, block.end);
    }
    flush();
  }
  return slots;
}
