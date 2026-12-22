"use client";
import { useCallback } from "react";
import { useSyncExternalStore } from "use-sync-external-store/shim";

export function useMediaQuery(query: string, ssrDefault = false) {
  const subscribe = useCallback(
    (update: () => void) => {
      const media = window.matchMedia(query);
      media.addEventListener("change", update);
      return () => media.removeEventListener("change", update);
    },
    [query],
  );
  return useSyncExternalStore(
    subscribe,
    () => window.matchMedia(query).matches,
    () => ssrDefault,
  );
}
