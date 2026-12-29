#!/usr/bin/env bash
# Proves that a backup brings everything back: fills an installation of its own, loses it, restores
# it, and tries what can go wrong on the way. Also runs what only exists in the image. It needs Docker, takes a few minutes and touches no
# other installation. Run it from anywhere: scripts/test-restore.sh
# On Linux, run it with sudo or as user 1000.
set -euo pipefail

cd "$(dirname "$0")/.."
export COMPOSE_PROJECT_NAME="tellerwoche-restore-test-$$" APP_IMAGE="tellerwoche-restore-test-$$"
# The space is on purpose.
work=$(mktemp -d "${TMPDIR:-/tmp}/tellerwoche restore.XXXXXX")
export BACKUP_DIR="$work/backups"
export POSTGRES_PASSWORD="database-password-$$" APP_URL="http://localhost:3000" APP_PORT=0
export AUTH_SECRET="auth-secret-for-this-test-only-$$" SETUP_TOKEN="setup-token-for-this-test-only-$$"
unset BACKUP_PUBLIC_KEY SMTP_URL MAIL_FROM AUTH_SECRET_PREVIOUS TRUSTED_PROXIES ANTHROPIC_API_KEY AI_MODEL AI_MONTHLY_LIMIT_USD AI_DAILY_REQUESTS APP_BIND COMPOSE_PROFILES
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
  docker image rm "$APP_IMAGE" >/dev/null 2>&1 || true
  docker volume rm "${COMPOSE_PROJECT_NAME}_full" >/dev/null 2>&1 || true
  rm -rf "$work"
}
trap cleanup EXIT

sql() { docker compose exec -T db psql -U meal -d meal -v ON_ERROR_STOP=1 -qAt -c "$1"; }
in_backups() { docker compose run --rm --no-deps -T backup "$@"; }
# With the private key on standard input, as somebody would paste it.
restore() { docker compose run --rm -T "$@" <<<"$PRIVATE_KEY" 2>&1; }
# The same with another data folder. `docker compose run --volume` cannot replace a named volume.
restore_into() { docker compose --file compose.yaml --file "$work/$1.yaml" run --rm -T restore --yes "$2" <<<"$PRIVATE_KEY" 2>&1; }
# The same at a terminal, where the line break that was copied along with the key arrives together with it.
restore_at_terminal() {
  : >"$work/terminal"
  waits_for() {
    for _ in $(seq 600); do
      [[ $(<"$work/terminal") != *"$1"* ]] || return 0
      sleep 0.2
    done
  }
  { waits_for "Paste the private key" && printf '%s\n\n' "$PRIVATE_KEY" && waits_for 'Type "yes"' && echo yes; } |
    docker compose run --rm -T --entrypoint script restore --quiet --return --command "scripts/restore.sh $1" /dev/null >"$work/terminal" 2>&1
}
backups() { find "$BACKUP_DIR" -name 'backup-*.tar.gz' -o -name 'backup-*.tar.gz.age' | wc -l | tr -d ' '; }
newest_backup() { find "$BACKUP_DIR" -name 'backup-*.tar.gz*' -exec basename {} \; | sort | tail -1; }
page() { docker compose exec -T app node -e 'fetch(`http://127.0.0.1:3000${process.argv[1]}`).then((r) => r.text()).then(console.log)' "$1"; }
reset_admin() { docker compose exec -T app node reset-admin.mjs "$1" 2>&1; }
# Whether the app gets to know the last backup. It takes up to a minute after one that was made by hand.
told_last_backup() {
  local note
  for _ in $(seq 75); do
    note=$(docker compose exec -T app cat /backup-status/last-backup 2>/dev/null) || note=
    [[ ${note/.000Z/Z} != "$(in_backups cat /backups/last-success)" ]] || return 0
    sleep 1
  done
  return 1
}
migrations() { sql 'select count(*) from drizzle.__drizzle_migrations'; }

