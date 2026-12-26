// What the household of the year test cooks, buys and eats. The foods are those of the Swiss database.

/** What a dish needs, in grams by food. `unread` are lines without a food, and `taste` those without an amount. */
export type Dish = { title: string; servings: number; grams: Record<string, number>; unread?: string[]; taste?: string[] };
export const COOKBOOK: Record<string, Dish> = {
  magronen: { title: "Älplermagronen mit Apfelmus", servings: 4, grams: { Teigwaren: 320, Kartoffel: 300, Greyerzer: 160, "Rahm, Durchschnitt": 150, Zwiebel: 200, "Apfelmus, ungezuckert (Konserve)": 400 }, taste: ["Salz, Pfeffer"] },
  curry: { title: "Pouletcurry mit Kokosmilch", servings: 4, grams: { Pouletbrust: 600, Reis: 300, Kokosmilch: 400, "Peperoni, rot": 300, Zwiebel: 120, Rapsöl: 15 } },
  dal: { title: "Rote-Linsen-Dal mit Spinat", servings: 4, grams: { "Rote Linsen": 320, Spinat: 300, Pelati: 400, Kokosmilch: 200, Zwiebel: 150, Reis: 240 } },
  waehe: { title: "Lauchwähe mit Greyerzer", servings: 4, grams: { Lauch: 600, "Kuchenteig, Vollkorn (mit Butter), ungebacken": 270, Greyerzer: 150, "Rahm, Durchschnitt": 180, Ei: 110 } },
  muesli: { title: "Birchermüesli mit Beeren", servings: 2, grams: { Haferflocken: 100, "Joghurt Bifidus, nature": 300, Apfel: 200, Heidelbeere: 100, Haselnuss: 20 } },
  lachs: { title: "Lachs aus dem Ofen mit Gemüse", servings: 2, grams: { "Lachs, Zucht": 300, Broccoli: 300, Süsskartoffel: 400, Olivenöl: 15 } },
  stroganoff: { title: "Rindsgeschnetzeltes Stroganoff mit Spätzli", servings: 4, grams: { Rindsgeschnetzeltes: 600, "Spätzli, gekocht": 700, Champignon: 300, Sauerrahm: 180, Zwiebel: 120, Butter: 20 } },
  ofengemuese: { title: "Ofengemüse mit Feta und Kichererbsen", servings: 4, grams: { Karotte: 400, Zucchetti: 400, "Peperoni, rot": 300, "Kichererbsen, gekocht": 480, Feta: 200, Olivenöl: 40 } },
  suppe: { title: "Kürbissuppe mit Ruchbrot", servings: 4, grams: { Kürbis: 1000, Kartoffel: 300, Zwiebel: 120, "Rahm, Durchschnitt": 100, Ruchbrot: 320 } },
  bolognese: { title: "Spaghetti Bolognese", servings: 4, grams: { Teigwaren: 400, Rindshackfleisch: 500, Pelati: 800, Zwiebel: 150, Karotte: 160, Knoblauch: 8, Parmesan: 60, Olivenöl: 20 } },
  risotto: { title: "Pilzrisotto", servings: 4, grams: { Reis: 320, Champignon: 400, Zwiebel: 100, Parmesan: 80, Butter: 40, Weisswein: 100 } },
  tofu: { title: "Tofu mit Gemüse und Reis", servings: 4, grams: { Tofu: 400, Reis: 300, Broccoli: 400, Karotte: 240, Sojasauce: 40, Ingwer: 20, Knoblauch: 8, Rapsöl: 15 } },
  roesti: { title: "Rösti mit Spiegelei und Salat", servings: 4, grams: { Kartoffel: 1000, Ei: 220, Butter: 40, Kopfsalat: 300 } },
  ratatouille: { title: "Ratatouille mit Polenta", servings: 4, grams: { Aubergine: 300, Zucchetti: 400, "Peperoni, rot": 320, Tomate: 500, Zwiebel: 150, Knoblauch: 8, Olivenöl: 30, Polenta: 250 } },
  quinoa: { title: "Quinoasalat mit Feta", servings: 4, grams: { Quinoa: 250, Feta: 200, Gurke: 400, Tomate: 300, Olivenöl: 30, Zitrone: 80 } },
  gratin: { title: "Blumenkohl-Kartoffel-Gratin", servings: 4, grams: { Blumenkohl: 700, Kartoffel: 400, Emmentaler: 150, Milch: 300, Mehl: 30, Butter: 30 } },
  filet: { title: "Schweinsfilet an Rahmsauce mit Nudeln", servings: 4, grams: { Schweinsfilet: 500, Teigwaren: 300, "Rahm, Durchschnitt": 200, Champignon: 250, Zwiebel: 100 } },
  thon: { title: "Pasta mit Thon und Tomaten", servings: 4, grams: { Teigwaren: 350, Thunfisch: 200, Pelati: 400, Zwiebel: 100, Olivenöl: 20, Petersilie: 15 } },
  omelette: { title: "Omeletten mit Apfelmus", servings: 4, grams: { Ei: 330, Mehl: 200, Milch: 400, "Apfelmus, ungezuckert (Konserve)": 400, Zucker: 20 } },
  wurstsalat: { title: "Wurstsalat mit Gschwellti", servings: 4, grams: { Cervelat: 400, Kartoffel: 600, Gurke: 200, Senf: 20, Essig: 20, Rapsöl: 20 }, unread: ["1 Bund Schnittlauch"] },
  caprese: { title: "Tomaten-Mozzarella mit Brot", servings: 4, grams: { Tomate: 600, Mozzarella: 300, Basilikum: 25, Olivenöl: 30, Ruchbrot: 300 } },
  schnitten: { title: "Käseschnitten", servings: 4, grams: { Ruchbrot: 300, Greyerzer: 250, Ei: 110, Milch: 100 } },
};
export const DINNERS = Object.keys(COOKBOOK).filter((name) => name !== "muesli");

