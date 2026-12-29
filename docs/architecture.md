# Architecture

For developers who want to change something. How to start and test is in [development.md](development.md).

## The parts

```mermaid
flowchart TD
  phone["Browser on a phone or computer"]
  subgraph app["The app"]
    proxy["src/proxy.ts<br>session, origin, content policy"]
    pages["src/app<br>pages, server actions, routes"]
    server["src/server<br>who may do what, transactions"]
    domain["src/domain<br>pure rules"]
  end
  db[("PostgreSQL")]
  files[("Volume with pictures")]
  web["Recipe pages"]
  off["Open Food Facts"]
  ai["Claude API, optional"]
  mail["Mail server, optional"]
  phone -->|HTTPS| proxy --> pages --> server
  server --> domain
  server --> db
  server --> files
  server -->|safe-fetch| web
  server -->|barcode only| off
  server -->|recipe text only| ai
  server -->|alerts| mail
```

- **[src/domain](../src/domain) holds the rules** and nothing else: how a dish is divided, what is missing, what a purchase counts for. It knows no database and no React. So the rules can be tested with plain values, and the browser uses the same ones while somebody moves a portion.
- **[src/server](../src/server) works with the database.** It checks input, opens the transaction, locks, asks the domain what follows, and writes.
- **[src/app](../src/app) draws.** Pages read on the server, and most changes are server actions. The shopping list and the scanner use routes in [src/app/api](../src/app/api), as they ask often and send changes again after a lost connection.

## Who may see what

[ctx.ts](../src/server/ctx.ts) answers who is asking. The access token only names the login and the session. Household and role are read from the database on each request, so a removed person is out at once.

Functions that act for a member take this `MemberCtx` first and filter by its `householdId`. A record of another household behaves like one that does not exist. An installation has only one household, but the boundary costs little now and could hardly be added later.

Three things are narrower than the household:

- **Goals** are hidden until the person shows them. [people.ts](../src/server/people.ts) decides that. A hidden calorie goal can still be worked out from portions that were divided automatically, and the app says so.
- **Weight** is only for the person. [weights.ts](../src/server/weights.ts) takes no ID of a person at all, so no caller can ask for somebody else's.
- **Logins and cost of the AI** are for administrators.

[isolation.test.ts](../tests/integration/isolation.test.ts) fills two households and calls every function with the IDs of the other one. It finds new functions and tables by itself, and fails until they are covered.

## From the plan to the stock

**The stock is a ledger** ([stock.ts](../src/domain/stock.ts)). Each row of `stock_change` either says what is there (`set`) or what came or went (`delta`), with a reason: scanned, bought, cooked or checked. The stock is the last `set` and every `delta` after it. Rows are never deleted, only marked as void, so each change can be explained and taken back.

**Amounts get old.** Nobody records the carrot that a child ate. After a check, fresh food is trusted for 5 days, oil and spices for 60 and the rest for 14, and after a purchase for 8 at least. Older amounts are in doubt: they count as nothing on the list, and the app asks about them before it makes a new one.

**The list is calculated, not collected** ([list-change.ts](../src/server/list-change.ts)). Everything that changes meals, recipes, foods or the stock runs inside `changeList`. It locks the list, makes the change, adds up what all meals until the last day of the list need, takes off the stock, and brings the open lines up to date. Ticked lines and those written by hand stay. Both happen or neither.

**Meals settle themselves** ([meal-settling.ts](../src/server/meal-settling.ts)). A meal counts as eaten from its usual end, for example 21:00 for dinner. Whoever opens the week, the stock or the list first after midnight makes the app write that into the ledger. So there is no scheduler that could stand still.

### One week as an example

A dish for 4 needs 300 g of rice and is planned for Monday. Anna has a goal of 1842 kcal and Beat one of 2763. All 4 servings are cooked.

| When | What happens | Rice in stock | On the list |
|---|---|---:|---:|
| Sunday, 10:00 | Somebody has checked: 120 g are there. Then the list is made | 120 g | 300 − 120 = 180 g |
| Sunday, in the shop | Beat ticks the rice. The list assumes the amount it asked for | 120 + 180 = 300 g | ticked |
| Sunday, at home | Anna scans two packages of 500 g. They belong to that tick and replace its amount, so nothing is counted twice | 120 + 1000 = 1120 g | ticked |
| Monday, 21:00 | Dinner is over | 1120 − 300 = 820 g | |
| The next list | The same dish again needs 300 g. The purchase is still trusted | 820 g | nothing |

The table on Monday gets one serving per person, so 2 of 4. They are divided by the goals, 2 to 3: Anna 0.8 servings, Beat 1.2, and 2 are left over. Shares are kept in hundredths of a percent and always add up to the whole dish ([portions.ts](../src/domain/portions.ts)). [full-week.spec.ts](../tests/e2e/full-week.spec.ts) plays this week in two browsers, with all numbers worked out by hand.

[purchase.ts](../src/domain/purchase.ts) decides which packages belong to which tick: those scanned within 48 hours, and within 3 hours of the first one.

## Locks

