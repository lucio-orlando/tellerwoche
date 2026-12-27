#!/usr/bin/env bash
# Usage: check-archive.sh <file>
# Succeeds only for a complete, readable backup that can be unpacked without writing anywhere else. Both
# backup.sh and restore.sh ask it, so that no backup counts as good that could not be restored.
set -euo pipefail

archive=$1

fail() {
  echo "$1" >&2
  exit 1
}

gzip --test -- "$archive" || fail "The archive is damaged or incomplete."
names=$(tar --list --gzip --quoting-style=escape --file "$archive") || fail "The archive is damaged or incomplete."
# The first letter of each line is the type. Links could lead out of the target folder.
details=$(tar --list --verbose --gzip --quoting-style=escape --file "$archive")
if grep -qv '^[-d]' <<<"$details" ||
  grep -qvE '^(database\.dump|images/.*)$' <<<"$names" ||
  grep -qE '(^|/)\.\.(/|$)' <<<"$names"; then
  fail "The archive has unexpected contents."
fi
[[ $(grep -cx 'database\.dump' <<<"$names") == 1 ]] || fail "There is no database in the archive."
grep -qx 'images/' <<<"$names" || fail "There is no image folder in the archive."
# Reads the whole dump without a database. `cat` keeps tar from failing if a few bytes are left over.
tar --extract --gzip --to-stdout --file "$archive" database.dump |
  { pg_restore --file=/dev/null && cat >/dev/null; } || fail "The database in the archive is unreadable."
