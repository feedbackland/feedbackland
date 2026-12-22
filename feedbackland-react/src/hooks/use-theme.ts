"use client";

import { useSyncExternalStore } from "use-sync-external-store/shim";

export type FeedbackTheme = "light" | "dark";
export type FeedbackThemeOption = FeedbackTheme | "auto";

function readTheme(): FeedbackTheme {
  if (typeof window === "undefined") return "light";
  if (document.documentElement.classList.contains("dark")) return "dark";
  return window.matchMedia?.("(prefers-color-scheme: dark)").matches
    ? "dark"
    : "light";
}

function subscribe(update: () => void) {
  const media = window.matchMedia("(prefers-color-scheme: dark)");
  media.addEventListener("change", update);
  const observer = new MutationObserver(update);
  observer.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["class"],
  });
  return () => {
    media.removeEventListener("change", update);
    observer.disconnect();
  };
}

export function useTheme(option: FeedbackThemeOption = "auto"): FeedbackTheme {
  const theme = useSyncExternalStore(
    subscribe,
    readTheme,
    (): FeedbackTheme => "light",
  );
  return option === "auto" ? theme : option;
}
