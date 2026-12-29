<img src="src/app/icon.svg" width="72" alt="">

# Tellerwoche

A self-hosted meal planner for one household: plan the week, and the app works out the shopping list, what is left at home and what everybody eats.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/week-wide-dark.webp">
  <img src="docs/images/week-wide-light.webp" alt="The week from Monday to Sunday as seven columns, each in its own colour. Every day has its meals and, below them, how much of their calorie goal Anna, Beat and Mia reach. Today is wider, with a button to cook and the dish on a large plate.">
</picture>

It runs in Docker on a server at home and is meant to be reached over the internet with HTTPS. The interface speaks German, English, Spanish, French and Italian, and each person chooses. The pictures show the German one.

## Try it

You need [Docker](https://docs.docker.com/get-started/get-docker/) and [Git](https://git-scm.com/downloads), and nothing else:

```sh
git clone https://github.com/lucio-orlando/tellerwoche.git
cd tellerwoche
./setup.sh
```

On Windows, run this in Git Bash, which comes with Git, with `bash setup.sh` as the last line. Answer `1` for this computer. The script loads the app, starts it, and shows the address where you create the first account.

Then it can only be reached from this computer. For phones, it needs [a server with an address of its own](#first-start).

## What it does

| | | |
|---|---|---|
| <img src="docs/images/week.webp" width="240" alt="The week on a phone as seven coloured bands. Today is open, with dinner, breakfast, and bars for the calories and protein of each person. The other days are closed and name their main dish."> | <img src="docs/images/portions.webp" width="240" alt="A planned dinner in the colour of its day. A bar shows how the 4 servings are divided: 1 for Anna, 1.2 for Beat, 0.8 for Mia, and 1 is left over. Below are the calories of each person, with buttons for less and more."> | <img src="docs/images/recipe.webp" width="240" alt="A recipe in the colour of the day it is planned for, with a picture of the dish, its calories, protein, fat and carbohydrates per serving, and the ingredients."> |
| **Week** | **Portions** | **Recipe** |
| <img src="docs/images/cooking.webp" width="240" alt="Cooking mode in the colour of the day. Step 4 of 5 fills the screen in large type, with a bar for each step and buttons for back, ingredients and next."> | <img src="docs/images/shopping.webp" width="240" alt="The shopping list by shop section. A line for a planned meal says how much to buy and, in their colours, which days need it. At the top, each of these days has a button."> | <img src="docs/images/stock.webp" width="240" alt="The stock at home. What is low comes first, then everything by shop section. Some foods have an amount, others only say whether they are there, low or out."> |
| **Cooking** | **Shopping list** | **Stock** |

- **The week leads to the shopping list.** The list holds what the planned meals need and the stock does not have. It follows when somebody changes the plan, a recipe or the stock. Two people in the shop see what the other has ticked.
- **Every day has its own colour.** A planned meal has it, and so do its cooking mode and the tags on the shopping list that say which day needs what. A recipe has the colour of the day it is planned for next. The weekday, or the word "today", stands with the colour. On a phone, the week is seven bands, and a tap opens a day. On a wide screen, it is seven columns. The app is light or dark like your device, unless you choose one of them in the settings.
- **One dish, a portion for each.** Whoever has a calorie goal gets a share that fits it, and everybody can change the shares by hand. The app adds up calories, protein, fat and carbohydrates per person and day. The values come from the Swiss Food Composition Database. Leftovers can be planned as another meal.
- **Recipes from a link.** The app reads the ingredients and steps of a recipe page and matches each ingredient with a food. What it is not sure about, it asks. Recipes can also be pasted as text or written by hand.
- **Everybody reads in their own language.** The app and its foods are in German, English, Spanish, French and Italian. With a key for the [AI](#translating-recipes), recipes are translated as well, into the languages that your household chooses. The original stays one tap away.
- **A ranking instead of a grade.** Which recipes have the most protein, fibre or vegetables, and which the least saturated fat or calories? Each of these is a list of its own, with the value of every recipe. The page of a recipe names what it has much of. There is no overall health score, as one number would hide what it is made of. A recipe with a missing value has no place, and the app says why.
- **A stock without bookkeeping.** Scan the barcodes of what you bought. Meals take their ingredients off by themselves. Fruit, milk or oil are only "there", "low" or "out", so nobody has to count apples. What is low comes first. If an amount is too old to be trusted, the app asks before it makes the next list.
- **Cooking mode.** One step per screen in large type, with the amounts for the servings you cook, and the screen stays on. On a computer, the ingredients, the steps and what comes next stand beside it, and the arrow keys turn the page. At the end it says how many grams go on each plate.
- **Goals and weight stay private.** The app shows your goals to others only if you allow it, and your weight to nobody, not even an administrator. This has [limits](#an-administrator-cannot-sign-in): an administrator can reset your login, whoever runs the server can read its database, and a hidden calorie goal can be guessed from your portions.
- **No account with anybody else.** You sign in to your own server. The app has no advertising and no tracking. It asks others only for the recipe pages you import, for barcodes it does not know, and, if you set a key, for [help with recipes from an AI](#ai-for-recipes-optional). [Alerts](#alerts-by-email-optional) go through a mail server of your choice, or not at all.

## What it does not do

These are decisions, not gaps to be filled later. The [architecture](docs/architecture.md#decisions-and-their-price) gives the reasons for the main ones.

- **It does not work offline.** In a shop without reception, you cannot open the list. If it is open already, ticks wait and are sent later.
- **It is not a food diary.** It counts what was planned, and you correct what was different.
- **It is not exact about the stock.** Amounts are estimates that somebody confirms now and then.
- **It does not count spices.** Pepper and cinnamon have 0 calories here.
- **It does not know prices, shops or offers,** and it orders nothing.
- **It is for one household.** Nobody can register, only follow an invitation.
- **It gives no advice on health.** It suggests no goals and does not judge a weight.

## Built with

| | Why |
|---|---|
| Next.js 16, React 19 | Pages read the database on the server, so there is no separate API to keep in step |
| TypeScript 7 | Plan, list and stock share their types, and a missing translation does not compile |
| PostgreSQL 17 | Several phones change the same list at once, which needs real transactions and row locks |
| Drizzle | Typed queries close to SQL, and migrations as plain SQL files that can be read in a review |
| Zod | Forms, settings, recipe pages and answers of the AI are all checked before anything uses them |
| Tailwind CSS, Radix UI | One set of colours and sizes. Radix brings the keyboard and screen reader behaviour of dialogs and menus |
| Own sign-in with Argon2id and jose | No other service to run or to trust. It has its [price](docs/architecture.md#decisions-and-their-price) |
| zxing-wasm | Reads barcodes on the phone itself, so the camera picture never leaves it |
| Claude API, optional | Reads recipe pages that have no structured data, and translates recipes. Limited in cost, and off without a key |
| Vitest, Playwright, axe | Rules, database, whole weeks in a browser, and accessibility |

The code, the tests and this documentation were written with [Claude Code](https://claude.com/claude-code), from my requirements and a design that I approved.

## Contents

- **Run it:** [Try it](#try-it) · [What you need](#what-you-need) · [First start](#first-start) · [Reaching the app](#reaching-the-app) · [On the Home Screen](#on-the-home-screen) · [Scanning packages](#scanning-packages) · [AI for recipes](#ai-for-recipes-optional) · [Alerts by email](#alerts-by-email-optional) · [Updating](#updating) · [Backups](#backups) · [After a break-in](#after-a-break-in) · [Limits when signing in](#limits-when-signing-in) · [An administrator cannot sign in](#an-administrator-cannot-sign-in)
- **Change it:** [Development](#development) · [Architecture](docs/architecture.md) · [Security](SECURITY.md)
- [License](#license)

The next sections are the guide for whoever runs the server.

## What you need

This is for a server. On a computer of your own, Docker is enough, see [Try it](#try-it).

- A server with Docker Engine 28 or newer and Docker Compose 2.33.1 or newer. The packages of many Linux distributions are older, those [of Docker itself](https://docs.docker.com/engine/install/) are not. Its processor can be of the usual kind (amd64) or arm64, such as a Raspberry Pi with a 64-bit system.
- About 200 MB of free memory, and more while several people use it at once. Only to [build the image yourself](#updating) takes 1.5 GB.
- A domain or subdomain, for example `essen.example.ch`. The app needs an address of its own, without a path behind it.
- One way for visitors to reach it: a reverse proxy you already run, the included Caddy, or a tunnel.
- Outgoing connections for the app: DNS, and ports 80 and 443 to import recipes, for the optional [AI](#ai-for-recipes-optional), and to [look up new barcodes](#scanning-packages) at `world.openfoodfacts.org`. For the optional [alerts](#alerts-by-email-optional), also the port of your mail server.
- A phone for everybody who signs in, with an app that shows two-factor codes. The Passwords app of an iPhone can do that, and on Android, for example, Google Authenticator.

## First start

1. Get the code and start the script:

   ```sh
   git clone https://github.com/lucio-orlando/tellerwoche.git
   cd tellerwoche
   ./setup.sh
   ```

   It asks where the app will run, for its address, and [how visitors reach it](#reaching-the-app). Then it writes `.env` with secrets of its own, creates the folder and the key for the [backups](#backups), and starts everything. If it stops, for example because Docker is too old, it says why. You can run it again at any time: it never changes an `.env` that is there already.

2. Save the private key for the backups in your password manager when the script shows it. It is shown only this once, and without it, nobody can open a backup.

3. If the script says so, connect your proxy or tunnel, see [Reaching the app](#reaching-the-app).

4. Open the address that the script shows, enter the setup code, and create the first administrator. The page closes for good afterwards, and you can delete the line with `SETUP_TOKEN` from `.env`.

5. Sign in. The app now asks you to connect an authenticator app on your phone, and lets nobody in without it. Save the ten recovery codes that it shows at the end: they are the way in without the phone. Then invite the others under Settings → People. Settings is the round button with your first letter. On `http://localhost`, where nobody else gets in, the phone is optional.

   If every code is said to be wrong, compare the clock of the server with that of the phone. They may be half a minute apart, not more: `date` shows it, and `timedatectl` whether the server sets its clock by itself.

6. Save a copy of `.env` in your password manager. Backups do not contain it, and without `AUTH_SECRET` no code from a phone works after a restore.

### Without the script

It does nothing that you cannot do yourself:

1. Create the folder for backups. On Linux, it must belong to user 1000, as which the app runs:

   ```sh
   mkdir -m 700 backups
   sudo chown 1000:1000 backups
   cp .env.example .env
   chmod 600 .env
   ```

2. Fill in `.env`. Create `POSTGRES_PASSWORD`, `AUTH_SECRET` and `SETUP_TOKEN` with `openssl rand -hex 32`, one value each. `APP_URL` is the public address, such as `https://essen.example.ch`. For the other settings, see [Reaching the app](#reaching-the-app) and the next section.

3. Start it:

   ```sh
   docker compose up -d
   docker compose ps
   ```

   `app`, `db` and `backup` should become healthy. A service called `prepare` runs before the app: it creates the tables, loads the foods and ends. Go on with step 4 above. The setup code is the value of `SETUP_TOKEN`.

### A key for the backups

The script creates one on a server. To do it by hand, or later:

```sh
docker run --rm --log-driver none --network none ghcr.io/lucio-orlando/tellerwoche age-keygen
```

The line that starts with `AGE-SECRET-KEY-1` is the private key. Save it in your password manager now: it is shown only this once, and without it, nobody can open a backup. Enter the public key, which starts with `age1`, as `BACKUP_PUBLIC_KEY` in `.env`, and run `docker compose up -d`. It can only lock backups, so the server never needs the private one. The command keeps nothing, also not in the log of Docker. If you would rather not see the key on the server at all, answer `skip` when the script shows one, and run `age-keygen` on your own computer, after installing [age](https://age-encryption.org) there.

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
3. Run `./setup.sh` and choose the included Caddy. If there is an `.env` already, set `TRUSTED_PROXIES=172.16.0.0/12` and `COMPOSE_PROFILES=caddy` there, and run `docker compose up -d`.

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

In the stock and on the shopping list, the button to scan opens the camera. Browsers only allow that for an address with HTTPS. Without it, or without a camera, the number below the barcode can be typed.

The pictures stay on the phone. If your household has not scanned a barcode before, the server asks the public database [Open Food Facts](https://openfoodfacts.org) what it stands for. It sends the number of the barcode and the name and version of this app, and nothing about you. Open Food Facts also sees the public address of your server, as every website does. After that, the app knows the product and does not ask again.

These requests go to `world.openfoodfacts.org`, port 443. That is the name to look for in the logs of your router or DNS server, and the one to block there if you do not want this. Everything else keeps working: you then say yourself what a new package is.

The product data comes from Open Food Facts under the [ODbL](https://opendatacommons.org/licenses/odbl/1-0/).

## AI for recipes (optional)

Without AI, you sort the ingredients of imported recipes by hand; everything else works the same. With an API key from Anthropic, Claude reads recipes from pages without structured data and splits ingredient lines into amount, unit and food. A person checks the result.

**What is sent:** the text of the recipe page, or only its ingredient lines if the page has structured data. The text of a page can include the comments below the recipe. Text that somebody pastes is sent as it is, and of a recipe written by hand, the ingredient lines. If recipes are [translated](#translating-recipes), their titles, ingredients and steps are sent too. The app never adds names of your household, plans, goals or weights.

| Setting in `.env` | Default | |
|---|---|---|
| `ANTHROPIC_API_KEY` | empty | Without it, there is no AI |
| `AI_MODEL` | `claude-haiku-5-5` | Or `claude-sonnet-5-6` (20 times the price), `claude-opus-5-6` (40 times) |
| `AI_MONTHLY_LIMIT_USD` | 2 | For everybody together. Can only be lowered, down to what one request can cost: 0.018 for Haiku, 0.36 for Sonnet, 0.72 for Opus |
| `AI_DAILY_REQUESTS` | 30 | Per person. Can only be lowered |

After changing `.env`, run `docker compose up -d`. A restart is not enough, because containers keep the settings they were created with. If a value is not allowed, the app does not start, and `docker compose logs app` says which one and why.

Before each request, the app reserves the most it can cost, and corrects this to the real cost afterwards. If the result stays unknown, the highest cost remains counted. When a limit is reached, imports go on without AI. Administrators see the cost of the month under Settings → AI for recipes.

### Translating recipes

Under Settings → AI for recipes, an administrator chooses the languages your household needs. With German and Spanish, a German recipe is translated only into Spanish, and an English one into both. The app tells the language by the small words of a recipe, which costs nothing. If that is not clear, as in a very short recipe or a Portuguese one, it is translated into all chosen languages. Nothing is translated until a language is chosen.

- **New and changed recipes** are translated by themselves. After a change, only the texts that are new are sent, about a minute later. These requests count for the person who made the change.
- **All other recipes** wait for a button on the same page, such as "Translate 42 recipes". It shows about what this will cost, and translates only what is missing. These requests do not count for the day of a person, but for the monthly limit like all others.
- **The cost** with Haiku is about 0.1 to 0.2 US cents for a usual recipe and language. Two languages at once cost less than twice as much.
- **The original is always kept.** People change the original, never the translation, and a recipe and its cooking mode both have a button to see it. The app compares the numbers of each text and their measures, also degrees and minutes, with the original. If they differ, it shows the original of that text instead.
- A language that is switched off keeps what has been translated already.

Foods have their names in all five languages without any AI. Names that somebody types in stay as they are.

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

## Alerts by email (optional)

With a mail server in the settings, the app writes to people when something happens to their login, so that they do not have to look for it. Without one, they find it under Settings → Activity, except for one thing: that somebody has entered the right password and then no code at all.

| Who | About what |
|---|---|
| the person | a sign-in from a browser that is not known, the right password without the code, many wrong codes, a recovery code that was used, a signed-in device that was copied or has changed its browser |
| the person | a new password, a link for one, two-factor sign-in turned on or off or moved to a new phone, new recovery codes |
| all administrators | an invitation that was used, somebody with new admin rights, no good backup for two days |

The mails go to the address with which somebody signs in. They say what happened, when and on what kind of device, in the language of that person. They contain no names, no visitor's address, nothing about plans or goals, and never a link. So a mail with a link is not from the app.

| Setting in `.env` | |
|---|---|
| `SMTP_URL` | `smtps://name:password@mail.example.ch` for port 465, or `smtp://name:password@mail.example.ch` for port 587. Add another port at the end: `:2525`. Write special characters in the name and the password as in web addresses, such as `%40` for `@` and `%24` for `$` |
| `MAIL_FROM` | The sender, for example `essen@example.ch`. The mail server has to accept it for this name |

The connection is always encrypted. If the mail server cannot do that, nothing is sent. Whoever controls your server can read this password, so take a mailbox or an access that is only for the app, if your provider offers that.

After changing `.env`, run `docker compose up -d`, and then try it:

```sh
docker compose exec app node test-mail.mjs anna@example.ch
```

If the mail server does not answer, the app tries again for two days. Administrators see under Settings whether alerts are on and whether one could not be sent, until the next one gets through. `docker compose logs app` has the reason. The same thing causes at most ten mails a day for each person, and some things fewer.

## Updating

```sh
git pull
docker compose pull
docker compose up -d
```

GitHub builds the image from this repository, and only once all [checks](#tests) have passed, so it can be there up to an hour after the code. If you change something yourself, or would rather not use a ready-made image, build it from your folder: `docker compose up -d --build` takes the place of the last two lines.

If the update changes the database, `prepare` makes a backup first. Without a good backup, nothing is changed and the app does not start; `docker compose logs prepare` has the reason. The same happens if the change itself fails: the database stays as it was. A restart does not get around this: the app checks before each start that its database is up to date.

**From a version without the required phone:** after the update, everybody who has no authenticator app connected yet is led to that step, also on devices that are signed in, and may have to enter their password. Do it at home, and not in the shop. Set [`BACKUP_PUBLIC_KEY`](#a-key-for-the-backups) as well.

This also brings the security updates for the parts underneath. The images of Node.js, PostgreSQL and Caddy are fixed by their digest, so that nobody can exchange them unnoticed, and Dependabot proposes the new digests every week. In a copy of your own without Dependabot, renew them yourself: `docker buildx imagetools inspect postgres:17` shows the current one at the top. Replace it in `compose.yaml` and `compose.test.yaml`, do the same for `caddy:2`, and for `node:24-trixie-slim` in the `Dockerfile`.

Every update leaves the previous image behind, about 500 MB. `docker image prune` removes images that nothing uses any more, also those of other projects.

To go back to an older version after its database has been updated, check out that version, set `APP_IMAGE=ghcr.io/lucio-orlando/tellerwoche:` in `.env` with what `git rev-parse HEAD` says at the end, and [restore](#restoring) the backup made just before the update. Empty `APP_IMAGE` again before the next update.

## Backups

Every night at 03:00 Zurich time, the `backup` service writes `backup-YYYYMMDD-HHMMSS.tar.gz.age` with the database and all images to `backups/`. If the server was off, it catches up as soon as it runs again. A picture that is saved or deleted during those seconds may be missing or left over. After a success, backups older than 14 days are deleted, but the newest 14 always stay, whatever their age. For another folder, set `BACKUP_DIR` in `.env`; it needs the same owner.

Every archive is read back completely before it counts. If a backup fails, the service tries again every hour. The app itself does not see the backups. The service only tells it the time of the last good one, at most a minute later. Administrators see it in the settings, with a warning once it is more than two days old, and get an [alert](#alerts-by-email-optional) if these are on.

```sh
docker compose ps backup          # unhealthy: no good backup for 26 hours
docker compose logs backup        # what went wrong
sudo cat backups/last-success     # start of the last good backup, in UTC
docker compose exec backup scripts/backup.sh   # make one now
```

**If the disk is full,** the backup fails, leaves nothing unfinished behind, and keeps all older ones. Make room with `docker image prune` and `docker builder prune`, or move old backups to another device. The next attempt follows within the hour. If the database stopped as well, `docker compose up -d` starts it again.

**A backup contains everything:** names, emails, goals, weights, plans, password hashes and the encrypted two-factor secrets. It is therefore encrypted with [age](https://age-encryption.org) for `BACKUP_PUBLIC_KEY`. Whoever gets hold of a file, also on another device, can do nothing with it without the private key, and that is not on the server.

- **Without `BACKUP_PUBLIC_KEY`,** backups are still made, but everybody who gets hold of the file can read them. Their names end in `.tar.gz`, and the settings show a warning. To encrypt from now on, create [a key](#a-key-for-the-backups) and make a backup. Older ones stay readable until they are deleted after 14 days, or until you delete them, together with their copies.
- **If the private key is lost,** nobody can open the backups that were made for it, not even you. The running app is not affected. Create a new key at once, and make a backup.
- **A new key** only counts for new backups. Keep the old private key as long as there are backups for it.

### Copies on another device

A backup on the same disk does not help if the disk breaks. Fetch them regularly from another device, for example with a nightly job:

```sh
rsync -a --include='backup-*.tar.gz*' --exclude='*' user@server:tellerwoche/backups/ tellerwoche-backups/
```

The user on the server must be allowed to read the folder, so it has to be user 1000 or root. This command never deletes copies, so clean up old ones yourself. Fetching is safer than sending: whoever breaks into the server cannot delete the copies. Keep the private key and the copy of `.env` somewhere else than the backups.

### Restoring

A restore replaces the database and all images. Whatever was entered after the backup is lost, everyone has to sign in again, and open invitations and password links stop working.

```sh
docker compose stop app backup
docker compose run --rm restore                                    # lists the backups
docker compose run --rm restore backup-20270115-030000.tar.gz.age  # asks before it changes anything
docker compose up -d
```

It asks for the private key. Paste it from your password manager; it is neither shown nor saved. To see whether a backup and your key fit together, without changing anything and while the app runs:

```sh
docker compose run --rm restore --check backup-20270115-030000.tar.gz.age
```

Do this once after the first backup, and then now and again. Only this shows that the key in your password manager is the right one.

The archive is checked and the data prepared on the side first. If anything goes wrong, the running data stays as it is. A backup from an older version is brought up to date at the next start. One from a newer version is refused until you update the app. If a restore is interrupted, for example by a power failure, the app does not start until `docker compose run --rm restore` has finished or undone it.

**Accounts go back in time as well.** The passwords from the time of the backup are valid again, and so are recovery codes used since then and accounts removed since then. The phone that was connected then is the right one again; whoever had none yet connects one at the next sign-in. Weight entries deleted since then are back too. Open Settings → People afterwards, remove accounts that should be gone, and ask everyone to renew what they have changed since, above all a password that somebody else had learned.

If the current data might still be needed, make a backup of it first. Restore only backups you made yourself: a foreign file brings its own accounts, and its database part can contain commands that run in your database.

### On a new server

1. Get the code, but do not run the script yet. Put your saved `.env` into the folder first. `AUTH_SECRET` must be the same.
2. Run `./setup.sh`. With an `.env`, it asks nothing and starts the app, still without your data.
3. Copy the backup into the folder with `sudo cp backup-20270115-030000.tar.gz.age backups/`, and run `sudo chown -R 1000:1000 backups`.
4. Restore it as above, from `docker compose stop app backup` on.

If `AUTH_SECRET` is lost, no code from a phone works any more. Help the first administrator with `--disable-two-factor`, as described [below](#an-administrator-cannot-sign-in). They can then help the others.

`scripts/test-restore.sh` proves on your machine that backup and restore work, and that the database user of the app can neither run programs nor read files on the database server. It uses an installation of its own, which it removes again, and ends with `restore ok`.

## After a break-in

Somebody was in the app, or you suspect it. Take these steps in this order.

If only one person's password became known, and that person is no administrator, it is enough that they change it under Settings → Password. This signs out their other devices. The same is enough for an administrator with two-factor sign-in, if Settings → Activity shows nothing that nobody can explain, above all no sign-in: without a code, the password alone lets nobody in.

**If somebody may have controlled the server itself,** and not only the app, nothing on it can be trusted any more. Do steps 1 to 3, set the server up from scratch, and go on with step 4 there, with a new copy of this repository. [On a new server](#on-a-new-server) says how the backup gets there. Prefer a [copy on another device](#copies-on-another-device), which nobody on the server could change. No volume has to be deleted there.

Then also replace every other secret that was on the server: SSH keys, the token of the tunnel, the access to your DNS or dynamic DNS, and the key of the proxy's certificate, which you should have revoked. If you have restored a backup there while somebody may have been watching, they can have the private key for the backups as well: create a new one, and delete the copies made for the old one once you no longer need them. With the old token of a tunnel, for example, the intruder could still take the place of the new server.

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

4. **Replace the secrets in `.env`.** Create new values for `AUTH_SECRET` and `POSTGRES_PASSWORD` with `openssl rand -hex 32`. Leave `AUTH_SECRET_PREVIOUS` and `ANTHROPIC_API_KEY` empty, and delete the line with `SETUP_TOKEN`. If there is an `SMTP_URL`, change that password at your mail provider and enter the new one.

   The new `AUTH_SECRET` signs everyone out on all devices. It also makes all authenticator apps and recovery codes useless, so nobody gets in before step 6. With the old value in `AUTH_SECRET_PREVIOUS`, stolen sessions would go on working. It does not change passwords, nor does it end open invitations and password links. The next step does both.

5. **Start with an empty database, and restore a backup into it.** The new database takes the new password. Choose the last backup from before the break-in. If you do not know when that was, take the one from step 1: nothing is lost then, but whatever the intruder changed is still there. **If somebody may have reached the database itself or the server, use only a backup from before:** a later one can contain hidden commands that go on working after the restore. The last command makes all old passwords useless: whoever tries one is only told that it did not work.

   ```sh
   git pull
   docker compose pull
   docker compose down
   docker volume rm tellerwoche_db tellerwoche_data
   docker compose run --rm restore                                    # lists the backups
   docker compose run --rm restore backup-20270115-030000.tar.gz.age
   docker compose exec db psql -U meal -c "update \"user\" set password_hash = 'none'"
   ```

6. **Give everyone a new password and a new second factor.** Start the app, and create a link for yourself:

   ```sh
   docker compose up -d
   docker compose exec app node reset-admin.mjs anna@example.ch --disable-two-factor
   ```

   Open it, set a password, sign in and connect your phone again. Then go through Settings → People. Remove accounts that nobody knows, and admin rights that somebody should not have. For everyone else, turn off two-factor sign-in, so that they connect their phone again as well, and create a link for a new password. Whoever used the old password elsewhere has to change it there too.

7. **Keep an eye on it.** Look at Settings → Activity again in the next days. Create a new [API key](#limit-and-key-at-anthropic) only now, and save the new `.env` in your password manager. Delete the copies from step 1 once you no longer need them, as they contain everything.

Nothing can be called back that somebody has read: names, emails, goals, weights, plans and password hashes, also from every backup they could reach that was not encrypted. The app itself cannot open the backups, so somebody who was only in there has seen the current data, and not what was deleted before.

## Limits when signing in

Guessing passwords and codes has to be slow, without strangers being able to lock out the household. These wrong attempts are possible:

| From | Passwords | Codes, once the password is right |
|---|---|---|
| a browser that has signed in to this login before | 10 in 15 minutes of its own, and then those of all others | 10 in 15 minutes and 30 in 24 hours of its own, and then those of all others |
| all other browsers | 10 in 15 minutes per email and address, 30 per address, 100 per email from anywhere | 10 in 15 minutes and 30 in 24 hours per login, from anywhere |

With IPv6, a whole line (`/48`) also has a limit of its own, 60 attempts and 20 per email, as one line has countless addresses. Recovery codes count like codes from the phone.

**A browser is known** once somebody has signed in there completely, with the code if there is one. It keeps a cookie for a year that says only this. The cookie signs nobody in and replaces neither password nor code. Whoever copies it can use up the attempts that this one browser has of its own; it then counts like any other until the next sign-in. A new password, or a new phone for the codes, makes all earlier cookies worthless. Only the browser in which that was done stays known.

**If codes are blocked for a day,** somebody has probably guessed 30 times with the right password. The person can still

- sign in on a browser that is known,
- set a new password on a device that is still signed in, or with a link from an administrator, which starts the count anew,
- as an administrator whom nobody else can help, use the command [below](#an-administrator-cannot-sign-in).

Long before that, after 10 wrong codes in 24 hours, the app shows a notice to this person that somebody seems to know the password, until there is a new one or the notice is put away. In a browser that is known it takes 30, as a wrong clock is more likely there. Do not turn two-factor sign-in off then: it is what still keeps the other person out.

Settings → Activity lists blocked attempts, and also when a signed-in device suddenly uses another browser or system. That can be a stolen cookie.

Requests that are too large or broken leave one short line per hour and kind in the log, so that they cannot push out the lines that matter. Any other error is written in full, but the same one only five times an hour. If there are very many different ones, the rest get a short line each, and at some point one that says that it stops. Errors that a request can cause count apart from those of the app itself, so nobody can hide these.

## An administrator cannot sign in

This prints a link that sets a new password, once and within 24 hours:

```sh
docker compose exec app node reset-admin.mjs anna@example.ch
```

If the phone with the two-factor codes and the recovery codes are both lost, add `--disable-two-factor`. It also forgets the phone and signs out all of this person's devices. At the next sign-in, the app asks to connect a new one. Until then, the password alone is enough, so do it right away. Leave it out if only too many wrong codes were entered: the new password starts their count anew.

Everyone else gets such a link from an administrator, under Settings → People. For a lost phone, an administrator turns off two-factor sign-in there. Whoever still has the old phone, or a recovery code, connects a new one without help, under Settings → Two-factor sign-in.

**This means that an administrator can get into any account of the household.** Whoever creates such a link can also open it, set a password and sign in as that person, once they have turned off two-factor sign-in there if it is on. They would then see what the app shows to nobody else, such as hidden goals and weight entries. Give admin rights only to people whom everybody trusts with that.

What the person is told:

- Their old password no longer works, and all their devices are signed out.
- After the next sign-in, the app says who created the link and when, until somebody presses "Got it" or changes the password. That can also be the administrator, if they sign in first.
- For 90 days, the link, the new password and the sign-ins are listed under Settings → Activity, for the person and for all administrators. Nobody can remove them there.

## Development

How the parts work together, and why, is in [docs/architecture.md](docs/architecture.md). Read it before you change the plan, the list, the stock or the look.

### What you need to develop

- Node.js 24 or newer, as in `.nvmrc`.
- Docker, for the databases. PostgreSQL 17 of your own also works to develop with.
- For the browser tests, once: `npx playwright install chromium`. One of them also needs `openssl`.

### First start as a developer

1. Get the code, and start a database that keeps its data in a volume:

   ```sh
   git clone https://github.com/lucio-orlando/tellerwoche.git
   cd tellerwoche
   docker run -d --name tellerwoche-dev -e POSTGRES_PASSWORD=dev -p 127.0.0.1:5433:5432 \
     -v tellerwoche-dev:/var/lib/postgresql/data postgres:17
   npm ci
   ```

2. Create the settings and a folder for pictures. Git ignores both.

   ```sh
   cat > .env <<END
   DATABASE_URL=postgres://postgres:dev@127.0.0.1:5433/postgres
   APP_URL=http://localhost:3000
   DATA_DIR=.data
   AUTH_SECRET=$(openssl rand -hex 32)
   SETUP_TOKEN=$(openssl rand -hex 32)
   END
   mkdir .data
   ```

   Outside Docker, `DATA_DIR` has to be set, as the default `/data` only exists in the container.

3. Create the tables, load the foods and start the app:

   ```sh
   npm run db:prepare
   npm run dev
   ```

4. Open `http://localhost:3000/setup` and enter the `SETUP_TOKEN` from `.env` as the setup code. Use exactly this address, as signing in does not work at `127.0.0.1`.

Run `npm run db:prepare` again whenever there are new migrations or foods. It makes no backup first, which a server does. To start over: `docker rm -f tellerwoche-dev && docker volume rm tellerwoche-dev`.

### Tests

| Command | What it checks | Takes about |
|---|---|---|
| `npm test` | Types, and the rules in `src/domain` and other code without a database | 15 seconds |
| `npm run test:int` | Server functions with a real database: households kept apart, locks, sign-in, imports, migrations | 5 minutes |
| `npm run test:e2e` | Builds the app and uses it in a browser: every screen, a whole week with two phones, accessibility | 75 minutes |
| `npm run test:year` | A household plans, shops and eats for 52 weeks: how often the list misses something or asks for too much | 7 minutes |

The times are from a laptop with 14 cores that was also busy with other things, with 2 processes for `test:int`. The browser tests run one after the other. GitHub runs the first three for every pull request, the browser tests in six parts at the same time, and also builds the image, restores a backup with it (`scripts/test-restore.sh`), and goes through the first start in a new copy of the repository, for a computer and for a server (`scripts/test-setup.sh`). When all of that has passed on the main branch, it publishes the image.

- All but the first start a throwaway PostgreSQL from `compose.test.yaml` in memory. It stays on for the next run. To stop it: `docker compose -f compose.test.yaml down`.
- Run the simulated year before and after you change a rule for the stock or the list, and compare the figures it prints. `YEAR_WEEKS=4` makes it short, and with `YEAR_SEED=2` other things happen by chance.
- For a single file, add a part of its name: `npm run test:int -- weights`.
- On a slow or busy computer, use fewer processes: `npm run test:int -- --maxWorkers=2`.
- For two working copies at the same time, give the second one other ports and another project: `COMPOSE_PROJECT_NAME=tellerwoche-test-2 TEST_DB_PORT=54330 E2E_PORT=3200 npm run test:e2e`. The browser tests also use the three ports after `E2E_PORT`.
- No test needs a key or the internet. Recipe pages, Open Food Facts and the AI are played by the tests.

### Where things are

| Folder | |
|---|---|
| `src/domain` | The rules: portions, needs, stock, list, dates, units. No database and no React |
| `src/server` | Everything that reads or writes data. What acts for a member takes that member first |
| `src/server/import`, `src/server/ai` | Recipes from a link, and the optional AI |
| `src/server/mail` | The optional alerts by email |
| `src/db` | Tables in `schema`, migrations, loading the foods |
| `src/app` | Pages and server actions. The addresses are German: `plan`, `einkauf`, `rezepte`, `vorrat` |
| `src/ui`, `src/forms`, `src/client` | Shared components, forms, and hooks for the browser |
| `src/messages`, `src/i18n` | All texts in five languages, and how they are filled in |
| `src/proxy.ts` | Runs before every page: renews sessions, refuses foreign forms, sets the content policy |
| `drizzle` | Migrations as SQL |
| `data` | The foods that the app ships, and the decisions made by hand about them |
| `scripts` | Backup and restore, building foods and icons |
| `tests` | `unit`, `integration`, `e2e`, `year`, and `readme` for the pictures above |

### Adding a migration

1. Change the tables in `src/db/schema`.
2. Run `npm run db:generate -- --name=what_it_does`. It writes an SQL file to `drizzle`. Read it: what it does to existing rows is up to you, and you can add to it by hand.
3. Run `npm run db:prepare`, then `npm run test:int`.

A table with data of a household needs a `household_id`. Without a known owner, `tests/integration/isolation.test.ts` fails, and also if a new server function is not tried with the data of another household. Never change a migration that others may have run.

### Adding a text

1. Write it in `src/messages/de-CH.ts`, with "ss" and "du". This file also defines which texts there are.
2. Add it to `en.ts` and `es.ts`. Until then, `npm run typecheck` fails. A unit test compares placeholders such as `{name}`.
3. Use it with `getI18n()` on the server or `useI18n()` in the browser. `fill` puts in the values, and `plural` chooses between one and several. Every page brings the texts for the browser along, so a group that only the server needs is left out in `BrowserMessages` and `forBrowser`.

### Adding a food

The foods come from the [Swiss Food Composition Database](https://naehrwertdaten.ch/de/downloads/), version 7.1. Its Excel file is not in this repository. Save it as `data/source/swiss-foods-7.1.xlsx`.

1. Decide what is missing:
   - another word for a food that is there: `data/food-words.json`,
   - a spice, or a variety with the values of another food: `data/own-foods.json`, with the next free number below 0,
   - what one piece weighs: `data/portions.json`,
   - words for it in the other languages: `data/translations.json`,
   - its name in the other languages: `data/food-names.json`. Every food needs one in each of them.
2. Run `npm run foods:build -- data/source/swiss-foods-7.1.xlsx`. It writes `data/foods.json`, which is never changed by hand.
3. Run `npx vitest run tests/unit/build-foods.test.ts`. It fails if a word could mean two foods, or if the file was not built again.
4. Run `npm run db:prepare` to load the foods into your database.

### Taking the pictures again

```sh
npm run pictures
```

This builds the app, lets an invented household live in it on a fixed day, and writes all pictures of this page to `docs/images`. The household and its recipes are in `tests/readme/household.ts`. Look at the pictures before you commit them.

### Contributing

- Open an issue before a large change. Report security problems [in private](SECURITY.md) instead.
- A change comes with a test that fails without it, and all tests above pass.
- Every text is there in five languages. Code and comments are in English, and a comment says why, not what.
- New dependencies need a good reason. Versions are exact.
- Commits are small, with a message such as `fix(list): keep ticked items when the plan changes`.

## License

The code is under the [MIT License](LICENSE).

The food data is not part of that and keeps the terms of its sources. The values of the foods come from the Swiss Food Composition Database of the Federal Food Safety and Veterinary Office, and product data from [Open Food Facts](https://openfoodfacts.org) under the [ODbL](https://opendatacommons.org/licenses/odbl/1-0/).
