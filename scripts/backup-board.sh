#!/bin/sh
# Run from the board checkout, using the same Compose file(s) as the operator.
set -eu
umask 077
if [ "$#" -ne 4 ]; then
  echo 'Usage: sh scripts/backup-board.sh compose PROJECT BOARD_TITLE DIRECTORY | service SERVICE BOARD_TITLE DIRECTORY' >&2
  exit 2
fi
mode=$1
source_name=$2
board=$3
parent=$(CDPATH= cd -P "$4" && pwd -P)
case "$mode" in
  compose)
    # Inspect only the connection coordinates inside the selected app. Credentials
    # never cross into the host shell or the container command's arguments.
    coordinates=$(docker compose -p "$source_name" exec -T app node -e '
      let url;
      try { url = new URL(process.env.DATABASE_URL); }
      catch { console.error("The selected app has no usable database URL."); process.exit(1); }
      const name = decodeURIComponent(url.pathname.slice(1));
      if (!["postgres:", "postgresql:"].includes(url.protocol) ||
          !["db", "db-next"].includes(url.hostname) || (url.port && url.port !== "5432") ||
          url.search || url.hash || !/^[a-zA-Z0-9_-]+$/.test(name)) {
        console.error("Use a private libpq service for this app database.");
        process.exit(1);
      }
      const {Client} = require("pg");
      const client = new Client({connectionString:url.href});
      (async () => {
        await client.connect();
        const {rows:[row]} = await client.query("select current_schema() as schema");
        if (!row.schema || /[\r\n]/.test(row.schema)) throw new Error();
        process.stdout.write(name+"\n"+row.schema+"\n"+url.hostname);
      })().catch(() => { console.error("Could not identify the application schema."); process.exitCode=1; }).finally(()=>client.end());
    ')
    database=$(printf '%s\n' "$coordinates" | sed -n '1p')
    application_schema=$(printf '%s\n' "$coordinates" | sed -n '2p')
    database_service=$(printf '%s\n' "$coordinates" | sed -n '3p')
    pg() { docker compose -p "$source_name" exec -T -e PGUSER=postgres -e PGDATABASE="$database" "$database_service" "$@"; }
    ;;
  service)
    pg() { PGSERVICE="$source_name" "$@"; }
    application_schema=$(pg psql -X -qAt -v ON_ERROR_STOP=1 -c "select current_schema()")
    ;;
  *) echo 'Choose compose or service.' >&2; exit 2 ;;
esac

dir=$(mktemp -d "$parent/board-$(date -u +%Y%m%dT%H%M%SZ)-XXXXXXXX")
cleanup() {
  # Only these known files in our newly allocated directory belong to this run.
  rm -f "$dir/archive.partial" "$dir/contents.txt" "$dir/source.json" "$dir/sha256.txt"
  rmdir "$dir" 2>/dev/null || :
}
trap cleanup 0
trap 'exit 1' HUP INT TERM

pg psql -X -qAt -v ON_ERROR_STOP=1 -v expected_board="$board" -v application_schema="$application_schema" > "$dir/source.json" <<'SQL'
select json_build_object('database', current_database(), 'server', inet_server_addr(),
  'postgresVersion', current_setting('server_version_num'),
  'vectorVersion', (select extversion from pg_extension where extname = 'vector'),
  'port', inet_server_port(), 'applicationSchema', :'application_schema', 'board', "platformTitle", 'setupAt', "setupCompletedAt",
  'vectorSchema', (select extnamespace::regnamespace::text from pg_extension where extname = 'vector'),
  'checkedAt', clock_timestamp()) from :"application_schema".settings
where id = 1 and "setupCompletedAt" is not null and "platformTitle" = :'expected_board';
SQL
if [ ! -s "$dir/source.json" ]; then
  echo 'The selected database does not contain the expected configured board.' >&2
  exit 1
fi
pg pg_dump -Fc -Z 6 > "$dir/archive.partial"
pg pg_restore --list < "$dir/archive.partial" > "$dir/contents.txt"
# Listing reads only the table of contents. Read every archived data block too.
pg pg_restore --file=/dev/null < "$dir/archive.partial"
if command -v sha256sum >/dev/null 2>&1; then
  digest=$(sha256sum < "$dir/archive.partial")
else
  digest=$(shasum -a 256 < "$dir/archive.partial")
fi
printf '%s  feedbackland.dump\n' "${digest%% *}" > "$dir/sha256.txt"
mv "$dir/archive.partial" "$dir/feedbackland.dump"
trap - 0 HUP INT TERM
printf '%s\n' "$dir"
