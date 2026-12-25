#!/usr/bin/env bash
# Proves that a backup brings everything back: fills an installation of its own, loses it, restores
# it, and tries what can go wrong on the way. It needs Docker, takes a few minutes and touches no
# other installation. Run it from anywhere: scripts/test-restore.sh
set -euo pipefail

cd "$(dirname "$0")/.."
export COMPOSE_PROJECT_NAME="tellerwoche-restore-test-$$"
# The space is on purpose.
work=$(mktemp -d "${TMPDIR:-/tmp}/tellerwoche restore.XXXXXX")
export BACKUP_DIR="$work/backups"
export POSTGRES_PASSWORD="database-password-$$" APP_URL="http://localhost:3000" APP_PORT=0
export AUTH_SECRET="auth-secret-for-this-test-only-$$" SETUP_TOKEN="setup-token-for-this-test-only-$$"
unset AUTH_SECRET_PREVIOUS TRUSTED_PROXIES ANTHROPIC_API_KEY AI_MODEL APP_BIND COMPOSE_PROFILES
# Not the owner's .env or override file.
export COMPOSE_DISABLE_ENV_FILE=1 COMPOSE_FILE=compose.yaml

step() { printf '\n== %s\n' "$1"; }
fail() {
  echo "FAILED: $1" >&2
  exit 1
}

cleanup() {
  # The files belong to the user of the container, which is not always the one of this script.
  docker compose run --rm --no-deps -T backup find /backups -mindepth 1 -delete >/dev/null 2>&1 || true
  docker compose down --volumes --remove-orphans >/dev/null 2>&1 || true
  docker image rm "$COMPOSE_PROJECT_NAME-app" >/dev/null 2>&1 || true
  docker volume rm "${COMPOSE_PROJECT_NAME}_full" >/dev/null 2>&1 || true
  rm -rf "$work"
}
trap cleanup EXIT

sql() { docker compose exec -T db psql -U meal -d meal -v ON_ERROR_STOP=1 -qAt -c "$1"; }
in_backups() { docker compose run --rm --no-deps -T backup "$@"; }
restore() { docker compose run --rm -T "$@" 2>&1; }
# The same with another data folder. `docker compose run --volume` cannot replace a named volume.
restore_into() { docker compose --file compose.yaml --file "$work/$1.yaml" run --rm -T restore --yes "$2" 2>&1; }
backups() { find "$BACKUP_DIR" -name 'backup-*.tar.gz' | wc -l | tr -d ' '; }
migrations() { sql 'select count(*) from drizzle.__drizzle_migrations'; }

# Fails unless the command fails, says why, and leaves the household and the image as they are.
refuses() {
  local reason=$1 output
  shift
  if output=$("$@"); then fail "expected a refusal: $reason"; fi
  [[ $output == *"$reason"* ]] || fail "expected '$reason', got: $output"
  [[ $output != *"$POSTGRES_PASSWORD"* && $output != *wrong-password* ]] || fail "a password was printed"
  [[ $(sql 'select name from household') == "Now" ]] || fail "the household changed: $reason"
  [[ $(sql "select count(*) from pg_database where datname like 'meal\_%'") == 0 ]] || fail "a database is left over"
  [[ $(in_backups sh -c 'cat /data/images/one.txt; ls -A /data') == "image now"*"images" ]] || fail "the images changed: $reason"
  echo "refused: $reason"
}

mkdir -m 777 "$BACKUP_DIR"
mkdir -m 555 "$work/closed"
docker compose build --quiet

step "An installation that is one migration behind"
cp -R drizzle "$work/drizzle"
node -e '
  const [file] = process.argv.slice(1);
  const { readFileSync, writeFileSync } = require("node:fs");
  const journal = JSON.parse(readFileSync(file, "utf8"));
  journal.entries.pop();
  writeFileSync(file, JSON.stringify(journal));
