import { readFileSync } from "node:fs";
import { GUIDE_URL } from "../src/guide-url";
import type { DISHES } from "../tests/e2e/dishes";
import { settingsRows } from "./settings";

// The guide, a small website about how to run and use the app. `npm run guide` writes it to dist/guide, and GitHub
// publishes it from there. The texts are in guide/pages, as plain HTML with a few shorthands, see `layOut`.

const REPOSITORY = "https://github.com/lucio-orlando/tellerwoche";

type Dish = keyof typeof DISHES;
/** What a chapter is about: when somebody needs it, and what it is called. */
type Topic = [when: string, what: string];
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
    topics: [["On Sunday", "The week"], ["For everybody", "Portions"], ["In the shop", "The list"], ["In the kitchen", "Cooking"], ["Afterwards", "The stock"]],
  },
  {
    file: "computer.html", title: "On your computer", dish: "stew",
    description: "How to start Tellerwoche on a Mac, on Linux or on Windows, to try it.",
    topics: [["Mac and Linux", "Three commands"], ["Windows", "Git Bash"], ["Then", "Your account"]],
  },
  {
    file: "server.html", title: "On a server", dish: "tart",
    description: "How to run Tellerwoche on a server, with Caddy, a proxy of your own or a tunnel, so that phones can reach it.",
    topics: [["Nothing there yet", "Caddy"], ["Already there", "Your proxy"], ["No open ports", "A tunnel"], ["For everybody", "On the phone"]],
  },
  {
    file: "settings.html", title: "Settings", dish: "salmon",
    description: "Every setting of Tellerwoche, with its meaning and an example.",
    topics: [["Where it is", "Address"], ["Every night", "Backups"], ["For recipes", "AI"], ["For alerts", "Email"]],
  },
  {
    file: "backups.html", title: "Updates and backups", dish: "roast",
    description: "How to update Tellerwoche, make and restore backups, and move to another server.",
    topics: [["A new version", "Updating"], ["Something lost", "Restoring"], ["Moving", "A new server"]],
  },
  {
    file: "safety.html", title: "Safety and help", dish: "oats",
    description: "Signing in to Tellerwoche, a lost phone, what administrators can do, and what to do after a break-in.",
    topics: [["Every day", "Signing in"], ["Without it", "A lost phone"], ["The worst case", "A break-in"]],
  },
];

const icon = (paths: string) =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.25" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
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
 * - `<part id="" title="" note="" way="">`: a section, with its heading beside it on a wide screen. With `jump`, the
 *   buttons at the top call it so. `way` shows it only for whoever has chosen this way to the server.
 * - `<pre>`: commands, with a button to copy them.
 */
function layOut(source: string): string {
  return source
    .replace(new RegExp(`${PART.source}(.*?)</part>`, "gs"), (_, found: string, content: string) => {
      const { id, title, note, way } = attributesOf(found);
      return `<section class="part edge" id="${id}"${way ? ` data-way="${way}"` : ""}>
<div class="about"><h2>${title}</h2>${note ? `<p>${note}</p>` : ""}</div>
<div class="text">${content.trim()}</div>
</section>`;
    })
    .replace(/<pre>(.*?)<\/pre>/gs, (_, commands: string) => {
      const lines = commands.trim();
      return `<div class="commands${lines.includes("\n") ? " several" : ""}"><pre><code>${keepWhole(lines)}</code></pre><button type="button" class="pill" data-copy>Copy</button></div>`;
    });
}

/** Browsers break lines after a hyphen. In a command, nobody could tell whether it belongs there. */
function keepWhole(commands: string): string {
  const pieces = commands.replace("https://github.com/", "https://github.com/<wbr>").split(/(<[^>]+>)/);
  return pieces.map((piece) => (piece.startsWith("<") ? piece : piece.replace(/[^\s]*-[^\s]*/g, (word) => (word.length > 30 ? word : `<span class="whole">${word}</span>`)))).join("");
}

const chapterLinks = (current: Chapter) =>
  CHAPTERS.map((chapter, day) => `<a href="${chapter.file}" data-day="${day}"${chapter === current ? ' class="open" aria-current="page"' : ""}>${chapter.title}</a>`).join("\n");

/** All chapters above a page: beside each other, or behind a button where there is no room. */
const navigation = (current: Chapter) => `<nav class="days" aria-label="Chapters">
${chapterLinks(current)}
</nav>
<details class="chapters open" data-day="${CHAPTERS.indexOf(current)}"><summary>All chapters${icon('<path d="m6 9 6 6 6-6"/>')}</summary>
<nav aria-label="Chapters">
${chapterLinks(current)}
</nav></details>`;

/** The next chapter as a band in its colour, like the days of the week on a phone. */
function nextBand(current: Chapter): string {
  const day = (CHAPTERS.indexOf(current) + 1) % CHAPTERS.length;
  const next = CHAPTERS[day]!;
  return `<nav aria-label="Next chapter"><a class="next edge" href="${next.file}" data-day="${day}"><small>${day ? "Next chapter" : "Back to"}</small><strong>${next.title}</strong>${plate(next.dish)}</a></nav>`;
}

function chapterPage(chapter: Chapter): string {
  const source = readFileSync(`guide/pages/${chapter.file}`, "utf8");
  const [, lead, content] = source.replace("<settings></settings>", settingsRows()).match(/^<lead>(.*?)<\/lead>(.*)$/s)!;
  const jumps = [...content!.matchAll(new RegExp(PART, "g"))].map(([, found]) => attributesOf(found!));
  return `${navigation(chapter)}
<main>
<div class="head open edge" data-day="${CHAPTERS.indexOf(chapter)}">
<div><h1>${chapter.title}</h1>
${lead!.trim()}
<nav class="jump" aria-label="On this page">${jumps.map(({ id, title, jump }) => `<a class="pill" href="#${id}">${jump ?? title}</a>`).join("")}</nav></div>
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
<ul>${topics.map(([when, what]) => `<li><small>${when}</small>${what}</li>`).join("")}</ul>${plate(dish)}</section>`,
  );
  return readFileSync("guide/pages/index.html", "utf8").replace("<chapters></chapters>", columns.join("\n")).replace("<plate></plate>", plate("pasta"));
}

function frame(chapter: Chapter): string {
  const isStart = chapter.file === "index.html";
  const title = isStart ? "Tellerwoche: plan the week, the rest follows" : `${chapter.title} – Tellerwoche`;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src 'self'; style-src 'self'; font-src 'self'; script-src 'self'; base-uri 'none'; form-action 'none'">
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
</head>
<body>
<header class="top edge"><a class="home" href="index.html">${logo}<b>Tellerwoche</b><span>Guide</span></a>
<a class="pill source" href="${REPOSITORY}">Source code</a>
<button type="button" class="pill round" id="theme" aria-label="Switch between light and dark">${icon('<circle cx="12" cy="12" r="9"/><path d="M12 3a9 9 0 0 0 0 18z" fill="currentColor"/>')}</button></header>
${isStart ? startPage() : chapterPage(chapter)}
<footer class="edge"><p>Free under the <a href="${REPOSITORY}/blob/main/LICENSE">MIT licence</a>. <a href="${REPOSITORY}">Source code</a></p><p>This guide loads nothing from anybody else and sets no cookies.</p></footer>
</body>
</html>
`;
}

/** All pages, by the name of their file. */
export const makePages = () => new Map(CHAPTERS.map((chapter) => [chapter.file, frame(chapter)]));
