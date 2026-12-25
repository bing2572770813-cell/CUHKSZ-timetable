export type SoundscapeMood = "rain" | "library" | "breeze" | "cafe";

export interface SoundscapePreset {
  id: SoundscapeMood;
  title: string;
  subtitle: string;
  spot: string;
}

export const SOUNDSCAPE_PRESETS: readonly SoundscapePreset[] = [
  {
    id: "rain",
    title: "神仙湖微雨",
    subtitle: "轻柔雨滴落在大运湖面，适合写作业与发呆",
    spot: "神仙湖木栈道",
  },
  {
    id: "library",
    title: "图书馆深夜暖调",
    subtitle: "安静低频暖白噪，模拟图书馆闭馆前的沉浸氛围",
    spot: "大学图书馆 4F",
  },
  {
    id: "breeze",
    title: "大运晚风与风铃",
    subtitle: "柔和气流声与五声音阶微风铃，放空思绪",
    spot: "博雅书院露台",
  },
  {
    id: "cafe",
    title: "上园咖啡馆低语",
    subtitle: "温暖柔和的咖啡馆底噪，像坐在角落敲代码",
    spot: "上园咖啡角",
  },
];

interface ActiveNodes {
  stop: (immediate?: boolean) => void;
  setVolume: (value: number) => void;
}

const DEFAULT_VOLUME = 0.35;
const MAX_MASTER_GAIN = 0.35;
const START_RAMP_SECONDS = 0.12;
const VOLUME_RAMP_SECONDS = 0.05;
const STOP_RAMP_SECONDS = 0.06;
const STOP_CLEANUP_DELAY_MS = Math.ceil(STOP_RAMP_SECONDS * 1000) + 20;

function clampVolume(value: number): number {
  if (typeof value !== "number" || Number.isNaN(value)) {
    return 0;
  }
  if (value <= 0) return 0;
  if (value >= 1) return 1;
  return value;
}

function safeAudioTime(ctx: AudioContext): number {
  return typeof ctx.currentTime === "number" && Number.isFinite(ctx.currentTime)
    ? Math.max(0, ctx.currentTime)
    : 0;
}

function rampGain(
  gainParam: AudioParam,
  currentValue: number,
  targetValue: number,
  now: number,
  durationSeconds: number,
): void {
  const safeNow = Number.isFinite(now) ? Math.max(0, now) : 0;
  const safeCurrent = Number.isFinite(currentValue) ? Math.max(0, currentValue) : 0;
  const safeTarget = Number.isFinite(targetValue) ? Math.max(0, targetValue) : 0;
  const safeDuration = Number.isFinite(durationSeconds) ? Math.max(0, durationSeconds) : 0;

  if (typeof gainParam.cancelScheduledValues === "function") {
    gainParam.cancelScheduledValues(safeNow);
  }
  gainParam.setValueAtTime(safeCurrent, safeNow);
  gainParam.linearRampToValueAtTime(safeTarget, safeNow + safeDuration);
}

function disconnectNode(node: Pick<AudioNode, "disconnect"> | null | undefined): void {
  if (!node) return;
  try {
    node.disconnect();
  } catch {
    // Ignore already-disconnected nodes
  }
}

function getAudioContextConstructor(): (new () => AudioContext) | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as {
    AudioContext?: new () => AudioContext;
    webkitAudioContext?: new () => AudioContext;
  };
  return w.AudioContext ?? w.webkitAudioContext ?? null;
}

function createNoiseBuffer(ctx: AudioContext, seconds = 2): AudioBuffer {
  const sampleRate = ctx.sampleRate;
  const length = sampleRate * seconds;
  const buffer = ctx.createBuffer(1, length, sampleRate);
  const data = buffer.getChannelData(0);
  // Pink-ish noise via simple 3-stage filter for warm, non-harsh texture
  let b0 = 0;
  let b1 = 0;
  let b2 = 0;
  for (let i = 0; i < length; i += 1) {
    const white = Math.random() * 2 - 1;
    b0 = 0.997 * b0 + white * 0.029;
    b1 = 0.985 * b1 + white * 0.032;
    b2 = 0.95 * b2 + white * 0.048;
    data[i] = Math.max(-1, Math.min(1, (b0 + b1 + b2 + white * 0.02) * 0.9));
  }
  return buffer;
}

