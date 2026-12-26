import { readFile } from "node:fs/promises";
import { afterAll, beforeAll, expect, test } from "vitest";
import { createSafeFetch } from "@/server/import/safe-fetch";
import { linkTable } from "../../scripts/link-table";
import { startWebsite } from "../integration/local-web";

const PAGES: Record<string, string> = { "/kuerbis": "entities.html", "/ohne": "no-recipe.html" };
let site: Awaited<ReturnType<typeof startWebsite>>;

beforeAll(async () => {
  site = await startWebsite(async (request, response) => {
    const page = PAGES[request.url!];
    if (!page) return void response.writeHead(403).end();
    response.setHeader("content-type", "text/html; charset=utf-8");
    response.end(await readFile(`tests/fixtures/pages/${page}`));
  });
});
afterAll(() => site.stop());

test("the table says what an import would find behind every link", async () => {
  const links = ["https://a.example/kuerbis", "https://a.example/ohne", "https://a.example/zu", "http://192.168.1.1/"];
  const rows = (await linkTable(links, createSafeFetch(site.network))).split("\n").map((row) => row.split(/ {2,}/));
  expect(rows[0]).toEqual(["Result", "Servings", "Lines", "Steps", "Picture", "Title", "Link"]);
  expect(rows[1]).toEqual(["recipe", "5", "3", expect.any(String), expect.stringMatching(/^(yes|no)$/), "Kürbiscreme & Kräuteröl", links[0]]);
  expect(rows.slice(2).map(([result, ...rest]) => [result, rest.at(-1)])).toEqual([
    ["needs AI", links[1]],
    ["blocked", links[2]],
    ["unsafe", links[3]],
  ]);
});