# Fails unless the command fails, says why, and leaves the household and the image as they are.
refuses() {
  local reason=$1 output
  shift
  if output=$("$@"); then fail "expected a refusal: $reason"; fi
  [[ $output == *"$reason"* ]] || fail "expected '$reason', got: $output"
  [[ $output != *"$POSTGRES_PASSWORD"* && $output != *wrong-password* ]] || fail "a password was printed"
  [[ $output != *AGE-SECRET-KEY-1[A-Z0-9]* ]] || fail "a private key was printed"
  [[ $(sql 'select name from household') == "Now" ]] || fail "the household changed: $reason"
  [[ $(sql "select count(*) from pg_database where datname like 'meal\_%'") == 0 ]] || fail "a database is left over"
  [[ $(in_backups sh -c 'cat /data/images/one.txt; ls -A /data') == "image now"*"images" ]] || fail "the images changed: $reason"
  echo "refused: $reason"
}

# A program for the container that runs instead of the real one, from standard input.
stand_in() {
  mkdir -p "$work/stand-ins"
  { echo '#!/usr/bin/env bash' && cat; } >"$work/stand-ins/$1"
  chmod +x "$work/stand-ins/$1"
}
with_stand_ins=(-v "$work/stand-ins:/stand-ins:ro" -e "PATH=/stand-ins:/usr/local/bin:/usr/bin:/bin")

# Fails unless the app, started without `prepare`, says what to do and does not answer.
refuses_to_start() {
  docker compose restart app
  for _ in $(seq 20); do
    [[ $(docker compose logs --since 20s app) != *"$1"* ]] || break
    sleep 0.5
  done
  [[ $(docker compose logs --since 20s app) == *"$1"* ]] || fail "the app does not say '$1'"
  if docker compose exec -T app node -e 'fetch("http://127.0.0.1:3000").catch(() => process.exit(1))' 2>/dev/null; then
    fail "the app runs, although it should say '$1'"
  fi
  docker compose stop app
}

no_secrets_in_the_log() {
  local logs secret
  logs=$(docker compose logs)
  for secret in "$POSTGRES_PASSWORD" "$AUTH_SECRET" "$SETUP_TOKEN" AGE-SECRET-KEY; do
    [[ $logs != *"$secret"* ]] || fail "a secret is in the log"
  done
}

mkdir -m 777 "$BACKUP_DIR"
# Only its owner can close it to others, and on Linux that has to be the user of the containers.
[[ $EUID != 0 ]] || chown 1000:1000 "$BACKUP_DIR"
mkdir -m 555 "$work/closed"
docker compose build --quiet

# The command from the README. Its output is all there is of the private key.
new_key() { docker run --rm --log-driver none --network none "$APP_IMAGE" age-keygen 2>/dev/null; }
key_file=$(new_key)
PRIVATE_KEY=$(tail -1 <<<"$key_file")
BACKUP_PUBLIC_KEY=$(sed -n 's/^# public key: //p' <<<"$key_file")
export BACKUP_PUBLIC_KEY
[[ $PRIVATE_KEY == AGE-SECRET-KEY-1* && $BACKUP_PUBLIC_KEY == age1* ]] || fail "the command for a new key does not work"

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
    values ('00000000-0000-4000-8000-000000000001', 'invite', 'x', now() + interval '7 days');
  insert into mail (user_id, kind, created_at, due_at) values ('00000000-0000-4000-8000-000000000002', 'login', now(), now());"
docker compose run --rm --no-deps -T app sh -c 'mkdir -p "/data/images/a folder" && echo image > "/data/images/a folder/ä.txt"'

