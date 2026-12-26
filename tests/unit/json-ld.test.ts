import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { type PageRecipe, readJsonLd } from "@/server/import/json-ld";

const URL = "https://kueche.example/rezepte/seite.html";
const readPage = (name: string) => readJsonLd(readFileSync(`tests/fixtures/pages/${name}.html`, "utf8"), URL);
const script = (json: string) => `<script type="application/ld+json">${json}</script>`;
const block = (data: unknown) => script(JSON.stringify(data));
const recipe = (fields: object) =>
  readJsonLd(block({ "@type": "Recipe", name: "Test", recipeIngredient: ["1 Ei"], ...fields }), URL);

const EXPECTED: Record<string, PageRecipe> = {
  plain: {
    title: "Lauchwähe",
    servings: 4,
    servingsText: "4 Personen",
    ingredientLines: ["1 Kuchenteig", "500 g Lauch, in Ringen", "2 dl Rahm", "Salz nach Belieben"],
    steps: ["Den Teig auslegen.", "Lauch und Rahm darauf verteilen und 35 Minuten backen."],
    imageUrl: "https://bilder.example/lauchwaehe.jpg",
  },
  graph: {
    title: "Linsensuppe",
    servings: 2,
    servingsText: "2",
    ingredientLines: ["200 g rote Linsen", "1 l Bouillon"],
    steps: ["Linsen waschen.", "In der Bouillon 15 Minuten kochen."],
    imageUrl: "https://kueche.example/linsen.webp",
  },
  "type-list": {
    title: "Overnight oats",
    servings: 1,
    servingsText: "1 serving",
    ingredientLines: ["50 g oats", "150 ml milk"],
    steps: ["Stir and chill overnight."],
    imageUrl: "https://kitchen.example/oats.png",
  },
  sections: {
    title: "Apfelkuchen",
    servings: 12,
    servingsText: "Ergibt 1 Kuchen (12 Stücke)",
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
    servingsText: null,
    ingredientLines: ["250 g Maisgriess"],
    steps: ["Einrühren und quellen lassen."],
    imageUrl: null,
  },
  entities: {
    title: "Kürbiscreme & Kräuteröl",
    servings: 5,
    servingsText: "4 – 6 Personen",
    ingredientLines: ["1 kg Kürbis", "½ dl Öl", "Nüsse (weniger als < 50 g)"],
    steps: ["Kürbis würfeln.", "Weich kochen", "und pürieren.", "Servieren."],
    imageUrl: "https://bilder.example/k.jpg?w=800&h=600",
  },
  "relative-image": {
    title: "Birchermüesli",
    servings: null,
    servingsText: null,
    ingredientLines: ["1 Apfel"],
    steps: [],
    imageUrl: "https://kueche.example/bilder/bircherm%C3%BCesli%201.jpg",
  },
  "single-texts": {
    title: "Omeletten",
    servings: 3,
    servingsText: "3 Portionen",
    ingredientLines: ["200 g Mehl", "1,5 dl Milch", "3 Eier, verquirlt", "½ TL Salz"],
    steps: ["Alles verrühren.", "30 Minuten ruhen lassen.", "Ausbacken."],
    imageUrl: null,
  },
  "messy-script": {
    title: `Älplermagronen "Grossmutter's Art"`,
    servings: 4,
    servingsText: "4",
    ingredientLines: ["300 g Magronen", "300 g Kartoffeln, [festkochend, ]"],
    steps: ["Magronen und Kartoffeln zusammen kochen."],
    imageUrl: null,
  },
  nested: {
    title: "Hummus",
    servings: null,
    servingsText: null,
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

  test("ingredients in one text may follow a comma directly", () => {
    const lines = (text: string) => recipe({ recipeIngredient: text })?.ingredientLines;
    expect(lines("200 g Mehl,2 Eier,1 dl Milch")).toEqual(["200 g Mehl", "2 Eier", "1 dl Milch"]);
    expect(lines("Mehl,1,5 dl Milch,½ TL Salz,Pfeffer")).toEqual(["Mehl", "1,5 dl Milch", "½ TL Salz,Pfeffer"]);
  });

  test.each([
    ["1. Kochen. 2. Essen.", ["Kochen.", "Essen."]],
    ["1.) Kochen. 2.) Essen.", ["Kochen.", "Essen."]],
    ["1). Kochen. 2). Essen.", ["Kochen.", "Essen."]],
    ["1.)5 Eier kochen.", ["1.)5 Eier kochen."]],
    ["1) Kochen! 2) Essen. 3) Abwaschen.", ["Kochen!", "Essen.", "Abwaschen."]],
    ["1.Kochen. 2.Essen.", ["Kochen.", "Essen."]],
    ["1. Kochen.\n2. Essen. 3. Abwaschen.", ["Kochen.", "Essen.", "Abwaschen."]],
    ["Ofen auf 180. 2 Eier verquirlen.", ["Ofen auf 180. 2 Eier verquirlen."]],
    ["1. Ofen auf 180. 2 Eier verquirlen. 2. Backen.", ["Ofen auf 180. 2 Eier verquirlen.", "Backen."]],
    ["Am Vorabend beginnen. 2. Januar ist ideal.", ["Am Vorabend beginnen. 2. Januar ist ideal."]],
    ["1. Teig in 2. Stufe kneten. 3. Gang meiden. 2. Backen.", ["Teig in 2. Stufe kneten. 3. Gang meiden.", "Backen."]],
    ["1.5 dl Wasser kochen. 2.5 dl Milch dazu.", ["1.5 dl Wasser kochen. 2.5 dl Milch dazu."]],
  ])("numbered steps in one text: %j", (text, steps) => {
    expect(recipe({ recipeInstructions: text })?.steps).toEqual(steps);
  });

  describe("a step that is too long becomes several, and nothing is lost", () => {
    const sentence = (index: number) => `Satz ${index} mit ca. 500 g Mehl und z. B. etwas Öl.`;
    const long = Array.from({ length: 100 }, (_, index) => sentence(index)).join(" ");
    test.each<[string, unknown]>([
      ["one text", long],
      ["a step", [{ "@type": "HowToStep", text: long }, { "@type": "HowToStep", text: "Essen." }]],
    ])("%s", (_name, recipeInstructions) => {
      const steps = recipe({ recipeInstructions })!.steps.filter((step) => step !== "Essen.");
      expect(long.length).toBeGreaterThan(4000);
      expect(steps).toHaveLength(3);
      expect(steps.join(" ")).toBe(long);
      for (const step of steps) {
        expect(step.length).toBeLessThanOrEqual(2000);
        expect(step).toMatch(/^Satz .* Öl\.$/);
      }
    });

    test.each([
      ["between words", "wort ".repeat(1000).trim(), " "],
      ["anywhere, if there is no space", "🍅".repeat(3000), ""],
    ])("%s", (_name, text, gap) => {
      const { steps } = recipe({ recipeInstructions: text })!;
      expect(steps.length).toBeGreaterThan(1);
      expect(steps.join(gap)).toBe(text);
      expect(steps.every((step) => step.length <= 2000 && step.isWellFormed())).toBe(true);
    });
  });

  test("half a character pair at the end of a step does not survive", () => {
    const { steps } = recipe({ recipeInstructions: ["Kochen \ud83c", `${"wort ".repeat(500)}\ud83c`] })!;
    expect(steps).toHaveLength(3);
    expect(steps[0]).toMatch(/^Kochen/);
    expect(steps.every((step) => step.isWellFormed())).toBe(true);
  });

  test.each([
    ["1 Kuchen", "1 Kuchen"],
    [["1", "1 Blech (30 x 40 cm)"], "1 Blech (30 x 40 cm)"],
    [undefined, null],
    ["x".repeat(500), "x".repeat(100)],
  ])("the wording of the servings %j is kept", (recipeYield, servingsText) => {
    expect(recipe({ recipeYield })).toMatchObject({ servings: null, servingsText });
  });

  test("a step never becomes an empty piece", () => {
    expect(recipe({ recipeInstructions: [`${"a".repeat(2000)}\ud83c`] })?.steps).toEqual(["a".repeat(2000)]);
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
    const image = { "@id": "#a", url: { "@id": "#a" } };
    const html = block([image, { "@type": "Recipe", name: "Test", recipeIngredient: ["1 Ei"], image: { "@id": "#a" } }]);
    expect(readJsonLd(html, URL)?.imageUrl).toBeNull();
  });

  test("no NUL characters, which the database refuses", () => {
    expect(recipe({ name: "A\u0000B\ud800C" })?.title).toBe("AB\ufffdC");
  });

  test.each(["null", "5", '"Recipe"', "[]", "{", "", '{"@type":{}}', '{"__proto__":{"@type":"Recipe"}}'])(
    "ignores a script with %j",
    (json) => expect(readJsonLd(script(json), URL)).toBeNull(),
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
    expect(long.steps.every((step) => step.length <= 2000)).toBe(true);
    expect(recipe({ recipeIngredient: "1 Ei\n".repeat(1000) })!.ingredientLines).toHaveLength(200);
    expect(recipe({ recipeInstructions: Array(1000).fill("Rühren") })!.steps).toHaveLength(100);
    expect(recipe({ recipeIngredient: Array(1000).fill("1 Ei") })!.ingredientLines).toHaveLength(200);
  });

  test.each([
    ["deeply nested data", () => script('{"a":['.repeat(100_000))],
    ["deeply nested data that is complete", () => script("[".repeat(400_000) + "]".repeat(400_000))],
    ["deeply nested steps", () => {
      // As text, because JSON.stringify overflows the stack at this depth on Linux.
      const steps = `${'[{"itemListElement":'.repeat(3000)}"Ende"${"}]".repeat(3000)}`;
      return script(`{"@type":"Recipe","name":"Test","recipeIngredient":["1 Ei"],"recipeInstructions":${steps}}`);
    }],
    ["countless blocks", () => script('{"@type":"Recipe"}').repeat(40_000)],
    ["countless recipes", () => block(Array(60_000).fill({ "@type": "Recipe", name: "x", recipeIngredient: "<b>" }))],
    ["quotes that never close", () => script(`{"a":"${'\\"'.repeat(490_000)}`)],
    ["comments that never close", () => script(`{${"/*".repeat(490_000)}`)],
    ["commas and blank space", () => script(`{${`,${" ".repeat(50)}`.repeat(19_000)}`)],
    ["countless attributes in texts", () => {
      const tag = (count: number) => `<b ${Array.from({ length: count }, (_, i) => `a${i}`).join(" ")}`;
      return block({ "@type": "Recipe", name: tag(100_000), recipeIngredient: Array(50).fill(tag(1000)) });
    }],
  ])("%s are quick", (_name, build) => {
    const html = build();
    const start = performance.now();
    readJsonLd(html, URL);
    // Generous, for slow machines. With quadratic time, this would take minutes.
    expect(performance.now() - start).toBeLessThan(15_000);
  }, 60_000);
});
