import { useCallback, useEffect, useRef, useState } from "react";

import {
  SOUNDSCAPE_PRESETS,
  SoundscapeEngine,
  type SoundscapeMood,
} from "@/lib/schedule/soundscape";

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

function getPresetTitle(mood: SoundscapeMood): string {
  return SOUNDSCAPE_PRESETS.find((preset) => preset.id === mood)?.title ?? mood;
}

/**
 * Route-level soundscape controller that owns a single SoundscapeEngine instance
 * and disposes of it only when the owning component unmounts.
 */
export function useSoundscape(options: UseSoundscapeOptions = {}): SoundscapeController {
  const { enabled = true, onAnnounce } = options;
  const [activeMood, setActiveMood] = useState<SoundscapeMood | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [volume, setVolumeState] = useState(0.45);

  const engineRef = useRef<SoundscapeEngine | null>(null);
  const activeMoodRef = useRef<SoundscapeMood | null>(activeMood);
  activeMoodRef.current = activeMood;
  const isPlayingRef = useRef(isPlaying);
  isPlayingRef.current = isPlaying;
  const volumeRef = useRef(volume);
  volumeRef.current = volume;
  const onAnnounceRef = useRef(onAnnounce);
  onAnnounceRef.current = onAnnounce;

  useEffect(() => {
    if (!enabled) return;
    const engine = new SoundscapeEngine();
    engineRef.current = engine;
    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, [enabled]);

  const toggleMood = useCallback((mood: SoundscapeMood, title?: string) => {
    const engine = engineRef.current;
    const label = title ?? getPresetTitle(mood);
    if (activeMoodRef.current === mood && isPlayingRef.current) {
      engine?.stop();
      setActiveMood(null);
      setIsPlaying(false);
      onAnnounceRef.current?.(`已停止播放${label}`);
      return;
    }
    engine?.start(mood, volumeRef.current);
    setActiveMood(mood);
    setIsPlaying(true);
    onAnnounceRef.current?.(`正在播放校园声景：${label}`);
  }, []);

  const togglePlayPause = useCallback(() => {
    const mood = activeMoodRef.current;
    if (!mood) return;
    const engine = engineRef.current;
    const label = getPresetTitle(mood);
    if (isPlayingRef.current) {
      engine?.stop();
      setIsPlaying(false);
      onAnnounceRef.current?.(`已暂停播放校园声景：${label}`);
    } else {
      engine?.start(mood, volumeRef.current);
      setIsPlaying(true);
      onAnnounceRef.current?.(`正在播放校园声景：${label}`);
    }
  }, []);

  const setVolume = useCallback((nextVolume: number) => {
    const clamped = Math.max(0, Math.min(1, nextVolume));
    setVolumeState(clamped);
    engineRef.current?.setVolume(clamped);
  }, []);

  const stop = useCallback(() => {
    const mood = activeMoodRef.current;
    engineRef.current?.stop();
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