/** What is carried home: a pack with a barcode, or what the scales of the shop or a counter give. */
export const PACKS: Record<string, number> = {
  Teigwaren: 500, Reis: 1000, "Rote Linsen": 500, Pelati: 400, Kokosmilch: 400, Haferflocken: 500, Mehl: 1000, Zucker: 1000,
  Polenta: 500, Quinoa: 400, Haselnuss: 200, "Kichererbsen, gekocht": 250, "Spätzli, gekocht": 500, Thunfisch: 200, Tofu: 200,
  "Kuchenteig, Vollkorn (mit Butter), ungebacken": 270, Cervelat: 200, "Apfelmus, ungezuckert (Konserve)": 400,
  "Rahm, Durchschnitt": 250, Sauerrahm: 180, Butter: 250, Feta: 200, "Joghurt Bifidus, nature": 500, Milch: 1000, Ei: 330, Parmesan: 100,
  Mozzarella: 150, Emmentaler: 200, Rapsöl: 1000, Olivenöl: 500, Sojasauce: 250, Senf: 200, Essig: 500, Weisswein: 750, Heidelbeere: 250,
  Tomatenpüree: 200,
};
/** Eaten beside the plan in a week, in grams. Nobody records it. */
export const BESIDE: Record<string, number> = {
  Milch: 2000, Ei: 220, Butter: 80, "Joghurt Bifidus, nature": 400, Ruchbrot: 900, Banane: 600, Apfel: 750, Haselnuss: 30, Greyerzer: 80, Haferflocken: 150,
};
export const REGULAR = ["Milch", "Ei", "Butter", "Banane", "Apfel", "Ruchbrot", "Haferflocken", "Joghurt Bifidus, nature"];
/** After so many days, what is left of fresh food is eaten or thrown away. */
export const FRESH_DAYS = 9;
