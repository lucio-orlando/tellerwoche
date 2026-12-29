#!/usr/bin/env bash
# Usage: ./setup.sh, and on Windows in Git Bash: bash setup.sh
# Prepares Tellerwoche and starts it: asks where it will run, writes .env with secrets of its own, creates the folder
# for backups, and shows how to go on. An .env that is there already is never changed. Then the script only does what
# is still missing, and starts the app.
set -euo pipefail
umask 077
cd "$(dirname "$0")"
# Git Bash would turn paths inside of a container into paths of Windows.
export MSYS_NO_PATHCONV=1

# Until everything is known. Git ignores it.
draft=.env.unfinished
trap 'rm -f "$draft"' EXIT

app_url='' app_port='' trusted_proxies='' profiles='' public_key=''

say() { printf '\n%s\n' "$1"; }
fail() {
  say "$1" >&2
  exit 1
}

# Asks until the answer is one of the numbers up to $2.
choose() {
  while true; do
    ask "$1"
    [[ ! $answer =~ ^[1-$2]$ ]] || return 0
  done
}

ask() {
  printf '\n%s ' "$1"
  read -r answer || fail "There was no answer, so nothing has been set up."
}

# Whether the version $1 is at least $2. Whatever follows a dash or a plus does not count.
at_least() {
  local have want i
  IFS=. read -r -a have <<<"$(sed 's/^v//; s/[^0-9.].*//' <<<"$1")"
  IFS=. read -r -a want <<<"$2"
  for i in 0 1 2; do
    ((${have[i]:-0} == ${want[i]:-0})) || { ((${have[i]:-0} > ${want[i]:-0})) && return 0 || return 1; }
  done
}

check_docker() {
  local engine compose
  command -v docker >/dev/null || fail "Docker is missing. Install it first: https://docs.docker.com/get-started/get-docker/"
  engine=$(docker version --format '{{.Server.Version}}' 2>&1) || fail "Docker does not answer: $engine
Is it running? If it says \"permission denied\", run this script with sudo."
  compose=$(docker compose version --short 2>/dev/null) || compose=0
  { at_least "$engine" 28 && at_least "$compose" 2.33.1; } ||
    fail "Tellerwoche needs Docker 28 and Docker Compose 2.33.1 or newer. Here are $engine and $compose.
The packages of Docker itself are newer than those of most Linux distributions: https://docs.docker.com/engine/install/"
}

# The password of a database is only in its .env. A new one would not open it.
check_for_old_database() {
  local volume="${COMPOSE_PROJECT_NAME:-tellerwoche}_db"
  ! docker volume inspect "$volume" >/dev/null 2>&1 ||
    fail "There is a database of Tellerwoche here already, the volume $volume, and only its .env can open it.
Put that .env back into this folder, for example from your password manager, and run this script again.
To start over instead and lose everything in it, remove the volume first."
}

is_taken() { (exec 3<>"/dev/tcp/127.0.0.1/$1") 2>/dev/null; }

find_port() {
  app_port=$(sed -n 's/^APP_PORT=//p' .env.example)
  while is_taken "$app_port"; do app_port=$((app_port + 1)); done
}

ask_for_address() {
  local host
  while true; do
    ask "The address, such as essen.example.ch. It needs a name of its own, without a path or a port:"
    host=$(tr '[:upper:]' '[:lower:]' <<<"$answer" | sed 's|^https://||; s|/$||')
    # The last part has a letter first, so an IP address is none: nobody gets a certificate for it.
    [[ ! $host =~ ^([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z][a-z0-9-]*[a-z0-9]$ ]] || break
  done
  app_url="https://$host"
}

ask_for_proxy() {
  while true; do
    choose "What is in front of the app there?
  1  Nothing yet. Start the included Caddy, which takes care of HTTPS. It needs the ports 80 and 443.
  2  A reverse proxy or a tunnel that runs on this server, outside of Docker
  3  Something else, such as a proxy in Docker or on another machine
Your choice:" 3
    if [[ $answer != 1 ]] || ! { is_taken 80 || is_taken 443; }; then break; fi
    say "Port 80 or 443 is taken here, so there is a web server or a proxy already."
  done
  case $answer in
    1) trusted_proxies=172.16.0.0/12 profiles=caddy ;;
    2) trusted_proxies=127.0.0.1 ;;
  esac
}

random() { od -An -tx1 -N32 /dev/urandom | tr -d ' \n'; }