Two phones often change the same thing. To rule out that two transactions wait for each other, all of them lock in one order, described in [locks.ts](../src/server/locks.ts):

1. users, then people, each by ID
2. links, then sessions
3. the shopping list, which is the row of the household
4. meals: dishes first, then leftovers, each by ID
5. foods and their stock, by ID and all at once
6. security events

If you write a new change, start with `changeList` as soon as the list could depend on it. A change of the stock without it throws an error the first time it runs. `list-change.ts` imports the calculation only when it needs it, because the calculation reads meals, recipes and stock, whose files all import `list-change.ts`. `stock.ts` and `purchases.ts` also need each other.

## Signing in

- **Passwords** have at least 12 characters and are kept as Argon2id. At most two are checked at once, so that a flood of attempts cannot fill the memory ([password.ts](../src/server/password.ts)).
- **Two tokens in cookies** ([session.ts](../src/server/session.ts)). The access token lasts 15 minutes. The refresh token is replaced at each use. If a replaced one shows up again after 30 seconds, somebody has copied it, and the session ends. Without use, a session ends after 30 days, and in any case after 90.
- **A code from the phone** is required on a server, which means as soon as `APP_URL` begins with `https:`. There are 10 recovery codes. Its secret is encrypted with a key made from `AUTH_SECRET`. The one of a new phone waits beside the old one until its first code ([two-factor.ts](../src/server/two-factor.ts)).
- **Without that code, a login is no member** ([ctx.ts](../src/server/ctx.ts)). `requireMember`, `currentMember` and `memberOfPage` know nothing of it, so every page, action and route is closed by default. Only what sets up the phone asks for `requireLogin` or `loginOfPage`, and [second-step.test.ts](../tests/integration/second-step.test.ts) lists these files.
- **Sensitive changes** ask for the password again, and for a code if that is on, unless somebody has just done so within 5 minutes ([confirmation.ts](../src/server/confirmation.ts)).
- **Wrong attempts are limited** per address and login, but a known browser has a count of its own. So a stranger cannot lock anybody out ([rate-limit.ts](../src/server/rate-limit.ts), and the [table in the guide](https://lucio-orlando.github.io/tellerwoche/safety.html#limits)).

**Alerts by email start where the event is noted** ([security-events.ts](../src/server/security-events.ts)). The same transaction leaves the event and the mail in the database, so no mail tells of something that did not happen and none is forgotten, and nobody waits for a mail server while signing in. [loop.ts](../src/server/mail/loop.ts) sends what is due. The right password without its code becomes a mail only when the time for the code is over.

[proxy.ts](../src/proxy.ts) refuses changes that come from another website and gives each page a content policy with a nonce. It renews sessions, but decides nothing: that is for `requireMember`.

## A recipe from a link

[import-recipe.ts](../src/server/import/import-recipe.ts) opens the page and looks for the data that many sites keep for search engines (JSON-LD). Without it, the AI reads the text of the page, if there is a key. Then each ingredient line gets an amount, a unit and a food. What is not certain is marked for a person. Pasted text and handwritten recipes go the same way.

**The server stands in a home network and opens addresses that people type.** [safe-fetch.ts](../src/server/import/safe-fetch.ts) is therefore strict:

- Only `http` and `https` on ports 80 and 443, and no step back from `https` to `http`.
- The name is looked up first. If one of its addresses is private, reserved or the public address of the app itself, the request is refused. The connection goes to exactly the address that was checked. Each redirect is checked again, at most 5.
- At most 10 seconds, 3 MB for a page and 10 MB for a picture, counted after unpacking.
- A person can import 20 recipes an hour, one after the other.

Pictures are converted in a process of their own ([convert-image.ts](../src/server/import/convert-image.ts)), without the settings of the app and one at a time. Text from a page is only ever shown as text.

**The AI is limited in three ways:**

- **Money.** [usage.ts](../src/server/ai/usage.ts) counts the highest possible cost before a request is sent, in one SQL statement, and corrects it afterwards. If the result is unknown, the highest cost stays counted. The most is 2 US dollars a month for everybody, and 30 requests per person and day. Settings can only lower that.
- **Data.** It gets the text of recipes, and never names, plans, goals or weights.
- **Trust.** Its answer has to fit a schema and is compared with the text of the page ([source-check.ts](../src/server/import/source-check.ts)). Lines that do not stand there are marked, and lines it left out are added.

**A translation never replaces a recipe.** The recipe keeps its own texts, and [recipe-translations.ts](../src/server/recipe-translations.ts) stores a dictionary beside it for each language that the household has chosen: every text and what it becomes. So a changed step is simply missing there, and only that one is asked for again. Whatever calculates or decides, such as the stock, the list and the amounts while cooking, reads the original. Before a translation is stored, [faithful.ts](../src/domain/faithful.ts) compares its numbers and measures with the original, as nobody would notice a wrong amount. The queue is in memory ([translation-queue.ts](../src/server/translation-queue.ts)): after a restart, what was waiting is missing, and an administrator can catch up on it. It translates each recipe only once at a time, so that a second request finds what the first has paid for.

## The look

A strong colour always means a day, and that day is named with it, by its weekday or as "today". Everything else is neutral, except for the logo and the red of errors, warnings and deleting.

**Colours and sizes are in one file,** [globals.css](../src/app/globals.css), with a light and a dark value for every colour that changes between the two. The colours, text sizes, corners and breakpoints that come with Tailwind are switched off, so only those of this file have a class. `wide:` starts at 900 px, and `week:` at 1024 px, where seven days fit beside each other. [day-colours.test.ts](../tests/unit/day-colours.test.ts) checks the contrasts.

Two places repeat some of the colours, and the same test compares them: [theme-colors.ts](../src/theme-colors.ts), for the browser's own bar and the installed app, and the drawings of the icon, [icon.svg](../src/app/icon.svg) and [plate.svg](../scripts/icons/plate.svg). `npm run icons:build` makes the other icons from these.

**An element gets the colours of a day from `dayProps`** ([day.ts](../src/ui/day.ts)):

```tsx
<section {...dayProps(date, today)} className="bg-day text-on-day">
```

This sets `data-day`, from 0 for Monday to 6 for Sunday. Today also gets `data-today`, which keeps it bright in the dark. In such an element, `day` is the colour and `on-day` that of the text on it.

- A shared part that looks different on a day says so with `in-data-day:`, see [choice-tile.tsx](../src/ui/choice-tile.tsx). `hover:` is stronger than `in-data-day:`, so a hover style meant only for places without a day is written `not-in-data-day:hover:`.
- If a whole page is about one day, as in cooking mode, the element also gets the class `day-page`. In light mode, the neutral colours in it then become the colour of the day, the colour of its letters and darker shades of it, so that ordinary parts fit in as they are.

**The server writes the choice of light or dark into the page.** It belongs to the device and is kept in a cookie ([theme.ts](../src/server/theme.ts)). `<html>` gets it as `data-theme` ([layout.tsx](../src/app/layout.tsx)), so nothing flashes, and no script has to run first. Without a choice there is no attribute, and the style sheet follows the device. Only [theme-field.tsx](<../src/app/(app)/einstellungen/theme-field.tsx>) in the settings changes the attribute in the browser, so that the page answers at once.

**Outside cooking mode, three things can stay in sight at the bottom of a phone,** one above the other:

1. The navigation ([layout.tsx](<../src/app/(app)/layout.tsx>)). On a wide screen it is at the top. Its height is `--navigation` in `globals.css`.
2. Notes, such as what was just done or a lost connection ([notes.tsx](../src/ui/notes.tsx)). They write their height into `--notes`. On a wide screen they are at the bottom.
3. What can be done on the page ([action-bar.tsx](../src/ui/action-bar.tsx)). On a wide screen, and where there is little room, it scrolls with the page.

**None of them may hide what has the focus.** `scroll-padding` in `globals.css` keeps room for the navigation and the notes on every page. It counts the navigation only if the page has an element with `data-navigation`, so not in cooking mode or before signing in. The rest is up to the page. The element around what stands above an `ActionBar` adds the classes in `aboveActionBar` ([action-bar.tsx](../src/ui/action-bar.tsx)) to its own. The element around what stands below a header that stays in sight adds those in `belowHeader` ([below-header.ts](../src/ui/below-header.ts)), and sets `--header` to the height of that header. [navigation.spec.ts](../tests/e2e/navigation.spec.ts) goes through several pages with the Tab key and measures.

**The font is Gabarito.** Next.js gets it from Google during the build, and the app serves it. So the browsers of visitors ask nobody else, and the content policy allows only fonts of the app.

## Decisions and their price

| Decision | Why | Price |
|---|---|---|
| No offline mode | Two people change one list, and the server is the only truth. No data stays on a phone | Without reception, the list cannot be opened. If it is open, ticks wait and are sent later |
| Own sign-in | No second service to run, update and restore. Devices, limits and recovery work as a household needs them | We are responsible for it. That is why it has so many tests, and a [guide for a break-in](https://lucio-orlando.github.io/tellerwoche/safety.html#break-in) |
| Spices have 0 calories | A pinch adds almost nothing, and nobody weighs it | A dish with much paprika or cinnamon is a little too low |
| Fruit, milk and oil only "there", "low" or "out" | Nobody writes down each apple | Nobody can see how much is left, so the list can only guess |
| The list covers everything from today to its last day | One rule that people can predict | Whoever shops twice a week has to choose the last day |
| No scheduler for meals and stock | Nothing that can silently stop | The first request after midnight does more work |
| Backups are encrypted for a key that is not on the server | A stolen copy is worth nothing | Whoever loses the private key loses the backups. Restoring needs a person who pastes it |
| The second step cannot be left out on a server | The app is open to the internet, and one weak password would be enough | Everybody needs a phone or a recovery code to sign in |
| One lock per household for plan, stock and list | Simple to reason about, no lost changes | Changes of one household wait for each other, for milliseconds |
| A refresh token that is used twice ends the session | A stolen cookie is noticed | Rarely, a lost answer signs somebody out |
| One process | One container to run, and queues in memory are enough | The app cannot be spread over several servers |