' "$work/drizzle/meta/_journal.json"
total=$(find drizzle -maxdepth 1 -name '*.sql' | wc -l | tr -d ' ')
docker compose run --rm -T -v "$work/drizzle:/app/drizzle:ro" prepare node migrate.mjs
[[ $(migrations) == $((total - 1)) ]] || fail "the old installation is not one migration behind"
[[ $(backups) == 0 ]] || fail "an empty database was backed up"
sql "insert into household (id, name) values ('00000000-0000-4000-8000-000000000001', 'Zuhause');
  insert into \"user\" (id, email, password_hash) values ('00000000-0000-4000-8000-000000000002', 'anna@example.ch', 'none');
  insert into session (user_id, verifier_hash, rotated_at, confirmed_at, expires_at, created_at)
    values ('00000000-0000-4000-8000-000000000002', 'x', now(), now(), now() + interval '30 days', now());
  insert into login_challenge (token_hash, user_id, expires_at)
    values ('x', '00000000-0000-4000-8000-000000000002', now() + interval '1 day');
  insert into access_token (household_id, kind, token_hash, expires_at)
    values ('00000000-0000-4000-8000-000000000001', 'invite', 'x', now() + interval '7 days');"
docker compose run --rm --no-deps -T app sh -c 'mkdir -p "/data/images/a folder" && echo image > "/data/images/a folder/ä.txt"'

step "No migration without its backup"
if output=$(docker compose run --rm -T -v "$work/backups:/backups:ro" prepare node migrate.mjs 2>&1); then
  fail "the update went on without a backup"
fi
if BACKUP_DIR="$work/closed" docker compose up --detach >/dev/null 2>&1; then
  fail "the app started without its migrations"
fi
[[ -z $(docker compose ps --quiet --status running app) ]] || fail "the app runs without its migrations"
[[ $output == *"not writable"* ]] || fail "the reason is missing: $output"
[[ $(migrations) == $((total - 1)) ]] || fail "a migration ran although its backup failed"

step "Backup, then migration, then foods, then start"
docker compose up --detach --wait
[[ $(sql 'select count(*) > 1000 from food') == t ]] || fail "the foods are missing"
if docker compose exec -T app touch /backups/x 2>/dev/null; then fail "the app can write to the backups"; fi
[[ $(migrations) == "$total" ]] || fail "the migration did not run"
# The one before the migration, which also counts for this night.
[[ $(backups) == 1 ]] || fail "expected one backup, found $(backups)"
[[ -z $(in_backups find /backups -name '*.tar.gz' ! -perm 600) ]] || fail "others can read a backup"
[[ $(in_backups stat -c %a /backups) == 700 ]] || fail "others can open the folder"
before_migration=$(basename "$(find "$BACKUP_DIR" -name 'backup-*.tar.gz' | sort | head -1)")

step "Old backups go, everything else stays"
in_backups touch /backups/backup-20200101-030000.tar.gz /backups/backup-20200101-030000.tar.gz.txt /backups/holiday.tar.gz
if docker compose run --rm --no-deps -T -e PGPASSWORD=wrong-password backup scripts/backup.sh >/dev/null 2>&1; then
  fail "a backup without the database counted as good"
fi
cat >"$work/full-backups.yaml" <<'YAML'
services: { backup: { volumes: !override ["data:/data:ro", "full:/backups"] } }
volumes: { full: { driver_opts: { type: tmpfs, device: tmpfs, o: "size=4k,uid=1000" } } }
YAML
if output=$(docker compose --file compose.yaml --file "$work/full-backups.yaml" run --rm --no-deps -T backup \
  sh -c 'scripts/backup.sh || { ls -A /backups; false; }' 2>&1); then
  fail "a backup on a full disk counted as good"
fi
[[ $output == *"Backup failed"* && $output != *.unfinished* && $output != *last-success* ]] || fail "after a full disk: $output"
docker volume rm "${COMPOSE_PROJECT_NAME}_full" >/dev/null
[[ -e $BACKUP_DIR/backup-20200101-030000.tar.gz ]] || fail "a failed backup removed an old one"
[[ -z $(in_backups find /backups -name '.unfinished-*') ]] || fail "an unfinished backup is left over"
# Images come and go while the backup reads them.
docker compose exec --detach app node -e '
  const { rmSync, writeFileSync } = require("node:fs");
  const path = (n) => `/data/images/busy-${n % 3000}`;
  for (let n = 0; n < 3000; n++) writeFileSync(path(n), "x".repeat(20000));
  writeFileSync("/data/images/busy", "");
  setInterval(() => {
    for (let i = 0; i < 40; i++, n++) {
      rmSync(path(n + 1500), { force: true });
      writeFileSync(path(n), "y".repeat(9000 + (n % 5000)));
    }
  }, 5);
  let n = 0;'
