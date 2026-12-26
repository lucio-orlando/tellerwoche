import { describe, expect, test } from "vitest";
import { isSameAmount, readAmount, readLine } from "@/domain/ingredient-line";
import type { Unit } from "@/domain/units";

const one = (amount: number) => ({ min: amount, max: amount });

test.each([
  ["400", one(400)],
  ["1,5", one(1.5)],
  ["1.5", one(1.5)],
  ["½", one(0.5)],
  ["1½", one(1.5)],
  ["1 ½", one(1.5)],
  ["1/2", one(0.5)],
  ["1 1/2", one(1.5)],
  ["1’000", one(1000)],
  ["1'000", one(1000)],
  ["2-3", { min: 2, max: 3 }],
  ["2 – 3", { min: 2, max: 3 }],
  ["2 bis 3", { min: 2, max: 3 }],
  ["½-1", { min: 0.5, max: 1 }],
  [" 4 ", one(4)],
])("%j is an amount", (typed, amount) => expect(readAmount(typed)).toEqual(amount));

test("an empty field is no amount, and that is fine", () => {
  expect(readAmount("  ")).toBeNull();
});

test.each(["viel", "0", "-1", "3-2", "1/0", "1.000", "1,234", "1e3", "2 x 3", "1 2", "100001", "1'00", "2-"])(
  "%j is a mistake",
  (typed) => expect(readAmount(typed)).toBeUndefined(),
);

type Expected = [amount: number | [number, number] | null, unit: Unit | null, name: string];
const read = (line: string) => {
  const { quantity, unit, name } = readLine(line);
  return { quantity, unit, name };
};
const toParts = ([amount, unit, name]: Expected) => {
  const [min, max = min] = [amount].flat();
  return { quantity: min == null ? null : { min, max: max! }, unit, name };
};

describe("a line that can only mean one amount", () => {
  test.each<[string, ...Expected]>([
    ["400 g Mehl", 400, "g", "Mehl"],
    ["400g Pouletbrust, in Streifen", 400, "g", "Pouletbrust"],
    ["1½ dl Rahm", 1.5, "dl", "Rahm"],
    ["2–3 Zwiebeln, fein gehackt", [2, 3], null, "Zwiebeln"],
    ["2 EL Olivenöl zum Anbraten", 2, "el", "Olivenöl"],
    ["½ Bund Schnittlauch (oder mehr)", 0.5, "bund", "Schnittlauch"],
    ["2 cloves garlic, minced", 2, "zehe", "garlic"],
    ["2 garlic cloves", 2, "zehe", "garlic"],
    ["1 cucharadita de comino", 1, "tl", "comino"],
    ["2 Eier (Grösse M)", 2, null, "Eier"],
    ["2 Zwiebel(n)", 2, null, "Zwiebel"],
    ["2 Knollensellerie", 2, null, "Knollensellerie"],
    ["2 Zehe/n Knoblauch", 2, "zehe", "Knoblauch"],
    ["2 Ei/er", 2, null, "Ei"],
    ["200 g Mehl Type 405", 200, "g", "Mehl Typ 405"],
    ["1 Stange Lauch", 1, "stueck", "Lauch"],
    ["2 Würfel frische Hefe", 2, "stueck", "frische Hefe"],
    ["2 grosse Zwiebeln", 2, null, "Zwiebeln"],
    ["1 kleiner Bund Petersilie", 1, "bund", "Petersilie"],
    ["1 grosse Dose Pelati (800 g)", 800, "g", "Pelati"],
    ["Rote Peperoni, 2 Stück", 2, "stueck", "Rote Peperoni"],
    ["Mehl: 400 g", 400, "g", "Mehl"],
    ["Prise Salz", 1, "prise", "Salz"],
    ["500 g", 500, "g", ""],
    // Numbers as words.
    ["Eine Prise Salz", 1, "prise", "Salz"],
    ["zwei bis drei Zwiebeln", [2, 3], null, "Zwiebeln"],
    ["sieben Eier", 7, null, "Eier"],
    ["nine eggs", 9, null, "eggs"],
    ["once huevos", 11, null, "huevos"],
    ["Dutzend Eier", 12, null, "Eier"],
    ["eine halbe Zwiebel", 0.5, null, "Zwiebel"],
    ["half an onion", 0.5, null, "onion"],
    ["medio kilo de patatas", 0.5, "kg", "patatas"],
    // A written weight beats the unit.
    ["1 Dose (400 g) Pelati", 400, "g", "Pelati"],
    ["1 Zwiebel, ca. 100 g", 100, "g", "Zwiebel"],
    ["2 Packungen Feta à 150 g", 300, "g", "Feta"],
    ["2 Scheiben Toastbrot (à 25 g)", 50, "g", "Toastbrot"],
    ["1-2 Dosen à 400 g Pelati", [400, 800], "g", "Pelati"],
    ["2 cans (400 g each) beans", 800, "g", "beans"],
    ["2 x 250 g Mehl", 500, "g", "Mehl"],
    ["2 Dosen Pelati, insgesamt 800 g", 800, "g", "Pelati"],
    ["400 g Pelati (1 Dose)", 400, "g", "Pelati"],
    // The same amount twice.
    ["225g/8oz butter", 225, "g", "butter"],
    ["1 Pfund (500 g) Mehl", 500, "g", "Mehl"],
    ["1 1/2 cups (190 g) flour", 190, "g", "flour"],
    ["2 dl Milch 3.5 %", 2, "dl", "Milch 3.5%"],
  ])("%j", (line, ...expected) => {
    expect({ ...read(line), isClear: readLine(line).isClear }).toEqual({ ...toParts(expected), isClear: true });
  });
});

