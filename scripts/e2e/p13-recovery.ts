import assert from "node:assert/strict";
import { copyFile, mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { command } from "./run";

// Exercise the real transport script with an isolated destination and failed
// copy/checksum commands. No SSH agent, network or host config is involved.
async function failedCopies(cwd: string, bundle: string, bytes: Buffer) {
  const bin = join(cwd, "transport");
  await mkdir(bin, { mode: 0o700 });
  const previous = join(bin, "previous.tar.age");
  await writeFile(previous, bytes);
  await writeFile(
    join(bin, "ssh"),
    `#!/bin/bash
set -eu
case "$*" in
  *mkdir*) exit 0 ;;
  *sha256sum*) echo "invalid  -" ;;
  *) touch "$DEST/published"; exit 1 ;;
esac
`,
    { mode: 0o700 },
  );
  await writeFile(
    join(bin, "scp"),
    `#!/bin/bash
set -eu
printf partial > "$DEST/bundle.partial"
if [[ "$FAIL" == copy ]]; then echo "interrupted copy" >&2; exit 1; fi
`,
    { mode: 0o700 },
  );
  for (const fail of ["copy", "checksum"]) {
    await assert.rejects(
      command("bash", ["scripts/ops/copy-recovery.sh", bundle, "fixture"], {
        env: { PATH: bin + ":" + process.env.PATH, DEST: bin, FAIL: fail },
      }),
      fail === "copy" ? /interrupted copy/ : /Remote checksum mismatch/,
    );
    await assert.rejects(stat(join(bin, "published")), { code: "ENOENT" });
    assert(bytes.equals(await readFile(previous)));
  }
}

// Only the explicitly invoked operator drill provides a transport. Nothing
// outside the harness gets a plaintext dump, recovery identity or inventory.
export type RecoveryCopy = (
  ciphertext: Buffer,
  snapshotAt: number,
) => Promise<Buffer>;

export async function retrieveCopy(
  encrypted: Buffer,
  copy: RecoveryCopy,
  snapshotAt: number,
) {
  const hash = (b: Buffer) => createHash("sha256").update(b).digest("hex");
  assert(
    encrypted.subarray(0, 22).toString() === "age-encryption.org/v1\n",
    "Expected an age bundle",
  );
  assert(
    Number.isSafeInteger(snapshotAt) &&
      snapshotAt > 0 &&
      snapshotAt <= Date.now(),
  );
  const expected = hash(encrypted);
  const result = await copy(encrypted, snapshotAt);
  assert(
    result !== encrypted && hash(result) === expected,
    "Recovery copy mismatch",
  );
  return result;
}

// Keep the default cumulative check local, including all failure injections.
export async function recoverBundle(
  cwd: string,
  dump: string,
  checksum: string,
  source: string,
  contents: string,
  image: string,
  version: string,
  secret: string,
  integrations: Record<string, string> = {},
  transfer?: { copy: RecoveryCopy; snapshotAt: number },
) {
  const snapshot = join(cwd, "snapshot");
  const inventory = join(cwd, "inventory");
  const restore = join(cwd, "restore");
  const identity = join(cwd, "identity");
  for (const dir of [snapshot, inventory, restore])
    await mkdir(dir, { mode: 0o700 });
  const put = (file: string, value: string) =>
    writeFile(file, value, { mode: 0o600 });
  await copyFile(dump, join(snapshot, "feedbackland.dump"));
  await put(join(snapshot, "source.json"), source);
  await put(join(snapshot, "contents.txt"), contents);
  const digest = join(snapshot, "sha256.txt");
  await put(digest, checksum + "  feedbackland.dump\n");

  await command("age-keygen", ["-o", identity]);
  const recipient = await command("age-keygen", ["-y", identity]);
  const manifest = join(inventory, "inventory.json");
  const config = {
    appVersion: version,
    appImage: image,
    authSecretSource: "injected",
    domainAndIntegrations:
      "Isolated fixture. Only local identity and mail providers allowed.",
    environment: { ...integrations, BETTER_AUTH_SECRET: secret },
  };
  const pack = () =>
    command("bash", [
      "scripts/ops/pack-recovery.sh",
      snapshot,
      inventory,
      recipient,
    ]);
  for (const key of ["SETUP_CODE", "RECOVERY_CODE"]) {
    await put(
      manifest,
      JSON.stringify({
        ...config,
        environment: { ...config.environment, [key]: "excluded" },
      }),
    );
    await assert.rejects(pack(), /Invalid recovery inventory/);
  }
  await put(manifest, JSON.stringify(config));
  const bundle = await pack();
  assert.equal((await stat(bundle)).mode & 0o777, 0o600);
  const encrypted = await readFile(bundle);
  assert(!encrypted.includes(secret));
  await failedCopies(cwd, bundle, encrypted);
  await put(digest, "0".repeat(64) + "  feedbackland.dump\n");
  await assert.rejects(pack(), /checksum check failed/);
  assert(encrypted.equals(await readFile(bundle)));

  let input = bundle;
  if (transfer) {
    input = join(restore, "retrieved.tar.age");
    const bytes = await retrieveCopy(
      encrypted,
      transfer.copy,
      transfer.snapshotAt,
    );
    await writeFile(input, bytes, { mode: 0o600, flag: "wx" });
  }
  const decrypted = join(restore, "bundle.tar");
  await command("age", ["-d", "-i", identity, "-o", decrypted, input]);
  await command("tar", ["-xf", decrypted, "-C", restore]);
  await command("sha256sum", ["--status", "-c", "sha256.txt"], {
    cwd: restore,
  });
  const saved = JSON.parse(
    await readFile(join(restore, "inventory.json"), "utf8"),
  );
  assert(saved.appImage === image && saved.appVersion === version);
  // Do not embed the inventory or password in an assertion diff.
  assert(
    JSON.stringify(saved.environment) === JSON.stringify(config.environment),
  );
  assert.equal(await readFile(join(restore, "source.json"), "utf8"), source);
  return {
    dump: join(restore, "feedbackland.dump"),
    auth: saved.environment.BETTER_AUTH_SECRET as string,
    environment: saved.environment as Record<string, string>,
  };
}