until docker compose exec -T app test -e /data/images/busy; do sleep 1; done
docker compose exec -T backup scripts/backup.sh 2>"$work/warnings" || fail "changing images broke the backup: $(tail -2 "$work/warnings")"
[[ $(cat "$work/warnings") == *"images/busy-"* ]] || fail "no image changed during the backup"
docker compose restart app
docker compose up --detach --wait
[[ ! -e $BACKUP_DIR/backup-20200101-030000.tar.gz ]] || fail "the old backup is still there"
[[ -e $BACKUP_DIR/backup-20200101-030000.tar.gz.txt && -e $BACKUP_DIR/holiday.tar.gz ]] || fail "a foreign file is gone"
latest=$(basename "$(find "$BACKUP_DIR" -name 'backup-*.tar.gz' | sort | tail -1)")

step "Refused restores change nothing"
sql "update household set name = 'Now'"
in_backups true # The image of the service is there from here on.
docker compose exec -T app sh -c 'rm -r /data/images && mkdir /data/images && echo "image now" > /data/images/one.txt'
refuses "Stop the app first" restore restore --yes "$latest"
docker compose stop app backup
refuses "Nothing was changed" restore restore "$latest" </dev/null
refuses "No such backup" restore restore --yes backup-20000101-000000.tar.gz
in_backups sh -c "head -c 3000 '/backups/$latest' > /backups/cut.tar.gz"
refuses "damaged" restore restore --yes cut.tar.gz
in_backups sh -c 'cd "$(mktemp -d)" && mkdir images && echo x > database.dump && echo x > secret
  tar -czf /backups/no-dump.tar.gz images
  tar -czf /backups/broken-dump.tar.gz database.dump images
  tar -czPf /backups/outside.tar.gz database.dump images images/../secret
  ln -s /etc images/link && tar -czf /backups/link.tar.gz database.dump images'
refuses "no database in the archive" restore restore --yes no-dump.tar.gz
refuses "database in the archive is unreadable" restore restore --yes broken-dump.tar.gz
refuses "unexpected contents" restore restore --yes outside.tar.gz
refuses "unexpected contents" restore restore --yes link.tar.gz
refuses "password authentication failed" restore -e PGPASSWORD=wrong-password restore --yes "$latest"
cat >"$work/read-only.yaml" <<'YAML'
services: { restore: { volumes: ["data:/data:ro"] } }
YAML
refuses "data folder is not writable" restore_into read-only "$latest"
cat >"$work/full.yaml" <<'YAML'
services: { restore: { volumes: ["full:/data"] } }
volumes: { full: { driver_opts: { type: tmpfs, device: tmpfs, o: "size=4k,uid=1000" } } }
YAML
refuses "could not be unpacked" restore_into full "$latest"
# A mounted folder cannot be moved away.
cat >"$work/fixed-images.yaml" <<YAML
services: { restore: { volumes: ["$work/drizzle:/data/images"] } }
YAML
refuses "images could not be replaced" restore_into fixed-images "$latest"
refuses "newer version" restore -v "$work/drizzle:/app/drizzle:ro" restore --yes "$latest"

step "Everything is lost, and comes back from the backup before the migration"
docker compose down --volumes
docker compose run --rm -T restore --yes "$before_migration"
[[ $(sql 'select (select count(*) from session) + (select count(*) from login_challenge) + (select count(*) from access_token)') == 0 ]] ||
  fail "a session or link came back"
[[ $(migrations) == $((total - 1)) ]] || fail "the backup is not the one before the migration"
docker compose up --detach --wait
[[ $(migrations) == "$total" ]] || fail "the restored database was not migrated"
[[ $(sql 'select name from household') == "Zuhause" ]] || fail "the household is missing"
[[ $(docker compose exec -T app cat "/data/images/a folder/ä.txt") == "image" ]] || fail "the image is missing"
[[ $(docker compose exec -T app ls -A /data) == "images" ]] || fail "something is left over in the data folder"

logs=$(docker compose logs)
for secret in "$POSTGRES_PASSWORD" "$AUTH_SECRET" "$SETUP_TOKEN"; do
  [[ $logs != *"$secret"* ]] || fail "a secret is in the log"
done

printf '\nrestore ok\n'
