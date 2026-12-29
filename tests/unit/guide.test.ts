import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { parse, type DefaultTreeAdapterTypes } from "parse5";
import { describe, expect, test } from "vitest";
import { GUIDE_URL } from "@/guide-url";
import { makePages } from "../../guide/pages";
import { SETTINGS } from "../../guide/settings";

type Element = DefaultTreeAdapterTypes.Element;

const pages = makePages();
const example = readFileSync(".env.example", "utf8");

/** Every element of a page, in the order in which it stands there. */
function elementsOf(html: string): Element[] {
  const found: Element[] = [];
  const visit = (node: DefaultTreeAdapterTypes.Node) => {
    if ("attrs" in node) found.push(node);
    if ("childNodes" in node) node.childNodes.forEach(visit);
  };
  visit(parse(html));
  return found;
}
const attribute = (element: Element, name: string) => element.attrs.find((one) => one.name === name)?.value;
const idsOf = (html: string) => elementsOf(html).flatMap((element) => attribute(element, "id") ?? []);

/** Whether an address within the guide, such as `server.html#phone`, leads somewhere. */
function leadsSomewhere(address: string): boolean {
  const [file, id] = address.split("#");
  const page = pages.get(file || "index.html");
  return page !== undefined && (!id || idsOf(page).includes(id));
}

test("explains every setting, and none that does not exist", () => {
  const existing = [...example.matchAll(/^([A-Z_]+)=/gm)].map(([, name]) => name);
  expect(SETTINGS.map(({ name }) => name).sort()).toEqual(existing.sort());
  for (const name of existing) expect(leadsSomewhere(`settings.html#${name}`), name).toBe(true);
});

test("names every setting that the texts are about in full", () => {
  const known = [...example.matchAll(/^([A-Z_]+)=/gm)].map(([, name]) => name);
  const others = ["DOCKER_USER", "AGE_SECRET_KEY"];
  for (const [file, html] of pages) {
    const named = elementsOf(html).filter(({ tagName }) => tagName === "code").flatMap(({ childNodes }) => childNodes.flatMap((node) => ("value" in node ? node.value : [])));
    const settings = named.flatMap((text) => text.match(/^[A-Z]+(_[A-Z]+)+(?==|$)/)?.[0] ?? []);
    expect(settings.filter((name) => !known.includes(name) && !others.includes(name)), file).toEqual([]);
  }
});

describe.each([...pages])("%s", (file, html) => {
  const elements = elementsOf(html);

  test("has only links that lead somewhere", () => {
    const links = elements.flatMap((element) => (element.tagName === "a" ? (attribute(element, "href") ?? "") : []));
    const inside = links.filter((link) => !link.startsWith("https://"));
    expect(inside.filter((link) => !leadsSomewhere(link.startsWith("#") ? file + link : link))).toEqual([]);
  });

  test("has every id once, and every heading below one of the next higher rank", () => {
    const ids = idsOf(html);
    expect(ids.filter((id, index) => ids.indexOf(id) !== index)).toEqual([]);
    const ranks = elements.flatMap(({ tagName }) => (/^h[1-6]$/.test(tagName) ? Number(tagName[1]) : []));
    expect(ranks.filter((rank) => rank === 1)).toHaveLength(1);
    for (const [index, rank] of ranks.entries()) expect(rank).toBeLessThanOrEqual((ranks[index - 1] ?? 0) + 1);
  });

  test("loads nothing from anybody else, and keeps to its own policy", () => {
    const loaded = elements.flatMap((element) => (element.tagName === "a" || element.tagName === "meta" ? [] : [attribute(element, "src") ?? attribute(element, "href") ?? []].flat()));
    expect(loaded.filter((address) => /^(\w+:|\/)/.test(address))).toEqual([]);
    expect(elements.filter((element) => attribute(element, "style") !== undefined || element.tagName === "style")).toEqual([]);
    expect(elements.filter((element) => element.tagName === "script" && attribute(element, "src") === undefined)).toEqual([]);
  });

  test("has nothing left that only the maker of the pages understands", () => {
    expect(elements.map(({ tagName }) => tagName).filter((name) => ["part", "lead", "settings", "chapters", "plate"].includes(name))).toEqual([]);
    const outsideOfCommands = elements.filter(({ tagName }) => tagName !== "code" && tagName !== "script");
    const texts = outsideOfCommands.flatMap(({ childNodes }) => childNodes.flatMap((node) => ("value" in node ? node.value : [])));
    expect(texts.filter((text) => /[<>]/.test(text))).toEqual([]);
  });

  test("has a button at the top for each of its sections", () => {
    const sections = elements.flatMap((element) => (/^part\b/.test(attribute(element, "class") ?? "") ? (attribute(element, "id") ?? "") : []));
    const buttons = elements.flatMap((element) => (attribute(element, "class") === "pill" && element.tagName === "a" ? (attribute(element, "href")?.slice(1) ?? "") : []));
    if (file !== "index.html") expect(buttons).toEqual(sections);
  });
});

test("every address of the guide in the repository leads somewhere", () => {
  const files = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard"], { encoding: "utf8" }).split("\n");
  const texts = files.filter((file) => /\.(tsx?|sh|md|ya?ml|example|html)$|Caddyfile$/.test(file) && !file.startsWith("docs/superpowers/") && existsSync(file));
  // In full, or in the code of the app.
  const address = new RegExp(`(?:${GUIDE_URL}|\\$\\{GUIDE_URL\\})([\\w-]+\\.html(?:#[\\w-]+)?)`, "g");
  const addresses = texts.flatMap((file) =>
    [...readFileSync(file, "utf8").matchAll(address)].map(([, found]) => ({ file, address: found! })),
  );
  expect(addresses.length).toBeGreaterThan(5);
  expect(addresses.filter(({ address }) => !leadsSomewhere(address))).toEqual([]);
});
