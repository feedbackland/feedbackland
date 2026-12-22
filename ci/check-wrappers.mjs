// Validate the real committed files without pulling images or starting services.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { load, dump } from "js-yaml";
import { generate } from "../deploy/easypanel/index.ts";

const read = (file) => readFileSync("deploy/" + file, "utf8");
const doc = (file) => load(read(file));
const { version } = JSON.parse(readFileSync("package.json", "utf8"));
const privatePassword = randomBytes(32).toString("hex");
const dashboardPassword = randomBytes(32).toString("hex");
const setup = randomBytes(32).toString("base64");
const origin = "https://board.example";
const appImages = new Set(),
  dbImages = new Set();
function images(app, db) {
  appImages.add(app);
  dbImages.add(db);
  assert(app.startsWith("ghcr.io/feedbackland/feedbackland:" + version + "@"));
  assert.match(app, /@(?:PENDING_SIGNED_INDEX|sha256:[0-9a-f]{64})$/);
  if (version.includes("-rc.")) assert(app.endsWith("@PENDING_SIGNED_INDEX"));
  assert.match(db, /^pgvector\/pgvector:pg18@sha256:[0-9a-f]{64}$/);
}
function config(input, variables = {}) {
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
        env: {
          PATH: process.env.PATH,
          HOME: process.env.HOME,
          APP_SEED: privatePassword,
          APP_PASSWORD: dashboardPassword,
          APP_DATA_DIR: "/tmp/board",
          POSTGRES_PASSWORD: privatePassword,
          APP_URL: origin,
          SETUP_CODE: setup,
          SERVICE_URL_APP_3000: origin + ":3000",
          SERVICE_URL_APP: origin,
          SERVICE_PASSWORD_POSTGRES: privatePassword,
          SERVICE_REALBASE64_32_SETUP: setup,
          ...variables,
        },
        encoding: "utf8",
      },
    ),
  );
}
const umbrel = doc("umbrel/feedbackland-board/docker-compose.yml");
const manifest = doc("umbrel/feedbackland-board/umbrel-app.yml");
assert.equal(manifest.id, doc("umbrel/umbrel-app-store.yml").id + "-board");
assert.equal(manifest.manifestVersion, "2.1.1");
assert.equal(manifest.deterministicPassword, true);
assert(!Object.hasOwn(manifest, "defaultPassword"));
assert.deepEqual(manifest.storage, { dataRoot: "data" });
assert(
  umbrel.services.app.environment.SETUP_CODE.startsWith("${APP_PASSWORD:?"),
);
assert.deepEqual(umbrel.services.app_proxy.environment, {
  APP_HOST: "feedbackland-board_app_1",
  APP_PORT: "3000",
  PROXY_AUTH_ADD: "false",
});
// Umbrel injects the proxy implementation when importing a store.
delete umbrel.services.app_proxy;
const casa = doc("casaos/docker-compose.yml");
assert.equal(casa.name, "feedbackland");
assert.equal(casa["x-casaos"].id, "com.feedbackland.board");
assert.equal(casa["x-casaos"].version, version);
assert.equal(casa["x-casaos"].main, "app");
assert.equal(casa["x-casaos"].port_map, "38214");
for (const missing of [undefined, ""]) {
  const { db, app } = config(casa, { POSTGRES_PASSWORD: missing }).services;
  assert.equal(db.environment.POSTGRES_PASSWORD, "");
  assert(!Object.hasOwn(db.environment, "POSTGRES_HOST_AUTH_METHOD"));
  assert.equal(app.environment.DATABASE_URL, "");
}
for (const [store, template] of Object.entries({
  umbrel,
  casa,
  coolify: doc("coolify/docker-compose.yml"),
  dokploy: doc("dokploy/docker-compose.yml"),
})) {
  const { app, db } = config(template).services;
  if (store === "coolify") {
    assert.equal(template.services.app.environment.SERVICE_URL_APP_3000, "/");
    assert.equal(
      template.services.app.environment.APP_URL,
      "${SERVICE_URL_APP}",
    );
    assert.equal(new URL(app.environment.APP_URL).port, "");
  }
  images(app.image, db.image);
  assert(!db.ports);
  assert.equal(!!app.ports, store === "casa");
  assert.equal(db.volumes[0].target, "/var/lib/postgresql");
  assert.equal(db.environment.POSTGRES_PASSWORD, privatePassword);
  assert.equal(
    app.environment.DATABASE_URL,
    "postgres://postgres:" + privatePassword + "@db:5432/feedbackland",
  );
  assert.equal(app.environment.PORT, "3000");
  assert.equal(app.read_only, true);
  assert.equal(app.depends_on.db.condition, "service_healthy");
  if (["coolify", "dokploy"].includes(store)) {
    assert.equal(app.environment.SETUP_CODE, setup);
    assert.equal(app.environment.APP_URL, origin);
  } else if (store === "umbrel") {
    assert.equal(db.volumes[0].source, "/tmp/board/data/postgres");
    assert.equal(app.environment.SETUP_CODE, dashboardPassword);
    assert.notEqual(
      app.environment.SETUP_CODE,
      db.environment.POSTGRES_PASSWORD,
    );
    assert(!Object.hasOwn(db.environment, "SETUP_CODE"));
    assert(!app.environment.DATABASE_URL.includes(dashboardPassword));
  } else assert.equal(app.environment.SETUP_CODE, undefined);
}
const dokploy = JSON.parse(
  execFileSync(
    "python3",
    [
      "-c",
      "import json,sys,tomllib; print(json.dumps(tomllib.loads(sys.stdin.read())))",
    ],
    { input: read("dokploy/template.toml"), encoding: "utf8" },
  ),
);
assert.equal(dokploy.variables.setup_code, "${base64:32}");
assert.equal(dokploy.variables.database_password, "${hash:64}");
assert.deepEqual(dokploy.config.env, {
  APP_URL: "https://${main_domain}",
  POSTGRES_PASSWORD: "${database_password}",
  SETUP_CODE: "${setup_code}",
});
assert.equal(dokploy.config.domains[0].serviceName, "app");
assert.equal(dokploy.config.domains[0].port, 3000);
assert.equal(JSON.parse(read("dokploy/meta.json")).id, "feedbackland");

