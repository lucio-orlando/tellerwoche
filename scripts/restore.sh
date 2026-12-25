#!/usr/bin/env bash
# Usage: restore.sh [--yes] <file>
# Replaces the database and the images with those of a backup. The new data is prepared next to the
# running data and only takes its place once everything has worked. --yes skips the question; it is
# meant for scripts/test-restore.sh. Like backup.sh, it reads the database from the PG* variables.
set -euo pipefail
umask 077
# Without the notice about a database that does not exist yet.
export LC_ALL=C.UTF-8 PGOPTIONS="--client-min-messages=warning"

: "${BACKUP_DIR:=/backups}" "${DATA_DIR:=/data}"
scripts=$(dirname "$0")
current=$PGDATABASE
restored=${current}_restored
previous=${current}_previous

fail() {
  echo "$1 Nothing was changed." >&2
  exit 1
}

# Runs SQL from standard input outside the app's own database. Names are passed as variables.
server() {
  psql --dbname=postgres --no-psqlrc --quiet --tuples-only --no-align --set=ON_ERROR_STOP=1 \
    --set=current="$current" --set=restored="$restored" --set=previous="$previous"
}

drop_leftovers() { server <<<'drop database if exists :"restored"; drop database if exists :"previous";'; }

ask=true
if [[ ${1:-} == --yes ]]; then
  ask=false
  shift
fi
if [[ $# != 1 ]]; then
  echo "Usage: restore.sh <file>. These backups are there:" >&2
  find "$BACKUP_DIR" -maxdepth 1 -name 'backup-*.tar.gz' -printf '%f\n' | sort >&2
  exit 1
fi
file=$1
[[ $file == */* ]] || file=$BACKUP_DIR/$file

[[ -f $file ]] || fail "No such backup: $file."
[[ -r $file ]] || fail "User $(id -u) may not read $file."
"$scripts/check-archive.sh" "$file" || fail "This backup cannot be used."

users=$(server <<<"select count(*) from pg_stat_activity where datname = :'current' and backend_type = 'client backend'") ||
  fail "The database cannot be reached."
[[ $users == 0 ]] || fail "The database is in use. Stop the app first: docker compose stop app backup."

if $ask; then
  echo "This replaces everything in the app with $(basename "$file")."
  echo "Whatever was entered since then is lost, everyone has to sign in again, and open links stop working."
  read -r -p 'Type "yes" to go on: ' answer || true
  [[ ${answer:-} == yes ]] || fail "Stopped."
fi

staging=
swapped=false
clean_up() {
  if ! $swapped && [[ -d $staging/previous-images ]]; then
    rm -rf -- "$DATA_DIR/images"
    mv "$staging/previous-images" "$DATA_DIR/images"
  fi
  [[ -z $staging ]] || rm -rf -- "$staging"
  # The previous database only has this name once the restored one has taken its place.
  drop_leftovers || true
}
trap clean_up EXIT

rm -rf -- "$DATA_DIR"/.restore-* 2>/dev/null || fail "The data folder is not writable."
staging=$(mktemp -d "$DATA_DIR/.restore-XXXXXX" 2>/dev/null) || fail "The data folder is not writable."
tar --extract --gzip --file "$file" --directory "$staging" --no-same-owner --no-same-permissions ||
  fail "The backup could not be unpacked, maybe the disk is full."

drop_leftovers || fail "The database could not be prepared."
# A new database, so that no table of a newer version is left behind and gets in the way of its migration.
server <<<'create database :"restored" template template0' || fail "The database could not be created."
pg_restore --dbname="$restored" --exit-on-error --single-transaction --no-owner --no-privileges \
  "$staging/database.dump" || fail "The database could not be restored."
rm "$staging/database.dump"

in_restored() { psql --dbname="$restored" --no-psqlrc --quiet --tuples-only --no-align --set=ON_ERROR_STOP=1 --command="$1"; }
migration=$(in_restored 'select max(created_at) from drizzle.__drizzle_migrations') || fail "This is not a backup of the app."
newest=$(node --print 'Math.max(...JSON.parse(fs.readFileSync("drizzle/meta/_journal.json", "utf8")).entries.map((entry) => entry.when))')
((migration <= newest)) || fail "This backup is from a newer version of the app. Update the app first."
# The backup may contain sessions and links that have been ended since.
in_restored 'truncate session, login_challenge, access_token' || fail "Old sessions could not be ended."

{
  mkdir -p "$DATA_DIR/images" &&
    mv "$DATA_DIR/images" "$staging/previous-images" &&
    mv "$staging/images" "$DATA_DIR/images"
} || fail "The images could not be replaced."
# Both or none.
server <<'SQL' || fail "The database could not be replaced."
begin;
alter database :"current" rename to :"previous";
alter database :"restored" rename to :"current";
commit;
SQL
swapped=true
# The next start has to back up this database before it updates it, see src/db/migrate.ts.
rm -f -- "$DATA_DIR/.backed-up-before-update"
echo "Restored $(basename "$file"). Start the app again: docker compose up -d"
