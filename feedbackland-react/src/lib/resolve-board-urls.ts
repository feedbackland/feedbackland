export type ResolvedBoardUrls =
  | { boardUrl: string; apiUrl: string; strippedPath: boolean; error?: never }
  | { boardUrl?: never; apiUrl?: never; strippedPath?: never; error: string };

export function resolveBoardUrls(
  url: string,
  protocol = typeof window === "undefined"
    ? undefined
    : window.location.protocol,
): ResolvedBoardUrls {
  const invalid = {
    error:
      "Set the url prop to your board’s full HTTP or HTTPS address without credentials.",
  };
  if (
    typeof url !== "string" ||
    !/^https?:\/\/[^/\\\s]/i.test(url.trim()) ||
    /[\\\r\n\t]/.test(url)
  )
    return invalid;
  let board: URL;
  try {
    board = new URL(url);
  } catch {
    return invalid;
  }
  if (board.username || board.password) return invalid;
  const host = board.hostname.replace(/\.$/, "");
  const loopback =
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host === "[::1]" ||
    /^127\.\d+\.\d+\.\d+$/.test(host);
  if (protocol === "https:" && board.protocol === "http:" && !loopback) {
    return {
      error: "This page uses HTTPS. Use an HTTPS board URL to load feedback.",
    };
  }
  return {
    boardUrl: board.origin,
    apiUrl: board.origin + "/api/feedback/create",
    strippedPath: board.pathname !== "/" || !!board.search || !!board.hash,
  };
}
