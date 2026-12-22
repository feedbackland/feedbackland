// Generate only the application and its private database. Platform-specific
// networking, secret generation and boot behavior are intentional overrides.
import assert from "node:assert/strict";
import {
  existsSync,
  readFileSync,
  writeFileSync,
  mkdirSync,
  readdirSync,
} from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { verifyRecord } from "../ci/check-release-record.mjs";
const yaml: {
  load: (s: string) => unknown;
  dump: (o: unknown, opts: object) => string;
} = createRequire(import.meta.url)("js-yaml");
const read = (path: string) => readFileSync(path, "utf8");
const manifest = JSON.parse(read("package.json"));
const version: string = manifest.version;
assert.match(version, /^1\.\d+\.\d+(-rc\.\d+)?$/);
const recordPath = "deploy/releases/" + version + ".json";
const record = existsSync(recordPath) ? JSON.parse(read(recordPath)) : null;
const digest =
  record && !version.includes("-rc.")
    ? verifyRecord(version, record, {
        schemaVersion: 2,
        mediaType: "application/vnd.oci.image.index.v1+json",
        manifests: record.children.flatMap(
          (child: { manifests: unknown[] }) => child.manifests,
        ),
      })
    : "PENDING_SIGNED_INDEX";

type Service = {
  image: string;
  environment: Record<string, string>;
  volumes: string[];
  ports?: string[];
  env_file?: unknown;
  restart: string;
  healthcheck: object;
  depends_on?: object;
};
const source = yaml.load(read("compose.yml")) as {
  services: Record<"db" | "app", Service>;
};
const { db, app } = source.services;
const repository = app.image.match(
  /^\$\{FEEDBACKLAND_IMAGE:-(ghcr\.io\/[\w-]+\/[\w-]+):1\}$/,
)?.[1];
assert(repository);
assert.equal(db.image, "pgvector/pgvector:pg18");
assert.equal(db.volumes.length, 1);
assert(!db.ports);
const data = db.volumes[0].split(":")[1];
assert.equal(data, "/var/lib/postgresql");
const port = Number(app.environment.PORT);
assert.equal(port, 3000);
const { DATABASE_URL: connection, ...runtime } = app.environment;
const database = db.environment.POSTGRES_DB;
assert.equal(
  connection,
  "${DATABASE_URL:-postgres://postgres:${POSTGRES_PASSWORD:-feedbackland}@db:5432/" +
    database +
    "}",
);
const image = repository + ":" + version + "@" + digest;
// Multi-architecture pg18 index. Revalidate both children on each refresh.
const pg =
  db.image +
  "@sha256:63e9cea029fb69c2afb405eadc3e39e40d0619028d7745d203c04fd3352d3f2d";
const repo = "https://github.com/feedbackland/feedbackland";
const icon =
  "https://raw.githubusercontent.com/feedbackland/feedbackland/server-v" +
  version +
  "/app/icon.svg";
const title = "Feedbackland";
const description =
  "Collect feedback, discuss ideas and track a public roadmap on your own server.";
const url = (password: string, host = "db") =>
  "postgres://postgres:" + password + "@" + host + ":5432/" + database;
const compose = (
  password: string,
  extra: Record<string, string> = {},
  mount = "db",
) => {
  const { env_file, ports, ...base } = app;
  assert(ports && env_file);
  return {
    services: {
      db: {
        ...db,
        image: pg,
        environment: { ...db.environment, POSTGRES_PASSWORD: password },
        volumes: [mount + ":" + data],
      },
      app: {
        ...base,
        image,
        environment: { ...runtime, DATABASE_URL: url(password), ...extra },
      },
    },
    ...(mount === "db" ? { volumes: { db: {} } } : {}),
  };
};
const generated: Record<string, Record<string, string>> = {};
const doc = (value: unknown) =>
  yaml.dump(value, {
    lineWidth: -1,
    noRefs: true,
    quotingType: '"',
    noCompatMode: true,
  });
