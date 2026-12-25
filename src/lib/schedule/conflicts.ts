import { isCourseMap, type Block, type Course, type CourseLookup } from "./types";

const MIN_DAY = 1;
const MAX_DAY = 6;
const MINUTES_PER_DAY = 24 * 60;

interface TimeSpan {
  day: number;
  start: number;
  end: number;
}

function normalizeZero(value: number): number {
  return value === 0 ? 0 : value;
}

function isValidDay(day: unknown): day is number {
  return typeof day === "number" && Number.isInteger(day) && day >= MIN_DAY && day <= MAX_DAY;
}

function isValidTimeSpan(span: unknown): span is TimeSpan {
  if (!span || typeof span !== "object") return false;
  const candidate = span as Partial<TimeSpan>;
  return (
    isValidDay(candidate.day) &&
    typeof candidate.start === "number" &&
    typeof candidate.end === "number" &&
    Number.isFinite(candidate.start) &&
    Number.isFinite(candidate.end) &&
    candidate.start >= 0 &&
    candidate.end <= MINUTES_PER_DAY &&
    candidate.start < candidate.end
  );
}

function isValidBlock(block: unknown): block is Block {
  if (!isValidTimeSpan(block)) return false;
  const candidate = block as Partial<Block>;
  return typeof candidate.key === "string" && candidate.key.length > 0;
}

