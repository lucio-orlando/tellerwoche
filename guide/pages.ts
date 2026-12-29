import { readFileSync } from "node:fs";
import { GUIDE_URL } from "../src/guide-url";
import type { DISHES } from "../tests/e2e/dishes";
import { settingsRows } from "./settings";

// The guide, a small website about how to run and use the app. `npm run guide` writes it to dist/guide, and GitHub
// publishes it from there. The texts are in guide/pages, as plain HTML with a few shorthands, see `layOut`.

const REPOSITORY = "https://github.com/lucio-orlando/tellerwoche";

type Dish = keyof typeof DISHES;
/** What a chapter is about: when somebody needs it, what it is called, and in which section it stands. */
type Topic = [when: string, what: string, id: string];
type Chapter = { file: string; title: string; description: string; dish: Dish; topics: Topic[] };

/** The guide is a week: seven chapters, and each has the colour of a day, Monday first. */
export const CHAPTERS: Chapter[] = [
  {
    file: "index.html", title: "Start", dish: "pasta", topics: [],
    description: "A self-hosted meal planner for one household. Plan the week, and the app works out the shopping list, the stock and what everybody eats.",
  },
  {
    file: "how-it-works.html", title: "How it works", dish: "curry",
    description: "The week, portions, recipes, the shopping list, cooking and the stock of Tellerwoche, with pictures.",
    topics: [["On Sunday", "The week", "week"], ["For everybody", "Portions", "portions"], ["In the shop", "The list", "shopping"], ["In the kitchen", "Cooking", "cooking"], ["Afterwards", "The stock", "stock"]],
  },
  {
    file: "computer.html", title: "On your computer", dish: "stew",
    description: "How to start Tellerwoche on a Mac, on Linux or on Windows, to try it.",
    topics: [["Mac and Linux", "Three commands", "start"], ["Windows", "Git Bash", "windows"], ["Then", "Your account", "account"], ["Enough of it", "Remove it", "remove"]],
  },
  {
    file: "server.html", title: "On a server", dish: "tart",
    description: "How to run Tellerwoche on a server, with Caddy, a proxy of your own or a tunnel, so that phones can reach it.",
    topics: [["Nothing there yet", "Caddy", "way-caddy"], ["Already there", "Your proxy", "way-proxy"], ["No open ports", "A tunnel", "way-tunnel"], ["For everybody", "On the phone", "phone"]],
  },
  {
    file: "settings.html", title: "Settings", dish: "salmon",
    description: "Every setting of Tellerwoche, with its meaning and an example.",
    topics: [["Where it is", "Address", "needed"], ["Every night", "Backups", "backups"], ["For recipes", "AI", "ai"], ["For alerts", "Email", "mail"]],
  },
  {
    file: "backups.html", title: "Updates and backups", dish: "roast",
    description: "How to update Tellerwoche, make and restore backups, and move to another server.",
    topics: [["A new version", "Updating", "updating"], ["Every night", "Backups", "backups"], ["Something lost", "Restoring", "restoring"], ["Moving", "A new server", "new-server"]],
  },
  {
    file: "safety.html", title: "Safety and help", dish: "oats",
    description: "What to do if Tellerwoche does not work, a lost phone, a forgotten password, and what to do after a break-in.",
    topics: [["It does not work", "Problems", "trouble"], ["Without it", "A lost phone", "lost-phone"], ["Forgotten", "A password", "forgotten"], ["The worst case", "A break-in", "break-in"]],
  },
];

/** What people come back for, in their words. On the start page, and in the search before anybody has typed. */
export const QUESTIONS: [question: string, address: string][] = [
  ["How do I update?", "backups.html#updating"],
  ["The app does not start", "safety.html#the-app-does-not-start"],
  ["How do I get my data back?", "backups.html#restoring"],
  ["Every form is refused", "safety.html#every-form-is-refused"],
  ["I have lost my phone", "safety.html#lost-phone"],
  ["How do I change a setting?", "settings.html#open"],
  ["I have forgotten my password", "safety.html#forgotten"],
  ["What does the AI cost?", "settings.html#ai-cost"],
  ["How do I get it onto my phone?", "server.html#phone"],
  ["Does it work without reception?", "how-it-works.html#without-reception"],
  ["How do I invite somebody?", "how-it-works.html#invite-somebody"],
  ["The disk or the server broke", "backups.html#new-server"],
];

const icon = (paths: string) =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.25" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
const LENS = icon('<circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/>');
const logo = readFileSync("src/app/icon.svg", "utf8").replace(/<!--.*?-->/gs, "").replace("<svg", '<svg aria-hidden="true"').trim();
const plate = (dish: Dish) => `<span class="plate" aria-hidden="true"><img src="plates/${dish}.webp" width="420" height="420" alt=""></span>`;