step "The database user of the app is no superuser, and there is no other way in"
# As the containers sign in: over the network and with a password.
as_app() { docker compose run --rm --no-deps -T backup psql --no-psqlrc -qAt -v ON_ERROR_STOP=1 "$@"; }
denied() {
  local reason=$1 output
  shift
  if output=$(as_app "$@" 2>&1); then fail "the user of the app may: $*"; fi
  [[ $output == *"$reason"* ]] || fail "expected '$reason', got: $output"
  echo "denied: ${*: -1}"
}
[[ $(as_app -c 'select current_user, rolsuper, rolcreaterole, rolreplication, rolbypassrls from pg_roles where rolname = current_user') == "meal|f|f|f|f" ]] ||
  fail "the user of the app has more rights than needed"
[[ $(as_app -c 'select count(*) from pg_auth_members where member = current_user::regrole') == 0 ]] || fail "the user of the app is in a group"
denied "permission denied to COPY to or from an external program" -c "copy (select 1) to program 'touch /tmp/ran'"
denied "permission denied to COPY to or from an external program" -c "create temp table t (line text); copy t from program 'id'"
denied "permission denied to COPY from a file" -c "create temp table t (line text); copy t from '/etc/passwd'"
denied "permission denied to COPY to a file" -c "copy (select 1) to '/tmp/written'"
denied "permission denied for function pg_read_file" -c "select pg_read_file('/etc/passwd')"
denied "permission denied for function lo_import" -c "select lo_import('/etc/passwd')"
denied "permission denied to set role" -c 'set role postgres'
denied "permission denied to alter role" -c 'alter role meal superuser'
denied "password authentication failed" -U postgres -d postgres -c 'select 1'

step "No migration without its backup"
if output=$(docker compose run --rm -T -v "$work/backups:/backups:ro" prepare node migrate.mjs 2>&1); then
  fail "the update went on without a backup"
fi
if BACKUP_DIR="$work/closed" docker compose up --detach >/dev/null 2>&1; then
  fail "the app started without its migrations"
fi
[[ -z $(docker compose ps --quiet --status running app) ]] || fail "the app runs without its migrations"
refuses_to_start "docker compose up -d"
[[ $output == *"not writable"* ]] || fail "the reason is missing: $output"
# Whoever mixes up the two keys must not find the private one in the log.
for wrong_key in "$PRIVATE_KEY" "${BACKUP_PUBLIC_KEY%?}" "$BACKUP_PUBLIC_KEY --output /backups/x"; do
  if output=$(docker compose run --rm -T -e BACKUP_PUBLIC_KEY="$wrong_key" prepare node migrate.mjs 2>&1); then
    fail "the update went on with a wrong public key"
  fi
  [[ $output == *"BACKUP_PUBLIC_KEY"* && $output != *AGE-SECRET-KEY-1[A-Z0-9]* ]] || fail "after a wrong public key: $output"
done
[[ $(backups) == 0 ]] || fail "a backup was written with a wrong public key"
[[ $(migrations) == $((total - 1)) ]] || fail "a migration ran although its backup failed"

