<img src="src/app/icon.svg" width="72" alt="">

# Tellerwoche

A self-hosted meal planner for one household: plan the week, and the app works out the shopping list, what is left at home and what everybody eats.

### [Read the guide →](https://lucio-orlando.github.io/tellerwoche/)

[How it works](https://lucio-orlando.github.io/tellerwoche/how-it-works.html) · [On your computer](https://lucio-orlando.github.io/tellerwoche/computer.html) · [On a server](https://lucio-orlando.github.io/tellerwoche/server.html) · [Settings](https://lucio-orlando.github.io/tellerwoche/settings.html) · [Updates and backups](https://lucio-orlando.github.io/tellerwoche/backups.html) · [Safety and help](https://lucio-orlando.github.io/tellerwoche/safety.html)

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/week-wide-dark.webp">
  <img src="docs/images/week-wide-light.webp" alt="The week from Monday to Sunday as seven columns, each in its own colour. Every day has its meals and, below them, how much of their calorie goal Anna, Beat and Mia reach. Today is wider, with a button to cook and the dish on a large plate.">
</picture>

It runs in Docker, on your own computer or on a server that your phones reach over the internet. The interface speaks German, English, Spanish, French and Italian, and each person chooses.

## Try it

You need [Docker](https://docs.docker.com/get-started/get-docker/) and [Git](https://git-scm.com/downloads), and nothing else:

```sh
git clone https://github.com/lucio-orlando/tellerwoche.git
cd tellerwoche
./setup.sh
```

On Windows, run this in Git Bash, which comes with Git, with `bash setup.sh` as the last line. Answer `1` for this computer. The script loads the app, starts it, and shows the address where you create the first account.

Then only this computer can reach it. For phones, it needs [a server with an address of its own](https://lucio-orlando.github.io/tellerwoche/server.html).

## The guide

[The guide](https://lucio-orlando.github.io/tellerwoche/) explains how the app works, how to run it, and everything that can be configured. It has a search, and a list of [what to do if something does not work](https://lucio-orlando.github.io/tellerwoche/safety.html#trouble).

| | |
|---|---|
| [How it works](https://lucio-orlando.github.io/tellerwoche/how-it-works.html) | The week, portions, recipes, the shopping list, cooking, the stock, and what leaves your server |
| [On your computer](https://lucio-orlando.github.io/tellerwoche/computer.html) | The first start, step by step, and what to do if it does not work |
| [On a server](https://lucio-orlando.github.io/tellerwoche/server.html) | With the included Caddy, a proxy of your own or a tunnel, and firewall rules |
| [Settings](https://lucio-orlando.github.io/tellerwoche/settings.html) | Every setting, with an example. Also recipes with AI, its limits, and alerts by email |
| [Updates and backups](https://lucio-orlando.github.io/tellerwoche/backups.html) | Updating, encrypted backups, restoring, and moving to another server |
| [Safety and help](https://lucio-orlando.github.io/tellerwoche/safety.html) | A lost phone, a forgotten password, what administrators can do, and steps after a break-in |

Its texts are in this repository as well, in [guide/pages](guide/pages).

## What it does

| | | |
|---|---|---|
| <img src="docs/images/week.webp" width="240" alt="The week on a phone as seven coloured bands. Today is open, with dinner, breakfast, and bars for the calories and protein of each person. The other days are closed and name their main dish."> | <img src="docs/images/portions.webp" width="240" alt="A planned dinner in the colour of its day. A bar shows how the 4 servings are divided: 1 for Anna, 1.2 for Beat, 0.8 for Mia, and 1 is left over. Below are the calories of each person, with buttons for less and more."> | <img src="docs/images/recipe.webp" width="240" alt="A recipe in the colour of the day it is planned for, with a picture of the dish, its calories, protein, fat and carbohydrates per serving, and the ingredients."> |
| **Week** | **Portions** | **Recipe** |
| <img src="docs/images/cooking.webp" width="240" alt="Cooking mode in the colour of the day. Step 4 of 5 fills the screen in large type, with a bar for each step and buttons for back, ingredients and next."> | <img src="docs/images/shopping.webp" width="240" alt="The shopping list by shop section. A line for a planned meal says how much to buy and, in their colours, which days need it. At the top, each of these days has a button."> | <img src="docs/images/stock.webp" width="240" alt="The stock at home. What is low comes first, then everything by shop section. Some foods have an amount, others only say whether they are there, low or out."> |
| **Cooking** | **Shopping list** | **Stock** |

- **The week leads to the shopping list.** The list holds what the planned meals need and the stock does not have. It follows when somebody changes the plan, a recipe or the stock. Two people in the shop see what the other has ticked.
- **Every day has its own colour.** A planned meal has it, and so do its cooking mode and the tags on the shopping list that say which day needs what. A recipe has the colour of the day it is planned for next. The weekday, or the word "today", stands with the colour. The app is light or dark like your device, unless you choose one of them.
- **One dish, a portion for each.** Whoever has a calorie goal gets a share that fits it, and everybody can change the shares by hand. The app adds up calories, protein, fat and carbohydrates per person and day. The values come from the Swiss Food Composition Database. Leftovers can be planned as another meal.
- **Recipes from a link.** The app reads the ingredients and steps of a recipe page and matches each ingredient with a food. What it is not sure about, it asks. Recipes can also be pasted as text or written by hand.
- **Everybody reads in their own language.** The app and its foods are in German, English, Spanish, French and Italian. With a key for the [AI](https://lucio-orlando.github.io/tellerwoche/settings.html#translating), recipes are translated as well, into the languages that your household chooses. The original stays one tap away.
- **A ranking instead of a grade.** Which recipes have the most protein, fibre or vegetables, and which the least saturated fat or calories? Each of these is a list of its own, with the value of every recipe. The page of a recipe names what it has much of. There is no overall health score, as one number would hide what it is made of. A recipe with a missing value has no place, and the app says why.
- **A stock without bookkeeping.** Scan the barcodes of what you bought. Meals take their ingredients off by themselves. Fruit, milk or oil are only "there", "low" or "out", so nobody has to count apples. What is low comes first. If an amount is too old to be trusted, the app asks before it makes the next list.
- **Cooking mode.** One step per screen in large type, with the amounts for the servings you cook, and the screen stays on. On a computer, the ingredients, the steps and what comes next stand beside it, and the arrow keys turn the page. At the end it says how many grams go on each plate.
- **Goals and weight stay private.** The app shows your goals to others only if you allow it, and your weight to nobody, not even an administrator. This has [limits](https://lucio-orlando.github.io/tellerwoche/safety.html#administrators): an administrator can reset your login, whoever runs the server can read its database, and a hidden calorie goal can be guessed from your portions.
- **No account with anybody else.** You sign in to your own server. The app has no advertising and no tracking. It asks others only for the recipe pages you import, for barcodes it does not know, and, if you set a key, for [help with recipes from an AI](https://lucio-orlando.github.io/tellerwoche/settings.html#ai-key). [Alerts](https://lucio-orlando.github.io/tellerwoche/settings.html#alerts) go through a mail server of your choice, or not at all.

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

## Changing it

[docs/development.md](docs/development.md) has the first start as a developer, the tests, and how to contribute. [docs/architecture.md](docs/architecture.md) explains how the parts work together, and why. Security problems are reported [in private](SECURITY.md).

## License

The code is under the [MIT License](LICENSE).

The food data is not part of that and keeps the terms of its sources. The values of the foods come from the Swiss Food Composition Database of the Federal Food Safety and Veterinary Office, and product data from [Open Food Facts](https://openfoodfacts.org) under the [ODbL](https://opendatacommons.org/licenses/odbl/1-0/).
