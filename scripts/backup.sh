#!/usr/bin/env bash
# Usage: backup.sh
# Writes the database and the images to BACKUP_DIR as backup-YYYYMMDD-HHMMSS.tar.gz, in Zurich time,
# and then removes backups older than 14 days. The file last-success holds the start of the last
# good backup. libpq reads the PG* variables, so that no password appears in the process list.
set -euo pipefail
umask 077
export TZ=Europe/Zurich LC_ALL=C.UTF-8

KEEP_DAYS=14
: "${BACKUP_DIR:=/backups}" "${DATA_DIR:=/data}"
scripts=$(dirname "$0")

fail() {
  echo "Backup failed: $1" >&2
  exit 1
}

stamp_of() { date --date="@$1" +%Y%m%d-%H%M%S; }

[[ -d $BACKUP_DIR && -w $BACKUP_DIR && -x $BACKUP_DIR ]] ||
  fail "the backup folder is not writable for user $(id -u), see \"Backups\" in the README."
# Impossible on some network drives.
chmod 700 "$BACKUP_DIR" 2>/dev/null || echo "Warning: cannot close the backup folder to others." >&2

# The folder reserves the name, in case two backups start in the same second.
while :; do
  started=$(date +%s)
  stamp=$(stamp_of "$started")
  backup="$BACKUP_DIR/backup-$stamp.tar.gz"
  unfinished="$BACKUP_DIR/.unfinished-$stamp"
  if mkdir "$unfinished" 2>/dev/null; then
    [[ -e $backup ]] || break
    rmdir "$unfinished"
  elif [[ ! -e $unfinished ]]; then
    fail "nothing can be written to the backup folder."
  fi
  sleep 1
done
trap 'rm -rf -- "$unfinished"' EXIT

pg_dump --format=custom --file="$unfinished/database.dump" || fail "the database could not be read."
# After the database, so that the images of all its recipes are there.
images_in=$DATA_DIR
if [[ ! -d $DATA_DIR/images ]]; then
  images_in=$unfinished
  mkdir "$unfinished/images"
fi
# Status 1 means that an image was changed or deleted meanwhile. tar names it, and the rest is fine.
# Without --hard-dereference, tar takes a new image for a link to a deleted one with the same inode.
tar --create --gzip --hard-dereference --file "$unfinished/archive" \
  --directory "$unfinished" database.dump --directory "$images_in" images ||
  [[ $? == 1 ]] || fail "the archive could not be written."
"$scripts/check-archive.sh" "$unfinished/archive" || fail "the archive could not be restored."
date --utc --date="@$started" +%Y-%m-%dT%H:%M:%SZ >"$unfinished/last-success"
sync "$unfinished/archive" "$unfinished/last-success"
mv "$unfinished/archive" "$backup"
mv "$unfinished/last-success" "$BACKUP_DIR/last-success"

# By name and not by file time, which copying changes.
oldest=$(stamp_of $((started - KEEP_DAYS * 24 * 60 * 60)))
yesterday=$(stamp_of $((started - 24 * 60 * 60)))
for path in "$BACKUP_DIR"/backup-*.tar.gz "$BACKUP_DIR"/.unfinished-*; do
  name=${path##*/}
  if [[ $name =~ ^backup-([0-9]{8}-[0-9]{6})\.tar\.gz$ && ${BASH_REMATCH[1]} < $oldest ]] ||
    [[ $name =~ ^\.unfinished-([0-9]{8}-[0-9]{6})$ && ${BASH_REMATCH[1]} < $yesterday ]]; then
    rm -rf -- "$path"
  fi
done

echo "Backup written: ${backup##*/}"