const json = (value: unknown) => JSON.stringify(value, null, 2) + "\n";
const name = "feedbackland-board";
const instructions =
  "On a private network, copy the one-time setup code from the app logs. Complete setup before sharing the URL.";
const sourceIcon = read("app/icon.svg");
const common = { name: title, description };
const envMap = (values: Record<string, string>) =>
  Object.fromEntries(
    Object.entries(values).map(([key, value]) => [key, { default: value }]),
  );

// Store renderers
// Umbrel derives a distinct 64-hex dashboard password for this app.
// Never use the database seed as the board claim credential.
const home = compose(
  "${APP_SEED:?Missing app seed}",
  { SETUP_CODE: "${APP_PASSWORD:?Missing private app password}" },
  "${APP_DATA_DIR:?Missing app data directory}/data/postgres",
);
generated.umbrel = {
  "umbrel-app-store.yml": doc({
    id: "feedbackland",
    name: "Feedbackland Community",
  }),
  [name + "/umbrel-app.yml"]: doc({
    manifestVersion: "2.1.1",
    id: name,
    name: title,
    tagline: "Collect feedback on your own server",
    category: "productivity",
    version,
    port: 38214,
    description:
      description +
      " On a trusted network, use the app password shown in Umbrel as the one-time setup code. Choose a separate password for the board administrator.",
    developer: title,
    website: repo,
    submitter: title,
    submission: repo,
    repo,
    support: repo + "/issues",
    icon,
    dependencies: [],
    gallery: [],
    path: "",
    deterministicPassword: true,
    storage: { dataRoot: "data" },
    torOnly: false,
  }),
  [name + "/docker-compose.yml"]: doc({
    services: {
      app_proxy: {
        environment: {
          APP_HOST: name + "_app_1",
          APP_PORT: String(port),
          PROXY_AUTH_ADD: "false",
        },
      },
      ...home.services,
    },
  }),
};

// The CasaOS catalogue validates Compose without operator secrets. A missing
// or empty password must leave both the DB password and DATABASE_URL empty.
// PostgreSQL refuses fresh initialization and Feedbackland refuses boot.
const casa = compose(
  "${POSTGRES_PASSWORD:-}",
  {
    DATABASE_URL: "${POSTGRES_PASSWORD:+" + url("${POSTGRES_PASSWORD:-}") + "}",
  },
  "/DATA/AppData/feedbackland/postgres",
);
generated.casaos = {
  "docker-compose.yml": doc({
    name: "feedbackland",
    services: {
      ...casa.services,
      app: { ...casa.services.app, ports: ["38214:" + port] },
    },
    "x-casaos": {
      id: "com.feedbackland.board",
      version,
      main: "app",
      architectures: ["amd64", "arm64"],
      category: "Productivity",
      developer: title,
      author: title,
      icon,
      index: "/",
      port_map: "38214",
      scheme: "http",
      title: { en_us: title },
      tagline: { en_us: "Collect feedback on your own server" },
      description: { en_us: description + " " + instructions },
    },
  }),
};

generated.coolify = {
  "docker-compose.yml": doc(
    compose("${SERVICE_PASSWORD_POSTGRES}", {
      // Declare the internal port for routing, then use the paired public
      // origin for browser requests, cookies and provider callbacks.
      SERVICE_URL_APP_3000: "/",
      APP_URL: "${SERVICE_URL_APP}",
      SETUP_CODE: "${SERVICE_REALBASE64_32_SETUP}",
    }),
  ),
};

