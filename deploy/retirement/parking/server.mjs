// Standalone retirement origin. Serve behind HTTPS, preserving the Host header.
// No runtime credentials, datastore, body parsing, tracking or request logs.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
const html = readFileSync(new URL("./index.html", import.meta.url), "utf8");
const policy = (tag) => {
  const match = html.match(
    new RegExp("<" + tag + ">([\\s\\S]*?)</" + tag + ">"),
  );
  return (
    "'sha256-" + createHash("sha256").update(match[1]).digest("base64") + "'"
  );
};
const headers = {
  "Cache-Control": "no-store",
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
  "Content-Security-Policy":
    "default-src 'none'; script-src " +
    policy("script") +
    "; style-src " +
    policy("style") +
    "; base-uri 'none'; form-action 'none'",
};
export function parking(req, res) {
  const host = (req.headers.host ?? "")
    .toLowerCase()
    .replace(/:\d+$/, "")
    .replace(/\.$/, "");
  if (
    host === "api.feedbackland.com" ||
    /^\/api(?:[/?]|$)/.test(req.url) ||
    !["GET", "HEAD"].includes(req.method)
  ) {
    const preflight = req.method === "OPTIONS";
    req.resume();
    const gone = () => {
      if (res.destroyed) return;
      res.writeHead(preflight ? 204 : 410, {
        ...headers,
        "Content-Type": "application/json; charset=utf-8",
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Methods": "POST, OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type",
        "Access-Control-Max-Age": "86400",
      });
      return res.end(
        preflight ? undefined : '{"error":"HOSTED_SERVICE_RETIRED"}',
      );
    };
    // Each published 2.x client resets the popover 100 ms after opening.
    // A faster 410 can disappear while the visitor still sees the form.
    // Drain immediately and hold only this reply, never a preflight.
    if (
      req.method === "POST" &&
      /^\/api\/feedback\/create\/?(?:\?|$)/.test(req.url)
    ) {
      const delayed = setTimeout(gone, 150);
      res.once("close", () => clearTimeout(delayed));
      return;
    }
    return gone();
  }
  res.writeHead(200, {
    ...headers,
    "Content-Type": "text/html; charset=utf-8",
  });
  res.end(html);
}
if (import.meta.main)
  createServer(parking).listen(Number(process.env.PORT ?? 3000), "0.0.0.0");