const easy = doc("easypanel/meta.yaml");
const defaults = easy.schema.properties;
assert.equal(
  read("easypanel/assets/logo.svg"),
  readFileSync("app/icon.svg", "utf8"),
);
assert(
  easy.links.some(({ url }) =>
    url.endsWith("/server-v" + version + "/SELFHOSTING.md"),
  ),
);
const input = Object.fromEntries(
  Object.entries(defaults).map(([k, v]) => [k, v.default]),
);
const generated = new Set();
for (let i = 0; i < 2; i++) {
  const names =
    i === 0
      ? input
      : {
          appServiceName: "public-board",
          databaseServiceName: "board-storage",
        };
  const [db, app] = generate(names).services.map((s) => s.data);
  images(app.source.image, db.source.image);
  assert.equal(app.serviceName, names.appServiceName);
  assert.equal(db.serviceName, names.databaseServiceName);
  assert.deepEqual(db.domains, []);
  assert.deepEqual(db.mounts, [
    { type: "volume", name: "data", mountPath: "/var/lib/postgresql" },
  ]);
  assert.deepEqual(app.domains, [{ host: "$(EASYPANEL_DOMAIN)", port: 3000 }]);
  assert.deepEqual(
    app.env.split("\n").filter((line) => line.startsWith("APP_URL=")),
    ["APP_URL=https://$(PRIMARY_DOMAIN)"],
  );
  const password = db.env.match(/POSTGRES_PASSWORD=([a-f0-9]{64})$/)[1];
  assert(
    app.env.includes(
      "postgres://postgres:" +
        password +
        "@$(PROJECT_NAME)_" +
        db.serviceName +
        ":5432/feedbackland",
    ),
  );
  generated.add(password);
  generated.add(app.env.match(/^SETUP_CODE=([a-f0-9]{64})$/m)[1]);
}
assert.equal(generated.size, 4);
assert.throws(() =>
  generate({ ...input, databaseServiceName: input.appServiceName }),
);
assert.throws(() => generate({ ...input, databaseServiceName: "bad\nname" }));

