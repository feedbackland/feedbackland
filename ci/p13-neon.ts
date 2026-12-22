// Opt-in operator exercise. Never accept an operator URL, key, dump or host.
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { checkServerIdentity, TLSSocket } from "node:tls";
import { Client } from "pg";
import { parseDatabaseOptions } from "../lib/config";
import type { RecoveryCopy } from "../scripts/e2e/p13-recovery";

const origin = "https://claimable.neon.tech";

// Never print HTTP response bodies or exception messages. Database URLs,
// bearer tokens and recovery inventories must stay out of public job logs.
async function request(path: string, init: RequestInit) {
  const response = await fetch(origin + path, {
    ...init,
    redirect: "error",
    signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok) {
    console.error("Neon API HTTP status", response.status);
    throw new Error("Neon request failed");
  }
  return response;
}

export function endpoint(raw: string) {
  const url = new URL(raw);
  assert(["postgres:", "postgresql:"].includes(url.protocol));
  assert(/^ep-[a-z0-9-]+(?:\.[a-z0-9-]+)+\.neon\.tech$/.test(url.hostname));
  assert(
    url.username && url.password && !url.hash && url.pathname === "/neondb",
  );
  assert(!url.port || url.port === "5432");
  // Rebuild the selector. No credential response can supply a host, file,
  // startup options or an alternative TLS policy through query parameters.
  url.search = "?sslmode=verify-full";
  return url.href;
}

export async function temporaryProject(run: (url: string) => Promise<void>) {
  const registration = await request("/v1/agent/identity", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      type: "anonymous",
      capabilities: ["postgres"],
      source: "feedbackland-drill",
    }),
  }).then((response) => response.json());
  const project = registration.project;
  assert(typeof project.id === "string" && /^[a-z0-9-]+$/.test(project.id));
  assert(
    typeof registration.identity_assertion === "string" &&
      registration.identity_assertion,
  );
  const path = "/v1/projects/" + project.id;
  const authorization = async () => {
    const token = await request("/v1/oauth2/token", {
      method: "POST",
      body: new URLSearchParams({
        grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
        assertion: registration.identity_assertion,
        resource: origin + "/",
      }),
    }).then((response) => response.json());
    assert(typeof token.access_token === "string" && token.access_token);
    return { authorization: "Bearer " + token.access_token };
  };
  let headers;
  try {
    headers = await authorization();
    assert(
      registration.capabilities.some(
        (c: { capability: string; granted: boolean }) =>
          c.capability === "postgres" && c.granted === true,
      ),
    );
    const credentials = await request(path + "/credentials", { headers }).then(
      (response) => response.json(),
    );
    assert(
      credentials.project_id === project.id &&
        credentials.branch_id === project.branch_id,
    );
    assert(Date.parse(project.expires_at) > Date.now());
    await run(endpoint(credentials.database_url));
  } finally {
    // Cleanup is scoped to the unclaimed project returned by this invocation.
    try {
      headers = await authorization();
    } catch {
      // The first short-lived token may still work.
    }
    assert(
      headers,
      "Could not obtain credentials to delete the temporary project",
    );
    await request(path, { method: "DELETE", headers });
  }
}

export async function connection<T>(
  url: string,
  work: (client: Client, protocol: string) => Promise<T>,
) {
  const options = parseDatabaseOptions(endpoint(url));
  assert(
    typeof options.ssl === "object" && options.ssl.rejectUnauthorized === true,
  );
  const client = new Client({ ...options, query_timeout: 30_000 });
  try {
    await client.connect();
    const stream = (client as unknown as { connection: { stream: TLSSocket } })
      .connection.stream;
    assert(
      stream instanceof TLSSocket && stream.encrypted && stream.authorized,
    );
    const protocol = stream.getProtocol();
    assert(protocol === "TLSv1.3" || protocol === "TLSv1.2");
    const peer = stream.getPeerCertificate();
    assert(!checkServerIdentity(new URL(url).hostname, peer));
    assert(checkServerIdentity("wrong-host.invalid", peer));
    return await work(client, protocol);
  } finally {
    await client.end();
  }
}

export type Point = {
  captured: string;
  incident: string;
  recoveryPointAgeMs: number;
  ciphertextBytes: number;
  sha256: string;
};

// A separately operated Neon host stores only the encrypted fixture bundles.
// Open a second authenticated TLS session for recovery. Never read a local
// fallback. Failed or repeated inserts cannot replace a verified point.
export function remoteCopy(
  url: string,
  saved: (point: Point) => void,
): RecoveryCopy {
  return async (ciphertext, snapshotAt) => {
    const id = randomUUID();
    const digest = createHash("sha256").update(ciphertext).digest("hex");
    await connection(url, async (db) => {
      const result = await db.query(
        "insert into drill.points(id, body) values ($1,$2) returning encode(sha256(body),'hex') as digest",
        [id, ciphertext],
      );
      assert(result.rowCount === 1 && result.rows[0].digest === digest);
      const duplicate = await db.query(
        "insert into drill.points(id, body) values ($1,$2) on conflict do nothing",
        [id, Buffer.from("incomplete")],
      );
      assert(duplicate.rowCount === 0);
    });
    const incident = Date.now();
    const bytes = await connection(url, async (db) => {
      const result = await db.query(
        "select body from drill.points where id=$1",
        [id],
      );
      assert(result.rowCount === 1 && Buffer.isBuffer(result.rows[0].body));
      return result.rows[0].body as Buffer;
    });
    assert(createHash("sha256").update(bytes).digest("hex") === digest);
    assert(incident >= snapshotAt && incident - snapshotAt <= 86_400_000);
    saved({
      captured: new Date(snapshotAt).toISOString(),
      incident: new Date(incident).toISOString(),
      recoveryPointAgeMs: incident - snapshotAt,
      ciphertextBytes: ciphertext.length,
      sha256: digest,
    });
    return bytes;
  };
}
