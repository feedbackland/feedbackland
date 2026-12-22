import "server-only";
import { expireInsights } from "../../queries/expire-insights";
import { randomBytes, timingSafeEqual } from "node:crypto";
import { Client } from "pg";
import {
  Kysely,
  PostgresAdapter,
  PostgresDialect,
  sql,
  type Transaction,
} from "kysely";
import { Migrator, type Migration } from "kysely/migration";
import type { DB } from "../../db/schema";
import { getPool } from "../../db/db";
import { locks, lock } from "../../db/locks";
import { migrations } from "../../db/migrations";
import { discoverVector, physicalVector } from "../../db/vector";
import { getConfig, neutraliseAuthEnv, validateCode } from "../config";
import { runtimeState } from "../runtime-state";
import { log, sqlstate } from "../log";
import {
  ensureAiSettingsRow,
  synchronizeAiEnvironment,
  renewConfigurationLease,
  replicaId,
  startConfigurationLease,
  configuration,
} from "../llm/settings-store";
import identity from "../build-identity.json";
import { BootError } from "./errors";

export class BootAdapter extends PostgresAdapter {
  async acquireMigrationLock() {}
  async releaseMigrationLock() {}
}
export class BootDialect extends PostgresDialect {
  createAdapter() {
    return new BootAdapter();
  }
}
async function waitForDatabase() {
  const options = getConfig().database();
  const endpoint = new URL(options.connectionString!);
  const deadline = Date.now() + 90_000;
  while (Date.now() < deadline) {
    const timeout = Math.max(1, Math.min(5000, deadline - Date.now()));
    const client = new Client({
      ...options,
      connectionTimeoutMillis: timeout,
      query_timeout: timeout,
    });
    client.on("error", () => {});
    try {
      await client.connect();
      const remaining = deadline - Date.now();
      if (remaining <= 0) break;
      const query = {
        text: "select 1",
        query_timeout: Math.min(5000, remaining),
      };
      await client.query(query);
      return;
    } catch {
      log("database.waiting", {
        host: endpoint.hostname,
        port: endpoint.port || "5432",
      });
    } finally {
      await client.end().catch(() => {});
    }
    await new Promise((resolve) =>
      setTimeout(resolve, Math.min(2000, Math.max(0, deadline - Date.now()))),
    );
  }
  throw new BootError(
    "database-wait",
    "Database did not become reachable within 90 seconds",
  );
}

/** Exported for the isolated failure/pooler harness; no runtime fixture switch. */
export async function migrateAndSeed(
  registry: Record<string, Migration> = migrations,
) {
  const config = getConfig();
  const state = runtimeState();
  const bootDb = new Kysely<DB>({
    dialect: new BootDialect({ pool: getPool() }),
  });
  try {
    return await bootDb.transaction().execute(async (trx) => {
      await sql`set local lock_timeout = '15min'`.execute(trx);
      await sql`set local statement_timeout = 0`.execute(trx);
      const attempt = await sql<{
        acquired: boolean;
      }>`select pg_try_advisory_xact_lock(${locks.boot.toString()}::bigint) as acquired`.execute(
        trx,
      );
      if (!attempt.rows[0].acquired) {
        log("boot.waiting-for-migration");
        const timer = setInterval(
          () => log("boot.waiting-for-migration"),
          30_000,
        );
        timer.unref();
        try {
          await lock(trx, locks.boot);
        } finally {
          clearInterval(timer);
        }
      }
      await sql`set local lock_timeout = '30s'`.execute(trx);
      // An upgraded database keeps its physical width until an explicit rebuild.
      // A newly requested width must not turn optional AI into a boot dependency.
      const existing = await physicalVector(trx);
      const metadata = await discoverVector(
        trx,
        existing?.dimensions ?? config.dimensions,
      );
      // Migrations need the observed type, before requests can run. Cleared on
      // rollback; the boot promise gates every Next request until publication.
      state.vector = metadata;
      const schemaResult = await sql<{
        schema: string;
      }>`select current_schema() as schema`.execute(trx);
      const schema = schemaResult.rows[0].schema;
      const tracking = await sql<{
        exists: boolean;
      }>`select to_regclass(quote_ident(current_schema()) || '.kysely_migration') is not null as exists`.execute(
        trx,
      );
      const applied = tracking.rows[0].exists
        ? (
            await sql<{
              name: string;
            }>`select name from ${sql.id(schema, "kysely_migration")}`.execute(
              trx,
            )
          ).rows
        : [];
      if (!tracking.rows[0].exists) {
        const existing = await sql<{
          count: number;
        }>`select count(*)::int as count from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname=current_schema() and c.relkind in ('r','p','v','m') and not exists(select 1 from pg_depend d where d.classid='pg_class'::regclass and d.objid=c.oid and d.deptype='e')`.execute(
          trx,
        );
        if (existing.rows[0].count)
          throw new BootError(
            "unexpected-schema",
            "This database has an unrecognized existing schema; use a fresh disposable database for tests or an empty database for a new installation.",
          );
      }
      const unknown = applied.filter(
        (row) => !Object.hasOwn(registry, row.name),
      );
      if (unknown.length) {
        // A newer additive schema contains every migration this image knows.
        // Never skip missing work on a divergent or partially restored ledger.
        const names = new Set(applied.map((row) => row.name));
        if (Object.keys(registry).some((name) => !names.has(name)))
          throw new BootError(
            "divergent-migrations",
            "The database has both missing and unknown migrations. Check the image version and restore from backup before starting.",
          );
        log(
          "boot.database-newer-than-image",
          { count: unknown.length, stage: "starting-without-migration" },
          "warn",
        );
      } else {
        const migrator = new Migrator({
          db: trx,
          migrationTableSchema: schema,
          provider: { getMigrations: async () => registry },
        });
        const result = await migrator.migrateToLatest();
        if (result.error) {
          log(
            "boot.migration-failed",
            {
              name: result.results?.find((row) => row.status === "Error")
                ?.migrationName,
              sqlstate: sqlstate(result.error),
            },
            "error",
          );
          throw result.error;
        }
        log("boot.migrations-complete", { count: result.results?.length ?? 0 });
      }
      const physical = await physicalVector(trx);
      if (!physical)
        log("ai.index-unavailable", { stage: "column-mismatch" }, "warn");
      const observed = physical ?? metadata;
      state.vector = observed;
      const seeded = await seed(
        trx,
        Object.hasOwn(registry, "0003_ai_dispatch"),
      );
      return { ...seeded, metadata: observed };
    });
  } catch (error) {
    delete state.vector;
    throw error;
  }
  // Never destroy bootDb: it shares the running application's pool.
}