const zeabur = doc("zeabur/template.yaml");
const [db, app] = zeabur.spec.services;
images(app.spec.source.image, db.spec.source.image);
assert.deepEqual(app.dependencies, [db.name]);
assert.equal(app.domainKey, zeabur.spec.variables[0].key);
assert.deepEqual(app.spec.ports, [{ id: "web", port: 3000, type: "HTTP" }]);
assert.deepEqual(app.spec.healthCheck, {
  type: "HTTP",
  port: "web",
  http: { path: "/api/health" },
});
assert.equal(app.spec.env.APP_URL.default, "https://${PUBLIC_DOMAIN}");
assert(!db.domainKey);
assert.deepEqual(db.spec.ports, [{ id: "database", port: 5432, type: "TCP" }]);
assert.deepEqual(db.spec.portForwarding, { enabled: false });
assert.deepEqual(db.spec.healthCheck, { type: "TCP", port: "database" });
assert.equal(db.spec.volumes[0].dir, "/var/lib/postgresql");
assert.equal(app.spec.env.DATABASE_URL.default, "${BOARD_DATABASE_URL}");
assert.deepEqual(db.spec.env.POSTGRES_PASSWORD, { default: "${PASSWORD}" });
assert.deepEqual(db.spec.env.BOARD_DATABASE_URL, {
  default:
    "postgres://postgres:${POSTGRES_PASSWORD}@${CONTAINER_HOSTNAME}:5432/feedbackland",
  expose: true,
  readonly: true,
});

const cap = doc("caprover/feedbackland.yml");
const web = cap.services["$$cap_appname"];
const postgres = cap.services["$$cap_appname-db"];
images(web.image, postgres.image);
assert.equal(postgres.caproverExtra.notExposeAsWebApp, "true");
assert.equal(web.caproverExtra.containerHttpPort, "3000");
for (const key of [
  "healthcheck",
  "env_file",
  "tmpfs",
  "read_only",
  "cap_drop",
  "ports",
])
  for (const service of [web, postgres]) assert(!Object.hasOwn(service, key));
assert.match(
  web.environment.DATABASE_URL,
  /srv-captain--\$\$cap_appname-db:5432/,
);
assert.equal(web.environment.SETUP_CODE, "$$cap_setup_code");
assert.equal(cap.captainVersion, 5);
assert.equal(postgres.environment.POSTGRES_PASSWORD, "$$cap_db_password");
const capVariables = cap.caproverOneClickApp.variables;
assert.deepEqual(capVariables.map((v) => v.id).sort(), [
  "$$cap_db_password",
  "$$cap_setup_code",
]);
for (const variable of capVariables) {
  assert.equal(variable.defaultValue, "$$cap_gen_random_hex(64)");
  // Match the dashboard's serialized regex format. A bare source string
  // looks correct to new RegExp() but the One-Click form rejects it.
  const parts = /^\/(.*)\/([a-z]*)$/.exec(variable.validRegex);
  assert(parts, "CapRover needs slash-delimited validation");
  const pattern = new RegExp(parts[1], parts[2]);
  const hex = randomBytes(32).toString("hex");
  for (const valid of [hex, hex.toUpperCase(), hex.slice(0, 56) + "0a9AbFcE"])
    assert(pattern.test(valid));
  for (const invalid of ["", hex.slice(1), hex + "0", "z".repeat(64), setup])
    assert(!pattern.test(invalid));
}
assert.equal(appImages.size, 1);
assert.equal(dbImages.size, 1);
console.log(
  "PASS seven generated store contracts, private PostgreSQL and per-install secrets",
);
