import { useCallback, useEffect, useRef, useState } from "react";

import type { SoundscapeEngine, SoundscapeMood } from "@/lib/schedule/soundscape";

export interface UseSoundscapeOptions {
  /** Whether this hook instance should own and manage a SoundscapeEngine. Defaults to true. */
  enabled?: boolean;
  /** Optional callback to announce playback state changes to an aria-live region. */
  onAnnounce?: (message: string) => void;
}

export interface SoundscapeController {
  activeMood: SoundscapeMood | null;
  isPlaying: boolean;
  volume: number;
  toggleMood: (mood: SoundscapeMood, title?: string) => void;
  togglePlayPause: () => void;
  setVolume: (volume: number) => void;
  stop: () => void;
}

const PRESET_TITLES: Record<SoundscapeMood, string> = {
  rain: "神仙湖微雨",
  library: "图书馆深夜暖调",
  breeze: "大运晚风与风铃",
  cafe: "上园咖啡馆低语",
};

function getPresetTitle(mood: SoundscapeMood): string {
  return PRESET_TITLES[mood] ?? mood;
}

/**
 * Route-level soundscape controller that lazily loads and instantiates a single
 * SoundscapeEngine only when playback is first requested, keeping the audio engine
 * out of the initial `/` bundle.
 */
export function useSoundscape(options: UseSoundscapeOptions = {}): SoundscapeController {
  const { enabled = true, onAnnounce } = options;
  const [activeMood, setActiveMood] = useState<SoundscapeMood | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [volume, setVolumeState] = useState(0.45);

  const engineRef = useRef<SoundscapeEngine | null>(null);
  const loadingPromiseRef = useRef<Promise<SoundscapeEngine | null> | null>(null);
  const disposedRef = useRef(false);
  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;
  const activeMoodRef = useRef<SoundscapeMood | null>(activeMood);
  activeMoodRef.current = activeMood;
  const isPlayingRef = useRef(isPlaying);
  isPlayingRef.current = isPlaying;
  const volumeRef = useRef(volume);
  volumeRef.current = volume;
  const onAnnounceRef = useRef(onAnnounce);
  onAnnounceRef.current = onAnnounce;

  useEffect(() => {
    disposedRef.current = false;
    return () => {
      disposedRef.current = true;
      engineRef.current?.dispose();
      engineRef.current = null;
      loadingPromiseRef.current = null;
    };
  }, [enabled]);

  const ensureEngineAndPlay = useCallback((mood: SoundscapeMood) => {
    if (!enabledRef.current || disposedRef.current) return;
    const existing = engineRef.current;
    if (existing) {
      existing.start(mood, volumeRef.current);
      return;
    }
    if (!loadingPromiseRef.current) {
      loadingPromiseRef.current = import("@/lib/schedule/soundscape")
        .then(({ SoundscapeEngine: EngineClass }) => {
          if (disposedRef.current || !enabledRef.current) return null;
          const engine = new EngineClass();
          engineRef.current = engine;
          return engine;
        })
        .catch(() => null);
    }
    void loadingPromiseRef.current.then((engine) => {
      if (!engine || disposedRef.current) return;
      const currentMood = activeMoodRef.current;
      if (currentMood && isPlayingRef.current) {
        engine.start(currentMood, volumeRef.current);
      }
    });
  }, []);

  const toggleMood = useCallback(
    (mood: SoundscapeMood, title?: string) => {
      const label = title ?? getPresetTitle(mood);
      if (activeMoodRef.current === mood && isPlayingRef.current) {
        engineRef.current?.stop();
        activeMoodRef.current = null;
        isPlayingRef.current = false;
        setActiveMood(null);
        setIsPlaying(false);
        onAnnounceRef.current?.(`已停止播放${label}`);
        return;
      }
      activeMoodRef.current = mood;
      isPlayingRef.current = true;
      setActiveMood(mood);
      setIsPlaying(true);
      ensureEngineAndPlay(mood);
      onAnnounceRef.current?.(`正在播放校园声景：${label}`);
    },
    [ensureEngineAndPlay],
  );

  const togglePlayPause = useCallback(() => {
    const mood = activeMoodRef.current;
    if (!mood) return;
    const label = getPresetTitle(mood);
    if (isPlayingRef.current) {
      engineRef.current?.stop();
      isPlayingRef.current = false;
      setIsPlaying(false);
      onAnnounceRef.current?.(`已暂停播放校园声景：${label}`);
    } else {
      isPlayingRef.current = true;
      setIsPlaying(true);
      ensureEngineAndPlay(mood);
      onAnnounceRef.current?.(`正在播放校园声景：${label}`);
    }
  }, [ensureEngineAndPlay]);

  const setVolume = useCallback((nextVolume: number) => {
    const clamped = Math.max(0, Math.min(1, nextVolume));
    volumeRef.current = clamped;
    setVolumeState(clamped);
    engineRef.current?.setVolume(clamped);
  }, []);

  const stop = useCallback(() => {
    const mood = activeMoodRef.current;
    engineRef.current?.stop();
    activeMoodRef.current = null;
    isPlayingRef.current = false;
    setActiveMood(null);
    setIsPlaying(false);
    if (mood) {
      onAnnounceRef.current?.(`已停止播放${getPresetTitle(mood)}`);
    }
  }, []);

  return {
    activeMood,
    isPlaying,
    volume,
    toggleMood,
    togglePlayPause,
    setVolume,
    stop,
  };
}