describe("a line that a person has to understand", () => {
  test.each([
    "100 g Butter und 200 g Zucker",
    "1 Ei, 200 g Mehl",
    "200 g Butter (2 EL für die Form)",
    "200 g Butter, 2 EL davon für die Form",
    "2 Dosen (400 g) Pelati",
    "½ Dose (400 g) Pelati",
    "1 Dose (400 g, Abtropfgewicht 240 g) Bohnen",
    "1 Dose Bohnen (240 g Abtropfgewicht)",
    "1 lb 2 oz beef",
    "60 g + 20 g Zucker",
    "1 Pfund (400 g) Mehl",
    "200 g Mehl Type 405/550",
    "4 Pouletbrüstchen (600 g)",
    "1 grosse Dose Pelati",
    "1 lata pequeña de tomate",
    // As in Germany, and where the size stands behind the name.
    "1 große Dose Pelati", "2 großen Dosen Pelati", "1 mittelgroße Dose Pelati", "1 großes Glas Linsen", "1 Dose Linsen (groß)", "1 Dose Linsen, groß", "2 Dosen Linsen (große)",
    "1 Dose Linsen (klein)", "1 Dose Linsen, gross", "1 can lentils, large", "1 can lentils (small)", "1 lata de lentejas (grande)", "1 Packung Linsen (gross)", "1 Dose (groß) Linsen",
    "1 halbe Zwiebel",
    "1.000 g Mehl",
    "200-g-Packung Feta",
    "6 x 20 cm Reispapier",
    "2 cups flour",
    "1 Tasse Reis",
    "ein paar Tropfen Tabasco",
    "Butter, zwei Löffel",
    "Butter, sieben Löffel", "Butter, sieben gehäufte Löffel", "Butter, neun Löffel", "Butter, elf Löffel", "butter, seven spoons", "butter, nine spoons",
    "butter, eleven spoons", "mantequilla, siete cucharadas", "mantequilla, nueve cucharadas",
    "Den Ofen auf 180 °C vorheizen",
  ])("%j", (line) => expect(readLine(line)).toMatchObject({ isClear: false, hasAmount: true }));
});

