#!/usr/bin/env bash
# Proves that setup.sh turns a new copy of this repository into a running app: once for this computer, and once for a
# server with the included Caddy. Copies the files as Git for Windows does. Only what is committed is tested.
# It needs Docker and the ports 80 and 443, and touches no other installation. Run it from anywhere: scripts/test-setup.sh
set -euo pipefail

cd "$(dirname "$0")/.."
repository=$PWD
export COMPOSE_PROJECT_NAME="tellerwoche-setup-test-$$" APP_IMAGE="tellerwoche-setup-test-$$"
# The space is on purpose.
work=$(mktemp -d "${TMPDIR:-/tmp}/tellerwoche setup.XXXXXX")
# Compose would prefer these to the .env that setup.sh writes.
unset POSTGRES_PASSWORD APP_URL APP_PORT APP_BIND AUTH_SECRET AUTH_SECRET_PREVIOUS SETUP_TOKEN BACKUP_PUBLIC_KEY BACKUP_DIR TRUSTED_PROXIES COMPOSE_PROFILES COMPOSE_FILE SMTP_URL MAIL_FROM ANTHROPIC_API_KEY AI_MODEL AI_MONTHLY_LIMIT_USD AI_DAILY_REQUESTS

step() { printf '\n== %s\n' "$1"; }
fail() {
  echo "FAILED: $1" >&2
  exit 1
}

remove() {
  # The backups belong to the user of the container, which is not always the one of this script.
  docker compose run --rm --no-deps -T backup find /backups -mindepth 1 -delete >/dev/null 2>&1 || true
  docker compose down --volumes --remove-orphans >/dev/null 2>&1 || true
}
cleanup() {
  remove
  docker image rm "$APP_IMAGE" >/dev/null 2>&1 || true
  cd "$repository"
  rm -rf "$work"
}
trap cleanup EXIT

new_copy() {
  git clone --quiet --config core.autocrlf=true "$repository" "$work/$1"
  cd "$work/$1"
}
# Answers the questions of setup.sh, and keeps what it says.
set_up() {
  printf '%s\n' "$@" | ./setup.sh 2>&1 | tee "$work/said" || fail "setup.sh has failed"
}
status_of() { curl --silent --insecure --resolve essen.localhost:443:127.0.0.1 --output /dev/null --write-out '%{http_code}' "$1"; }
backups() { docker compose exec -T backup ls /backups; }

step "on this computer"
new_copy computer
set_up 1
address=$(sed -n 's/^APP_URL=//p' .env)
[[ $(status_of "$address/setup") == 200 ]] || fail "the app does not answer at $address"
[[ $(backups) == *.tar.gz* ]] || fail "there is no backup"

step "a second time, with everything there"
before=$(<.env)
./setup.sh </dev/null || fail "setup.sh has failed the second time"
[[ $(<.env) == "$before" ]] || fail ".env has changed"
remove

step "on a server with Caddy"
new_copy server
# For visitors from this computer only. Caddy signs the certificate for .localhost itself.
cat >compose.override.yaml <<'YAML'
services:
  caddy:
    ports: !override
      - "127.0.0.1:80:80"
      - "127.0.0.1:443:443"
YAML
set_up 2 essen.localhost 1 saved
grep --quiet AGE-SECRET-KEY-1 "$work/said" || fail "the private key was not shown"
! grep --quiet --recursive AGE-SECRET-KEY-1 .env || fail "the private key was kept"
for _ in $(seq 30); do
  [[ $(status_of https://essen.localhost/setup) != 200 ]] || break
  sleep 1
done
[[ $(status_of https://essen.localhost/setup) == 200 ]] || fail "the app does not answer through Caddy"
[[ $(status_of http://essen.localhost/) == 308 ]] || fail "Caddy does not lead to https"
[[ $(backups) == *.tar.gz.age* ]] || fail "the backup is not encrypted"

step "setup ok"
