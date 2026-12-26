import { describe, expect, test } from "vitest";
import { mentionsAmounts } from "@/domain/step-amounts";

describe("a step with an amount in it", () => {
  test.each([
    "200 g Butter schmelzen.",
    "2 Eier verquirlen und 10 Minuten warten.",
    "½ Zitrone auspressen.",
    "⅛ Muskatnuss reiben.",
    "Add 1 cup of stock and simmer for 5 min.",
    "Hornear 20 minutos con 100 ml de leche.",
    "In 4 Portionen teilen.",
    // The start of a food is no minute, day or second.
    "10 Minzblätter hacken.",
    "5 Tagliatelle-Nester ins Wasser geben.",
    "4 Mini-Mozzarella halbieren.",
    "Add 4 minced cloves.",
    "Fill 2 Mince pies.",
    "Mit 2 Segmenten Orange belegen.",
    "Mit 3 Malven bestreuen.",
    "Add 2 c flour.",
    // Written out.
    "Zwei Eier verquirlen.",
    "Zwei bis drei Eier verquirlen.",
    "Einen halben Liter Wasser aufkochen.",
    "In einem Liter Wasser garen.",
    "Eine Prise Salz dazugeben.",
    "Eine Dose Pelati beigeben.",
    "Eine halbe Zwiebel hacken.",
    "Einen Viertel Liter Rahm dazugiessen.",
    "Stir in half a cup of milk.",
    "Add a pinch of salt.",
    "Whisk three eggs.",
    "Añadir medio litro de caldo.",
    "Batir dos huevos.",
    "Sieben Eier verquirlen.",
    "Die sieben Eier trennen.",
    "Whisk nine eggs.",
    "Batir siete huevos.",
    "Ein Dutzend Eier kochen.",
    "Boil a dozen eggs.",
    "Cocer una docena de huevos.",
    "Añadir un cuarto de litro de leche.",
  ])("%s", (step) => expect(mentionsAmounts(step)).toBe(true));

  test.each([
    "Den Lauch in Ringe schneiden.",
    "Bei 200 Grad 35 Minuten backen.",
    "Bei 180 °C (Umluft 160°C) 30–35 Min. backen.",
    "Bei 180 °C/160 °C Umluft backen.",
    "In 2 cm dicke Scheiben schneiden, 1½ Stunden ziehen lassen.",
    "1/2 Stunde ruhen lassen.",
    "1 1/2 Stunden schmoren.",
    "2 h kalt stellen.",
    "1h30 im Ofen lassen.",
    "3-mal wenden.",
    "3x wenden.",
    "Den Ofen auf 180 C vorheizen.",
    "Heat the oven to 350 F.",
    "Zwischen 20 und 25 Minuten backen.",
    "A 30-minute rest does it good.",
    "Bake at 350 degrees for 1 to 2 hours, stirring 3 times.",
    "Hornear a 180 grados de 20 a 25 minutos.",
    "Hornear a 180 ºC.",
    "Sieben Minuten warten.",
    "Nach sieben Minuten wenden.",
    // It also is what somebody does with flour.
    "Das Mehl sieben.",
    "Mehl und Backpulver in eine Schüssel sieben.",
    "Puderzucker darüber sieben und servieren.",
    "Sieben und beiseitestellen.",
    "Turn once, and serve once they are soft.",
    "Auf Stufe 6 aufkochen.",
    "Mit der Füllung von Schritt 2 bestreichen.",
    // Written out.
    "Zwei Minuten warten, dann eine halbe Stunde ruhen lassen.",
    "Zwei- bis dreimal wenden.",
    "Rest for half an hour, or for two days.",
    "Dejar reposar media hora, o un cuarto de hora.",
    "Eine Pfanne erhitzen und in eine Schale geben.",
    "Put it into a tin.",
    "One after the other.",
    // A part of what is there, however much that is.
    "Die Hälfte der Zwiebeln dazugeben.",
    "Add half of the onions, then half the butter.",
    "Cocinar a fuego medio y remover.",
    "In zwei Hälften schneiden.",
    "",
  ])("not in: %s", (step) => expect(mentionsAmounts(step)).toBe(false));

  test("takes no longer for a text that wants it to", () => {
    const start = performance.now();
    for (const part of ["1", "1 ", "1 bis ", "1/", "1 1/", "zwei ", "half a ", "eine Prise", "1 und ", "½"]) mentionsAmounts(part.repeat(4000 / part.length));
    expect(performance.now() - start).toBeLessThan(200);
  });
});
