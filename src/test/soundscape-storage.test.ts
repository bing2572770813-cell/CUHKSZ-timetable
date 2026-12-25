import { afterEach, describe, expect, it, vi } from "vitest";

import {
  clearAllCompletedQuestIdsForSchedule,
  clearCompletedQuestIds,
  DAYDREAM_QUESTS_STORAGE_KEY,
  loadCompletedQuestIds,
  questProgressBucketKey,
  saveCompletedQuestIds,
  type QuestStorageLike,
} from "@/lib/schedule/daydreamStorage";
import { SoundscapeEngine } from "@/lib/schedule/soundscape";

interface MockGainParam {
  value: number;
  cancelScheduledValues: ReturnType<typeof vi.fn>;
  setValueAtTime: ReturnType<typeof vi.fn>;
  linearRampToValueAtTime: ReturnType<typeof vi.fn>;
  exponentialRampToValueAtTime: ReturnType<typeof vi.fn>;
  setTargetAtTime: ReturnType<typeof vi.fn>;
}

interface MockGainNode {
  gain: MockGainParam;
  connect: ReturnType<typeof vi.fn>;
  disconnect: ReturnType<typeof vi.fn>;
}

interface MockBufferSourceNode {
  buffer: unknown;
  loop: boolean;
  onended: (() => void) | null;
  connect: ReturnType<typeof vi.fn>;
  start: ReturnType<typeof vi.fn>;
  stop: ReturnType<typeof vi.fn>;
  disconnect: ReturnType<typeof vi.fn>;
}

interface MockBiquadFilterNode {
  type: BiquadFilterType;
  frequency: { value: number; setValueAtTime: ReturnType<typeof vi.fn> };
  Q: { value: number; setValueAtTime: ReturnType<typeof vi.fn> };
  connect: ReturnType<typeof vi.fn>;
  disconnect: ReturnType<typeof vi.fn>;
}

interface MockOscillatorNode {
  type: OscillatorType;
  frequency: { value: number; setValueAtTime: ReturnType<typeof vi.fn> };
  onended: (() => void) | null;
  connect: ReturnType<typeof vi.fn>;
  start: ReturnType<typeof vi.fn>;
  stop: ReturnType<typeof vi.fn>;
  disconnect: ReturnType<typeof vi.fn>;
}

function createMockAudioContextClass(
  options: {
    initialState?: AudioContextState;
    resumeReject?: boolean;
  } = {},
) {
  const instances: MockAudioContext[] = [];

  class MockAudioContext {
    sampleRate = 44100;
    currentTime = 1.5;
    state: AudioContextState = options.initialState ?? "running";
    destination = {};

    readonly gainNodes: MockGainNode[] = [];
    readonly bufferSources: MockBufferSourceNode[] = [];
    readonly filters: MockBiquadFilterNode[] = [];
    readonly oscillators: MockOscillatorNode[] = [];

    resume = vi.fn(() => {
      if (options.resumeReject) {
        return Promise.reject(new Error("NotAllowedError"));
      }
      this.state = "running";
      return Promise.resolve();
    });

    close = vi.fn(() => {
      this.state = "closed";
      return Promise.resolve();
    });

    createBuffer = vi.fn((_channels: number, length: number) => {
      const data = new Float32Array(length);
      return { getChannelData: () => data };
    });

    createBufferSource = vi.fn((): MockBufferSourceNode => {
      const node: MockBufferSourceNode = {
        buffer: null,
        loop: false,
        onended: null,
        connect: vi.fn(),
        start: vi.fn(),
        stop: vi.fn(),
        disconnect: vi.fn(),
      };
      this.bufferSources.push(node);
      return node;
    });

    createBiquadFilter = vi.fn((): MockBiquadFilterNode => {
      const node: MockBiquadFilterNode = {
        type: "lowpass",
        frequency: { value: 0, setValueAtTime: vi.fn() },
        Q: { value: 0, setValueAtTime: vi.fn() },
        connect: vi.fn(),
        disconnect: vi.fn(),
      };
      this.filters.push(node);
      return node;
    });

    createGain = vi.fn((): MockGainNode => {
      const gain: MockGainParam = {
        value: 0,
        cancelScheduledValues: vi.fn(),
        setValueAtTime: vi.fn((val: number) => {
          gain.value = val;
        }),
        linearRampToValueAtTime: vi.fn((val: number) => {
          gain.value = val;
        }),
        exponentialRampToValueAtTime: vi.fn((val: number) => {
          gain.value = val;
        }),
        setTargetAtTime: vi.fn((val: number) => {
          gain.value = val;
        }),
      };
      const node: MockGainNode = {
        gain,
        connect: vi.fn(),
        disconnect: vi.fn(),
      };
      this.gainNodes.push(node);
      return node;
    });

    createOscillator = vi.fn((): MockOscillatorNode => {
      const node: MockOscillatorNode = {
        type: "sine",
        frequency: { value: 0, setValueAtTime: vi.fn() },
        onended: null,
        connect: vi.fn(),
        start: vi.fn(),
        stop: vi.fn(),
        disconnect: vi.fn(),
      };
      this.oscillators.push(node);
      return node;
    });

    constructor() {
      instances.push(this);
    }
  }

  return { MockAudioContext, instances };
}

