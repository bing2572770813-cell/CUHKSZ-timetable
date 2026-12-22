import { createContext, useContext } from "react";

export interface AnnounceOptions {
  debounceMs?: number;
}

export type AnnounceFn = (message: string, options?: AnnounceOptions) => void;

const noopAnnounce: AnnounceFn = () => undefined;

export const LiveAnnouncerContext = createContext<AnnounceFn>(noopAnnounce);

export function useAnnounce(): AnnounceFn {
  return useContext(LiveAnnouncerContext);
}
