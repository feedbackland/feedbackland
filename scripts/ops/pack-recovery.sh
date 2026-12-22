#!/usr/bin/env bash
# Run only on a trusted Linux operator host, outside the app container.
set -euo pipefail
umask 077
if [[ $# != 3 ]]; then
  echo 'Usage: bash scripts/ops/pack-recovery.sh ARCHIVE PRIVATE_INVENTORY_DIR AGE_RECIPIENT' >&2
  exit 2
fi
archive=$(realpath -e -- "$1")
inventory=$(realpath -e -- "$2")
recipient=$3
for dir in "$archive" "$inventory"; do
  [[ -d "$dir" && -O "$dir" && $(stat -c %a "$dir") == 700 ]] ||
    { echo "Use a private directory (mode 0700)." >&2; exit 1; }
done
for file in "$archive"/{feedbackland.dump,sha256.txt,source.json,contents.txt} "$inventory/inventory.json"; do
  [[ -s "$file" && -f "$file" && ! -L "$file" && -O "$file" && $(stat -c %a "$file") == 600 ]] ||
    { echo "Expected a private regular file (mode 0600)." >&2; exit 1; }
done
(
  cd "$archive" &&
    [[ $(<sha256.txt) =~ ^[0-9a-f]{64}'  feedbackland.dump'$ ]] &&
    sha256sum --status -c sha256.txt
) || { echo "Archive checksum check failed." >&2; exit 1; }
# Never include a parser error with a fragment of a secret in operator logs.
node - "$inventory/inventory.json" "$archive/source.json" <<'NODE'
const fs = require("node:fs");
const check = value => { if (!value) throw Error(); };
try {
  const read = i => JSON.parse(fs.readFileSync(process.argv[i], "utf8"), (key, value) => {
    check(!/^(SETUP_CODE|RECOVERY_CODE)$/i.test(key));
    return value;
  });
  const inventory = read(2);
  const source = read(3);
  const {environment, authSecretSource} = inventory;
  check(source.postgresVersion && source.vectorVersion && source.vectorSchema && source.setupAt);
  check(inventory.appVersion && inventory.appImage && inventory.domainAndIntegrations);
  check(environment && typeof environment === "object" && !Array.isArray(environment));
  check(["database", "injected"].includes(authSecretSource));
  check(authSecretSource === "injected"
    ? typeof environment.BETTER_AUTH_SECRET === "string" && environment.BETTER_AUTH_SECRET.length
    : !Object.hasOwn(environment, "BETTER_AUTH_SECRET"));
} catch {
  console.error("Invalid recovery inventory. Check version, auth source and excluded codes.");
  process.exitCode = 1;
}
NODE

# Publish only after both tar and age have succeeded. Each attempt owns a
# unique directory and never overwrites an earlier encrypted recovery point.
dir=$(mktemp -d "$archive/recovery-$(date -u +%Y%m%dT%H%M%SZ)-XXXXXXXX")
name=$(basename "$dir").tar.age
tar -cf - -C "$archive" feedbackland.dump sha256.txt source.json contents.txt \
  -C "$inventory" inventory.json | age -r "$recipient" -o "$dir/bundle.partial"
mv -T "$dir/bundle.partial" "$dir/$name"
(cd "$dir" && sha256sum "$name" > "$name.sha256")
printf '%s\n' "$dir/$name"
