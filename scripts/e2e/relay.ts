import {
  request,
  type IncomingHttpHeaders,
  type IncomingMessage,
  type ServerResponse,
} from "node:http";

// The browser keeps its connection to the local proxy during replacement.
// Always use fresh upstream sockets, even if a port is immediately reused.
const endToEnd = (headers: IncomingHttpHeaders) => {
  const forwarded = { ...headers };
  for (const name of [
    ...(headers.connection ?? "").toLowerCase().split(","),
    "connection",
    "keep-alive",
    "proxy-connection",
    "te",
    "trailer",
    "transfer-encoding",
    "upgrade",
  ])
    delete forwarded[name.trim()];
  return forwarded;
};

export function relay(
  incoming: IncomingMessage,
  outgoing: ServerResponse,
  port: number,
  recordFailure: (stage: string, error: NodeJS.ErrnoException) => void,
  override: IncomingHttpHeaders = {},
) {
  const upstream = request(
    {
      agent: false,
      host: "127.0.0.1",
      port,
      method: incoming.method,
      path: incoming.url,
      headers: {
        ...endToEnd(incoming.headers),
        ...override,
        connection: "close",
      },
    },
    (response) => {
      outgoing.writeHead(
        response.statusCode ?? 502,
        endToEnd(response.headers),
      );
      response.on("error", (error) => {
        if (!outgoing.destroyed) recordFailure("response", error);
        outgoing.destroy();
      });
      response.pipe(outgoing);
    },
  );
  upstream.on("error", (error) => {
    if (outgoing.destroyed) return;
    recordFailure("request", error);
    if (outgoing.headersSent) outgoing.destroy();
    else outgoing.writeHead(502).end();
  });
  incoming.on("aborted", () => upstream.destroy());
  outgoing.on("close", () => {
    if (!outgoing.writableFinished) upstream.destroy();
  });
  incoming.pipe(upstream);
}
