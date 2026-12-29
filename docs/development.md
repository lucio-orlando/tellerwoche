# Development

For whoever wants to change something. How the parts work together, and why, is in [architecture.md](architecture.md). Read it before you change the plan, the list, the stock or the look.

## What you need

- Node.js 24 or newer, as in `.nvmrc`.
- Docker, for the databases. PostgreSQL 17 of your own also works to develop with.
- For the browser tests, once: `npx playwright install chromium`. One of them also needs `openssl`.

## First start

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

## Tests

| Command | What it checks | Takes about |
|---|---|---|
| `npm test` | Types, and the rules in `src/domain` and other code without a database | 15 seconds |
| `npm run test:int` | Server functions with a real database: households kept apart, locks, sign-in, imports, migrations | 5 minutes |
| `npm run test:e2e` | Builds the app and uses it in a browser: every screen, a whole week with two phones, accessibility | 75 minutes |
| `npm run test:guide` | Builds [the guide](#changing-the-guide) and uses it in a browser | 10 seconds |
| `npm run test:year` | A household plans, shops and eats for 52 weeks: how often the list misses something or asks for too much | 7 minutes |

The times are from a laptop with 14 cores that was also busy with other things, with 2 processes for `test:int`. The browser tests run one after the other. GitHub runs all but the simulated year for every pull request, the browser tests in six parts at the same time, and also builds the image, restores a backup with it (`scripts/test-restore.sh`), goes through the first start in a new copy of the repository, for a computer and for a server (`scripts/test-setup.sh`), and tries the guide. When all of that has passed on the main branch, it publishes the image and the guide.

- All but the first and the guide start a throwaway PostgreSQL from `compose.test.yaml` in memory. It stays on for the next run. To stop it: `docker compose -f compose.test.yaml down`.
- Run the simulated year before and after you change a rule for the stock or the list, and compare the figures it prints. `YEAR_WEEKS=4` makes it short, and with `YEAR_SEED=2` other things happen by chance.
- For a single file, add a part of its name: `npm run test:int -- weights`.
- On a slow or busy computer, use fewer processes: `npm run test:int -- --maxWorkers=2`.
- For two working copies at the same time, give the second one other ports and another project: `COMPOSE_PROJECT_NAME=tellerwoche-test-2 TEST_DB_PORT=54330 E2E_PORT=3200 npm run test:e2e`. The browser tests also use the three ports after `E2E_PORT`.
- No test needs a key or the internet. Recipe pages, Open Food Facts and the AI are played by the tests.

To see how well the AI reads ingredients and what that costs, put a key into `.env` and run `npm run ai:try`. This sends one request with 20 sample lines, which the limits of the app do not count. No accuracy has been measured yet.

## Where things are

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
| `guide` | [The guide](https://lucio-orlando.github.io/tellerwoche/), as plain HTML, CSS and JavaScript |
| `tests` | `unit`, `integration`, `e2e`, `year`, `guide`, and `readme` for the pictures of the app |

## Adding a migration

1. Change the tables in `src/db/schema`.
2. Run `npm run db:generate -- --name=what_it_does`. It writes an SQL file to `drizzle`. Read it: what it does to existing rows is up to you, and you can add to it by hand.
3. Run `npm run db:prepare`, then `npm run test:int`.

A table with data of a household needs a `household_id`. Without a known owner, `tests/integration/isolation.test.ts` fails, and also if a new server function is not tried with the data of another household. Never change a migration that others may have run.

## Adding a text

1. Write it in `src/messages/de-CH.ts`, with "ss" and "du". This file also defines which texts there are.
2. Add it to `en.ts`, `es.ts`, `fr.ts` and `it.ts`. Until then, `npm run typecheck` fails. A unit test compares placeholders such as `{name}`.
3. Use it with `getI18n()` on the server or `useI18n()` in the browser. `fill` puts in the values, and `plural` chooses between one and several. Every page brings the texts for the browser along, so a group that only the server needs is left out in `BrowserMessages` and `forBrowser`.

## Adding a food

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

## Taking the pictures again

```sh
npm run pictures
```

This builds the app, lets an invented household live in it on a fixed day, and writes the pictures of the README and the guide to `docs/images`. The household and its recipes are in `tests/readme/household.ts`. Look at the pictures before you commit them.

## Changing the guide

The texts are in `guide/pages`, and the settings in `guide/settings.ts`. What has changed for whoever runs or uses the app belongs there, in the same commit.

```sh
npm run guide
python3 -m http.server --bind 127.0.0.1 --directory dist/guide
```

The first command writes it to `dist/guide`, and the second one shows it at `http://localhost:8000`. The colours come from the style sheet of the app and the pictures from `docs/images`. A unit test fails if a setting is missing, or if a link into the guide leads nowhere, also one from a script or from the app.

The search finds every section, every heading in it and every setting by itself. If people call something differently, add their words with `words="…"` to the `<part>` or `<h3>`, or with `words` to the setting, and what they type with the place it should lead to in `tests/unit/guide-search.test.ts`. `QUESTIONS` in `guide/pages.ts` is the list on the start page, which the search shows as well before anybody has typed.

## Updates in a copy of your own

The images of Node.js, PostgreSQL and Caddy are fixed by their digest, so that nobody can exchange them unnoticed, and Dependabot proposes the new digests every week. In a copy without Dependabot, renew them yourself: `docker buildx imagetools inspect postgres:17` shows the current one at the top. Replace it in `compose.yaml` and `compose.test.yaml`, do the same for `caddy:2`, and for `node:24-trixie-slim` in the `Dockerfile`.

## Contributing

- Open an issue before a large change. Report security problems [in private](../SECURITY.md) instead.
- A change comes with a test that fails without it, and all tests above pass.
- Every text is there in five languages. Code and comments are in English, and a comment says why, not what.
- New dependencies need a good reason. Versions are exact.
- Commits are small, with a message such as `fix(list): keep ticked items when the plan changes`.