/**
 * Lightweight zero-dependency Web Audio API ambient soundscape synthesizer.
 * Safely degrades to a no-op when AudioContext is unavailable (SSR / jsdom).
 */
export class SoundscapeEngine {
  private ctx: AudioContext | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private active: ActiveNodes | null = null;
  private currentMood: SoundscapeMood | null = null;
  private pendingTeardowns = new Set<() => void>();

  isSupported(): boolean {
    return getAudioContextConstructor() !== null;
  }

  getMood(): SoundscapeMood | null {
    return this.currentMood;
  }

  start(mood: SoundscapeMood, volume = DEFAULT_VOLUME): boolean {
    this.stop();
    const AudioCtx = getAudioContextConstructor();
    if (!AudioCtx) {
      this.currentMood = mood;
      return false;
    }

    if (!this.ctx || this.ctx.state === "closed") {
      try {
        this.ctx = new AudioCtx();
      } catch {
        this.ctx = null;
        this.currentMood = mood;
        return false;
      }
      this.noiseBuffer = null;
    }
    const ctx = this.ctx;
    if (ctx.state === "suspended") {
      try {
        void Promise.resolve(ctx.resume()).catch(() => undefined);
      } catch {
        // Ignore resume errors in restricted autoplay environments
      }
    }
    if (!this.noiseBuffer) {
      this.noiseBuffer = createNoiseBuffer(ctx, 3);
    }

    const now = safeAudioTime(ctx);
    const targetGain = clampVolume(volume) * MAX_MASTER_GAIN;
    let currentGain = targetGain;

    const masterGain = ctx.createGain();
    rampGain(masterGain.gain, 0, targetGain, now, START_RAMP_SECONDS);
    masterGain.connect(ctx.destination);

    const immediateCleanups: Array<() => void> = [];

    // Base filtered noise layer (reuses cached 3s pink-noise AudioBuffer per AudioContext)
    const noiseSource = ctx.createBufferSource();
    noiseSource.buffer = this.noiseBuffer;
    noiseSource.loop = true;

    const filter = ctx.createBiquadFilter();
    if (mood === "rain") {
      filter.type = "bandpass";
      filter.frequency.setValueAtTime(950, now);
      filter.Q.setValueAtTime(0.6, now);
    } else if (mood === "library") {
      filter.type = "lowpass";
      filter.frequency.setValueAtTime(280, now);
      filter.Q.setValueAtTime(0.7, now);
    } else if (mood === "breeze") {
      filter.type = "bandpass";
      filter.frequency.setValueAtTime(420, now);
      filter.Q.setValueAtTime(1.2, now);
    } else {
      filter.type = "lowpass";
      filter.frequency.setValueAtTime(620, now);
      filter.Q.setValueAtTime(0.8, now);
    }

    noiseSource.connect(filter);
    filter.connect(masterGain);
    noiseSource.start(now);

    // Gentle pentatonic wind chimes for "breeze" mood
    if (mood === "breeze") {
      const notes = [523.25, 587.33, 659.25, 783.99, 880.0]; // C5 D5 E5 G5 A5
      const activeChimes = new Set<{ osc: OscillatorNode; env: GainNode }>();
      const intervalId = window.setInterval(() => {
        if (!this.ctx || this.ctx.state !== "running") return;
        const chimeNow = safeAudioTime(this.ctx);
        const osc = this.ctx.createOscillator();
        const env = this.ctx.createGain();
        const entry = { osc, env };
        activeChimes.add(entry);
        const freq = notes[Math.floor(Math.random() * notes.length)] ?? 523.25;
        osc.type = "sine";
        osc.frequency.setValueAtTime(freq, chimeNow);
        env.gain.setValueAtTime(0.0001, chimeNow);
        env.gain.exponentialRampToValueAtTime(0.08, chimeNow + 0.08);
        env.gain.exponentialRampToValueAtTime(0.0001, chimeNow + 2.4);
        osc.connect(env);
        env.connect(masterGain);
        osc.onended = () => {
          activeChimes.delete(entry);
          disconnectNode(osc);
          disconnectNode(env);
        };
        osc.start(chimeNow);
        osc.stop(chimeNow + 2.5);
      }, 2800);
      immediateCleanups.push(() => {
        window.clearInterval(intervalId);
        const stopNow = safeAudioTime(ctx);
        for (const entry of activeChimes) {
          entry.osc.onended = null;
          rampGain(entry.env.gain, entry.env.gain.value, 0, stopNow, STOP_RAMP_SECONDS);
          try {
            entry.osc.stop(stopNow + STOP_RAMP_SECONDS);
          } catch {
            // Ignore already-stopped oscillator
          }
          disconnectNode(entry.osc);
          disconnectNode(entry.env);
        }
        activeChimes.clear();
      });
    }

    let stopped = false;

    this.currentMood = mood;
    this.active = {
      setVolume: (nextVol: number) => {
        if (stopped) return;
        const nextGain = clampVolume(nextVol) * MAX_MASTER_GAIN;
        const updateNow = safeAudioTime(ctx);
        const fromGain =
          typeof masterGain.gain.value === "number" &&
          Number.isFinite(masterGain.gain.value) &&
          masterGain.gain.value > 0
            ? masterGain.gain.value
            : currentGain;
        rampGain(masterGain.gain, fromGain, nextGain, updateNow, VOLUME_RAMP_SECONDS);
        currentGain = nextGain;
      },
      stop: (immediate = false) => {
        if (stopped) return;
        stopped = true;

        for (const fn of immediateCleanups) fn();

        const stopNow = safeAudioTime(ctx);
        const fromGain =
          typeof masterGain.gain.value === "number" &&
          Number.isFinite(masterGain.gain.value) &&
          masterGain.gain.value > 0
            ? masterGain.gain.value
            : currentGain;
        rampGain(masterGain.gain, fromGain, 0, stopNow, immediate ? 0 : STOP_RAMP_SECONDS);
        currentGain = 0;

        let disconnected = false;
        let timerId: ReturnType<typeof setTimeout> | null = null;

        const finalizeDisconnect = () => {
          if (disconnected) return;
          disconnected = true;
          if (timerId !== null) {
            globalThis.clearTimeout(timerId);
            timerId = null;
          }
          this.pendingTeardowns.delete(finalizeDisconnect);
          noiseSource.onended = null;
          disconnectNode(noiseSource);
          disconnectNode(filter);
          disconnectNode(masterGain);
        };

        if (immediate) {
          try {
            noiseSource.stop(stopNow);
          } catch {
            // Ignore already-stopped nodes
          }
          finalizeDisconnect();
          return;
        }

        noiseSource.onended = finalizeDisconnect;
        try {
          noiseSource.stop(stopNow + STOP_RAMP_SECONDS);
        } catch {
          finalizeDisconnect();
          return;
        }

        this.pendingTeardowns.add(finalizeDisconnect);
        timerId = globalThis.setTimeout(finalizeDisconnect, STOP_CLEANUP_DELAY_MS);
      },
    };
    return true;
  }

  setVolume(volume: number): void {
    this.active?.setVolume(volume);
  }

  stop(): void {
    if (this.active) {
      const active = this.active;
      this.active = null;
      active.stop(false);
    }
    this.currentMood = null;
  }

  dispose(): void {
    if (this.active) {
      const active = this.active;
      this.active = null;
      active.stop(true);
    }
    this.currentMood = null;
    for (const finalize of Array.from(this.pendingTeardowns)) {
      finalize();
    }
    this.pendingTeardowns.clear();
    this.noiseBuffer = null;
    if (this.ctx) {
      const ctx = this.ctx;
      this.ctx = null;
      if (ctx.state !== "closed") {
        try {
          void Promise.resolve(ctx.close()).catch(() => undefined);
        } catch {
          // Ignore close errors
        }
      }
    }
  }
}