generated.dokploy = {
  "docker-compose.yml": doc(
    compose("${POSTGRES_PASSWORD}", {
      APP_URL: "${APP_URL}",
      SETUP_CODE: "${SETUP_CODE}",
    }),
  ),
  "template.toml": [
    "[variables]",
    'main_domain = "${domain}"',
    'database_password = "${hash:64}"',
    'setup_code = "${base64:32}"',
    "",
    "[config]",
    "mounts = []",
    "",
    "[[config.domains]]",
    'serviceName = "app"',
    "port = " + port,
    'host = "${main_domain}"',
    "",
    "[config.env]",
    'APP_URL = "https://${main_domain}"',
    'POSTGRES_PASSWORD = "${database_password}"',
    'SETUP_CODE = "${setup_code}"',
    "",
  ].join("\n"),
  "meta.json": json({
    id: "feedbackland",
    ...common,
    version: "v" + version,
    logo: "icon.svg",
    links: {
      github: repo,
      website: repo,
      docs: repo + "/blob/server-v" + version + "/SELFHOSTING.md",
    },
    tags: ["productivity", "feedback"],
  }),
  "icon.svg": sourceIcon,
};

// Easypanel's managed Postgres service cannot guarantee this exact
// vector-enabled image. Use a second app with a private named volume.
const appServiceName = {
  type: "string",
  title: "App service name",
  default: "feedbackland",
  pattern: "^[a-z][a-z0-9-]*$",
};
const databaseServiceName = {
  ...appServiceName,
  title: "Database service name",
  default: "feedbackland-db",
};
generated.easypanel = {
  "assets/logo.svg": sourceIcon,
  "meta.yaml": doc({
    ...common,
    instructions:
      "Copy SETUP_CODE privately from the application environment. Claim the board, then clear that variable.",
    changeLog: [
      { date: "2026-12-22", description: "Initial private test template" },
    ],
    links: [
      { label: "Source", url: repo },
      {
        label: "Self-hosting guide",
        url: repo + "/blob/server-v" + version + "/SELFHOSTING.md",
      },
    ],
    schema: {
      type: "object",
      required: ["appServiceName", "databaseServiceName"],
      properties: { appServiceName, databaseServiceName },
    },
  }),
  "index.ts": [
    "// Generated by scripts/gen-wrappers.ts. Do not edit by hand.",
    "type Input = { appServiceName: string; databaseServiceName: string };",
    "function secret() {",
    "  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(32));",
    '  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");',
    "}",
    "export function generate(input: Input) {",
    "  const { appServiceName, databaseServiceName } = input;",
    "  if (appServiceName === databaseServiceName ||",
    "      ![appServiceName, databaseServiceName].every((n) => /^[a-z][a-z0-9-]*$/.test(n)))",
    '    throw new Error("Provide two different service names");',
    "  const password = secret();",
    "  return { services: [",
    '    { type: "app" as const, data: {',
    "      serviceName: databaseServiceName,",
    '      source: { type: "image" as const, image: "' + pg + '" },',
    "      domains: [],",
    '      env: "POSTGRES_DB=' +
      database +
      '\\nPOSTGRES_PASSWORD=" + password,',
    '      mounts: [{ type: "volume" as const, name: "data", mountPath: "' +
      data +
      '" }],',
    "    } },",
    '    { type: "app" as const, data: {',
    "      serviceName: appServiceName,",
    '      source: { type: "image" as const, image: "' + image + '" },',
    '      domains: [{ host: "$(EASYPANEL_DOMAIN)", port: ' + port + " }],",
    "      env: [",
    ...Object.entries(runtime).map(
      ([k, v]) => '        "' + k + "=" + v + '",',
    ),
    '        "APP_URL=https://$(PRIMARY_DOMAIN)",',
    '        "SETUP_CODE=" + secret(),',
    '        "DATABASE_URL=postgres://postgres:" + password + "@$(PROJECT_NAME)_" + databaseServiceName + ":5432/' +
      database +
      '",',
    '      ].join("\\n"),',
    "    } },",
    "  ] };",
    "}",
    "",
  ].join("\n"),
};

