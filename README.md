# Tellerwoche

A self-hosted meal planner for one household, in German, English and Spanish. It runs in Docker on a home server and is meant to be reached over the internet with HTTPS.

This is the guide for whoever runs the server.

## What you need

- A server with Docker Engine 28 or newer and Docker Compose 2.33.1 or newer.
- A domain or subdomain, for example `essen.example.ch`. The app needs an address of its own, without a path behind it.
- One way for visitors to reach it: a reverse proxy you already run, the included Caddy, or a tunnel.
- Outgoing connections for the app: DNS, and ports 80 and 443 to import recipes, for the optional [AI](#ai-for-recipes-optional), and to [look up new barcodes](#scanning-packages) at `world.openfoodfacts.org`.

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

   `app`, `db` and `backup` should become healthy. A service called `prepare` runs before the app: it creates the tables, loads the foods and ends.

5. Open `/setup` at your address, enter the value of `SETUP_TOKEN` as the setup code, and create the first administrator. The page closes for good afterwards, and you can delete the line with `SETUP_TOKEN` from `.env`. Turn on two-factor sign-in under Settings, then invite the others under Settings → People.

6. Save a copy of `.env` in your password manager. Backups do not contain it, and without `AUTH_SECRET` nobody with two-factor sign-in gets in after a restore.

## Reaching the app

The app itself speaks plain HTTP on `127.0.0.1:3000` of the server, which nobody else can reach. Something in front of it has to provide HTTPS. With an address other than localhost, the app refuses to start without `https://` in `APP_URL`.

Always open the app at exactly the address in `APP_URL`. At any other, such as the server's IP address or the same name with `www.`, the pages appear, but every form is refused, also the first one at `/setup`. The log then names both addresses: `docker compose logs app`.

Whatever you use must

- pass on the original `Host` header,
- add the visitor's address to `X-Forwarded-For`, or replace the header with it,
- lead visitors from `http://` to `https://`, and [tell browsers to stay there](#security-headers),
- be the only way to the app.

### TRUSTED_PROXIES

[Attempts to sign in are limited](#limits-when-signing-in), among others per visitor address. The app learns the address from `X-Forwarded-For`, but only if `TRUSTED_PROXIES` is set, because without a proxy anyone could write that header. If it is empty, all visitors share the same limits, except in browsers that are known, and the log says so at the start.

List the addresses or ranges of your proxies, separated by commas. The app reads the header from the right, skips these addresses, and takes the first other one as the visitor.

| Proxy | Value |
|---|---|
| on the same server, outside Docker | `127.0.0.1` |
| in Docker, including the Caddy below | `172.16.0.0/12` |
| on another machine | its address |

**With `TRUSTED_PROXIES` set, only the proxy may reach the app's port.** Anyone else could invent addresses and get around the limits. Leave `APP_BIND` at `127.0.0.1` if you can. If the proxy runs on another machine, set `APP_BIND` to the server's address in the home network and let the firewall admit only the proxy, for example with the [script below](#optional-firewall-rules). Docker's published ports bypass `ufw`, so test it from a third device.

To check the result, sign in with a phone over mobile data and open Settings → Activity. It should show the public address of the phone, not one that starts with `172.` or `192.168.`.

### Security headers

The app sends its own, among them a content security policy that differs each time. Let them through as they are: a second policy from the proxy can stop the app from working, and one in place of the app's takes its protection away. Also turn off everything in the proxy or tunnel that adds scripts to pages, as the policy refuses them.

One header is left to the proxy, `Strict-Transport-Security`. With it, browsers use only HTTPS for this address, so that nobody on the way can show a false login over HTTP. It applies to the whole host name and all its ports, for as long as it says, and cannot be taken back before. Only you know whether something else on that name still needs HTTP. If not, send:

```
Strict-Transport-Security: max-age=31536000
```

The Caddy below does so. To check it, look for the header in the answer to:

```sh
curl -sI https://essen.example.ch/login
```

### A reverse proxy you already run

If it runs outside Docker, point it to `http://127.0.0.1:3000`. For nginx:

```nginx
location / {
    proxy_pass http://127.0.0.1:3000;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    # Only in the server block for HTTPS, see "Security headers".
    add_header Strict-Transport-Security "max-age=31536000" always;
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

A tunnel needs no open ports, and also works if your provider gives you no public address. With Cloudflare Tunnel, run `cloudflared` on the server, point it to `http://localhost:3000` and set `TRUSTED_PROXIES=127.0.0.1`. HTTPS then ends at the provider of the tunnel, which can read everything, including passwords. The [header for HTTPS](#security-headers) is a setting there as well, as is the redirect from `http://`.

### Optional: firewall rules

Two things only a firewall on the Docker host can do:

- **Keep the app away from the home network.** To import a recipe, the app opens an address somebody typed in. It refuses private addresses itself, but it cannot know the public address of your router, and some routers show their login page there to devices at home. The rules close that gap, and would also hold back an intruder who got into the app.
- **Admit only the proxy,** if it runs on another machine.

**These rules have not been tested on a real Linux server.** Check them as described below. They are for Docker's usual iptables rules. Save this as `/usr/local/sbin/tellerwoche-firewall`, set the values at the top, and make it executable with `sudo chmod 755`:

```sh
#!/bin/sh
set -eu
dns=192.168.1.1       # the DNS server in the home network, often the router
public=203.0.113.7    # the public address of the router
proxy=                # the address of the proxy, only if it is another machine
port=3000             # APP_PORT
# The network card to the home network: the one with the default route.
lan=$(ip route show default | awk '{ print $5; exit }')

bridge=br-$(docker network inspect -f '{{slice .Id 0 12}}' tellerwoche_default)
iptables -N TELLERWOCHE 2>/dev/null || iptables -F TELLERWOCHE

# Answers may always pass.
iptables -A TELLERWOCHE -m conntrack --ctstate ESTABLISHED,RELATED -j RETURN
if [ -n "$proxy" ]; then
  iptables -A TELLERWOCHE -i "$lan" ! -s "$proxy" -p tcp -m conntrack --ctorigdstport "$port" -j DROP
fi
for protocol in udp tcp; do
  iptables -A TELLERWOCHE -i "$bridge" -d "$dns" -p "$protocol" --dport 53 -j RETURN
done
for target in 10.0.0.0/8 172.16.0.0/12 192.168.0.0/16 "$public"; do
  iptables -A TELLERWOCHE -i "$bridge" ! -o "$bridge" -d "$target" -j REJECT
done

iptables -C DOCKER-USER -j TELLERWOCHE 2>/dev/null || iptables -I DOCKER-USER -j TELLERWOCHE
```

The rules are lost when the server restarts. To load them each time, save this as `/etc/systemd/system/tellerwoche-firewall.service` and run `sudo systemctl enable --now tellerwoche-firewall`:

```ini
[Unit]
Description=Firewall rules for Tellerwoche
Requires=docker.service
After=docker.service

[Service]
Type=oneshot
ExecStart=/usr/local/sbin/tellerwoche-firewall

[Install]
WantedBy=multi-user.target
```

Then check that the first command fails, and that the second one prints 200:

```sh
docker compose exec app node -e "fetch('http://192.168.1.1', { signal: AbortSignal.timeout(5000) }).then((r) => console.log(r.status))"
docker compose exec app node -e "fetch('https://example.com').then((r) => console.log(r.status))"
```

With a proxy on another machine, also check from a third device that `curl http://<server>:3000` gets no answer.

After `docker compose down`, the next `docker compose up -d` creates a new network, for which the script has to run again. So it does whenever the public address changes. The rules do not cover services on the Docker host itself, nor the way through a proxy's network that the app has joined.

## On the Home Screen

Tellerwoche can be put on the Home Screen of a phone, where it opens like an app of its own:

- iPhone, in Safari: Share, then "Add to Home Screen".
- Android, in Chrome: the menu, then "Add to Home screen" or "Install".

It still needs a connection to your server.

## Scanning packages

In the stock and on the shopping list, *Scannen* opens the camera. Browsers only allow that for an address with HTTPS. Without it, or without a camera, the number below the barcode can be typed.

The pictures stay on the phone. If your household has not scanned a barcode before, the server asks the public database [Open Food Facts](https://openfoodfacts.org) what it stands for. It sends the number of the barcode and the name and version of this app, and nothing about you. Open Food Facts also sees the public address of your server, as every website does. After that, the app knows the product and does not ask again.

These requests go to `world.openfoodfacts.org`, port 443. That is the name to look for in the logs of your router or DNS server, and the one to block there if you do not want this. Everything else keeps working: you then say yourself what a new package is.

The product data comes from Open Food Facts under the [ODbL](https://opendatacommons.org/licenses/odbl/1-0/).

## AI for recipes (optional)

Without AI, you sort the ingredients of imported recipes by hand; everything else works the same. With an API key from Anthropic, Claude reads recipes from pages without structured data and splits ingredient lines into amount, unit and food. A person checks the result.

**What is sent:** the text of the recipe page, or only its ingredient lines if the page has structured data. The text of a page can include the comments below the recipe. Text that somebody pastes is sent as it is, and of a recipe written by hand, the ingredient lines. The app never adds names of your household, plans, goals or weights.

| Setting in `.env` | Default | |
|---|---|---|
| `ANTHROPIC_API_KEY` | empty | Without it, there is no AI |
| `AI_MODEL` | `claude-haiku-5-5` | Or `claude-sonnet-5-6` (20 times the price), `claude-opus-5-6` (40 times) |
| `AI_MONTHLY_LIMIT_USD` | 2 | For everybody together. Can only be lowered, down to what one request can cost: 0.018 for Haiku, 0.36 for Sonnet, 0.72 for Opus |
| `AI_DAILY_REQUESTS` | 30 | Per person. Can only be lowered |

After changing `.env`, run `docker compose up -d`. A restart is not enough, because containers keep the settings they were created with. If a value is not allowed, the app does not start, and `docker compose logs app` says which one and why.

Before each request, the app reserves the most it can cost, and corrects this to the real cost afterwards. If the result stays unknown, the highest cost remains counted. When a limit is reached, imports go on without AI. Administrators see the cost of the month under Settings → AI for recipes.

### Limit and key at Anthropic

Whoever controls your server can read the key and use it without the app. Only a limit at Anthropic holds then:

| Somebody has | Limit in the app | Limit in the Claude Console |
|---|---|---|
| the login of a person | holds | holds |
| access to the database | does not hold, the count can be changed | holds |
| control of the server | does not hold, the key works elsewhere too | holds |

So set up both in the [Claude Console](https://platform.claude.com), as an administrator of your organization there:

1. Under [Workspaces](https://platform.claude.com/settings/workspaces), create a workspace only for this app. Do not use the default workspace.
2. Under [Spend limits](https://platform.claude.com/spending/spend-limits), choose it under *Workspace limits* and set a *Monthly spend limit* of USD 5. Add an email notification at USD 2. Anthropic does not document how exactly the limit is kept, so a little more may be spent.
3. Under [Billing](https://platform.claude.com/spending/billing) → *Manage auto-reload*, check that it is off. Then no new credit is bought by itself.
4. Under [Service accounts](https://platform.claude.com/keys/service-accounts), create an account for this app and add it to the new workspace. If you are asked for a role, it needs one that may use the API, such as *Workspace Developer*.
5. Under [API keys](https://platform.claude.com/keys/api-keys), create a key:
   - *Scope*: the new workspace, never the whole organization. This is what limits the key, as every service account also belongs to the default workspace.
   - *Linked account*: the service account. A key linked to yourself also works, but acts in your name and stops when you leave the organization. Do not choose *Not linked*, the old kind of key.
   - *Expires*: *Never*, as the key stays on your server and you replace it by hand. This cannot be changed later. With a date, the AI stops working on that day until you set a new key.
6. The key is shown only once. Write it into `.env` and run `docker compose up -d`.

With a fixed public IP address, you can also allow only your own addresses, under [Security](https://platform.claude.com/settings/security) → *IP allowlist* (beta). The list applies to the whole organization, and to people who use the Console as well. Keep *Allow admins to access this settings page from any IP address* on, or you can lock yourself out.

**After a break-in, or if the key may have leaked, first delete it** under [API keys](https://platform.claude.com/keys/api-keys). Until then, whoever has it can spend up to the limit of the workspace, about USD 5, again every month. Clean up the server before you create a new key, see [After a break-in](#after-a-break-in).

### If the AI does not answer

`docker compose logs app` has a line with the reason:

| Reason | Meaning |
|---|---|
| `400 invalid_request_error` | The limit of the workspace may be reached. A faulty request looks the same, so compare the cost in the Console with the limit |
| `401` | The key is wrong, or was deleted |
| `403` | The service account has no role that may use the API, or the address of the server is not on the IP allowlist |

Restoring an older backup also brings back the AI cost counted at that time, so the app may spend more than its limit in that month. The limit in the Console is not affected.

To see how well it works and what it costs, run `npm ci` and `npm run ai:try` in a copy of the repository with the key in `.env`. This sends one request with 20 sample lines, which the limits of the app do not count. No accuracy has been measured yet.

## Updating

```sh
git pull
docker compose up -d --build
```

If the update changes the database, `prepare` makes a backup first. Without a good backup, nothing is changed and the app does not start; `docker compose logs prepare` has the reason. The same happens if the change itself fails: the database stays as it was. A restart does not get around this: the app checks before each start that its database is up to date.

This also brings the security updates for the parts underneath. The images of Node.js, PostgreSQL and Caddy are fixed by their digest, so that nobody can exchange them unnoticed, and Dependabot proposes the new digests every week. In a copy of your own without Dependabot, renew them yourself: `docker buildx imagetools inspect postgres:17` shows the current one at the top. Replace it in `compose.yaml` and `compose.test.yaml`, do the same for `caddy:2`, and for `node:24-trixie-slim` in the `Dockerfile`.

Every update leaves the previous image behind, about 500 MB. `docker image prune` removes images that nothing uses any more, also those of other projects.

To go back to an older version after its database has been updated, check out that version, run `docker compose build`, and [restore](#restoring) the backup made just before the update.

### Older installations: fewer rights for the app

In installations from before 27 December 2026, the app uses a database user who may do everything, even run programs in the container of the database. This says `on` there, and `off` in newer ones:

```sh
docker compose exec db psql -U meal -Atc "show is_superuser"
```

Everything keeps working after an update, but only a new database gets the user with fewer rights. To change over, update as above, and then move the data with a backup. This takes a few minutes, and afterwards everyone has to sign in again:

```sh
docker compose stop app
docker compose exec backup scripts/backup.sh        # ends with the name of the backup, for below
sudo cp backups/backup-20270115-201500.tar.gz ..    # a second copy, as the next step deletes the database
docker compose down
docker volume rm tellerwoche_db
docker compose run --rm restore backup-20270115-201500.tar.gz
docker compose up -d
```

If the backup reports an error, stop there: nothing has been deleted yet, and `docker compose up -d` starts the app again. If only the restore fails, solve the problem it names and repeat it; the data is in the backup.

## Backups

Every night at 03:00 Zurich time, the `backup` service writes `backup-YYYYMMDD-HHMMSS.tar.gz` with the database and all images to `backups/`. If the server was off, it catches up as soon as it runs again. A picture that is saved or deleted during those seconds may be missing or left over. After a success, backups older than 14 days are deleted, but the newest 14 always stay, whatever their age. For another folder, set `BACKUP_DIR` in `.env`; it needs the same owner.

Every archive is read back completely before it counts. If a backup fails, the service tries again every hour. The app itself does not see the backups. The service only tells it the time of the last good one, at most a minute later. Administrators see it in the settings, with a warning once it is more than two days old.

```sh
docker compose ps backup          # unhealthy: no good backup for 26 hours
docker compose logs backup        # what went wrong
sudo cat backups/last-success     # start of the last good backup, in UTC
docker compose exec backup scripts/backup.sh   # make one now
```

**If the disk is full,** the backup fails, leaves nothing unfinished behind, and keeps all older ones. Make room with `docker image prune` and `docker builder prune`, or move old backups to another device. The next attempt follows within the hour. If the database stopped as well, `docker compose up -d` starts it again.

**A backup contains everything:** names, emails, goals, weights, plans, password hashes and the encrypted two-factor secrets. Only user 1000 and root can read the files. Keep copies just as private, best on an encrypted disk.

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

The archive is checked and the data prepared on the side first. If anything goes wrong, the running data stays as it is. A backup from an older version is brought up to date at the next start. One from a newer version is refused until you update the app. If a restore is interrupted, for example by a power failure, the app does not start until `docker compose run --rm restore` has finished or undone it.

**Accounts go back in time as well.** The passwords from the time of the backup are valid again, and so are recovery codes used since then and accounts removed since then. Two-factor sign-in is on or off as it was. Weight entries deleted since then are back too. Open Settings → People afterwards, remove accounts that should be gone, and ask everyone to renew what they have changed since, above all a password that somebody else had learned.

If the current data might still be needed, make a backup of it first. Restore only backups you made yourself: a foreign file brings its own accounts, and its database part can contain commands that run in your database.

On a new server:

1. Follow steps 1 and 2 of [First start](#first-start), but use your saved `.env`. `AUTH_SECRET` must be the same.
2. Copy the backup into the folder with `sudo cp backup-20270115-030000.tar.gz backups/`, and run `sudo chown -R 1000:1000 backups`.
3. Run `docker compose build`, then the restore and `docker compose up -d` as above.

If `AUTH_SECRET` is lost, people with two-factor sign-in cannot get in. Help the first administrator with `--disable-two-factor`, as described next.

`scripts/test-restore.sh` proves on your machine that backup and restore work, and that the database user of the app can neither run programs nor read files on the database server. It uses an installation of its own, which it removes again, and ends with `restore ok`.

## After a break-in

Somebody was in the app, or you suspect it. Take these steps in this order.

If only one person's password became known, and that person is no administrator, it is enough that they change it under Settings → Password. This signs out their other devices.

**If somebody may have controlled the server itself,** and not only the app, nothing on it can be trusted any more. Do steps 1 to 3, set the server up from scratch, and go on with step 4 there, with a new copy of this repository. For the backup, prefer a [copy on another device](#copies-on-another-device), which nobody on the server could change. No volume has to be deleted there.

1. **Stop the app, and keep what is there.** From now on, nobody gets in. The copy keeps old backups from being cleaned up, and the new backup holds the state of today, with its traces:

   ```sh
   docker compose stop app
   sudo cp -a backups ../tellerwoche-backups
   docker compose exec backup scripts/backup.sh
   docker compose logs --timestamps > ../tellerwoche-logs.txt
   ```

2. **Delete the API key** in the Claude Console, if you use AI, under [API keys](https://platform.claude.com/keys/api-keys). Until then, whoever has it can spend up to the limit of the workspace.

3. **Find out when it began.** This lists what happened around the accounts in the last 90 days. Look for sign-ins, links and administrators that nobody can explain. Whoever got into the app itself could also change this list.

   ```sh
   docker compose exec db psql -U meal -P pager=off -c "select e.created_at, e.type, p.name, e.address
     from security_event e left join person p on p.id = e.person_id order by e.created_at"
   ```

4. **Replace the secrets in `.env`.** Create new values for `AUTH_SECRET` and `POSTGRES_PASSWORD` with `openssl rand -hex 32`. Leave `AUTH_SECRET_PREVIOUS` and `ANTHROPIC_API_KEY` empty, and delete the line with `SETUP_TOKEN`.

   The new `AUTH_SECRET` signs everyone out on all devices. It also makes all authenticator apps and recovery codes useless, so nobody with two-factor sign-in gets in before step 6. With the old value in `AUTH_SECRET_PREVIOUS`, stolen sessions would go on working. It does not change passwords, nor does it end open invitations and password links. The next step does both.

5. **Start with an empty database, and restore a backup into it.** The new database takes the new password. Choose the last backup from before the break-in. If you do not know when that was, take the one from step 1: nothing is lost then, but whatever the intruder changed is still there. The last command makes all old passwords useless: whoever tries one is only told that it did not work.

   ```sh
   git pull
   docker compose build
   docker compose down
   docker volume rm tellerwoche_db tellerwoche_data
   docker compose run --rm restore                                # lists the backups
   docker compose run --rm restore backup-20270115-030000.tar.gz
   docker compose exec db psql -U meal -c "update \"user\" set password_hash = 'none'"
   ```

6. **Give everyone a new password and a new second factor.** Start the app, and create a link for yourself:

   ```sh
   docker compose up -d
   docker compose exec app node reset-admin.mjs anna@example.ch --disable-two-factor
   ```

   Open it, set a password, sign in and turn on two-factor sign-in again. Then go through Settings → People. Remove accounts that nobody knows, and admin rights that somebody should not have. For everyone else, turn off two-factor sign-in if it is on, and create a link for a new password. Whoever used the old password elsewhere has to change it there too.

7. **Keep an eye on it.** Look at Settings → Activity again in the next days. Create a new [API key](#limit-and-key-at-anthropic) only now, and save the new `.env` in your password manager. Delete the copies from step 1 once you no longer need them, as they contain everything.

Nothing can be called back that somebody has read: names, emails, goals, weights, plans and password hashes, also from every backup they could reach. The app itself cannot open the backups, so somebody who was only in there has seen the current data, and not what was deleted before. In an installation from before 27 December 2026 that has not been updated since, it can.

## Development

Outside Docker, set `DATA_DIR` to a writable folder; the default `/data` only exists in the container.

## Limits when signing in

Guessing passwords and codes has to be slow, without strangers being able to lock out the household. These wrong attempts are possible:

| From | Passwords | Codes, once the password is right |
|---|---|---|
| a browser that has signed in to this login before | 10 in 15 minutes, of its own | 10 in 15 minutes and 30 in 24 hours, of its own |
| all other browsers | 10 in 15 minutes per email and address, 30 per address, 100 per email from anywhere | 10 in 15 minutes and 30 in 24 hours per login, from anywhere |

With IPv6, a whole line (`/48`) also has a limit of its own, 60 attempts and 20 per email, as one line has countless addresses. Recovery codes count like codes from the phone.

**A browser is known** once somebody has signed in there completely, with the code if there is one. It keeps a cookie for a year that says only this. The cookie signs nobody in and replaces neither password nor code. Whoever copies it can try as often as that one browser, and use up its attempts. If that happens, delete the cookies of the app there: the browser then counts like any other until the next sign-in. A new password, or turning two-factor sign-in on or off, makes all these cookies worthless.

**If codes are blocked for a day,** somebody has probably guessed 30 times with the right password. The person can still

- sign in on a browser that is known,
- set a new password on a device that is still signed in, or with a link from an administrator, which starts the count anew,
- as an administrator whom nobody else can help, use the command [below](#an-administrator-cannot-sign-in).

The app also shows a notice to this person that somebody seems to know the password, until there is a new one or the notice is put away. Do not turn two-factor sign-in off then: it is what still keeps the other person out.

Settings → Activity lists blocked attempts, and also when a signed-in device suddenly uses another browser or system. That can be a stolen cookie.

Requests that are too large or broken leave one short line per hour and kind in the log, so that they cannot push out the lines that matter. Any other error is written in full, but the same one only five times an hour.

## An administrator cannot sign in

This prints a link that sets a new password, once and within 24 hours:

```sh
docker compose exec app node reset-admin.mjs anna@example.ch
```

If the phone with the two-factor codes and the recovery codes are both lost, add `--disable-two-factor`. It also turns two-factor sign-in off and signs out all of this person's devices. Leave it out if only too many wrong codes were entered: the new password starts their count anew.

Everyone else gets such a link from an administrator, under Settings → People.

**This means that an administrator can get into any account of the household.** Whoever creates such a link can also open it, set a password and sign in as that person, once they have turned off two-factor sign-in there if it is on. They would then see what the app shows to nobody else, such as hidden goals and weight entries. Give admin rights only to people whom everybody trusts with that.

What the person is told:

- Their old password no longer works, and all their devices are signed out.
- After the next sign-in, the app says who created the link and when, until somebody presses "Got it" or changes the password. That can also be the administrator, if they sign in first.
- For 90 days, the link, the new password and the sign-ins are listed under Settings → Activity, for the person and for all administrators. Nobody can remove them there.