async function seed(trx: Transaction<DB>, aiSchemaReady: boolean) {
  const config = getConfig();
  let settings = await trx
    .selectFrom("settings")
    .select(["id", "setupCompletedAt"])
    .where("id", "=", 1)
    .forUpdate()
    .executeTakeFirst();
  if (!settings) {
    const existingUser = await trx
      .selectFrom("user")
      .select("id")
      .limit(1)
      .executeTakeFirst();
    if (existingUser)
      throw new BootError(
        "settings-corrupt",
        "Settings are missing on a populated database; restore from backup",
      );
    settings = await trx
      .insertInto("settings")
      .values({ id: 1 })
      .returning(["id", "setupCompletedAt"])
      .executeTakeFirstOrThrow();
  }
  await trx
    .insertInto("instance_secret")
    .values({ id: 1 })
    .onConflict((c) => c.column("id").doNothing())
    .execute();
  await ensureAiSettingsRow(trx);
  await trx
    .insertInto("auth_runtime")
    .values({ id: 1 })
    .onConflict((c) => c.column("id").doNothing())
    .execute();
  const secret = await trx
    .selectFrom("instance_secret")
    .select(["authSecret", "setupCode", "setupCodeGenerated"])
    .where("id", "=", 1)
    .executeTakeFirstOrThrow();
  const authSecret =
    config.injectedAuthSecret ??
    secret.authSecret ??
    randomBytes(32).toString("base64url");
  if (!config.injectedAuthSecret && !secret.authSecret)
    await trx
      .updateTable("instance_secret")
      .set({ authSecret })
      .where("id", "=", 1)
      .execute();
  const aiAligned =
    aiSchemaReady && (await synchronizeAiEnvironment(trx, authSecret));
  if (aiAligned) await renewConfigurationLease(trx, replicaId());
  const setupComplete = settings.setupCompletedAt !== null;
  const injected = setupComplete
    ? undefined
    : validateCode("SETUP_CODE", config.setupCode);
  const setupCode = setupComplete
    ? null
    : (injected ?? secret.setupCode ?? randomBytes(32).toString("hex"));
  const setupCodeGenerated =
    !setupComplete &&
    !injected &&
    (!secret.setupCode || secret.setupCodeGenerated);
  await trx
    .updateTable("instance_secret")
    .set({ setupCode, setupCodeGenerated })
    .where("id", "=", 1)
    .execute();
  await expireInsights(trx);
  return {
    authSecret,
    aiAligned,
    setupComplete,
    generatedSetupCode: setupCodeGenerated ? setupCode : null,
  };
}
export async function verifySetupCode(input: string, executor?: Kysely<DB>) {
  const stored = await (
    executor ??
    new Kysely<DB>({ dialect: new PostgresDialect({ pool: getPool() }) })
  )
    .selectFrom("instance_secret")
    .select("setupCode")
    .where("id", "=", 1)
    .executeTakeFirst();
  const decode = (code: string) => {
    const trimmed = code.replace(/^[\x09-\x0d\x20]+|[\x09-\x0d\x20]+$/g, "");
    if (/^[a-fA-F0-9]{64}$/.test(trimmed)) return Buffer.from(trimmed, "hex");
    const bytes = Buffer.from(trimmed, "base64");
    return bytes.length === 32 && bytes.toString("base64") === trimmed
      ? bytes
      : null;
  };
  const a = decode(input),
    b = stored?.setupCode ? decode(stored.setupCode) : null;
  return !!a && !!b && a.length === b.length && timingSafeEqual(a, b);
}
export async function clearSetupCode(trx: Transaction<DB>) {
  await trx
    .updateTable("instance_secret")
    .set({ setupCode: null, setupCodeGenerated: false })
    .where("id", "=", 1)
    .execute();
}
export function boot() {
  const state = runtimeState();
  return (state.boot ??= (async () => {
    neutraliseAuthEnv();
    getConfig().database();
    await waitForDatabase();
    const result = await migrateAndSeed();
    state.authSecret = result.authSecret;
    state.setupComplete = result.setupComplete;
    state.vector = result.metadata;
    state.booted = true;
    const { startAuthDiscovery } = await import("../auth/discovery");
    await startAuthDiscovery();
    log("boot.ready", {
      version: identity.version,
      dimensions: result.metadata.dimensions,
    });
    const config = getConfig();
    const endpoint = new URL(config.database().connectionString!);
    log("boot.database", {
      host: endpoint.hostname,
      port: endpoint.port || "5432",
      version: result.metadata.version,
      name: result.metadata.schema,
      dimensions: result.metadata.dimensions,
    });
    if (config.appUrl) {
      const origin = new URL(config.appUrl);
      log("boot.app-url", {
        name: config.appUrlSource,
        host: origin.host,
        stage: origin.protocol.slice(0, -1),
      });
    } else log("boot.app-url-inferred-social-mail-disabled");
    if (config.recoveryCode) log("boot.recovery-enabled", {}, "warn");
    const { smtpEnabled } = await import("../mail");
    log("boot.smtp", { stage: smtpEnabled() ? "on" : "off" });
    if (
      config.appUrl?.startsWith("https:") &&
      Object.values(config.social).some(
        (provider) => provider.clientId && provider.clientSecret,
      )
    ) {
      const { authStatus } = await import("../auth/discovery");
      const status = await authStatus();
      for (const provider of status.providers) {
        log("boot.sign-in-provider", {
          name: provider.id,
          stage: provider.enabled
            ? "enabled"
            : provider.reason === "discovery failed"
              ? "discovery-failed"
              : provider.reason === "discovery in progress"
                ? "discovering"
                : "disabled",
        });
        // Only the validated, credential-free app origin and fixed path. Never
        // print issuer metadata, client secrets, provider tokens or profile data.
        if (provider.callbackUrl)
          console.info(
            `Sign-in callback (${provider.id}): ${provider.callbackUrl}`,
          );
      }
    }
    log("boot.client-ip", {
      name: config.clientIpHeader,
      count: config.trustedProxies.length,
    });
    log("boot.image-storage", {
      stage:
        config.maxPendingImageBytes === 0n || config.maxImageStorageBytes === 0n
          ? "disabled"
          : "enabled",
      count: config.maxImageBytes,
    });
    startConfigurationLease();
    if (result.aiAligned && config.llm.valid && !(await configuration()).apiKey)
      console.info(
        "AI: off — turn it on in Settings → AI (/admin/settings/ai)",
      );
    log("boot.ai-foundations", {
      stage: !config.llm.valid
        ? "invalid-configuration"
        : result.aiAligned
          ? "ready"
          : "CONFIGURATION_DIVERGED",
    });
    // An internally generated code is deliberately printed only in the private
    // startup log. Injected setup/auth/recovery values are never logged.
    if (result.generatedSetupCode)
      console.info(`Setup code (keep private): ${result.generatedSetupCode}`);
    const { startHousekeeping } = await import("../housekeeping");
    startHousekeeping();
    const { startMaintenance } = await import("../jobs/maintenance");
    startMaintenance();
  })());
}