describe("the name holds every word that matters", () => {
  test.each([
    ["Linsen, gekocht", "Linsen gekocht"],
    ["200 g Mehl, Butter, Zucker", "Mehl Butter Zucker"],
    ["Salz und Pfeffer", "Salz und Pfeffer"],
    ["Thon in Öl", "Thon in Öl"],
    ["Quark mit Früchten", "Quark mit Früchten"],
    ["1 Pizza Teig", "Pizza Teig"],
    ["Saft von 1 Zitrone", "Saft Zitrone"],
    ["Mehl für den Teig", "Mehl"],
    ["Butter und etwas mehr für die Form", "Butter"],
    ["Pfeffer aus der Mühle", "Pfeffer"],
    ["sal al gusto", "sal"],
    // How full a spoon is says nothing about the food, but "geh." before a food can mean chopped.
    ["1 EL, gehäuft Mehl", "Mehl"], ["1 TL, gestr. Salz", "Salz"], ["2 EL Mehl (gehäuft)", "Mehl"], ["1 cucharada rasa de azúcar", "azúcar"], ["1 cucharada colmada de azúcar", "azúcar"],
    ["2 geh. Zwiebeln", "geh. Zwiebeln"], ["1 gestrichene Msp. Zimt", "Zimt"], ["200 g ras el hanout", "ras el hanout"],
    ["2 m.-große Zwiebel(n)", "Zwiebel"], ["2 mittelgroße Zwiebeln", "Zwiebeln"], ["1 große Zwiebel", "Zwiebel"],
    // In the words of the line, as the cooking mode shows it.
    ["200 g uncooked prawns", "uncooked prawns"], ["200 g de gambas sin cocer", "gambas sin cocer"], ["200 g prawns, to be cooked", "prawns"],
    // Two kinds of milk, whichever way the number is written.
    ["500 ml Milch (3,5 % Fett)", "Milch 3,5% Fett"], ["500 ml Milch (1,5 % Fett)", "Milch 1,5% Fett"], ["500 ml Milch (1.5 % Fett)", "Milch 1.5% Fett"],
    ["250 g Magerquark, 0,3 %", "Magerquark 0,3%"], ["2 dl Milch 3,5%, lauwarm", "Milch 3,5%"], ["500 g Joghurt,3,5%", "Joghurt 3,5%"],
  ])("%j is %j", (line, name) => expect(readLine(line).name).toBe(name));

  test("how it is prepared stays in the name, and is left out in the plain one", () => {
    expect(readLine("500 g carne picada")).toMatchObject({ name: "carne picada", plainName: "carne" });
    expect(readLine("400 g gehackte Tomaten")).toMatchObject({ name: "gehackte Tomaten", plainName: "Tomaten" });
  });
});

