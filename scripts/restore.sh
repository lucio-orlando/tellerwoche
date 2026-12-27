#!/usr/bin/env bash
# Usage: restore.sh [--yes | --check] <file>
# Replaces the database and the images with those of a backup. --yes skips the question; it is meant
# for scripts/test-restore.sh. --check only looks whether the backup could be restored, also while the app runs.
# Like backup.sh, it reads the database from the PG* variables.
#
# For an encrypted backup, it asks for the private key. That is in no file, no variable of the container and no
# list of processes.
#
# 1. Unpack into .restore in the data folder, and load a database <name>_restored.
# 2. Rename both databases in one transaction. The running data is untouched until here.
# 3. Replace the images, remove .restore, and drop the database <name>_previous.
#
# So as long as .restore exists, a database <name>_previous means that the restore counts, and has to be
# finished. Without one, it has to be thrown away. `settle` does either, also for a restore that was
# killed. Meanwhile, backup.sh and the start of the app refuse to work.
set -euo pipefail
umask 077
# Without the notice about a database that does not exist yet.
export LC_ALL=C.UTF-8 PGOPTIONS="--client-min-messages=warning"

: "${BACKUP_DIR:=/backups}" "${DATA_DIR:=/data}"
scripts=$(dirname "$0")
staging=$DATA_DIR/.restore
images=$DATA_DIR/images
current=$PGDATABASE
restored=${current}_restored
previous=${current}_previous
# Set by `open_backup` for an encrypted backup.
readable=

fail() {
  echo "$1 Nothing was changed." >&2
  exit 1
}

# Runs SQL from standard input outside the app's own database. Names are passed as variables.
server() {
  psql --dbname=postgres --no-psqlrc --quiet --tuples-only --no-align --set=ON_ERROR_STOP=1 \
    --set=current="$current" --set=restored="$restored" --set=previous="$previous"
}

in_restored() {
  psql --dbname="$restored" --no-psqlrc --quiet --tuples-only --no-align --set=ON_ERROR_STOP=1 --command="$1"
}

drop_previous() { server <<<'drop database if exists :"previous"'; }

# Can be repeated after a failure at any point. Sets `outcome` to finished or discarded.
settle() {
  local renamed
  # This also waits for a renaming that is still under way, after which there is nothing to drop.
  server <<<'drop database if exists :"restored" with (force)' || return
  renamed=$(server <<<"select count(*) from pg_database where datname = :'previous'") || return
  if [[ $renamed == 1 ]]; then
    outcome=finished
    if [[ -d $staging/images ]]; then
      rm -rf -- "$images" && mv "$staging/images" "$images" || return
    fi
  else
    outcome=discarded
  fi
  rm -rf -- "$staging" || return
  [[ $outcome == finished ]] || return 0
  # The images have to be on the disk before the last sign of the restore is gone.
  if ! sync --file-system "$DATA_DIR"; then
    echo "All data is replaced, but the disk did not confirm the images. Check them before you delete the backup." >&2
  elif ! drop_previous; then
    echo "The restore is complete. Only the old database $previous is left over, which the next restore removes." >&2
  fi
}

settle_or_explain() {
  settle && return
  echo "A restore is unfinished. Solve the problem above, then run: docker compose run --rm restore" >&2
  exit 1
}

on_exit() {
  rm -rf -- "$readable"
  settle_or_explain
  [[ $outcome != finished ]] || echo "The restore was interrupted, but is complete." >&2
}