function makeTrackedStorage(): QuestStorageLike & {
  map: Map<string, string>;
  getItem: ReturnType<typeof vi.fn>;
  setItem: ReturnType<typeof vi.fn>;
} {
  const map = new Map<string, string>();
  const getItem = vi.fn((key: string) => map.get(key) ?? null);
  const setItem = vi.fn((key: string, value: string) => {
    map.set(key, value);
  });
  return { map, getItem, setItem };
}

describe("SoundscapeEngine", () => {
  const originalAudioContext = window.AudioContext;
  const originalWebkitAudioContext = (
    window as unknown as { webkitAudioContext?: typeof AudioContext }
  ).webkitAudioContext;

  afterEach(() => {
    vi.useRealTimers();
    (window as unknown as { AudioContext?: typeof AudioContext | undefined }).AudioContext =
      originalAudioContext;
    (
      window as unknown as { webkitAudioContext?: typeof AudioContext | undefined }
    ).webkitAudioContext = originalWebkitAudioContext;
  });

  it("degrades safely to a no-op when AudioContext is unavailable", () => {
    (window as unknown as { AudioContext?: typeof AudioContext | undefined }).AudioContext =
      undefined;
    (
      window as unknown as { webkitAudioContext?: typeof AudioContext | undefined }
    ).webkitAudioContext = undefined;

    const engine = new SoundscapeEngine();
    expect(engine.isSupported()).toBe(false);
    expect(engine.start("rain", 0.5)).toBe(false);
    expect(engine.getMood()).toBe("rain");

    expect(() => engine.setVolume(0.8)).not.toThrow();
    expect(() => engine.stop()).not.toThrow();
    expect(() => engine.stop()).not.toThrow();
    expect(engine.getMood()).toBeNull();
    expect(() => engine.dispose()).not.toThrow();
  });

  it("auto-resumes a suspended AudioContext on start and swallows resume rejections", async () => {
    const { MockAudioContext, instances } = createMockAudioContextClass({
      initialState: "suspended",
    });
    (window as unknown as { AudioContext?: unknown }).AudioContext = MockAudioContext;

    const engine = new SoundscapeEngine();
    expect(engine.isSupported()).toBe(true);
    expect(engine.start("library", 0.5)).toBe(true);
    expect(instances).toHaveLength(1);
    expect(instances[0]!.resume).toHaveBeenCalledTimes(1);
    engine.dispose();

    const rejecting = createMockAudioContextClass({
      initialState: "suspended",
      resumeReject: true,
    });
    (window as unknown as { AudioContext?: unknown }).AudioContext = rejecting.MockAudioContext;

    const engine2 = new SoundscapeEngine();
    expect(() => engine2.start("cafe", 0.4)).not.toThrow();
    await Promise.resolve();
    expect(rejecting.instances[0]!.resume).toHaveBeenCalledTimes(1);
    engine2.dispose();
  });

  it("uses click-free gain ramping on start, volume updates, profile switching, and stop", () => {
    vi.useFakeTimers();
    const { MockAudioContext, instances } = createMockAudioContextClass();
    (window as unknown as { AudioContext?: unknown }).AudioContext = MockAudioContext;

    const engine = new SoundscapeEngine();
    expect(engine.start("rain", 0.5)).toBe(true);

    const ctx = instances[0]!;
    const firstMaster = ctx.gainNodes[0]!;
    expect(firstMaster.gain.cancelScheduledValues).toHaveBeenCalledWith(1.5);
    expect(firstMaster.gain.setValueAtTime).toHaveBeenCalledWith(0, 1.5);
    expect(firstMaster.gain.linearRampToValueAtTime).toHaveBeenCalledWith(
      expect.closeTo(0.5 * 0.35, 6),
      expect.closeTo(1.62, 6),
    );

    ctx.currentTime = 2.0;
    engine.setVolume(0.8);
    expect(firstMaster.gain.cancelScheduledValues).toHaveBeenLastCalledWith(2.0);
    expect(firstMaster.gain.setValueAtTime).toHaveBeenLastCalledWith(
      expect.closeTo(0.5 * 0.35, 6),
      2.0,
    );
    expect(firstMaster.gain.linearRampToValueAtTime).toHaveBeenLastCalledWith(
      expect.closeTo(0.8 * 0.35, 6),
      expect.closeTo(2.05, 6),
    );

    // Profile switch smoothly ramps out the previous master gain and ramps in the new one
    ctx.currentTime = 3.0;
    engine.start("cafe", 0.4);
    expect(firstMaster.gain.linearRampToValueAtTime).toHaveBeenLastCalledWith(
      0,
      expect.closeTo(3.06, 6),
    );
    const secondMaster = ctx.gainNodes[1]!;
    expect(secondMaster.gain.cancelScheduledValues).toHaveBeenCalledWith(3.0);
    expect(secondMaster.gain.setValueAtTime).toHaveBeenCalledWith(0, 3.0);
    expect(secondMaster.gain.linearRampToValueAtTime).toHaveBeenCalledWith(
      expect.closeTo(0.4 * 0.35, 6),
      expect.closeTo(3.12, 6),
    );

    // Stop ramps down and disconnects nodes once fade-out finishes
    ctx.currentTime = 4.0;
    engine.stop();
    expect(secondMaster.gain.linearRampToValueAtTime).toHaveBeenLastCalledWith(
      0,
      expect.closeTo(4.06, 6),
    );
    expect(ctx.bufferSources[1]!.stop).toHaveBeenCalledWith(expect.closeTo(4.06, 6));

    vi.advanceTimersByTime(100);
    expect(ctx.bufferSources[0]!.disconnect).toHaveBeenCalledTimes(1);
    expect(ctx.filters[0]!.disconnect).toHaveBeenCalledTimes(1);
    expect(firstMaster.disconnect).toHaveBeenCalledTimes(1);
    expect(ctx.bufferSources[1]!.disconnect).toHaveBeenCalledTimes(1);
    expect(ctx.filters[1]!.disconnect).toHaveBeenCalledTimes(1);
    expect(secondMaster.disconnect).toHaveBeenCalledTimes(1);

    engine.dispose();
  });

  it("clamps volume defensively for out-of-range, NaN, and Infinity values", () => {
    const { MockAudioContext, instances } = createMockAudioContextClass();
    (window as unknown as { AudioContext?: unknown }).AudioContext = MockAudioContext;

    const engine = new SoundscapeEngine();
    engine.start("rain", Number.NaN);
    const masterGain = instances[0]!.gainNodes[0]!;
    expect(masterGain.gain.linearRampToValueAtTime).toHaveBeenLastCalledWith(0, expect.any(Number));

    engine.setVolume(Number.POSITIVE_INFINITY);
    expect(masterGain.gain.linearRampToValueAtTime).toHaveBeenLastCalledWith(
      expect.closeTo(0.35, 6),
      expect.any(Number),
    );

    engine.setVolume(Number.NEGATIVE_INFINITY);
    expect(masterGain.gain.linearRampToValueAtTime).toHaveBeenLastCalledWith(0, expect.any(Number));

    engine.setVolume(2.5);
    expect(masterGain.gain.linearRampToValueAtTime).toHaveBeenLastCalledWith(
      expect.closeTo(0.35, 6),
      expect.any(Number),
    );

    engine.setVolume(-0.75);
    expect(masterGain.gain.linearRampToValueAtTime).toHaveBeenLastCalledWith(0, expect.any(Number));

    engine.dispose();
  });

  it("handles repeated stop() and dispose() idempotently without leaking nodes", () => {
    vi.useFakeTimers();
    const { MockAudioContext, instances } = createMockAudioContextClass();
    (window as unknown as { AudioContext?: unknown }).AudioContext = MockAudioContext;

    const engine = new SoundscapeEngine();
    engine.start("breeze", 0.5);
    vi.advanceTimersByTime(3000);

    const ctx = instances[0]!;
    expect(ctx.oscillators.length).toBeGreaterThanOrEqual(1);

    engine.stop();
    engine.stop();
    engine.stop();
    expect(engine.getMood()).toBeNull();

    // Advance past fade-out cleanup delay
    vi.advanceTimersByTime(200);
    expect(ctx.bufferSources[0]!.disconnect).toHaveBeenCalledTimes(1);
    expect(ctx.filters[0]!.disconnect).toHaveBeenCalledTimes(1);
    expect(ctx.gainNodes[0]!.disconnect).toHaveBeenCalledTimes(1);
    // 1 scheduled stop when the chime was created + 1 teardown stop (repeated stop() calls are no-ops)
    expect(ctx.oscillators[0]!.stop).toHaveBeenCalledTimes(2);
    expect(ctx.oscillators[0]!.disconnect).toHaveBeenCalledTimes(1);

    engine.dispose();
    engine.dispose();
    expect(ctx.close).toHaveBeenCalledTimes(1);
  });
});