describe("cans and jars", () => {
  test.each<[string, name: string, count: number, each: number]>([
    ["1 Dose Linsen (400 g)", "Linsen", 1, 400],
    ["2 Dosen (je 400 g) Linsen", "Linsen", 2, 400],
    ["1 Konserve Linsen (400 g)", "Linsen", 1, 400],
    ["1 Glas Linsen (400 g), abgetropft", "Linsen", 1, 400],
    ["800 g Linsen (2 Dosen)", "Linsen", 2, 400],
    ["2 x 400 g tins chickpeas", "chickpeas", 2, 400],
    ["2 (400 g) cans of chickpeas, drained", "chickpeas", 2, 400],
    ["1 400g can chickpeas", "chickpeas", 1, 400],
    ["400 g can chickpeas", "chickpeas", 1, 400],
    ["2 botes de garbanzos de 400 g", "garbanzos", 2, 400],
    ["1 tarro de garbanzos (400 g)", "garbanzos", 1, 400],
  ])("%j is %s, %i with %i g each", (line, name, count, each) => {
    const { can, isCanned, isClear, ...found } = readLine(line);
    expect({ can, isCanned, isClear, name: found.name }).toEqual({
      can: { count: one(count), each: { quantity: one(each), unit: "g" }, isSmall: false, isDrained: false }, isCanned: true, isClear: true, name,
    });
  });

  test.each([
    "1 kleine Dose Linsen (220 g)", "1 kl. Dose Linsen (220 g)", "2 small (215 g) cans lentils",
    "1 mini Dose Linsen (125 g)", "1 Dose Linsen, klein (220 g)", "1 lata pequeña de lentejas (220 g)", "2 botes pequeños de lentejas de 220 g", "1 Döschen Linsen (125 g)",
  ])("%j is small", (line) => expect(readLine(line).can).toMatchObject({ isSmall: true }));

  test.each<[string, count: number, each: number, isDrained: boolean]>([
    ["1 Dose Linsen (400 g, Abtropfgewicht 240 g)", 1, 240, true], ["1 Dose Linsen (Abtropfgewicht: ca. 240 g)", 1, 240, true],
    ["1 Dose Linsen, ATG 240 g", 1, 240, true], ["1 Dose Linsen (240 g Abtropfgew.)", 1, 240, true],
    ["2 Dosen Linsen à 400 g (240 g abgetropft)", 2, 240, true], ["2 x 400g tins lentils (240 g drained)", 2, 240, true],
    ["1 can lentils (drained weight 240 g)", 1, 240, true], ["1 bote de lentejas (400 g, 240 g escurridas)", 1, 240, true],
    ["1 bote de lentejas (peso neto escurrido 240 g)", 1, 240, true],
    ["1 Dose Linsen (240 g), Abtropfgewicht", 1, 240, true], ["1 Dose Linsen, 240 g abgetropft gewogen", 1, 240, true], ["1 Dose Linsen (240 g), kein Abtropfgewicht", 1, 240, false],
    // What to do with the can, perhaps.
    ["1 Dose Linsen (400 g abgetropft)", 1, 400, false], ["1 Dose Linsen (400 g), abgetropft", 1, 400, false],
    ["1 lata de atún escurrido (111 g)", 1, 111, false], ["1 can lentils (400 g), drained and rinsed", 1, 400, false],
    ["1 Dose Linsen (400 g), nicht abgetropft", 1, 400, false], ["1 can lentils (400 g), undrained", 1, 400, false],
    ["1 can lentils (400 g), not drained", 1, 400, false], ["1 Dose Linsen (400 g), abtropfen lassen", 1, 400, false],
  ])("%j is %i with %i g each, drained: %s", (line, count, each, isDrained) => {
    expect(readLine(line).can).toEqual({ count: one(count), each: { quantity: one(each), unit: "g" }, isSmall: false, isDrained });
  });

  test.each([
    "2 Dosen Linsen (800 g, Abtropfgewicht 480 g)", "1 Dose Linsen (240 g, Abtropfgewicht 400 g)",
    "1 Dose Linsen (Abtropfgewicht 240 g, abgetropft 250 g)", "1 Packung Linsen (400 g, Abtropfgewicht 240 g)",
  ])("nobody knows what one can holds in %j", (line) => expect(readLine(line).can).toBeNull());

  test.each([
    "1 Dose Tomaten, klein gewürfelt", "1 Dose Tomaten, in grossen Stücken", "1 Dose große Bohnen", "1 Dose Tomaten (grob gehackt)", "1 can tomatoes, in small pieces",
  ])("in %j, the size is that of the food", (line) => expect(readLine(line)).toMatchObject({ isClear: true, unit: "dose" }));

  test.each<[string, boolean]>([
    ["1 Dose Linsen", true], ["1 Glas Linsen", true], ["2 Dosen Linsen (400 g)", true],
    ["250 g Linsen", false], ["1 Packung Linsen (400 g)", false], ["250 g Linsen aus der Dose", true],
    ["250 g Linsen (Dose)", true], ["250 g Linsen aus dem Glas", true], ["250 g canned lentils", true],
    ["250 g lentils from a tin", true], ["250 g lentejas de lata", true], ["Butter for the tin", false],
  ])("%j does not say what stands on a can: %s", (line, isCanned) => {
    expect(readLine(line)).toMatchObject({ isCanned, can: null });
  });

  test.each([
    ["250 g Linsen aus der Dose", "Linsen"], ["250 g Linsen (Dose), abgetropft", "Linsen"], ["250 g canned lentils", "lentils"],
    ["250 g lentils from a tin", "lentils"], ["250 g lentejas de lata", "lentejas"], ["Dosentomaten", "Dosentomaten"],
  ])("without the word for the can, %j is %s", (line, name) => expect(readLine(line).name).toBe(name));

  test("drained lentils without a can are not the dry ones", () => {
    expect(readLine("200 g Linsen, abgetropft").plainName).toBe("Linsen abgetropft");
  });
});

