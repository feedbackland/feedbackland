// Stub the whole provisioning exchange. These checks must never provision.
import assert from "node:assert/strict";
import { endpoint, temporaryProject } from "../../ci/p13-neon";
import { retrieveCopy } from "./p13-recovery";
import { waitForDockerNetwork } from "./docker-network";

async function check() {
  if (process.platform === "linux") {
    let ms = 0;
    const now = () => ms;
    const pause = async (delta: number) => {
      ms += delta;
    };
    await waitForDockerNetwork(async () => "stable", now, pause);
    assert.equal(ms, 2_500);
    ms = 0;
    await waitForDockerNetwork(
      async () => (ms < 2400 ? "initial" : ms < 4700 ? "tentative" : "ready"),
      now,
      pause,
    );
    assert.equal(ms, 7_200);
    ms = 0;
    await assert.rejects(
      waitForDockerNetwork(async () => String(ms), now, pause),
      /Docker network did not stabilize/,
    );
    assert.equal(ms, 15_000);
    console.log(
      "Verified stable, delayed and continuously changing Docker networks",
    );
  }
  const valid = "postgres://fixture:fixture@ep-test.region.neon.tech/neondb";
  assert.equal(
    endpoint(valid + "?sslmode=require&host=elsewhere&sslcert=unsafe"),
    valid + "?sslmode=verify-full",
  );
  for (const bad of [
    valid.replace("postgres:", "https:"),
    valid.replace(".neon.tech", ".neon.tech.invalid"),
    valid.replace(".neon.tech", ".neon.tech:5000"),
    valid.replace("/neondb", "/other"),
    valid.replace("fixture:fixture@", ""),
    valid + "#other",
    "postgres://fixture:fixture@localhost/neondb",
  ])
    assert.throws(() => endpoint(bad));

  const encrypted = Buffer.from("age-encryption.org/v1\nfixture");
  const now = Date.now();
  await assert.rejects(
    retrieveCopy(
      Buffer.from("plaintext"),
      async () => {
        assert.fail("Sent plaintext");
      },
      now,
    ),
    /Expected an age bundle/,
  );
  for (const value of [encrypted, Buffer.from("damaged")])
    await assert.rejects(
      retrieveCopy(encrypted, async () => value, now),
      /Recovery copy mismatch/,
    );
  const bytes = await retrieveCopy(
    encrypted,
    async (data) => Buffer.from(data),
    now,
  );
  assert(encrypted.equals(bytes));

  const original = globalThis.fetch;
  try {
    for (const scenario of [
      "success",
      "wrong-id",
      "test-failure",
      "missing-capability",
      "delete-failure",
    ]) {
      let deleted = 0,
        exercised = 0;
      const project = {
        id: "temporary-project",
        branch_id: "fixture-branch",
        expires_at: new Date(Date.now() + 3600000).toISOString(),
      };
      globalThis.fetch = async (input, init) => {
        const url = new URL(String(input));
        assert.equal(url.origin, "https://claimable.neon.tech");
        assert.equal(init?.redirect, "error");
        if (url.pathname === "/v1/agent/identity") {
          assert.equal(init?.method, "POST");
          assert.deepEqual(JSON.parse(String(init?.body)).capabilities, [
            "postgres",
          ]);
          return Response.json({
            project,
            identity_assertion: "fixture",
            capabilities: [
              {
                capability: "postgres",
                granted: scenario !== "missing-capability",
              },
            ],
          });
        }
        if (url.pathname === "/v1/oauth2/token") {
          assert.equal(
            new URLSearchParams(String(init?.body)).get("assertion"),
            "fixture",
          );
          return Response.json({ access_token: "fixture" });
        }
        assert.equal(
          new Headers(init?.headers).get("authorization"),
          "Bearer fixture",
        );
        if (init?.method === "DELETE") {
          assert.equal(url.pathname, "/v1/projects/temporary-project");
          deleted++;
          if (scenario === "delete-failure") throw new Error("Cannot clean up");
          return new Response(null, { status: 204 });
        }
        assert.equal(
          url.pathname,
          "/v1/projects/temporary-project/credentials",
        );
        return Response.json({
          project_id: scenario === "wrong-id" ? "unrelated" : project.id,
          branch_id: project.branch_id,
          database_url: valid,
        });
      };
      const run = temporaryProject(async (url) => {
        exercised++;
        assert.equal(url, valid + "?sslmode=verify-full");
        if (scenario === "test-failure") throw new Error("Drill failed");
      });
      if (scenario === "success") await run;
      else await assert.rejects(run);
      assert.equal(deleted, 1);
      assert.equal(
        exercised,
        ["wrong-id", "missing-capability"].includes(scenario) ? 0 : 1,
      );
    }
  } finally {
    globalThis.fetch = original;
  }
  console.log(
    "Verified P13 offline controls for TLS, encrypted copies, project identity and cleanup",
  );
}
void check();
