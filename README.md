# Tellerwoche

A self-hosted meal planner for one household, in German, English and Spanish. It runs in Docker on a home server and is meant to be reached over the internet with HTTPS.

This is the guide for whoever runs the server.

## What you need

- A server with Docker Engine 28 or newer and Docker Compose 2.33.1 or newer.
- A domain or subdomain, for example `essen.example.ch`. The app needs an address of its own, without a path behind it.
- One way for visitors to reach it: a reverse proxy you already run, the included Caddy, or a tunnel.
- Outgoing connections for the app: DNS, and ports 80 and 443 to import recipes.

## First start

1. Get the code and create the folder for backups. It must belong to user 1000, as which the app runs:

   ```sh
   git clone <address of this repository> tellerwoche
   cd tellerwoche
   mkdir -m 700 backups
   sudo chown 1000:1000 backups
   cp .env.example .env
   chmod 600 .env
   ```

2. Fill in `.env`. Create `POSTGRES_PASSWORD`, `AUTH_SECRET` and `SETUP_TOKEN` with `openssl rand -hex 32`, one value each. `APP_URL` is the public address, such as `https://essen.example.ch`.

3. Decide [how visitors reach the app](#reaching-the-app) and set `TRUSTED_PROXIES` accordingly.

4. Start it:

   ```sh
   docker compose up -d --build
   docker compose ps
   ```

   `app`, `db` and `backup` should become healthy.

5. Open `/setup` at your address, enter the value of `SETUP_TOKEN` as the setup code, and create the first administrator. The page closes for good afterwards. Turn on two-factor sign-in under Settings, then invite the others under Settings → People.

6. Save a copy of `.env` in your password manager. Backups do not contain it, and without `AUTH_SECRET` nobody with two-factor sign-in gets in after a restore.

## Reaching the app

The app itself speaks plain HTTP on `127.0.0.1:3000` of the server, which nobody else can reach. Something in front of it has to provide HTTPS. With an address other than localhost, the app refuses to start without `https://` in `APP_URL`.

Whatever you use must

- pass on the original `Host` header,
- add the visitor's address to `X-Forwarded-For`, or replace the header with it,
- be the only way to the app.

### TRUSTED_PROXIES

Login attempts are limited per visitor address. The app learns the address from `X-Forwarded-For`, but only if `TRUSTED_PROXIES` is set, because without a proxy anyone could write that header. If it is empty, all visitors share the same limits, and the log says so at the start.

List the addresses or ranges of your proxies, separated by commas. The app reads the header from the right, skips these addresses, and takes the first other one as the visitor.

| Proxy | Value |
|---|---|
| on the same server, outside Docker | `127.0.0.1` |
| in Docker, including the Caddy below | `172.16.0.0/12` |
| on another machine | its address |

**With `TRUSTED_PROXIES` set, only the proxy may reach the app's port.** Anyone else could invent addresses and get around the limits. Leave `APP_BIND` at `127.0.0.1` if you can. If the proxy runs on another machine, set `APP_BIND` to the server's address in the home network and let the firewall admit only the proxy. Docker's published ports bypass `ufw`, so test it from a third device.

To check the result, sign in with a phone over mobile data and open Settings → Activity. It should show the public address of the phone, not one that starts with `172.` or `192.168.`.

### A reverse proxy you already run

If it runs outside Docker, point it to `http://127.0.0.1:3000`. For nginx:

```nginx
location / {
    proxy_pass http://127.0.0.1:3000;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
}
```

If it runs in Docker, `127.0.0.1` is the wrong place, since every container has its own. Let the app join the proxy's network with a `compose.override.yaml`, which Compose reads by itself, and point the proxy to `http://tellerwoche-app-1:3000`:

```yaml
services:
  app:
    networks:
      - proxy

networks:
  proxy:
    external: true
    name: name-of-the-proxy-network
```

**Access logs:** invitations and password links carry their secret in the address, as `/einladung/<secret>` and `/passwort/<secret>`. They work once and for a limited time, but until then whoever reads the log can use them. Turn the access log off for these two paths, or hide the last part. The [Caddyfile](Caddyfile) here shows how to do it in Caddy; note that Caddy's error messages contain the address as well.

### Caddy

For a server without a proxy. Caddy gets the certificate by itself and renews it.

1. Point the domain to your home address, with an `A` record for IPv4 and an `AAAA` record for IPv6 if you have it. If the address changes, use dynamic DNS.
2. Forward ports 80 and 443 (TCP, and 443 also UDP) from the router to the server.
3. In `.env`, set `TRUSTED_PROXIES=172.16.0.0/12`, and `COMPOSE_PROFILES=caddy` so that every command below includes Caddy.
4. Run `docker compose up -d --build`. The same without the setting is `docker compose --profile caddy up -d --build`.

The certificate appears within a minute. If not, `docker compose logs caddy` has the reason.

The included [Caddyfile](Caddyfile) keeps the secrets of links out of the logs, refuses requests over 2 MB, and tells browsers to use only HTTPS for this address for a year.

### A tunnel

A tunnel needs no open ports, and also works if your provider gives you no public address. With Cloudflare Tunnel, run `cloudflared` on the server, point it to `http://localhost:3000` and set `TRUSTED_PROXIES=127.0.0.1`. HTTPS then ends at the provider of the tunnel, which can read everything, including passwords.

### Optional: keep the app away from the home network

To import a recipe, the app opens an address somebody typed in. It refuses private addresses itself, but it cannot know the public address of your router, and some routers show their login page there to devices at home. A firewall rule on the Docker host closes that gap, and would also hold back an intruder who got into the app.

This is for Linux with Docker's usual iptables rules. Set the first two values; the router is often also the DNS server, which must stay reachable:

```sh
dns=192.168.1.1        # the DNS server in the home network
public=203.0.113.7     # the public address of the router
bridge=br-$(docker network inspect -f '{{slice .Id 0 12}}' tellerwoche_default)

for target in 10.0.0.0/8 172.16.0.0/12 192.168.0.0/16 "$public"; do
  sudo iptables -I DOCKER-USER -i "$bridge" ! -o "$bridge" -d "$target" -j REJECT
done
for protocol in udp tcp; do
  sudo iptables -I DOCKER-USER -i "$bridge" -d "$dns" -p "$protocol" --dport 53 -j RETURN
done
# Answers to the proxy and to visitors.
sudo iptables -I DOCKER-USER -i "$bridge" -m conntrack --ctstate ESTABLISHED,RELATED -j RETURN
```

Then check that the first command fails and the second one prints 200:

```sh
docker compose exec app node -e "fetch('http://192.168.1.1', { signal: AbortSignal.timeout(5000) }).then((r) => console.log(r.status))"
docker compose exec app node -e "fetch('https://example.com').then((r) => console.log(r.status))"
```

The rules are gone after a restart of the server, no longer match after `docker compose down`, and need a new `public` whenever that address changes. They do not cover services on the Docker host itself, nor the way through a proxy's network that the app has joined.

## Updating

```sh
git pull
docker compose up -d --build
```

If the update changes the database, the app makes a backup first. Without a good backup it changes nothing and does not start; `docker compose logs app` has the reason. The same happens if the change itself fails: the database stays as it was.

From time to time, also get security updates for the parts underneath:

```sh
docker compose pull --ignore-buildable
docker compose build --pull
docker compose up -d
```

To go back to an older version after its database has been updated, check out that version, run `docker compose build`, and [restore](#restoring) the backup made just before the update.

## Backups

Every night at 03:00 Zurich time, the `backup` service writes `backup-YYYYMMDD-HHMMSS.tar.gz` with the database and all images to `backups/`. If the server was off, it catches up as soon as it runs again. A picture that is saved or deleted during those seconds may be missing or left over. After a success, backups older than 14 days are deleted. For another folder, set `BACKUP_DIR` in `.env`; it needs the same owner.

Every archive is read back completely before it counts. If a backup fails, the service tries again every hour.

```sh
docker compose ps backup          # unhealthy: no good backup for 26 hours
docker compose logs backup        # what went wrong
sudo cat backups/last-success     # start of the last good backup, in UTC
docker compose exec backup scripts/backup.sh   # make one now
```

**A backup contains everything:** names, emails, goals, plans, password hashes and the encrypted two-factor secrets. Only user 1000 and root can read the files. Keep copies just as private, best on an encrypted disk.

### Copies on another device

A backup on the same disk does not help if the disk breaks. Fetch them regularly from another device, for example with a nightly job:

```sh
rsync -a --include='backup-*.tar.gz' --exclude='*' user@server:tellerwoche/backups/ tellerwoche-backups/
```

The user on the server must be allowed to read the folder, so it has to be user 1000 or root. This command never deletes copies, so clean up old ones yourself. Fetching is safer than sending: whoever breaks into the server cannot delete the copies. Keep the copy of `.env` somewhere else than the backups.

### Restoring

A restore replaces the database and all images. Whatever was entered after the backup is lost, everyone has to sign in again, and open invitations and password links stop working.

```sh
docker compose stop app backup
docker compose run --rm restore                                # lists the backups
docker compose run --rm restore backup-20270115-030000.tar.gz  # asks before it changes anything
docker compose up -d
```

The archive is checked and the data prepared on the side first. If anything goes wrong, the running data stays as it is. A backup from an older version is brought up to date at the next start. One from a newer version is refused until you update the app.

If the current data might still be needed, make a backup of it first. Restore only backups you made yourself: the database part of a foreign file could run commands on your database server.

On a new server:

1. Follow steps 1 and 2 of [First start](#first-start), but use your saved `.env`. `AUTH_SECRET` must be the same.
2. Copy the backup into `backups/` and run `sudo chown 1000:1000 backups/*`.
3. Run `docker compose build`, then the restore and `docker compose up -d` as above.

If `AUTH_SECRET` is lost, people with two-factor sign-in cannot get in. Help the first administrator with `--disable-two-factor`, as described next.

`scripts/test-restore.sh` proves on your machine that backup and restore work. It uses an installation of its own, which it removes again, and ends with `restore ok`.

## Development

Outside Docker, set `DATA_DIR` to a writable folder; the default `/data` only exists in the container.

## An administrator cannot sign in

This prints a link that sets a new password, once and within 24 hours:

```sh
docker compose exec app node reset-admin.mjs anna@example.ch
```

If the phone with the two-factor codes and the recovery codes are both lost, add `--disable-two-factor`. It also turns two-factor sign-in off and signs out all of this person's devices.

Everyone else gets such a link from an administrator, under Settings → People.
