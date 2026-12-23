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
  stop: () => void;
  setVolume: (value: number) => void;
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

  isSupported(): boolean {
    return getAudioContextConstructor() !== null;
  }

  getMood(): SoundscapeMood | null {
    return this.currentMood;
  }

  start(mood: SoundscapeMood, volume = 0.35): boolean {
    this.stop();
    const AudioCtx = getAudioContextConstructor();
    if (!AudioCtx) {
      this.currentMood = mood;
      return false;
    }

    if (!this.ctx || this.ctx.state === "closed") {
      this.ctx = new AudioCtx();
      this.noiseBuffer = null;
    }
    const ctx = this.ctx;
    if (ctx.state === "suspended") {
      void ctx.resume();
    }
    if (!this.noiseBuffer) {
      this.noiseBuffer = createNoiseBuffer(ctx, 3);
    }

    const masterGain = ctx.createGain();
    masterGain.gain.setValueAtTime(Math.max(0, Math.min(1, volume)) * 0.35, ctx.currentTime);
    masterGain.connect(ctx.destination);

    const cleanups: Array<() => void> = [];

    // Base filtered noise layer (reuses cached 3s pink-noise AudioBuffer per AudioContext)
    const noiseSource = ctx.createBufferSource();
    noiseSource.buffer = this.noiseBuffer;
    noiseSource.loop = true;

    const filter = ctx.createBiquadFilter();
    if (mood === "rain") {
      filter.type = "bandpass";
      filter.frequency.setValueAtTime(950, ctx.currentTime);
      filter.Q.setValueAtTime(0.6, ctx.currentTime);
    } else if (mood === "library") {
      filter.type = "lowpass";
      filter.frequency.setValueAtTime(280, ctx.currentTime);
      filter.Q.setValueAtTime(0.7, ctx.currentTime);
    } else if (mood === "breeze") {
      filter.type = "bandpass";
      filter.frequency.setValueAtTime(420, ctx.currentTime);
      filter.Q.setValueAtTime(1.2, ctx.currentTime);
    } else {
      filter.type = "lowpass";
      filter.frequency.setValueAtTime(620, ctx.currentTime);
      filter.Q.setValueAtTime(0.8, ctx.currentTime);
    }

    noiseSource.connect(filter);
    filter.connect(masterGain);
    noiseSource.start();
    cleanups.push(() => {
      try {
        noiseSource.stop();
      } catch {
        // Ignore already-stopped nodes
      }
      noiseSource.disconnect();
      filter.disconnect();
    });

    // Gentle pentatonic wind chimes for "breeze" mood
    if (mood === "breeze") {
      const notes = [523.25, 587.33, 659.25, 783.99, 880.0]; // C5 D5 E5 G5 A5
      const activeChimes = new Set<{ osc: OscillatorNode; env: GainNode }>();
      const intervalId = window.setInterval(() => {
        if (!this.ctx || this.ctx.state !== "running") return;
        const now = this.ctx.currentTime;
        const osc = this.ctx.createOscillator();
        const env = this.ctx.createGain();
        const entry = { osc, env };
        activeChimes.add(entry);
        const freq = notes[Math.floor(Math.random() * notes.length)] ?? 523.25;
        osc.type = "sine";
        osc.frequency.setValueAtTime(freq, now);
        env.gain.setValueAtTime(0.0001, now);
        env.gain.exponentialRampToValueAtTime(0.08, now + 0.08);
        env.gain.exponentialRampToValueAtTime(0.0001, now + 2.4);
        osc.connect(env);
        env.connect(masterGain);
        osc.onended = () => {
          activeChimes.delete(entry);
          osc.disconnect();
          env.disconnect();
        };
        osc.start(now);
        osc.stop(now + 2.5);
      }, 2800);
      cleanups.push(() => {
        window.clearInterval(intervalId);
        for (const entry of activeChimes) {
          entry.osc.onended = null;
          try {
            entry.osc.stop();
          } catch {
            // Ignore already-stopped oscillator
          }
          entry.osc.disconnect();
          entry.env.disconnect();
        }
        activeChimes.clear();
      });
    }

    this.currentMood = mood;
    this.active = {
      setVolume: (nextVol: number) => {
        const clamped = Math.max(0, Math.min(1, nextVol)) * 0.35;
        masterGain.gain.setTargetAtTime(clamped, ctx.currentTime, 0.05);
      },
      stop: () => {
        for (const fn of cleanups) fn();
        masterGain.disconnect();
      },
    };
    return true;
  }

  setVolume(volume: number): void {
    this.active?.setVolume(volume);
  }

  stop(): void {
    if (this.active) {
      this.active.stop();
      this.active = null;
    }
    this.currentMood = null;
  }

  dispose(): void {
    this.stop();
    this.noiseBuffer = null;
    if (this.ctx) {
      if (this.ctx.state !== "closed") {
        void this.ctx.close();
      }
      this.ctx = null;
    }
  }
}
