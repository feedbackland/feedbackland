export const geminiHydrogen = "google/gemini-4-hydrogen";

// OpenRouter can return the dated canonical ID in a receipt for the live alias.
export function isHydrogenRevision(model: unknown) {
  return (
    typeof model === "string" &&
    model.startsWith(geminiHydrogen + "-") &&
    /^\d{8}$/.test(model.slice(geminiHydrogen.length + 1))
  );
}

export function isGeminiHydrogen(model: unknown) {
  return model === geminiHydrogen || isHydrogenRevision(model);
}