# .env.example with the answers in it, so that the explanations are at hand later.
settings() {
  local line
  while IFS= read -r line; do
    case $line in
      POSTGRES_PASSWORD=*) line="POSTGRES_PASSWORD=$postgres_password" ;;
      AUTH_SECRET=*) line="AUTH_SECRET=$auth_secret" ;;
      SETUP_TOKEN=*) line="SETUP_TOKEN=$setup_token" ;;
      APP_URL=*) line="APP_URL=$app_url" ;;
      APP_PORT=*) line="APP_PORT=$app_port" ;;
      TRUSTED_PROXIES=*) line="TRUSTED_PROXIES=$trusted_proxies" ;;
      COMPOSE_PROFILES=*) line="COMPOSE_PROFILES=$profiles" ;;
      BACKUP_PUBLIC_KEY=*) line="BACKUP_PUBLIC_KEY=$public_key" ;;
    esac
    printf '%s\n' "$line"
  done <.env.example
}

get_image() {
  say "Loading the app. This can take a few minutes."
  docker compose --env-file "$draft" pull app || {
    say "It cannot be loaded, so it is built here instead."
    docker compose --env-file "$draft" build app || fail "The app could not be built, see above. It needs about 1.5 GB of free memory."
  }
}

create_backup_key() {
  local keys image
  # Compose names the image of the database as well, in any order.
  image=$(docker compose --env-file "$draft" config --images app | awk '!/^postgres:/ { image = $0 } END { print image }')
  # Without a log, as Docker would keep the private key in it.
  keys=$(docker run --rm --log-driver none --network none "$image" age-keygen 2>/dev/null) ||
    fail "No key for the backups could be created."
  public_key=$(sed -n 's/^# public key: //p' <<<"$keys")
  say "Backups are locked with a key. This is the only one that opens them:

  $(grep '^AGE-SECRET-KEY-1' <<<"$keys")

Save it in your password manager now. It is shown only this once and kept nowhere on this server."
  while true; do
    ask 'Type "saved" when you have it, or "skip" for backups without a key:'
    case $answer in
      saved) return ;;
      skip)
        public_key=''
        say "Without a key, everybody who gets hold of a backup can read it. How to add one later: https://lucio-orlando.github.io/tellerwoche/backups.html#key"
        return
        ;;
    esac
  done
}

prepare_backup_folder() {
  local folder in_container=(docker compose run --rm --no-deps -T)
  folder=$(sed -n 's/^BACKUP_DIR=//p' .env | tr -d '\r')
  [[ ${folder:=./backups} != ./backups ]] || mkdir -p backups
  # The app runs as user 1000, on Linux often another one than whoever runs this script.
  "${in_container[@]}" backup test -w /backups </dev/null 2>/dev/null || {
    [[ $folder == ./backups ]] ||
      fail "The folder for backups, $folder, is missing or not writable for user 1000. See https://lucio-orlando.github.io/tellerwoche/settings.html#BACKUP_DIR"
    "${in_container[@]}" --user 0 --cap-add CHOWN backup chown node:node /backups </dev/null
  }
}

start() {
  say "Starting."
  docker compose up --detach --wait --wait-timeout 300 || {
    docker compose ps --all
    fail "Tellerwoche has not started. The reason is in: docker compose logs
Once it is solved, run this script again. It goes on with the same settings."
  }
}

check_docker
# A copy that nobody has filled in is as good as none.
if [[ -e .env ]] && ! cmp -s .env .env.example; then
  say "There is an .env already. It stays as it is."
  prepare_backup_folder
  start
  say "Tellerwoche is running: $(sed -n 's/^APP_URL=//p' .env | tr -d '\r')
If nobody has an account yet, add /setup to the address. The setup code is SETUP_TOKEN in .env."
  exit
fi

check_for_old_database
choose "Where will Tellerwoche run?
  1  Only on this computer, which is enough to try it
  2  On a server with an address of its own, so that phones can reach it as well
Your choice:" 2
where=$answer
find_port
if [[ $where == 1 ]]; then
  app_url="http://localhost:$app_port"
else
  ask_for_address
  ask_for_proxy
  proxy=$answer
fi
postgres_password=$(random) auth_secret=$(random) setup_token=$(random)

settings >"$draft"
get_image
if [[ $where == 2 ]]; then create_backup_key; fi
settings >"$draft"
mv "$draft" .env
prepare_backup_folder
start

say "Tellerwoche is running. Create the first account here:

  Address     $app_url/setup
  Setup code  $setup_token"
case $where${proxy:-} in
  1) say "It can only be reached from this computer. For phones, see https://lucio-orlando.github.io/tellerwoche/server.html" ;;
  21) say "The certificate can take a minute. If the page does not open: docker compose logs caddy" ;;
  22) say "Point your proxy or tunnel to http://127.0.0.1:$app_port first." ;;
  23) say "What is in front of the app still has to be connected, see https://lucio-orlando.github.io/tellerwoche/server.html#steps" ;;
esac
[[ $where == 1 ]] || say "Save a copy of .env in your password manager as well. No backup contains it."