test.each<[string, count: number, grams: number]>([
  ["2 Kugeln Mozzarella (250 g)", 2, 250], ["2 Stangen Lauch (300 g)", 2, 300], ["3 Knollen Fenchel (ca. 900 g)", 3, 900],
])("%j are pieces with a weight", (line, count, grams) => {
  expect(readLine(line).pieces).toEqual({ count: one(count), written: { quantity: one(grams), unit: "g" } });
});

test("a small word of another language is no other word with an ending", () => {
  expect(readLine("200 ml ginger ale")).toMatchObject({ name: "ginger ale", plainName: "ginger ale" });
});

test("slices of a food are none of its usual pieces", () => {
  expect(readLine("2 Scheiben Mozzarella (50 g)").pieces).toBeNull();
});

/** As recipe sites in Germany, Austria, Switzerland, Britain, the United States, Spain and Latin America write. */
const ABBREVIATIONS: [text: string, amount: number, unit: Unit][] = [
  ...["200 g", "200 g.", "200 gr", "200 gr.", "200 G", "200 Gramm", "200 grs", "200 gms", "200 gramos", "20 dag", "20 dkg"].map(
    (text): [string, number, Unit] => [text, 200, "g"],
  ),
  ["1 kg", 1, "kg"], ["1 Kilo", 1, "kg"], ["2 kilos", 2, "kg"], ["1/2 kilo", 0.5, "kg"],
  ["1 Pfund", 500, "g"], ["½ Pfd.", 250, "g"], ["1 lb", 454, "g"], ["2 lbs.", 908, "g"], ["8 oz.", 224, "g"], ["8 fl. oz", 224, "ml"],
  ["5 dl", 5, "dl"], ["5 cl", 50, "ml"], ["250 ml", 250, "ml"], ["100 cc", 100, "ml"], ["1 l", 1, "l"], ["1 Ltr.", 1, "l"], ["2 litros", 2, "l"], ["1 lt.", 1, "l"],
  ["2 EL", 2, "el"], ["2 El.", 2, "el"], ["2 Essl.", 2, "el"], ["2 Esslöffel", 2, "el"], ["2 gestr. EL", 2, "el"], ["2 geh. EL", 2, "el"], ["1 gehäufter EL", 1, "el"], ["2 gehäufte EL", 2, "el"],
  ["1 heaped tbsp", 1, "el"], ["2 heaping tsp", 2, "tl"], ["1 tbsp", 1, "el"], ["1 tbsp.", 1, "el"],
  ["2 Tbs.", 2, "el"], ["2 tbsps", 2, "el"], ["2 cda.", 2, "el"], ["2 cdas", 2, "el"], ["2 cucharadas", 2, "el"],
  ["1 TL", 1, "tl"], ["1 Teel.", 1, "tl"], ["1 Kaffeelöffel", 1, "tl"], ["1 tsp", 1, "tl"], ["1 cdta.", 1, "tl"], ["1 cdita", 1, "tl"], ["1 level tsp", 1, "tl"],
  ["1 Pr.", 1, "prise"], ["2 Prisen", 2, "prise"], ["1 Msp.", 1, "prise"], ["1 pinch", 1, "prise"], ["1 pizca", 1, "prise"],
  ["2 Stk.", 2, "stueck"], ["2 St.", 2, "stueck"], ["2 pcs", 2, "stueck"], ["2 uds.", 2, "stueck"], ["2 unidades", 2, "stueck"],
  ["2 Zehen", 2, "zehe"], ["2 cloves", 2, "zehe"], ["2 dientes", 2, "zehe"],
  ["1 Bd.", 1, "bund"], ["1 Bund", 1, "bund"], ["1 Büscheli", 1, "bund"], ["1 bunch", 1, "bund"], ["1 manojo", 1, "bund"],
  ["1 Büchse", 1, "dose"], ["2 Dosen", 2, "dose"], ["1 tin", 1, "dose"], ["1 can", 1, "dose"], ["1 lata", 1, "dose"],
  ["1 Pck.", 1, "packung"], ["1 Pkt.", 1, "packung"], ["1 Pckg.", 1, "packung"], ["1 Pkg.", 1, "packung"], ["1 Pack.", 1, "packung"],
  ["1 Päckli", 1, "packung"], ["1 Briefchen", 1, "packung"], ["1 Beutel", 1, "packung"], ["1 packet", 1, "packung"], ["1 sachet", 1, "packung"], ["1 sobre", 1, "packung"],
];
test.each(ABBREVIATIONS)("%s is a measure, with its full stop", (text, amount, unit) => {
  expect(readLine(`${text} Mehl`)).toMatchObject({ ...toParts([amount, unit, "Mehl"]), isClear: true });
});

