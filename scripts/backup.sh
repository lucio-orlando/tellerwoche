#!/usr/bin/env bash
# Usage: backup.sh
# Writes the database and the images to BACKUP_DIR as backup-YYYYMMDD-HHMMSS.tar.gz, in Zurich time,
# and then removes backups older than 14 days, except for the newest 14. The file last-success holds
# the start of the last good backup. libpq reads the PG* variables, so that no password appears in the process list.
set -euo pipefail
umask 077
export TZ=Europe/Zurich LC_ALL=C.UTF-8

KEEP_DAYS=14
KEEP_NEWEST=14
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

# One backup at a time, and none during a restore. The lock is on the folder itself, which also works
# if it is read-only, and ends with this program and all it has started.
exec 9<"$DATA_DIR"
flock --wait 60 9 || fail "another backup or a restore is still running."
# See restore.sh. Until it is finished, the images may not belong to the database.
[[ ! -e $DATA_DIR/.restore ]] || fail "a restore was interrupted. Finish it with: docker compose run --rm restore"

started=$(date +%s)
backup="$BACKUP_DIR/backup-$(stamp_of "$started").tar.gz"
unfinished="$BACKUP_DIR/.unfinished"
# From a backup that was killed. It may be what fills the disk.
rm -rf -- "$unfinished"*
mkdir "$unfinished" || fail "nothing can be written to the backup folder."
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

# By name and not by file time, which copying changes. The newest ones stay however old they are:
# after a long break, or with a wrong clock, a single new backup must not replace all others.
oldest=$(stamp_of $((started - KEEP_DAYS * 24 * 60 * 60)))
backups=()
for path in "$BACKUP_DIR"/backup-*.tar.gz; do
  [[ ! ${path##*/} =~ ^backup-[0-9]{8}-[0-9]{6}\.tar\.gz$ ]] || backups+=("$path")
done
for path in "${backups[@]:0:${#backups[@]}>KEEP_NEWEST?${#backups[@]}-KEEP_NEWEST:0}"; do
  [[ ${path##*/} > "backup-$oldest" ]] || rm -- "$path"
done

echo "Backup written: ${backup##*/}"
