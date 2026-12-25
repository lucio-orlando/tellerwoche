import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { type RawRecipe, readJsonLd } from "@/server/import/json-ld";

const URL = "https://kueche.example/rezepte/seite.html";
const readPage = (name: string) => readJsonLd(readFileSync(`tests/fixtures/pages/${name}.html`, "utf8"), URL);
const block = (data: unknown) => `<script type="application/ld+json">${JSON.stringify(data)}</script>`;
const recipe = (fields: object) =>
  readJsonLd(block({ "@type": "Recipe", name: "Test", recipeIngredient: ["1 Ei"], ...fields }), URL);

const EXPECTED: Record<string, RawRecipe> = {
  plain: {
    title: "Lauchwähe",
    servings: 4,
    ingredientLines: ["1 Kuchenteig", "500 g Lauch, in Ringen", "2 dl Rahm", "Salz nach Belieben"],
    steps: ["Den Teig auslegen.", "Lauch und Rahm darauf verteilen und 35 Minuten backen."],
    imageUrl: "https://bilder.example/lauchwaehe.jpg",
  },
  graph: {
    title: "Linsensuppe",
    servings: 2,
    ingredientLines: ["200 g rote Linsen", "1 l Bouillon"],
    steps: ["Linsen waschen.", "In der Bouillon 15 Minuten kochen."],
    imageUrl: "https://kueche.example/linsen.webp",
  },
  "type-list": {
    title: "Overnight oats",
    servings: 1,
    ingredientLines: ["50 g oats", "150 ml milk"],
    steps: ["Stir and chill overnight."],
    imageUrl: "https://kitchen.example/oats.png",
  },
  sections: {
    title: "Apfelkuchen",
    servings: 12,
    ingredientLines: ["250 g Mehl", "4 Äpfel"],
    steps: [
      "Teig: Mehl und Butter verreiben.",
      "Kühl stellen.",
      "Belag: Äpfel schneiden.",
      "Säuerliche Äpfel passen gut.",
    ],
    imageUrl: null,
  },
  "two-blocks": {
    title: "Polenta",
    servings: null,
    ingredientLines: ["250 g Maisgriess"],
    steps: ["Einrühren und quellen lassen."],
    imageUrl: null,
  },
  entities: {
    title: "Kürbiscreme & Kräuteröl",
    servings: 5,
    ingredientLines: ["1 kg Kürbis", "½ dl Öl", "Nüsse (weniger als < 50 g)"],
    steps: ["Kürbis würfeln.", "Weich kochen", "und pürieren.", "Servieren."],
    imageUrl: "https://bilder.example/k.jpg?w=800&h=600",
  },
  "relative-image": {
    title: "Birchermüesli",
    servings: null,
    ingredientLines: ["1 Apfel"],
    steps: [],
    imageUrl: "https://kueche.example/bilder/bircherm%C3%BCesli%201.jpg",
  },
  "single-texts": {
    title: "Omeletten",
    servings: 3,
    ingredientLines: ["200 g Mehl", "1,5 dl Milch", "3 Eier, verquirlt", "½ TL Salz"],
    steps: ["Alles verrühren.", "30 Minuten ruhen lassen.", "Ausbacken."],
    imageUrl: null,
  },
  "messy-script": {
    title: `Älplermagronen "Grossmutter's Art"`,
    servings: 4,
    ingredientLines: ["300 g Magronen", "300 g Kartoffeln, [festkochend, ]"],
    steps: ["Magronen und Kartoffeln zusammen kochen."],
    imageUrl: null,
  },
  nested: {
    title: "Hummus",
    servings: null,
    ingredientLines: ["1 Dose Kichererbsen", "2 EL Tahini"],
    steps: ["Pürieren."],
    imageUrl: null,
  },
};

describe("a page with recipe data", () => {
  test.each(Object.entries(EXPECTED))("%s", (name, expected) => expect(readPage(name)).toEqual(expected));
  test("is not found where there is none", () => expect(readPage("no-recipe")).toBeNull());
});