function compareStrings(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function compareBlocks(a: Block, b: Block): number {
  return a.start - b.start || a.end - b.end || compareStrings(a.key, b.key);
}

function compareConflicts(x: Conflict, y: Conflict): number {
  return (
    x.day - y.day ||
    x.start - y.start ||
    compareStrings(x.a.key, y.a.key) ||
    compareStrings(x.b.key, y.b.key) ||
    x.end - y.end
  );
}

function bucketValidBlocksByDay(
  blocks: readonly Block[],
  options: { onlyConflictParticipating: boolean },
): Block[][] {
  const byDay: Block[][] = [[], [], [], [], [], [], []];
  if (!Array.isArray(blocks) || blocks.length === 0) return byDay;

  const seenKeys = new Set<string>();
  for (let i = 0; i < blocks.length; i += 1) {
    const block = blocks[i];
    if (!isValidBlock(block)) continue;
    if (options.onlyConflictParticipating && block.blocksConflict === false) continue;
    if (seenKeys.has(block.key)) continue;
    seenKeys.add(block.key);
    byDay[block.day]!.push(block);
  }
  return byDay;
}

/** Two spans clash only when both are valid and share positive time on the same day. */
export function overlaps(a: TimeSpan, b: TimeSpan): boolean {
  if (!isValidTimeSpan(a) || !isValidTimeSpan(b)) return false;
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

function isValidConflict(conflict: unknown): conflict is Conflict {
  if (!isValidTimeSpan(conflict)) return false;
  const candidate = conflict as Partial<Conflict>;
  return isValidBlock(candidate.a) && isValidBlock(candidate.b);
}

/**
 * Indexes an already-computed list of pairwise conflicts by each participating block's unique key,
 * avoiding redundant `findConflicts` scans when callers already hold the conflict list.
 */
export function indexConflictsFromList(
  conflicts: readonly Conflict[],
): Map<string, BlockConflictDetail[]> {
  const byKey = new Map<string, BlockConflictDetail[]>();
  if (!Array.isArray(conflicts) || conflicts.length === 0) return byKey;

  for (let i = 0; i < conflicts.length; i += 1) {
    const conflict = conflicts[i];
    if (!isValidConflict(conflict)) continue;

    const start = normalizeZero(conflict.start);
    const end = normalizeZero(conflict.end);

    let forA = byKey.get(conflict.a.key);
    if (!forA) {
      forA = [];
      byKey.set(conflict.a.key, forA);
    }
    forA.push({
      other: conflict.b,
      day: conflict.day,
      start,
      end,
    });

    let forB = byKey.get(conflict.b.key);
    if (!forB) {
      forB = [];
      byKey.set(conflict.b.key, forB);
    }
    forB.push({
      other: conflict.a,
      day: conflict.day,
      start,
      end,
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

/**
 * Finds all pairwise time conflicts using day-bucketed sorted interval sweeps.
 * Deduplicates blocks by key, ignores invalid or non-participating blocks, and returns
 * conflicts in deterministic (day, start, a.key, b.key, end) order without mutating inputs.
 */
export function findConflicts(blocks: readonly Block[]): Conflict[] {
  if (!Array.isArray(blocks) || blocks.length < 2) return [];

  const byDay = bucketValidBlocksByDay(blocks, { onlyConflictParticipating: true });
  const conflicts: Conflict[] = [];

  for (let day = MIN_DAY; day <= MAX_DAY; day += 1) {
    const dayBlocks = byDay[day]!;
    if (dayBlocks.length < 2) continue;

    dayBlocks.sort(compareBlocks);
    const dayConflicts: Conflict[] = [];

    for (let i = 0; i < dayBlocks.length; i += 1) {
      const a = dayBlocks[i]!;
      for (let j = i + 1; j < dayBlocks.length; j += 1) {
        const b = dayBlocks[j]!;
        if (b.start >= a.end) break;
        dayConflicts.push({
          a,
          b,
          day,
          start: normalizeZero(b.start),
          end: normalizeZero(Math.min(a.end, b.end)),
        });
      }
    }

    if (dayConflicts.length > 1) {
      dayConflicts.sort(compareConflicts);
    }
    for (let i = 0; i < dayConflicts.length; i += 1) {
      conflicts.push(dayConflicts[i]!);
    }
  }

  return conflicts;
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
  if (!Array.isArray(codes) || codes.length < 2) return [];

  const uniqueCodes: string[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < codes.length; i += 1) {
    const code = codes[i];
    if (typeof code !== "string" || code.length === 0 || seen.has(code)) continue;
    seen.add(code);
    uniqueCodes.push(code);
  }
  if (uniqueCodes.length < 2) return [];

  const pairs: ExclusionPair[] = [];
  if (exclusionIndex && typeof exclusionIndex.get === "function") {
    for (let i = 0; i < uniqueCodes.length; i += 1) {
      const a = uniqueCodes[i]!;
      const related = exclusionIndex.get(a);
      if (!related || typeof related.has !== "function") continue;
      for (let j = i + 1; j < uniqueCodes.length; j += 1) {
        const b = uniqueCodes[j]!;
        if (related.has(b)) {
          pairs.push({ a, b });
        }
      }
    }
    return pairs;
  }

  let byCode: ReadonlyMap<string, Course>;
  if (isCourseMap(courses)) {
    byCode = courses;
  } else if (Array.isArray(courses)) {
    const map = new Map<string, Course>();
    for (let i = 0; i < courses.length; i += 1) {
      const course = courses[i];
      if (course && typeof course === "object" && typeof course.code === "string") {
        map.set(course.code, course);
      }
    }
    byCode = map;
  } else {
    return [];
  }

  const exclusionSets = uniqueCodes.map((code) => {
    const course = byCode.get(code);
    if (!course || !Array.isArray(course.exclusions) || course.exclusions.length === 0) {
      return null;
    }
    return new Set(course.exclusions);
  });

  for (let i = 0; i < uniqueCodes.length; i += 1) {
    const a = uniqueCodes[i]!;
    const setA = exclusionSets[i];
    for (let j = i + 1; j < uniqueCodes.length; j += 1) {
      const b = uniqueCodes[j]!;
      const setB = exclusionSets[j];
      if (setA?.has(b) || setB?.has(a)) {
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
  if (!Array.isArray(blocks) || blocks.length === 0) return slots;

  const byDay = bucketValidBlocksByDay(blocks, { onlyConflictParticipating: false });

  for (let day = MIN_DAY; day <= MAX_DAY; day += 1) {
    const sorted = byDay[day]!;
    if (sorted.length === 0) continue;
    if (sorted.length === 1) {
      slots.set(sorted[0]!.key, { col: 0, cols: 1 });
      continue;
    }

    sorted.sort(compareBlocks);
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

    for (let i = 0; i < sorted.length; i += 1) {
      const block = sorted[i]!;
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