# Reads the private key without showing it. Whoever pastes all that age-keygen has written may do so.
ask_for_key() {
  local line
  if [[ -t 0 ]]; then
    stty -echo
    echo "This backup is encrypted. Paste the private key from your password manager and press Enter. It is not shown." >&2
  fi
  while read -r line && [[ -z $line || $line == \#* ]]; do :; done
  [[ ! -t 0 ]] || stty echo
  private_key=${line//[[:space:]]/}
  [[ $private_key =~ ^AGE-SECRET-KEY-1[A-Z0-9]{58}$ ]] || fail "That is not a private key. It starts with AGE-SECRET-KEY-1."
}

# Sets `archive` to the readable form of a backup, and looks whether it is complete.
open_backup() {
  [[ -f $1 ]] || fail "No such backup: $1."
  [[ -r $1 ]] || fail "User $(id -u) may not read $1."
  archive=$1
  if [[ $1 == *.age ]]; then
    ask_for_key
    readable=$(mktemp -d)
    trap 'rm -rf -- "$readable"' EXIT
    archive=$readable/archive
    age --decrypt --identity <(echo "$private_key") --output "$archive" "$1" ||
      fail "The backup could not be opened. The private key does not fit, the backup is damaged, or the disk is full. The reason is above."
  fi
  "$scripts/check-archive.sh" "$archive" || fail "This backup cannot be used."
}

mode=ask
if [[ ${1:-} == --yes || ${1:-} == --check ]]; then
  mode=${1#--}
  shift
fi
if [[ $# -gt 1 || ($# == 0 && (! -e $staging || $mode == check)) ]]; then
  echo "Usage: restore.sh [--check] <file>. These backups are there:" >&2
  find "$BACKUP_DIR" -maxdepth 1 \( -name 'backup-*.tar.gz' -o -name 'backup-*.tar.gz.age' \) -printf '%f\n' | sort >&2
  exit 1
fi
file=${1:-}
[[ -z $file || $file == */* ]] || file=$BACKUP_DIR/$file
if [[ $mode == check ]]; then
  open_backup "$file"
  echo "This backup is complete and could be restored. Nothing was changed."
  exit 0
fi

# See backup.sh.
exec 9<"$DATA_DIR"
flock --nonblock 9 || fail "A backup or another restore is still running."
users=$(server <<<"select count(*) from pg_stat_activity where datname = :'current' and backend_type = 'client backend'") ||
  fail "The database cannot be reached."
[[ $users == 0 ]] || fail "The database is in use. Stop the app first: docker compose stop app backup."

if [[ -e $staging ]]; then
  settle_or_explain
  echo "An earlier restore was interrupted. It is now $outcome."
fi
[[ $# == 1 ]] || exit 0
# Without .restore, it is left over from a complete restore. It would make this one look complete as well.
drop_previous || fail "The database $previous of an earlier restore could not be removed."

open_backup "$file"
if mountpoint --quiet "$images"; then fail "The images are on a mount of their own and cannot be replaced."; fi

if [[ $mode == ask ]]; then
  echo "This replaces everything in the app with $(basename "$file")."
  echo "Whatever was entered since then is lost, everyone has to sign in again, and open links stop working."
  # What was pasted after the key, such as its line break, is no answer.
  if [[ -t 0 ]]; then while read -r -t 0.1 _; do :; done; fi
  read -r -p 'Type "yes" to go on: ' answer || true
  [[ ${answer:-} == yes ]] || fail "Stopped."
fi

mkdir "$staging" 2>/dev/null || fail "The data folder is not writable."
trap on_exit EXIT
needed=$(tar --list --verbose --gzip --file "$archive" | awk '{ sum += $3 } END { printf "%.0f", sum }')
free=$(df --block-size=1 --output=avail "$DATA_DIR" | tail -1)
awk -v needed="$needed" -v free="$free" 'BEGIN { exit !(needed < free) }' ||
  fail "There is not enough space: the backup needs $((needed / 1000000 + 1)) MB in the data folder."
tar --extract --gzip --file "$archive" --directory "$staging" --no-same-owner --no-same-permissions ||
  fail "The backup could not be unpacked."
# After a power failure, the files could otherwise be empty, although the database counts already.
sync --file-system "$staging" || fail "The backup could not be written to the disk."

# A new database, so that no table of a newer version is left behind and gets in the way of its migration.
server <<<'create database :"restored" template template0' ||
  fail "The database could not be created."
pg_restore --dbname="$restored" --exit-on-error --single-transaction --no-owner --no-privileges \
  "$staging/database.dump" || fail "The database could not be restored."

migration=$(in_restored 'select max(created_at) from drizzle.__drizzle_migrations') || fail "This is not a backup of the app."
# It comes from the backup, and bash would run commands in it when it calculates.
[[ $migration =~ ^[0-9]+$ ]] || fail "This is not a backup of the app."
newest=$(node --print 'Math.max(...JSON.parse(fs.readFileSync("drizzle/meta/_journal.json", "utf8")).entries.map((entry) => entry.when))')
((migration <= newest)) || fail "This backup is from a newer version of the app. Update the app first."
# The backup may contain sessions and links that have been ended since.
in_restored 'truncate session, login_challenge, access_token' || fail "Old sessions could not be ended."
# Mails that waited then are old news. Backups from before version 0022 of the database have none.
[[ $(in_restored "select to_regclass('mail') is null") == t ]] || in_restored 'truncate mail' ||
  fail "Old mails could not be removed."

# Both or none. If the connection breaks off, only `settle` can tell which.
server <<'SQL' || true
begin;
alter database :"current" rename to :"previous";
alter database :"restored" rename to :"current";
commit;
SQL
trap 'rm -rf -- "$readable"' EXIT
settle_or_explain
[[ $outcome == finished ]] || fail "The database could not be replaced."
echo "Restored $(basename "$file"). Start the app again: docker compose up -d"
