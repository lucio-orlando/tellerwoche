#!/usr/bin/env bash
# Usage: backup.sh
# Writes the database and the images to BACKUP_DIR as backup-YYYYMMDD-HHMMSS.tar.gz.age, in Zurich time,
# and then removes backups older than 14 days, except for the newest 14. The file last-success holds
# the start of the last good backup. libpq reads the PG* variables, so that no password appears in the process list.
#
# Only whoever has the private key to BACKUP_PUBLIC_KEY can read a backup. Without BACKUP_PUBLIC_KEY, it is a
# readable .tar.gz, as that is still better than none.
set -euo pipefail
umask 077
export TZ=Europe/Zurich LC_ALL=C.UTF-8

KEEP_DAYS=14
KEEP_NEWEST=14
: "${BACKUP_DIR:=/backups}" "${DATA_DIR:=/data}"
scripts=$(dirname "$0")
# Readable, so never in the backup folder. It is on the disk of Docker, where the database itself is readable as well.
work=/tmp/tellerwoche-backup

fail() {
  echo "Backup failed: $1" >&2
  exit 1
}

stamp_of() { date --date="@$1" +%Y%m%d-%H%M%S; }

# To see that a backup can be read back, it is encrypted for a second key as well. That one is only in this
# variable, and gone when this program ends.
encrypt() {
  local once
  once=$(age-keygen 2>/dev/null) || return
  age --encrypt --recipient "$public_key" --recipient "$(age-keygen -y <<<"$once")" --output "$2" "$1" || return
  sync "$2" && age --decrypt --identity <(echo "$once") "$2" | cmp --silent - "$1"
}

public_key=${BACKUP_PUBLIC_KEY:-}
# Without its value, as somebody could have taken the private key by mistake.
[[ -z $public_key || $public_key =~ ^age1[02-9ac-hj-np-z]{58}$ ]] ||
  fail "BACKUP_PUBLIC_KEY is not a public key. It starts with age1 and has 62 characters, see https://lucio-orlando.github.io/tellerwoche/backups.html#key"

[[ -d $BACKUP_DIR && -w $BACKUP_DIR && -x $BACKUP_DIR ]] ||
  fail "the backup folder is not writable for user $(id -u), see https://lucio-orlando.github.io/tellerwoche/settings.html#BACKUP_DIR"
# Impossible on some network drives.
chmod 700 "$BACKUP_DIR" 2>/dev/null || echo "Warning: cannot close the backup folder to others." >&2

# One backup at a time, and none during a restore. The lock is on the folder itself, which also works
# if it is read-only, and ends with this program and all it has started.
exec 9<"$DATA_DIR"
flock --wait 60 9 || fail "another backup or a restore is still running."
# See restore.sh. Until it is finished, the images may not belong to the database.
[[ ! -e $DATA_DIR/.restore ]] || fail "a restore was interrupted. Finish it with: docker compose run --rm restore"

started=$(date +%s)
backup="$BACKUP_DIR/backup-$(stamp_of "$started").tar.gz${public_key:+.age}"
unfinished="$BACKUP_DIR/.unfinished"
# From a backup that was killed. It may be what fills the disk.
rm -rf -- "$unfinished"* "$work"
mkdir "$unfinished" || fail "nothing can be written to the backup folder."
trap 'rm -rf -- "$unfinished" "$work"' EXIT
mkdir "$work" || fail "nothing can be written to $work."

pg_dump --format=custom --file="$work/database.dump" || fail "the database could not be read."
# After the database, so that the images of all its recipes are there.
images_in=$DATA_DIR
if [[ ! -d $DATA_DIR/images ]]; then
  images_in=$work
  mkdir "$work/images"
fi
# Status 1 means that an image was changed or deleted meanwhile. tar names it, and the rest is fine.
# Without --hard-dereference, tar takes a new image for a link to a deleted one with the same inode.
tar --create --gzip --hard-dereference --file "$work/archive" \
  --directory "$work" database.dump --directory "$images_in" images ||
  [[ $? == 1 ]] || fail "the archive could not be written."
"$scripts/check-archive.sh" "$work/archive" || fail "the archive could not be restored."
if [[ $public_key ]]; then
  encrypt "$work/archive" "$unfinished/archive" || fail "the encrypted backup could not be written and read back."
else
  { cp "$work/archive" "$unfinished/archive" && sync "$unfinished/archive" && cmp --silent "$work/archive" "$unfinished/archive"; } ||
    fail "the backup could not be written and read back."
fi
{ date --utc --date="@$started" +%Y-%m-%dT%H:%M:%SZ >"$unfinished/last-success" && sync "$unfinished/last-success"; } ||
  fail "nothing more can be written to the backup folder."
{ mv "$unfinished/archive" "$backup" && mv "$unfinished/last-success" "$BACKUP_DIR/last-success"; } ||
  fail "the finished backup could not be put into place."

# By name and not by file time, which copying changes. The newest ones stay however old they are:
# after a long break, or with a wrong clock, a single new backup must not replace all others.
oldest=$(stamp_of $((started - KEEP_DAYS * 24 * 60 * 60)))
backups=()
for path in "$BACKUP_DIR"/backup-*; do
  [[ ! ${path##*/} =~ ^backup-[0-9]{8}-[0-9]{6}\.tar\.gz(\.age)?$ ]] || backups+=("$path")
done
for path in "${backups[@]:0:${#backups[@]}>KEEP_NEWEST?${#backups[@]}-KEEP_NEWEST:0}"; do
  [[ ${path##*/} > "backup-$oldest" ]] || rm -- "$path"
done

echo "Backup written: ${backup##*/}"
[[ $public_key ]] ||
  echo "Warning: it is not encrypted, as BACKUP_PUBLIC_KEY is not set. See https://lucio-orlando.github.io/tellerwoche/backups.html#key" >&2
