import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { copyFile, mkdtemp, rm, writeFile } from "node:fs/promises";
import { get } from "node:https";
import { connect } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { command, eventually } from "./run";

const external = "compose.external-db.yml";
const overlay = "compose.tls.yml";
const database =
  "postgres://postgres:fixture-only@tls-db:5432/feedbackland?sslmode=verify-full";

function health(port: number, ca: string) {
  return new Promise<number | undefined>((resolve, reject) => {
    const req = get(
      {
        hostname: "127.0.0.1",
        port,
        servername: "localhost",
        headers: { Host: "localhost" },
        path: "/api/health",
        ca,
        agent: false,
        signal: AbortSignal.timeout(5000),
      },
      (response) => {
        response.resume();
        resolve(response.statusCode);
      },
    );
    req.on("error", reject);
  });
}

// Use only the disposable PostgreSQL fixture. Never load the checkout's .env.
export async function verifyComposeDeployments(
  image: string,
  dbProject: string,
  ca: string,
) {
  const project = "p13-" + randomUUID();
  const cwd = await mkdtemp(join(tmpdir(), project + "-"));
  const docker = (...args: string[]) =>
    command("docker", args, { cwd, timeout: 180_000 });
  const compose = (...args: string[]) =>
    docker("compose", "-p", project, ...args);
  const config = async () =>
    JSON.parse(await compose("config", "--format", "json")).services;
  const settings = (files: string[], extra = "") =>
    writeFile(
      join(cwd, ".env"),
      [
        "COMPOSE_PATH_SEPARATOR=:",
        "COMPOSE_FILE=" + files.join(":"),
        "PORT=8080",
        "HOSTNAME=wrong",
        "CLIENT_IP_HEADER=wrong",
        extra,
        "",
      ].join("\n"),
    );
  // Keep the test image local even when exercising the documented pull command.
  const tag = "127.0.0.1:1/" + project + ":test";
  try {
    for (const name of ["compose.yml", external, overlay])
      await copyFile(name, join(cwd, name));
    await settings([external]);
    await assert.rejects(config, /DATABASE_URL/);
    await settings(["compose.yml", overlay]);
    await assert.rejects(config, /DOMAIN/);
    await settings(["compose.yml"], "DATABASE_URL=" + database);
    const baseline = (await config()).app;
    delete baseline.depends_on;
    // Both app services pass their own .env through to the container.
    baseline.environment.COMPOSE_FILE = external;
    await settings([external], "DATABASE_URL=" + database);
    const standalone = await config();
    assert.deepEqual(Object.keys(standalone), ["app"]);
    assert.deepEqual(standalone.app, baseline);
    for (const base of ["compose.yml", external]) {
      await settings(
        [base, overlay],
        "DOMAIN=localhost\nDATABASE_URL=" + database,
      );
      const { app, caddy } = await config();
      assert.equal(app.ports?.length ?? 0, 0);
      assert.equal(app.environment.APP_URL, "https://localhost");
      assert.equal(app.environment.CLIENT_IP_HEADER, "x-forwarded-for");
      assert.deepEqual(
        caddy.ports
          .map(
            (p: { published: string; protocol: string }) =>
              p.published + "/" + p.protocol,
          )
          .sort(),
        ["443/tcp", "443/udp", "80/tcp"],
      );
    }
    // The test proxy gets a private, ephemeral HTTPS port.
    await writeFile(
      join(cwd, "fixture.yml"),
      [
        "services:",
        "  caddy:",
        '    ports: !override ["127.0.0.1::443"]',
        "",
      ].join("\n"),
    );
    const appEnv = [
      "FEEDBACKLAND_IMAGE=" + tag,
      "DATABASE_URL=" + database,
      "DATABASE_SSL_CA='" + ca + "'",
    ];
    // Establish a working direct connection on a Docker-assigned loopback
    // port first. This also avoids probing any unrelated service on port 3000.
    await writeFile(
      join(cwd, "db-network.yml"),
      `networks:\n  default:\n    external: true\n    name: ${dbProject}_default\n`,
    );
    await settings(
      [external, "db-network.yml"],
      [...appEnv, "FEEDBACKLAND_PORT=127.0.0.1:0"].join("\n"),
    );
    await docker("image", "tag", image, tag);
    try {
      await compose("up", "-d", "--wait", "--wait-timeout", "120");
      const direct = await compose("port", "app", "3000");
      assert.match(direct, /^127\.0\.0\.1:\d+$/);
      const initial = await fetch(`http://${direct}/api/health`, {
        signal: AbortSignal.timeout(5000),
        headers: { Connection: "close" },
      });
      assert.equal(initial.status, 200);
      assert.equal((await initial.json()).status, "ok");
      await settings(
        [external, overlay, "db-network.yml", "fixture.yml"],
        [...appEnv, "DOMAIN=localhost", "FEEDBACKLAND_PORT=" + direct].join(
          "\n",
        ),
      );
      let trustedRoot: string | undefined;
      for (const refresh of [false, true]) {
        if (refresh) await compose("pull", "--ignore-pull-failures");
        await compose(
          "up",
          "-d",
          "--wait",
          "--wait-timeout",
          "120",
          ...(refresh ? ["--force-recreate"] : []),
        );
        const [app] = JSON.parse(
          await docker("inspect", await compose("ps", "-q", "app")),
        );
        assert.equal(app.Image, image);
        assert.equal(app.NetworkSettings.Ports["3000/tcp"]?.length ?? 0, 0);
        const socket = connect(Number(direct.split(":")[1]), "127.0.0.1");
        try {
          await assert.rejects(
            once(socket, "connect", { signal: AbortSignal.timeout(5000) }),
            { code: "ECONNREFUSED" },
          );
        } finally {
          socket.destroy();
        }
        const port = Number(
          (await compose("port", "caddy", "443")).split(":").at(-1),
        );
        const root = await eventually(
          () =>
            compose(
              "exec",
              "-T",
              "caddy",
              "cat",
              "/data/caddy/pki/authorities/local/root.crt",
            ),
          (v) => v.includes("BEGIN CERTIFICATE"),
          15000,
        );
        trustedRoot ??= root;
        assert.equal(root, trustedRoot, "Caddy lost its persistent state");
        await eventually(
          () => health(port, root),
          (status) => status === 200,
          20000,
        );
      }
    } finally {
      try {
        await compose("down", "--volumes");
      } finally {
        await docker("image", "rm", tag);
      }
    }
    return {
      externalDatabase: "verify-full",
      httpsBeforeAndAfterPull: true,
      appPortsPublished: 0,
      directConnection: "reachable before TLS, refused after both starts",
    };
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
}