/** The colours of the app, taken from its style sheet, so that the guide always has the same ones. */
export function colours(): string {
  const css = readFileSync("src/app/globals.css", "utf8");
  return css.slice(css.indexOf("[data-dark],"), css.indexOf("/* After the days"));
}

/** The start of a section. What an attribute says can contain HTML of its own. */
const PART = /<part((?: [\w-]+="[^"]*")*)>/;
const attributesOf = (text: string) => Object.fromEntries([...text.matchAll(/([\w-]+)="([^"]*)"/g)].map(([, name, value]) => [name!, value!]));

/**
 * Fills in the shorthands of a page:
 * - `<part id="" title="" note="" words="">`: a section, with its heading beside it on a wide screen. With `jump`, the
 *   buttons at the top call it so. `words` are other names for it that people may search for.
 * - `<h3 words="">`: the same for a part of a section. Without an `id`, it gets one from its text.
 * - `<pre>`: commands, with a button to copy them. `<var>` in it is only an example.
 */
function layOut(source: string): string {
  const ids = new Set([...source.matchAll(/ id="([^"]+)"/g)].map(([, id]) => id!));
  const idFor = (title: string, section: string) => {
    const words = title.replace(/<[^>]+>|’/g, "").toLowerCase().match(/[a-z0-9]+/g)!.join("-");
    const id = ids.has(words) ? `${section}-${words}` : words;
    ids.add(id);
    return id;
  };
  return source
    .replace(new RegExp(`${PART.source}(.*?)</part>`, "gs"), (_, found: string, content: string) => {
      const { id, title, note, words } = attributesOf(found);
      const text = content.trim().replace(/<(h[34])((?: [\w-]+="[^"]*")*)>(?!<a)(.*?)<\/\1>/g, (_, tag: string, own: string, title: string) => {
        const { id: given, words } = attributesOf(own);
        return `<${tag} id="${given ?? idFor(title, id!)}"${wordsFor(words)}>${title}</${tag}>`;
      });
      return `<section class="part edge" id="${id}"${wordsFor(words)}>
<div class="about"><h2>${title}</h2>${note ? `<p>${note}</p>` : ""}</div>
<div class="text">${text}</div>
</section>`;
    })
    .replace(/<pre>(.*?)<\/pre>/gs, (_, commands: string) => {
      const lines = commands.trim();
      const example = lines.includes("<var>") ? '\n<p class="example">Replace what is underlined.</p>' : "";
      return `<div class="commands${lines.includes("\n") ? " several" : ""}"><pre><code>${keepWhole(lines)}</code></pre><button type="button" class="pill" data-copy>Copy</button></div>${example}`;
    });
}

const wordsFor = (words?: string) => (words ? ` data-words="${words}"` : "");

/** Browsers break lines after a hyphen. In a command, nobody could tell whether it belongs there. */
function keepWhole(commands: string): string {
  const pieces = commands.replace("https://github.com/", "https://github.com/<wbr>").split(/(<[^>]+>)/);
  return pieces.map((piece) => (piece.startsWith("<") ? piece : piece.replace(/[^\s]*-[^\s]*/g, (word) => (word.length > 30 ? word : `<span class="whole">${word}</span>`)))).join("");
}

type Section = { id: string; title: string };

const chapterLink = (chapter: Chapter, isCurrent = false) => `<a href="${chapter.file}" data-day="${CHAPTERS.indexOf(chapter)}"${isCurrent ? ' aria-current="page"' : ""}>${chapter.title}</a>`;

/**
 * The bar that stays at the top of a page. On a wide screen, the chapters stand beside each other, and the open one has
 * a menu with its sections. On a phone, there is only this menu, and the chapters are in it as well.
 */
const bar = (current: Chapter, sections: Section[]) => `<div class="bar" data-day="${CHAPTERS.indexOf(current)}">
<nav class="days" aria-label="Chapters">
${CHAPTERS.map((chapter) => (chapter === current ? menu(current, sections) : chapterLink(chapter))).join("\n")}
</nav>
<button type="button" class="lens" data-find aria-label="Search the guide" hidden>${LENS}</button>
</div>`;

const menu = (current: Chapter, sections: Section[]) => `<details class="here open" data-day="${CHAPTERS.indexOf(current)}"><summary><span><small>${current.title}</small><b data-now>Contents</b></span>${icon('<path d="m6 9 6 6 6-6"/>')}</summary>
<div class="menu"><p>On this page</p>
<ul>${sections.map(({ id, title }) => `<li><a href="#${id}">${title}</a></li>`).join("\n")}</ul>
<div class="others"><p>All chapters</p>
${CHAPTERS.map((chapter) => chapterLink(chapter, chapter === current)).join("\n")}</div></div></details>`;

const questionRows = () =>
  QUESTIONS.map(([question, address]) => {
    const day = CHAPTERS.findIndex(({ file }) => address.startsWith(file));
    return `<li><a href="${address}"><span class="what"><strong>${question}</strong></span><span class="tag" data-day="${day}">${CHAPTERS[day]!.title}</span></a></li>`;
  }).join("\n");

/** The search, which search.js opens. Before anybody has typed, it shows what people often look for. */
const finder = () => `<dialog id="finder" class="finder" aria-label="Search the guide">
<form role="search">${LENS}<label class="hidden" for="typed">Search the guide</label><input id="typed" type="search" placeholder="Such as port, phone or update" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="go">
<button type="button" class="pill" data-close>Close</button></form>
<p role="status"></p>
<ol class="places results" hidden></ol>
<div class="often"><p>Often looked for</p>
<ul class="places">${questionRows()}</ul></div>
<div hidden>${CHAPTERS.map(({ title }, day) => `<span data-chapter="${day}">${title}</span>`).join("")}</div>
</dialog>`;

/** The next chapter as a band in its colour, like the days of the week on a phone. */
function nextBand(current: Chapter): string {
  const day = (CHAPTERS.indexOf(current) + 1) % CHAPTERS.length;
  const next = CHAPTERS[day]!;
  return `<nav aria-label="Next chapter"><a class="next edge" href="${next.file}" data-day="${day}"><small>${day ? "Next chapter" : "Back to"}</small><strong>${next.title}</strong>${plate(next.dish)}</a></nav>`;
}

function chapterPage(chapter: Chapter): string {
  const source = readFileSync(`guide/pages/${chapter.file}`, "utf8");
  const [, lead, content] = source.replace("<settings></settings>", settingsRows()).match(/^<lead>(.*?)<\/lead>(.*)$/s)!;
  const sections = [...content!.matchAll(new RegExp(PART, "g"))].map(([, found]) => {
    const { id, title, jump } = attributesOf(found!);
    return { id: id!, title: title!, jump: jump ?? title! };
  });
  return `${bar(chapter, sections)}
<main id="content" tabindex="-1">
<div class="head open edge" data-day="${CHAPTERS.indexOf(chapter)}">
<div><h1>${chapter.title}</h1>
${lead!.trim()}
<nav class="jump" aria-label="On this page">${sections.map(({ id, jump }) => `<a class="pill" href="#${id}">${jump}</a>`).join("")}</nav></div>
${plate(chapter.dish)}
</div>
${layOut(content!).trim()}
</main>
${nextBand(chapter)}`;
}

/** The start page is the week itself. Its first day is open, and the others are the chapters. */
function startPage(): string {
  const columns = CHAPTERS.slice(1).map(
    ({ file, title, topics, dish }, index) => `<section class="chapter" data-day="${index + 1}"><h2><a href="${file}">${title}</a></h2>
<ul>${topics.map(([when, what, id]) => `<li><small>${when}</small><a href="${file}#${id}">${what}</a></li>`).join("")}</ul>${plate(dish)}</section>`,
  );
  return readFileSync("guide/pages/index.html", "utf8").replace("<chapters></chapters>", columns.join("\n")).replace("<plate></plate>", plate("pasta")).replace("<questions></questions>", questionRows());
}

function frame(chapter: Chapter): string {
  const isStart = chapter.file === "index.html";
  const title = isStart ? "Tellerwoche: plan the week, the rest follows" : `${chapter.title} – Tellerwoche`;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src 'self'; style-src 'self'; font-src 'self'; script-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'">
<meta name="referrer" content="no-referrer">
<title>${title}</title>
<meta name="description" content="${chapter.description}">
<meta property="og:title" content="${title}">
<meta property="og:description" content="${chapter.description}">
<meta property="og:image" content="${GUIDE_URL}share.png">
<link rel="icon" href="icon.svg">
<link rel="preload" href="gabarito.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="style.css">
<script src="guide.js"></script>
<script type="module" src="search.js"></script>
</head>
<body>
<a class="skip pill" href="#content">Skip to the content</a>
<header class="top edge"><a class="home" href="index.html">${logo}<b>Tellerwoche</b><span>Guide</span></a>
<button type="button" class="pill ask" data-find aria-label="Search the guide" hidden>${LENS}<span>Search</span><kbd>/</kbd></button>
<a class="pill source" href="${REPOSITORY}">Source code</a>
<button type="button" class="pill round" id="theme" aria-label="Switch between light and dark">${icon('<circle cx="12" cy="12" r="9"/><path d="M12 3a9 9 0 0 0 0 18z" fill="currentColor"/>')}</button></header>
${isStart ? startPage() : chapterPage(chapter)}
${finder()}
<footer class="edge"><p>Free under the <a href="${REPOSITORY}/blob/main/LICENSE">MIT licence</a>. <a href="${REPOSITORY}">Source code</a></p><p>This guide loads nothing from anybody else and sets no cookies.</p></footer>
</body>
</html>
`;
}

/** All pages, by the name of their file. */
export const makePages = () => new Map(CHAPTERS.map((chapter) => [chapter.file, frame(chapter)]));