describe("unusual data", () => {
  test("the title of the page helps out", () => {
    const html = `<title>Seite</title>${block({ "@type": "Recipe", recipeIngredient: ["1 Ei"] })}`;
    expect(readJsonLd(html, URL)?.title).toBe("Seite");
    expect(readJsonLd(block({ "@type": "Recipe", recipeIngredient: ["1 Ei"] }), URL)).toBeNull();
  });

  test("ingredients may use the old name, or be objects", () => {
    expect(recipe({ recipeIngredient: undefined, ingredients: ["2 Eier"] })?.ingredientLines).toEqual(["2 Eier"]);
    expect(recipe({ recipeIngredient: [{ name: "2 Eier" }, { text: "Salz" }, 5, null] })?.ingredientLines).toEqual([
      "2 Eier",
      "Salz",
    ]);
  });

  test("ingredients in one text with markup are taken apart", () => {
    const html = "<ul><li>1 Ei</li><li>Mehl, 2 Sorten</li></ul>";
    expect(recipe({ recipeIngredient: html })?.ingredientLines).toEqual(["1 Ei", "Mehl, 2 Sorten"]);
    expect(recipe({ recipeIngredient: "1 Ei\nSalz" })?.ingredientLines).toEqual(["1 Ei", "Salz"]);
  });

  test("the name of a single section is left out", () => {
    const steps = [{ "@type": "HowToSection", name: "Zubereitung", itemListElement: [{ text: "Kochen." }] }];
    expect(recipe({ recipeInstructions: steps })?.steps).toEqual(["Kochen."]);
  });

  test("a step with several paragraphs stays one step", () => {
    const steps = [{ text: "<p>Kochen.</p><p>Rühren.</p>" }, { name: "Essen." }];
    expect(recipe({ recipeInstructions: steps })?.steps).toEqual(["Kochen. Rühren.", "Essen."]);
  });

  test.each(["javascript:alert(1)", "data:image/png;base64,AAAA", "file:///etc/passwd", "", 7, null, {}, [[[[[["/a.png"]]]]]]])(
    "no image from %j",
    (image) => expect(recipe({ image })?.imageUrl).toBeNull(),
  );

  test("images that refer to each other end somewhere", () => {
    const html = block({ "@graph": [{ "@id": "#a", url: { "@id": "#a" } }] }) + block({
      "@type": "Recipe", name: "Test", recipeIngredient: ["1 Ei"], image: { "@id": "#a" } });
    expect(readJsonLd(html, URL)?.imageUrl).toBeNull();
  });

  test("no NUL characters, which the database refuses", () => {
    expect(recipe({ name: "A\u0000B\ud800C" })?.title).toBe("AB\ufffdC");
  });

  test.each(["null", "5", '"Recipe"', "[]", "{", "", '{"@type":{}}', '{"__proto__":{"@type":"Recipe"}}'])(
    "ignores a script with %j",
    (json) => expect(readJsonLd(`<script type="application/ld+json">${json}</script>`, URL)).toBeNull(),
  );
});

describe("limits", () => {
  test("the number and length of texts", () => {
    const long = recipe({
      name: "n".repeat(10_000),
      recipeIngredient: Array(1000).fill("i".repeat(600)),
      recipeInstructions: Array(100).fill("s".repeat(3000)),
    })!;
    expect(long.title).toHaveLength(200);
    expect(long.ingredientLines.length).toBeLessThanOrEqual(200);
    expect(long.ingredientLines[0]).toHaveLength(500);
    expect(long.steps.length).toBeLessThanOrEqual(100);
    expect(long.steps[0]).toHaveLength(2000);
    expect(recipe({ recipeIngredient: "1 Ei\n".repeat(1000) })!.ingredientLines).toHaveLength(200);
    expect(recipe({ recipeInstructions: Array(1000).fill("Rühren") })!.steps).toHaveLength(100);
    expect(recipe({ recipeIngredient: Array(1000).fill("1 Ei") })!.ingredientLines).toHaveLength(200);
  });

  test.each([
    ["deeply nested data", () => `<script type="application/ld+json">${'{"a":['.repeat(300_000)}</script>`],
    ["deeply nested data that is complete", () => `<script type="application/ld+json">${"[".repeat(400_000)}${"]".repeat(400_000)}</script>`],
    ["deeply nested steps", () => {
      let steps: unknown = "Ende";
      for (let depth = 0; depth < 3000; depth++) steps = [{ itemListElement: steps }];
      return block({ "@type": "Recipe", name: "Test", recipeIngredient: ["1 Ei"], recipeInstructions: steps });
    }],
    ["countless blocks", () => '<script type="application/ld+json">{"@type":"Recipe"}</script>'.repeat(40_000)],
    ["countless recipes", () => block(Array(60_000).fill({ "@type": "Recipe", name: "x", recipeIngredient: "<b>" }))],
    ["quotes that never close", () => `<script type="application/ld+json">{"a":"${'\\"'.repeat(1_000_000)}</script>`],
    ["comments that never close", () => `<script type="application/ld+json">{${"/*".repeat(1_000_000)}</script>`],
    ["commas and blank space", () => `<script type="application/ld+json">{${`,${" ".repeat(50)}`.repeat(40_000)}</script>`],
    ["markup in a text", () => block({ "@type": "Recipe", name: `<b ${Array.from({ length: 300_000 }, (_, i) => `a${i}`).join(" ")}`, recipeIngredient: Array(500).fill(`<i ${Array.from({ length: 5000 }, (_, i) => `a${i}`).join(" ")}`) })],
  ])("%s are quick", (_name, build) => {
    const html = build();
    const start = performance.now();
    readJsonLd(html, URL);
    expect(performance.now() - start).toBeLessThan(3000);
  }, 20_000);
});