generated.zeabur = {
  "template.yaml": doc({
    apiVersion: "zeabur.com/v1",
    kind: "Template",
    metadata: { name: title },
    spec: {
      description,
      icon,
      readme: instructions,
      variables: [
        {
          key: "PUBLIC_DOMAIN",
          type: "DOMAIN",
          name: "Board domain",
          description: "Choose a hostname for the board",
        },
      ],
      services: [
        {
          name: "PostgreSQL",
          template: "PREBUILT",
          spec: {
            source: { image: pg },
            // Zeabur forwards declared TCP ports publicly by default.
            ports: [{ id: "database", port: 5432, type: "TCP" }],
            portForwarding: { enabled: false },
            healthCheck: { type: "TCP", port: "database" },
            volumes: [{ id: "data", dir: data }],
            env: {
              POSTGRES_DB: { default: database },
              POSTGRES_PASSWORD: { default: "${PASSWORD}" },
              BOARD_DATABASE_URL: {
                default: url("${POSTGRES_PASSWORD}", "${CONTAINER_HOSTNAME}"),
                expose: true,
                readonly: true,
              },
            },
          },
        },
        {
          name: title,
          template: "PREBUILT",
          dependencies: ["PostgreSQL"],
          domainKey: "PUBLIC_DOMAIN",
          spec: {
            source: { image },
            ports: [{ id: "web", port, type: "HTTP" }],
            healthCheck: {
              type: "HTTP",
              port: "web",
              http: { path: "/api/health" },
            },
            env: envMap({
              ...runtime,
              DATABASE_URL: "${BOARD_DATABASE_URL}",
              APP_URL: "https://${PUBLIC_DOMAIN}",
            }),
          },
        },
      ],
    },
  }),
};

const capName = "$$cap_appname";
const capPassword = "$$cap_db_password";
const capSetup = "$$cap_setup_code";
// CapRover parses a serialized /pattern/flags string in the One-Click form.
const capHexPattern = "/^[a-fA-F0-9]{64}$/";
generated.caprover = {
  "feedbackland.yml": doc({
    captainVersion: 5,
    services: {
      [capName + "-db"]: {
        image: pg,
        volumes: [capName + "-db-data:" + data],
        environment: { POSTGRES_PASSWORD: capPassword, POSTGRES_DB: database },
        caproverExtra: { notExposeAsWebApp: "true" },
      },
      [capName]: {
        image,
        depends_on: [capName + "-db"],
        environment: {
          ...runtime,
          DATABASE_URL: url(capPassword, "srv-captain--" + capName + "-db"),
          APP_URL: "https://" + capName + ".$$cap_root_domain",
          SETUP_CODE: capSetup,
        },
        caproverExtra: { containerHttpPort: String(port) },
      },
    },
    caproverOneClickApp: {
      displayName: title,
      description,
      documentation: repo,
      variables: [
        {
          id: capPassword,
          label: "Database password",
          defaultValue: "$$cap_gen_random_hex(64)",
          validRegex: capHexPattern,
        },
        {
          id: capSetup,
          label: "One-time board setup code",
          defaultValue: "$$cap_gen_random_hex(64)",
          validRegex: capHexPattern,
        },
      ],
      instructions: {
        start: "Save the generated setup code privately before deploying.",
        end: "Enable HTTPS for the board before setup. Clear SETUP_CODE after claiming the board.",
      },
    },
  }),
};

const [mode, selected, ...invalid] = process.argv.slice(2);
assert(
  ["--check", "--write"].includes(mode) && !invalid.length,
  "Use --check or --write [store]",
);
assert(!selected || Object.hasOwn(generated, selected), "Unknown store");
for (const [store, files] of Object.entries(generated)) {
  if (selected && store !== selected) continue;
  const dir = join("deploy", store);
  if (mode === "--check") {
    const actual = readdirSync(dir, { recursive: true, withFileTypes: true })
      .filter((entry) => !entry.isDirectory())
      .map((entry) => join(entry.parentPath, entry.name));
    assert.deepEqual(
      actual.sort(),
      [...Object.keys(files), "REVIEW.md"]
        .map((file) => join(dir, file))
        .sort(),
      store + " contains missing or unexpected files",
    );
  }
  for (const [file, body] of Object.entries(files)) {
    const path = join(dir, file);
    if (mode === "--check")
      assert.equal(read(path), body, "Regenerate " + path);
    else {
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, body);
    }
  }
  console.log(store + " " + version + " " + digest + " " + mode);
}
