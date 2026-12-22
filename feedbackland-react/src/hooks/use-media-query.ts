"use client";
import { useEffect, useState } from "react";

export function useMediaQuery(query: string, ssrDefault = false) {
  // React 17's external-store shim reads the client snapshot even on Node.
  // Keep the first render identical on both sides, then observe the viewport.
  const [matches, setMatches] = useState(ssrDefault);
  useEffect(() => {
    const media = window.matchMedia(query);
    const update = () => setMatches(media.matches);
    media.addEventListener("change", update);
    update();
    return () => media.removeEventListener("change", update);
  }, [query]);
  return matches;
}
