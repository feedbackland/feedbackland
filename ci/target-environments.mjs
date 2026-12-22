// Private, disposable inputs for the native image rehearsal. These substitutions
// model dashboard outputs. They cannot verify a provider's actual generator.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomBytes, randomInt } from "node:crypto";
import { readFileSync } from "node:fs";
import { dump, load } from "js-yaml";
import { generate } from "../deploy/easypanel/index.ts";

const read = (file) => readFileSync("deploy/" + file, "utf8");
const doc = (file) => load(read(file));
const hex = () => randomBytes(32).toString("hex");
function base64() {
  // Always cover URL-reserved characters and canonical padding.
  let value;
  do value = randomBytes(32).toString("base64");
  while (!/[+/]/.test(value));
  return value;
}

export function composeConfig(input, variables) {
  return JSON.parse(
    execFileSync(
      "docker",
      [
        "compose",
        "--project-name",
        "store-verification",
        "--env-file",
        "/dev/null",
        "-f",
        "-",
        "config",
        "--format",
        "json",
      ],
      {
        input: dump(input, { noRefs: true }),
        env: { PATH: process.env.PATH, HOME: process.env.HOME, ...variables },
        encoding: "utf8",
      },
    ),
  );
}

function lines(text) {
  const values = {};
  for (const line of text.trim().split("\n")) {
    const split = line.indexOf("=");
    const name = line.slice(0, split);
    assert(
      split > 0 && /^[A-Z_0-9]+$/.test(name) && !Object.hasOwn(values, name),
    );
    values[name] = line.slice(split + 1);
  }
  return values;
}

function replace(mapping, values) {
  return Object.fromEntries(
    Object.entries(mapping).map(([name, value]) => {
      for (const [key, sub] of Object.entries(values))
        value = value.replaceAll(key, () => sub);
      assert(!value.includes("$"), "Unresolved variable in " + name);
      return [name, value];
    }),
  );
}

export function targetEnvironments(base) {
  const host = new URL(base).host;
  const domain = host.slice("board.".length);
  assert(host.startsWith("board."));
  const targets = [];
  const add = (name, app, db, alias = "db") => {
    assert(db.POSTGRES_DB === "feedbackland");
    assert(
      app.DATABASE_URL ===
        "postgres://postgres:" +
          db.POSTGRES_PASSWORD +
          "@" +
          alias +
          ":5432/feedbackland",
      "Private connection mismatch on " + name,
    );
    assert(!app.APP_URL || app.APP_URL === base);
    targets.push({ name, app, db, alias });
  };
  const umbrel = doc("umbrel/feedbackland-board/docker-compose.yml");
  delete umbrel.services.app_proxy;
  const pg = umbrel.services.db.image;
  assert.match(pg, /^pgvector\/pgvector:pg18@sha256:[a-f0-9]{64}$/);
  for (const [name, template, env] of [
    [
      "umbrel",
      umbrel,
      { APP_SEED: hex(), APP_PASSWORD: hex(), APP_DATA_DIR: "/tmp/board" },
    ],
    ["casaos", doc("casaos/docker-compose.yml"), { POSTGRES_PASSWORD: hex() }],
    [
      "coolify",
      doc("coolify/docker-compose.yml"),
      {
        SERVICE_URL_APP: base,
        SERVICE_REALBASE64_32_SETUP: base64(),
        SERVICE_PASSWORD_POSTGRES: hex(),
      },
    ],
    [
      "dokploy",
      doc("dokploy/docker-compose.yml"),
      { APP_URL: base, SETUP_CODE: base64(), POSTGRES_PASSWORD: hex() },
    ],
  ]) {
    const { app, db } = composeConfig(template, env).services;
    assert.equal(db.image, pg);
    add(name, app.environment, db.environment);
  }

  const [storage, board] = generate({
    appServiceName: "board",
    databaseServiceName: "storage",
  }).services.map((s) => s.data);
  add(
    "easypanel",
    replace(lines(board.env), {
      "$(PRIMARY_DOMAIN)": host,
      "$(PROJECT_NAME)": "fixture",
    }),
    lines(storage.env),
    "fixture_storage",
  );

  const cap = doc("caprover/feedbackland.yml");
  const substitutions = {
    $$cap_appname: "board",
    $$cap_root_domain: domain,
    $$cap_db_password: hex(),
    $$cap_setup_code: hex(),
  };
  add(
    "caprover",
    replace(cap.services["$$cap_appname"].environment, substitutions),
    replace(cap.services["$$cap_appname-db"].environment, substitutions),
    "srv-captain--board-db",
  );

  const [postgres, web] = doc("zeabur/template.yaml").spec.services;
  const defaults = (service) =>
    Object.fromEntries(
      Object.entries(service.spec.env).map(([k, v]) => [k, v.default]),
    );
  const generated = hex();
  const db = replace(defaults(postgres), {
    "${POSTGRES_PASSWORD}": generated,
    "${PASSWORD}": generated,
    "${CONTAINER_HOSTNAME}": "db",
  });
  add(
    "zeabur",
    replace(defaults(web), {
      "${PUBLIC_DOMAIN}": host,
      "${BOARD_DATABASE_URL}": db.BOARD_DATABASE_URL,
    }),
    db,
  );

  const injected = { POSTGRES_DB: "feedbackland", POSTGRES_PASSWORD: hex() };
  const render = { RENDER_EXTERNAL_URL: base };
  for (const v of doc("render-rc.yaml").services[0].envVars)
    render[v.key] = v.generateValue
      ? base64()
      : v.fromDatabase
        ? "postgres://postgres:" +
          injected.POSTGRES_PASSWORD +
          "@db:5432/feedbackland"
        : v.value;
  add("render", render, injected);

  const [database, service] = Array.from(
    read("railway/TEMPLATE.md").matchAll(/```dotenv\n([^`]*)```/g),
    ([, body]) =>
      lines(
        body.replace(
          /\$\{\{secret\((32|64), "([a-zA-Z0-9]+)"\)\}\}/g,
          (_, n, alphabet) =>
            Array.from(
              { length: Number(n) },
              () => alphabet[randomInt(alphabet.length)],
            ).join(""),
        ),
      ),
  );
  add(
    "railway",
    replace(service, {
      "${{postgres.POSTGRES_PASSWORD}}": database.POSTGRES_PASSWORD,
      "${{postgres.RAILWAY_PRIVATE_DOMAIN}}": "db",
      "${{RAILWAY_PUBLIC_DOMAIN}}": host,
    }),
    database,
  );
  assert.equal(targets.length, 9);
  const credentials = targets.flatMap(({ app, db }) =>
    [db.POSTGRES_PASSWORD, app.SETUP_CODE, app.BETTER_AUTH_SECRET].filter(
      Boolean,
    ),
  );
  assert.equal(credentials.length, 18);
  assert.equal(new Set(credentials).size, credentials.length);
  return { pg, targets };
}