describe("words that can mean something else", () => {
  test.each<[string, boolean, ...Expected]>([
    ["1 gr. Zwiebel", true, 1, null, "Zwiebel"],
    ["2 kl. Zwiebeln", true, 2, null, "Zwiebeln"],
    ["2 kl Zwiebeln", true, 2, null, "Zwiebeln"],
    ["5 gr Hefe", false, 5, "g", "Hefe"],
    ["12 gr. Crevetten", false, 12, "g", "Crevetten"],
    ["2 KL Zucker", false, 2, "tl", "Zucker"],
  ])("%j", (line, isClear, ...expected) => expect(readLine(line)).toMatchObject({ ...toParts(expected), isClear }));

  test.each(["2 T. Mehl", "1 T sugar", "2 c. sopa de aceite", "1 c/s de aceite"])(
    "in %j, the measure stays in the name, which nobody knows then",
    (line) => expect(readLine(line).name).not.toMatch(/^(?:Mehl|sugar|aceite)$/),
  );
});

test.each<[string, boolean]>([
  ["Backpapier", true],
  ["1 Bogen Backpapier für das Blech", true],
  ["30 cm Alufolie", true],
  ["baking paper", true],
  ["papel de horno", true],
  ["Für die Sauce", true],
  ["For the dough:", true],
  ["Teig:", true],
  ["Teig", false],
  ["Butter:", false],
  ["Für die Form Butter", false],
  ["Backpapier und Butter", false],
  ["wenig", false],
  ["", false],
])("%j needs no food: %s", (line, isNoFood) => expect(readLine(line).isNoFood).toBe(isNoFood));

test("the same amount in other units is recognised, and any part of the line", () => {
  const same = (line: string, quantity: number | null, unit: Unit | null) =>
    readLine(line).amounts.some((amount) => isSameAmount(amount, { quantity: quantity === null ? null : one(quantity), unit }));
  expect([same("500 g Mehl", 0.5, "kg"), same("2 dl Rahm", 200, "ml"), same("2 Eier", 2, "stueck")]).toEqual([true, true, true]);
  expect([same("2 x 250 g Mehl", 500, "g"), same("2 x 250 g Mehl", 250, "g"), same("2 x 250 g Mehl", 2, null)]).toEqual([true, true, true]);
  expect([same("500 g Mehl", 5, "kg"), same("2 EL Öl", 2, "tl"), same("2 EL Öl", null, null), same("2-3 Eier", 2, null)]).toEqual([false, false, false, false]);
});

test("long lines are quick", () => {
  const start = performance.now();
  for (const part of ["1", "1 ", "1/", "½", "(", "a", " ", "1 bis ", "-", "1 x ", "in ", "1 g/", "à ", "1%", ", ", "zum ", "abtropfgewicht ", "1 g drained ", "schwimmend ", "1 g plus extra ", "1 y mas ", "1 plus und ", "kalt gut ", "rinsed in ", "kaltem wasser "]) {
    readLine(part.repeat(200_000));
    readAmount(part.repeat(200_000));
  }
  expect(performance.now() - start).toBeLessThan(15_000);
}, 60_000);
