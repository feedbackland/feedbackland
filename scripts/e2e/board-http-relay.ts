import { createServer, request } from "node:http";

/** Forward the original host, headers and streams to the disposable board. */
export function boardHttpRelay(port: number) {
  return createServer((incoming, response) => {
    const forwarded = request(
      {
        hostname: "127.0.0.1",
        port,
        method: incoming.method,
        path: incoming.url,
        headers: incoming.headers,
      },
      (upstream) => {
        response.writeHead(upstream.statusCode ?? 502, upstream.headers);
        upstream.on("error", () => response.destroy());
        upstream.pipe(response);
      },
    );
    forwarded.on("error", () => {
      if (!response.headersSent) response.writeHead(502);
      response.end();
    });
    incoming.on("aborted", () => forwarded.destroy());
    response.on("close", () => forwarded.destroy());
    incoming.pipe(forwarded);
  });
}