step "Backup, then migration, then foods, then start"
docker compose up --detach --wait
[[ $(sql 'select count(*) > 1000 from food') == t ]] || fail "the foods are missing"
[[ $(docker compose exec -T app sh -c 'node -e "
  require(\"sharp\")({ create: { width: 6000, height: 4000, channels: 3, background: \"red\" } }).jpeg().pipe(process.stdout)
" | node src/server/import/convert-image.ts | head -c 12 | tail -c 4') == WEBP ]] || fail "the app cannot convert a picture"
[[ -z $(docker compose exec -T app sh -c 'ls -A /backups 2>/dev/null; find / -name "backup-*.tar.gz*" 2>/dev/null') ]] || fail "the app can see backups"
if docker compose exec -T app touch /backup-status/x 2>/dev/null; then fail "the app can change the time of the last backup"; fi
told_last_backup || fail "the app does not know the time of the last backup"
[[ $(migrations) == "$total" ]] || fail "the migration did not run"
# The one before the migration, which also counts for this night.
[[ $(backups) == 1 ]] || fail "expected one backup, found $(backups)"
[[ -z $(in_backups find /backups -type f ! -perm 600) ]] || fail "others can read a backup"
[[ $(in_backups stat -c %a /backups) == 700 ]] || fail "others can open the folder"
before_migration=$(newest_backup)

step "Nobody can read a backup without the private key"
[[ $before_migration == backup-*.tar.gz.age ]] || fail "the backup is not encrypted: $before_migration"
[[ $(in_backups head -c 21 "/backups/$before_migration") == age-encryption.org/v1 ]] || fail "the backup is not encrypted"
[[ $(in_backups ls -A /backups | sort | tr '\n' ' ') == "$before_migration last-success " ]] || fail "something else is in the folder"
# While it was made, there was a readable copy.
docker compose exec -T backup scripts/backup.sh
[[ -z $(docker compose exec -T backup sh -c 'find /tmp /data /backups -name "database.dump*" -o -name "archive*" -o -name "*.tar.gz"') ]] ||
  fail "a readable copy is left over"
in_backups sh -c 'rm "$(ls /backups/backup-*.age | tail -1)"'
output=$(restore restore --check "$before_migration") || fail "the key does not open the backup: $output"
[[ $output == *"complete"* ]] || fail "the check says: $output"
# Together with the comments that age-keygen writes above it.
output=$(docker compose run --rm -T restore --check "$before_migration" <<<"$key_file" 2>&1) || fail "the pasted key does not work: $output"
if output=$(docker compose run --rm -T restore --check "$before_migration" <<<"$(new_key | tail -1)" 2>&1); then
  fail "another key opens the backup"
fi
[[ $output == *"private key does not fit"* && $output != *AGE-SECRET-KEY-1[A-Z0-9]* ]] || fail "with another key: $output"

step "A database that starts later than the app"
docker compose stop db
docker compose restart app
for _ in $(seq 20); do
  [[ $(docker compose logs --since 20s app) != *"cannot be used yet"* ]] || break
  sleep 0.5
done
[[ $(docker compose logs --since 20s app) == *"cannot be used yet"* ]] || fail "the app does not say that the database is missing"
docker compose start db
for _ in $(seq 60); do
  [[ $(docker compose ps app --format '{{.Health}}') != healthy ]] || break
  sleep 1
done
[[ $(docker compose ps app --format '{{.Health}}') == healthy ]] || fail "the app did not come back by itself"

step "Old backups go, but never the newest 14, and everything else stays"
in_backups sh -c 'cd /backups; for day in $(seq 10 29); do touch "backup-202001$day-030000.tar.gz$([ $((day % 2)) = 0 ] || echo .age)"; done
  touch backup-20200101-030000.tar.gz.txt backup-20200101-030000.tar.gz.age.txt holiday.tar.gz holiday.tar.gz.age'
if docker compose run --rm --no-deps -T -e PGPASSWORD=wrong-password backup scripts/backup.sh >/dev/null 2>&1; then
  fail "a backup without the database counted as good"
fi
cat >"$work/full-backups.yaml" <<'YAML'
services: { backup: { volumes: !override ["data:/data:ro", "full:/backups"] } }
volumes: { full: { driver_opts: { type: tmpfs, device: tmpfs, o: "size=4k,uid=1000" } } }
YAML
if output=$(docker compose --file compose.yaml --file "$work/full-backups.yaml" run --rm --no-deps -T backup \
  sh -c 'scripts/backup.sh || { ls -A /backups | sed "s/^/left over: /"; false; }' 2>&1); then
  fail "a backup on a full disk counted as good"
fi
[[ $output == *"Backup failed"* && $output != *"left over"* ]] || fail "after a full disk: $output"
docker volume rm "${COMPOSE_PROJECT_NAME}_full" >/dev/null
[[ $(backups) == 21 ]] || fail "a failed backup removed an old one"
[[ -z $(in_backups find /backups -name '.unfinished*') ]] || fail "an unfinished backup is left over"
# As if the power had failed during a backup.
in_backups mkdir /backups/.unfinished /backups/.unfinished-20261225-030000
docker compose exec -T backup sh -c 'mkdir -p /tmp/tellerwoche-backup && touch /tmp/tellerwoche-backup/database.dump'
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
told_last_backup || fail "the app does not get to know a backup that was made by hand"
docker compose restart app
docker compose up --detach --wait
# This one, the one before the migration, and twelve old ones.
[[ $(backups) == 14 ]] || fail "expected 14 backups after a long break, found $(backups)"
[[ -e $BACKUP_DIR/backup-20200118-030000.tar.gz && ! -e $BACKUP_DIR/backup-20200117-030000.tar.gz.age ]] ||
  fail "the wrong backups were deleted"
[[ -z $(in_backups find /backups -name '.unfinished*') ]] || fail "an unfinished backup is left over"
[[ -z $(docker compose exec -T backup ls -A /tmp) ]] || fail "a readable copy is left over from an unfinished backup"
for name in backup-20200101-030000.tar.gz.txt backup-20200101-030000.tar.gz.age.txt holiday.tar.gz holiday.tar.gz.age; do
  [[ -e $BACKUP_DIR/$name ]] || fail "a foreign file is gone: $name"
done
docker compose stop backup
# Now with a clock that is ten years ahead, for which every backup is old.
in_backups sh -c 'cd /backups; rm backup-2020*; for day in $(seq 10 29); do touch "backup-202611$day-030000.tar.gz"; done'
stand_in date <<'SH'
[[ $* == +%s ]] || exec /usr/bin/date "$@"
echo $(($(/usr/bin/date +%s) + 10 * 365 * 24 * 60 * 60))
SH
docker compose run --rm --no-deps -T "${with_stand_ins[@]}" backup scripts/backup.sh
[[ $(backups) == 14 ]] || fail "expected 14 backups after a clock that was ahead, found $(backups)"
in_backups sh -c 'rm /backups/backup-2036*'
rm "$work/stand-ins/date"
latest=$(newest_backup)

step "A backup that does not reach the folder in one piece does not count"
stand_in age <<'SH'
[[ $* != *--encrypt* ]] || { /usr/bin/age "$@" && truncate --size=-100 /backups/.unfinished/archive; exit; }
exec /usr/bin/age "$@"
SH
success_before=$(in_backups cat /backups/last-success)
if output=$(docker compose run --rm --no-deps -T "${with_stand_ins[@]}" backup scripts/backup.sh 2>&1); then
  fail "a damaged backup counted as good"
fi
[[ $output == *"Backup failed"* && $(newest_backup) == "$latest" ]] || fail "after a damaged backup: $output"
[[ $(in_backups cat /backups/last-success) == "$success_before" ]] || fail "a damaged backup counted as good"
rm "$work/stand-ins/age"

step "Refused restores change nothing"
sql "update household set name = 'Now'"
in_backups true # The image of the service is there from here on.
docker compose exec -T app sh -c 'rm -r /data/images && mkdir /data/images && echo "image now" > /data/images/one.txt'
refuses "Stop the app first" restore restore --yes "$latest"
docker compose stop app backup
# Docker asks every few seconds whether the database is there. A restore must not take that for the app.
health_check=$(docker inspect --format '{{join .Config.Healthcheck.Test " "}}' "$(docker compose ps -q db)")
visitors=$(docker compose exec -T db bash -c "
  for i in {1..400}; do ${health_check#CMD } >/dev/null; done &
  while kill -0 \$! 2>/dev/null; do
    for i in {1..200}; do echo \"select count(*) from pg_stat_activity where datname = 'meal' and backend_type = 'client backend';\"; done |
      psql -U postgres -At
  done | sort -rn | head -1")
[[ $visitors == 0 ]] || fail "a restore would take the health check of the database for the app"
echo "the health check does not disturb"
# In this backup, a number that bash calculates with is a command.
docker compose exec -T db psql -U meal -d postgres -q -c 'create database crafted template meal'
docker compose exec -T db psql -U meal -d crafted -q -c 'alter table drizzle.__drizzle_migrations alter created_at type text' \
  -c "update drizzle.__drizzle_migrations set created_at = 'a[\$(touch /data/ran)]'"
docker compose run --rm --no-deps -T -e PGDATABASE=crafted backup scripts/backup.sh
docker compose exec -T db psql -U meal -d postgres -q -c 'drop database crafted'
in_backups sh -c 'mv "$(ls /backups/backup-*.tar.gz.age | tail -1)" /backups/crafted.tar.gz.age'
refuses "not a backup of the app" restore restore --yes crafted.tar.gz.age
# With the key, but without an answer to the question.
refuses "Nothing was changed" restore restore "$latest"
refuses "No such backup" restore restore --yes backup-20000101-000000.tar.gz.age
in_backups sh -c "head -c 3000 '/backups/$latest' > /backups/cut.tar.gz.age"
refuses "damaged" restore restore --yes cut.tar.gz.age
without_key() { PRIVATE_KEY=$1 restore "${@:2}"; }
refuses "not a private key" without_key "" restore --yes "$latest"
refuses "not a private key" without_key "$BACKUP_PUBLIC_KEY" restore --yes "$latest"
refuses "private key does not fit" without_key "$(new_key | tail -1)" restore --yes "$latest"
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
refuses "not enough space" restore_into full "$latest"
cat >"$work/fixed-images.yaml" <<YAML
services: { restore: { volumes: ["$work/drizzle:/data/images"] } }
YAML
refuses "images are on a mount" restore_into fixed-images "$latest"
docker compose run --detach --rm --no-deps backup flock /data sleep 8 >/dev/null
refuses "still running" restore restore --yes "$latest"
until in_backups flock --nonblock /data true 2>/dev/null; do sleep 1; done
refuses "newer version" restore -v "$work/drizzle:/app/drizzle:ro" restore --yes "$latest"

step "A backup from before there were mails"
docker compose exec -T db psql -U meal -d postgres -q -c 'create database crafted template meal'
docker compose exec -T db psql -U meal -d crafted -q -c 'drop table mail'
docker compose run --rm --no-deps -T -e PGDATABASE=crafted backup scripts/backup.sh
docker compose exec -T db psql -U meal -d postgres -q -c 'drop database crafted'
in_backups sh -c 'mv "$(ls /backups/backup-*.tar.gz.age | tail -1)" /backups/before-mails.tar.gz.age'
output=$(restore restore --yes before-mails.tar.gz.age) || fail "a backup without mails cannot be restored: $output"

step "Killed at any point, and nothing is mixed"
# Each stand-in kills restore.sh, its parent, at one point.
stand_in psql <<'SH'
[[ $* != *--command* ]] || exec /usr/bin/psql "$@"
sql=$(cat)
if [[ $sql == 'drop database if exists :"previous"'* &&
  $(/usr/bin/psql --dbname=postgres -qAt --command="select count(*) from pg_database where datname = 'meal_previous'") == 1 ]]; then
  if [[ $KILL_AT == before-last-drop ]]; then kill -KILL "$PPID"; exit 1; fi
  [[ $KILL_AT != last-drop-fails ]] || exit 1
fi
if [[ $sql == *"alter database"* ]]; then
  if [[ $KILL_AT == before-renaming ]]; then kill -KILL "$PPID"; exit 1; fi
  [[ $KILL_AT != while-renaming ]] || kill -TERM "$PPID"
  /usr/bin/psql "$@" <<<"$sql"
  [[ $KILL_AT != after-renaming ]] || kill -KILL "$PPID"
else
  /usr/bin/psql "$@" <<<"$sql"
fi
SH
stand_in mv <<'SH'
if [[ $KILL_AT == before-images && ${*: -1} == /data/images ]]; then kill -KILL "$PPID"; exit 1; fi
exec /usr/bin/mv "$@"
SH
stand_in sync <<'SH'
if [[ $KILL_AT == before-first-sync && -e /data/.restore ]] || [[ $KILL_AT == before-last-sync && ! -e /data/.restore ]]; then
  kill -KILL "$PPID"
  exit 1
fi
[[ $KILL_AT != last-sync-fails || -e /data/.restore ]] || exit 1
exec /usr/bin/sync "$@"
SH
stand_in tar <<'SH'
[[ $KILL_AT == unpacking* && $* == *--directory* ]] || exec /usr/bin/tar "$@"
mkdir /data/.restore/images && echo half >/data/.restore/images/one.txt
[[ $KILL_AT != unpacking-ends ]] || kill -TERM "$PPID"
exit 1
SH
state() {
  echo "$(sql 'select name from household'), $(in_backups sh -c 'cat /data/images/one.txt "/data/images/a folder/ä.txt" 2>/dev/null; true')"
}
use_app() {
  sql "update household set name = 'Now'"
  docker compose run --rm --no-deps -T --entrypoint sh restore -c 'rm -r /data/images; mkdir /data/images; echo "image now" >/data/images/one.txt'
}
killed() {
  local point=$1 expected=$2 output
  restore --no-deps restore --yes "$latest" >/dev/null || fail "no clean start for $point"
  use_app
  if restore "${with_stand_ins[@]}" -e KILL_AT="$point" restore --yes "$latest" >/dev/null; then fail "not killed $point"; fi
  # Whoever comes next must not take half of it for the whole.
  if in_backups test -e /data/.restore && output=$(docker compose run --rm --no-deps -T prepare 2>&1); then
    fail "the app starts with half a restore, killed $point"
  fi
  if in_backups scripts/backup.sh >/dev/null 2>&1; then
    [[ $(state) == "Now, image now" || $(state) == "Zuhause, image" ]] || fail "a mixture was backed up, killed $point: $(state)"
  fi
  # The next restore fails, but not at the expense of the data.
  if output=$(restore restore --yes cut.tar.gz.age); then fail "a damaged backup was restored"; fi
  [[ $(state) == "$expected" ]] || fail "killed $point: expected '$expected', got '$(state)' after: $output"
  [[ $(in_backups ls -A /data) == images ]] || fail "something is left over in the data folder, killed $point"
  [[ $(sql "select count(*) from pg_database where datname like 'meal\_%'") == 0 ]] || fail "a database is left over"
  echo "killed $point: $expected"
}
killed before-renaming "Now, image now"
killed while-renaming "Zuhause, image"
killed after-renaming "Zuhause, image"
killed before-images "Zuhause, image"
killed before-first-sync "Now, image now"
killed before-last-sync "Zuhause, image"

# An old database that stays behind must not make a later restore look finished.
for point in unpacking-fails unpacking-ends; do
  if restore "${with_stand_ins[@]}" -e KILL_AT=before-last-drop restore --yes "$latest" >/dev/null; then fail "not killed"; fi
  [[ $(sql "select count(*) from pg_database where datname = 'meal_previous'") == 1 ]] || fail "no database is left over"
  use_app
  if restore "${with_stand_ins[@]}" -e KILL_AT="$point" restore --yes "$latest" >/dev/null; then fail "restored: $point"; fi
  [[ $(state) == "Now, image now" ]] || fail "$point after a leftover database: $(state)"
  echo "$point after a leftover database: $(state)"
done
for point in last-sync-fails last-drop-fails; do
  if [[ $point == last-sync-fails ]]; then advice="Check them before you delete the backup"; else advice="The restore is complete"; fi
  output=$(restore "${with_stand_ins[@]}" -e KILL_AT="$point" restore --yes "$latest") || fail "a complete restore failed, $point: $output"
  [[ $output == *"$advice"* && $output != *unfinished* ]] || fail "wrong advice, $point: $output"
  [[ $(state) == "Zuhause, image" ]] || fail "$point: $(state)"
  [[ $(sql "select count(*) from pg_database where datname = 'meal_previous'") == 1 ]] || fail "no database is left over, $point"
  sql 'drop database meal_previous'
done

if restore "${with_stand_ins[@]}" -e KILL_AT=after-renaming restore --yes "$latest" >/dev/null; then fail "not killed"; fi
refuses_to_start "docker compose run --rm restore"
docker compose run --rm --no-deps -T restore
rm -r "$work/stand-ins"

step "Everything is lost, and comes back from the backup before the migration"
docker compose down --volumes
restore_at_terminal "$before_migration" || fail "at a terminal: $(<"$work/terminal")"
[[ $(<"$work/terminal") != *AGE-SECRET-KEY-1[A-Z0-9]* ]] || fail "the private key is shown at a terminal"
[[ $(sql 'select (select count(*) from session) + (select count(*) from login_challenge) + (select count(*) from access_token) + (select count(*) from mail)') == 0 ]] ||
  fail "a session, a link or a mail came back"
[[ $(migrations) == $((total - 1)) ]] || fail "the backup is not the one before the migration"
docker compose up --detach --wait
[[ $(migrations) == "$total" ]] || fail "the restored database was not migrated"
[[ $(sql 'select name from household') == "Zuhause" ]] || fail "the household is missing"
[[ $(docker compose exec -T app cat "/data/images/a folder/ä.txt") == "image" ]] || fail "the image is missing"
[[ $(docker compose exec -T app ls -A /data) == "images" ]] || fail "something is left over in the data folder"

step "Without a public key, backups are readable, say so, and can still be restored"
output=$(docker compose exec -T -e BACKUP_PUBLIC_KEY= backup scripts/backup.sh 2>&1) || fail "no backup without a key: $output"
[[ $output == *"not encrypted"* ]] || fail "nobody is told that the backup is not encrypted: $output"
readable=$(newest_backup)
[[ $readable == *.tar.gz ]] || fail "expected a readable backup, got $readable"
sql "update household set name = 'Now'"
docker compose stop app backup
# It needs no key, so it must not wait for one.
docker compose run --rm -T restore --yes "$readable" </dev/null
[[ $(sql 'select name from household') == "Zuhause" ]] || fail "a readable backup was not restored"
docker compose up --detach --wait

step "An administrator who is locked out, and nobody else, gets a link that opens"
sql "insert into person (household_id, user_id, name, role)
  values ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000002', 'Anna', 'admin')"
if output=$(reset_admin nobody@example.ch); then fail "a link for nobody: $output"; fi
[[ $output == "No administrator has this email address." ]] || fail "the command for administrators says: $output"
output=$(reset_admin anna@example.ch) || fail "no link for an administrator: $output"
[[ $output == *"$APP_URL/passwort/"* ]] || fail "no link for an administrator: $output"
[[ $(page "/passwort/${output##*/}") == *'name="password"'* ]] || fail "the link for an administrator does not open"
[[ $(page /setup) != *'name="setupToken"'* ]] || fail "the setup is open, although there is a household"
no_secrets_in_the_log

step "Only the app has the secrets, and it needs no setup code any more"
for service in prepare backup restore; do
  ! docker compose run --rm --no-deps -T --entrypoint env "$service" | grep -E '^(AUTH_SECRET|SETUP_TOKEN|ANTHROPIC_API_KEY)' ||
    fail "$service has a secret that it does not need"
done
SETUP_TOKEN="" docker compose up --detach --wait
[[ -z $(docker compose exec -T app printenv SETUP_TOKEN) ]] || fail "the setup code is still there"

step "A new installation"
docker compose down --volumes
SETUP_TOKEN="" docker compose up --detach
refuses_to_start "Set it in .env"
docker compose up --detach --wait
[[ $(page /setup) == *'name="setupToken"'* ]] || fail "the setup does not open"
no_secrets_in_the_log

printf '\nrestore ok\n'