describe("daydreamStorage", () => {
  it("supports round-trip persistence, bucket isolation, and clearing", () => {
    const storage = makeTrackedStorage();
    expect(questProgressBucketKey("  plan-1  ", "FALL")).toBe("plan-1::FALL");
    expect(questProgressBucketKey("   ", "SPRING")).toBe("default::SPRING");

    expect(
      saveCompletedQuestIds("plan-1", "FALL", new Set(["quest-CSC1001", "quest-MAT1001"]), storage),
    ).toBe(true);
    expect(saveCompletedQuestIds("plan-1", "SPRING", new Set(["quest-STA2001"]), storage)).toBe(
      true,
    );

    expect(Array.from(loadCompletedQuestIds("plan-1", "FALL", storage))).toEqual([
      "quest-CSC1001",
      "quest-MAT1001",
    ]);
    expect(Array.from(loadCompletedQuestIds("plan-1", "SPRING", storage))).toEqual([
      "quest-STA2001",
    ]);

    expect(clearCompletedQuestIds("plan-1", "FALL", storage)).toBe(true);
    expect(Array.from(loadCompletedQuestIds("plan-1", "FALL", storage))).toEqual([]);
    expect(Array.from(loadCompletedQuestIds("plan-1", "SPRING", storage))).toEqual([
      "quest-STA2001",
    ]);

    expect(clearAllCompletedQuestIdsForSchedule("plan-1", storage)).toBe(true);
    expect(Array.from(loadCompletedQuestIds("plan-1", "SPRING", storage))).toEqual([]);
  });

  it("sanitizes and validates corrupted JSON, partial objects, and invalid values safely", () => {
    const storage = makeTrackedStorage();

    // Corrupted JSON
    storage.map.set(DAYDREAM_QUESTS_STORAGE_KEY, "{broken-json");
    expect(Array.from(loadCompletedQuestIds("plan-1", "FALL", storage))).toEqual([]);

    // Non-object root payload
    storage.map.set(DAYDREAM_QUESTS_STORAGE_KEY, JSON.stringify(["not", "an", "object"]));
    expect(Array.from(loadCompletedQuestIds("plan-1", "FALL", storage))).toEqual([]);

    // Mixed valid/invalid bucket entries, dangerous keys, control chars, and duplicates
    storage.map.set(
      DAYDREAM_QUESTS_STORAGE_KEY,
      JSON.stringify({
        __proto__: ["polluted"],
        invalidKeyWithoutSeparator: ["quest-ignored"],
        "plan-1::FALL": [" quest-A ", "", 123, null, "quest-A", "quest-\u0007B"],
        "plan-1::SPRING": "not-an-array",
      }),
    );
    expect(Array.from(loadCompletedQuestIds("plan-1", "FALL", storage))).toEqual([
      "quest-A",
      "quest-B",
    ]);
    expect(Array.from(loadCompletedQuestIds("plan-1", "SPRING", storage))).toEqual([]);
  });

  it("handles unavailable storage and QuotaExceededError without throwing", () => {
    expect(Array.from(loadCompletedQuestIds("plan-1", "ALL", null))).toEqual([]);
    expect(saveCompletedQuestIds("plan-1", "ALL", new Set(["quest-1"]), null)).toBe(false);
    expect(clearAllCompletedQuestIdsForSchedule("plan-1", null)).toBe(false);

    const quotaStorage: QuestStorageLike = {
      getItem: () => null,
      setItem: () => {
        const err = new Error("Storage quota exceeded");
        err.name = "QuotaExceededError";
        throw err;
      },
    };

    expect(saveCompletedQuestIds("plan-1", "FALL", new Set(["quest-1"]), quotaStorage)).toBe(false);
  });

  it("avoids redundant storage writes when serialized state is unchanged", () => {
    const storage = makeTrackedStorage();

    // Clearing when nothing is persisted should not write an empty "{}" payload
    expect(clearCompletedQuestIds("plan-1", "FALL", storage)).toBe(true);
    expect(storage.setItem).toHaveBeenCalledTimes(0);

    // First real save writes once
    expect(saveCompletedQuestIds("plan-1", "FALL", new Set(["quest-1", "quest-2"]), storage)).toBe(
      true,
    );
    expect(storage.setItem).toHaveBeenCalledTimes(1);

    // Saving identical state again skips redundant setItem
    expect(saveCompletedQuestIds("plan-1", "FALL", new Set(["quest-1", "quest-2"]), storage)).toBe(
      true,
    );
    expect(storage.setItem).toHaveBeenCalledTimes(1);

    // Saving a changed state writes again
    expect(saveCompletedQuestIds("plan-1", "FALL", new Set(["quest-1"]), storage)).toBe(true);
    expect(storage.setItem).toHaveBeenCalledTimes(2);

    // Clearing a non-matching schedule does not write
    expect(clearAllCompletedQuestIdsForSchedule("other-plan", storage)).toBe(true);
    expect(storage.setItem).toHaveBeenCalledTimes(2);

    // Corrupted JSON is self-healed on next write even when clearing
    storage.map.set(DAYDREAM_QUESTS_STORAGE_KEY, "{corrupted");
    expect(clearCompletedQuestIds("plan-1", "FALL", storage)).toBe(true);
    expect(storage.setItem).toHaveBeenCalledTimes(3);
    expect(storage.map.get(DAYDREAM_QUESTS_STORAGE_KEY)).toBe("{}");
  });
});
