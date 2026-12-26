import type { SplitLine } from "@/server/ai/provider";
import type { Unit } from "@/domain/units";

type Amount = number | [number, number] | null;
type Kind = SplitLine["kind"];
/** What the AI makes of a line, here often carelessly: amount, unit, food, note, kind. */
export type Reading = [amount: Amount, unit: Unit | null, food: string | null, note?: string | null, kind?: Kind];

/**
 * Lines as they stand in recipes, what a careless AI answers, what the app must store, and whether that
 * counts as certain. Judged as a cook would: "ask" costs one tap, a wrong "sure" the trust in the app.
 */
export const COOKS_TABLE: [line: string, ai: Reading, stored: string, answer: "sure" | "ask"][] = [
  // An amount, a unit and a food, and nothing else that matters.
  ["400 g Mehl", [400, "g", "Mehl"], "400 g Mehl", "sure"],
  ["400g Mehl, gesiebt", [400, "g", "Mehl"], "400 g Mehl", "sure"],
  ["1½ dl Rahm", [1.5, "dl", "Rahm"], "1.5 dl Vollrahm", "sure"],
  ["2–3 Zwiebeln, fein gehackt", [[2, 3], "stueck", "Zwiebel"], "2-3 Zwiebel", "sure"],
  ["2 grosse Zwiebeln, in Ringen", [2, null, "Zwiebel"], "2 Zwiebel", "sure"],
  ["3 Eier (Grösse M)", [3, null, "Ei"], "3 Ei", "sure"],
  ["ca. 1.5 kg Kartoffeln, geschält und gewürfelt", [1.5, "kg", "Kartoffel"], "1.5 kg Kartoffel", "sure"],
  ["Mehl: 250 g", [250, "g", "Mehl"], "250 g Mehl", "sure"],
  ["2 Knoblauchzehen, gepresst", [2, "zehe", "Knoblauch"], "2 zehe Knoblauch", "sure"],
  ["Eine Zwiebel, fein gehackt", [1, null, "Zwiebel"], "1 Zwiebel", "sure"],

  // A weight in the line counts more than the usual weight of a tin or a pack.
  ["1 Dose Pelati (800 g)", [1, "dose", "Pelati"], "800 g Pelati", "sure"],
  ["1 Dose (400 g) Pelati", [1, "dose", "Pelati"], "400 g Pelati", "sure"],
  ["1 Dose Pelati à 400 g", [400, "g", "Pelati"], "400 g Pelati", "sure"],
  ["2 Packungen Feta à 150 g", [2, "packung", "Feta"], "300 g Feta", "sure"],
  ["2 Packungen à je 150 g Feta", [150, "g", "Feta"], "300 g Feta", "sure"],
  ["2 x 250 g Mehl", [250, "g", "Mehl"], "500 g Mehl", "sure"],
  ["2x200g Feta", [2, null, "Feta"], "400 g Feta", "sure"],
  ["1 Packung Mehl (1 kg)", [1, "packung", "Mehl"], "1 kg Mehl", "sure"],
  ["1 Packung Mehl (500 g)", [1, "packung", "Mehl"], "500 g Mehl", "sure"],
  ["1 EL Butter (15 g)", [1, "el", "Butter"], "15 g Butter", "sure"],
  ["30 g Butter (2 EL)", [2, "el", "Butter"], "30 g Butter", "sure"],
  ["1 Becher Halbrahm (200 ml)", [1, null, "Halbrahm"], "200 ml Halbrahm", "sure"],
  ["600 g Pouletbrust (4 Stück)", [4, "stueck", "Pouletbrust"], "600 g Pouletbrust", "sure"],

  // The weight on a can counts where the food fills it, in the sizes that are common.
  ["1 Dose Kokosmilch (400 ml)", [1, "dose", "Kokosmilch"], "400 ml Kokosmilch", "sure"],
  ["1 Dose Kokosmilch (200 ml)", [1, "dose", "Kokosmilch"], "200 ml Kokosmilch", "sure"],
  ["2 Dosen Pelati (je 400 g)", [2, "dose", "Pelati"], "800 g Pelati", "sure"],
  ["1 Dose Pelati (420 g)", [1, "dose", "Pelati"], "420 g Pelati", "sure"],
  ["1 Dose Pelati (2.5 kg)", [1, "dose", "Pelati"], "2.5 kg Pelati", "ask"],
  ["1 Glas Pelati (400 g)", [1, null, "Pelati"], "400 g Pelati", "sure"],
  ["1 Dose Zuckermais (285 g)", [1, "dose", "Zuckermais"], "285 g Zuckermais (Konserve)", "sure"],
  // What is drained weighs less than what stands on the can, and lentils from a can are cooked.
  ["1 Dose Linsen (400 g)", [1, "dose", "Linsen"], "250 g Linsen, gekocht", "ask"],
  ["2 Dosen Linsen à 400 g", [2, "dose", "Linsen"], "500 g Linsen, gekocht", "ask"],
  ["250 g Linsen aus der Dose", [250, "g", "Linsen"], "250 g Linsen, gekocht", "ask"],
  ["250 g canned lentils", [250, "g", "Linsen"], "250 g Linsen, gekocht", "ask"],
  ["1 Glas Linsen (400 g)", [1, null, "Linsen"], "250 g Linsen, gekocht", "ask"],
  ["1 Dose Linsen", [1, "dose", "Linsen"], "1 dose Linsen, gekocht", "ask"],
  ["1 Dose Kichererbsen (400 g)", [1, "dose", "Kichererbsen"], "250 g Kichererbsen, gekocht", "ask"],
  ["2 Dosen (je 400 g) Kichererbsen", [2, "dose", "Kichererbsen"], "500 g Kichererbsen, gekocht", "ask"],
  ["1 Dose à 400 g Kichererbsen", [1, "dose", "Kichererbsen"], "250 g Kichererbsen, gekocht", "ask"],
  ["400 g Kichererbsen (1 Dose)", [400, "g", "Kichererbsen"], "250 g Kichererbsen, gekocht", "ask"],
  ["1 Dose Kichererbsen (500 g)", [1, "dose", "Kichererbsen"], "250 g Kichererbsen, gekocht", "ask"],
  ["1 Glas Kichererbsen (400 g)", [1, null, "Kichererbsen"], "250 g Kichererbsen, gekocht", "ask"],
  ["1 Dose weisse Bohnen (400 g)", [1, "dose", "weisse Bohnen"], "250 g Bohnen, gekocht", "ask"],
  ["1 Dose Kidneybohnen (400 g), abgetropft", [1, "dose", "Kidneybohnen"], "250 g Bohnen, gekocht", "ask"],
  ["1 Dose Thon in Öl (200 g)", [1, "dose", "Thon in Öl"], "110 g Thon in Öl", "ask"],
  ["1 Dose Thon in Öl (110 g)", [1, "dose", "Thon in Öl"], "110 g Thon in Öl", "sure"],
  ["1 Dose Mais (425 g)", [1, "dose", "Mais"], "285 g Zuckermais (Konserve)", "ask"],
  // A spice fills no can. These are dishes.
  ["1 can chili (15 oz)", [1, "dose", "Chili"], "420 g Chili", "ask"],
  ["1 Dose Chili (400 g)", [1, "dose", "Chili"], "400 g Chili", "ask"],
  ["1 jar curry (400 g)", [1, null, "Curry"], "400 g Currypulver", "ask"],
  ["2 Dosen Curry à 400 g", [2, "dose", "Curry"], "800 g Currypulver", "ask"],
  ["1 Glas Paprika (300 g)", [1, null, "Paprika"], "300 g Paprikapulver", "ask"],
  ["1 Dose Wasser (330 ml)", [1, "dose", "Wasser"], "330 ml Wasser", "sure"],
  // Without a weight for its can, the canned or cooked food is still nearer than the raw one.
  ["1 Dose Erbsen (400 g)", [1, "dose", "Erbsen"], "400 g Erbse (Konserve)", "ask"],
  ["1 Büchse Champignons (200 g)", [1, "dose", "Champignons"], "200 g Champignon (Konserve)", "ask"],
  ["1 Dose Mehl (400 g)", [1, "dose", "Mehl"], "400 g Mehl", "ask"],
  ["1 tin (400 g) chickpeas", [1, "dose", "Kichererbsen"], "250 g Kichererbsen, gekocht", "ask"],
  ["1 400g can lentils", [1, "dose", "Linsen"], "250 g Linsen, gekocht", "ask"],
  ["2 (14 oz) cans chickpeas, drained", [2, "dose", "Kichererbsen"], "500 g Kichererbsen, gekocht", "ask"],
  ["1 x 400g tin of lentils", [1, "dose", "Linsen"], "250 g Linsen, gekocht", "ask"],
  ["1 jar (400 g) chickpeas", [1, null, "Kichererbsen"], "250 g Kichererbsen, gekocht", "ask"],
  ["1 lata de lentejas (400 g)", [1, "dose", "Linsen"], "250 g Linsen, gekocht", "ask"],
  ["1 bote de garbanzos (570 g)", [1, null, "Kichererbsen"], "250 g Kichererbsen, gekocht", "ask"],
  ["1 tarro de garbanzos de 400 g", [1, null, "Kichererbsen"], "250 g Kichererbsen, gekocht", "ask"],
  // A glass of water is no jar that hides anything.
  ["1 Glas Wasser", [1, null, "Wasser"], "1 Wasser", "sure"],

  // Nobody can say what these numbers mean together.
  ["2 Dosen Pelati (400 g)", [2, "dose", "Pelati"], "2 dose Pelati", "ask"],
  ["1 Dose Pelati (400 g, Abtropfgewicht 240 g)", [1, "dose", "Pelati"], "1 dose Pelati", "ask"],
  ["1 Dose Kichererbsen (400 g, Abtropfgewicht 240 g)", [1, "dose", "Kichererbsen"], "1 dose Kichererbsen, gekocht", "ask"],
  ["½ Dose Kokosmilch (400 ml)", [0.5, "dose", "Kokosmilch"], "0.5 dose Kokosmilch", "ask"],
  ["1.000 g Mehl", [1, "g", "Mehl"], "1 g Mehl", "ask"],
  ["Saft von 1 Zitrone", [1, null, "Zitrone"], "1 Zitrone", "ask"],

  // A kind of potato or flour that changes nothing, and one that does.
  ["800 g festkochende Kartoffeln", [800, "g", "Kartoffel"], "800 g Kartoffel", "sure"],
  ["1 kg Kartoffeln, mehligkochend", [1, "kg", "Kartoffel"], "1 kg Kartoffel", "sure"],
  ["1 kg vorwiegend festkochende Kartoffeln", [1, "kg", "Kartoffel"], "1 kg Kartoffel", "sure"],
  ["200 g Mehl Type 405", [200, "g", "Mehl"], "200 g Weissmehl", "sure"],
  ["200 g Mehl (Typ 405)", [200, "g", "Mehl"], "200 g Mehl", "sure"],
  ["200 g Weizenmehl Type 550", [200, "g", "Mehl"], "200 g Weizenmehl, Typ 550", "sure"],
  ["200 g Mehl Type 1050", [200, "g", "Mehl"], "200 g Mehl", "ask"],
  // One or several, and what is done with it.
  ["2 Zehe/n Knoblauch", [2, "zehe", "Knoblauch"], "2 zehe Knoblauch", "sure"],
  ["1 Zwiebel/n", [1, null, "Zwiebel"], "1 Zwiebel", "sure"],
  ["3 Eier, getrennt", [3, null, "Ei"], "3 Ei", "sure"],
  // Pieces that go by another name, where one of them has a usual weight.
  ["1 Stange Lauch", [1, "stueck", "Lauch"], "1 Lauch", "sure"],
  ["1 Würfel Hefe", [1, "stueck", "Hefe"], "1 Hefe", "sure"],
  ["1 Stange Zimt", [1, "stueck", "Zimt"], "1 Zimt", "ask"],
  ["1 Würfel Butter", [1, "stueck", "Butter"], "1 stueck Butter", "ask"],
  // Together or each? What one piece weighs tells.
  ["4 Pouletbrüstchen (600 g)", [4, "stueck", "Pouletbrust"], "600 g Pouletbrust", "sure"],
  ["2 Zwiebeln (200 g)", [2, null, "Zwiebel"], "200 g Zwiebel", "sure"],
  ["4 Pouletbrüstchen (150 g)", [4, "stueck", "Pouletbrust"], "600 g Pouletbrust", "ask"],
  ["2 Pouletbrüste (200 g)", [2, "stueck", "Pouletbrust"], "200 g Pouletbrust", "ask"],
  ["4 Schweinssteaks (600 g)", [4, "stueck", "Schweinefleisch"], "600 g Schweinefleisch", "ask"],
  // How big is a big can?
  ["1 grosse Dose Pelati", [1, "dose", "Pelati"], "1 dose Pelati", "ask"],
  ["1 kleine Dose Pelati", [1, "dose", "Pelati"], "1 dose Pelati", "ask"],
  ["1 grosse Dose Pelati (800 g)", [1, "dose", "Pelati"], "800 g Pelati", "sure"],
  ["1 lata grande de pelati", [1, "dose", "Pelati"], "1 dose Pelati", "ask"],
  // Nobody eats a bath of oil, but a spoon of it.
  ["Rapsöl zum Frittieren", [null, null, "Rapsöl"], "to taste: Rapsöl", "ask"],
  ["1 l Rapsöl zum Frittieren", [1, "l", "Rapsöl"], "to taste: Rapsöl", "ask"],
  ["2 EL Rapsöl zum Frittieren", [2, "el", "Rapsöl"], "2 el Rapsöl", "sure"],
  ["500 g Kartoffeln zum Frittieren", [500, "g", "Kartoffel"], "500 g Kartoffel", "sure"],

  // Several foods, or a word that makes it another one.
  ["100 g Butter und 200 g Zucker", [100, "g", "Butter"], "100 g Butter", "ask"],
  ["100 g Butter und Zucker", [100, "g", "Butter", "und Zucker"], "100 g Butter", "ask"],
  ["200 g Mehl, Butter, Zucker", [200, "g", "Mehl"], "200 g Mehl", "ask"],
  ["200 g Butter oder Margarine", [200, "g", "Butter", "oder Margarine"], "200 g Butter", "ask"],
  ["1 Ei, 200 g Mehl", [1, null, "Ei"], "1 Ei", "ask"],
  ["200 g Linsen, gekocht", [200, "g", "Linsen"], "200 g Linsen, gekocht", "ask"],
  ["400 g Butternuss", [400, "g", "Butter"], "400 g Butter", "ask"],
  ["2 dl Kokosmilch", [2, "dl", "Rahm"], "2 dl Kokosmilch", "ask"],
  ["300 g Hackfleisch", [300, "g", "Hackfleisch"], "300 g Rindshackfleisch", "ask"],
  ["400 g Mehl", [4000, "g", "Mehl"], "400 g Mehl", "ask"],
  ["2 dl Rahm", [null, null, null, null, "not_food"], "2 dl Vollrahm", "ask"],

  // Abbreviations.
  ["200 gr. Mehl", [200, "g", "Mehl"], "200 g Mehl", "sure"],
  ["1 gr. Zwiebel", [1, null, "Zwiebel"], "1 Zwiebel", "sure"],
  ["2 gr. Zwiebeln", [2, "g", "Zwiebel"], "2 Zwiebel", "ask"],
  ["1 kl. Zwiebel", [1, "tl", "Zwiebel"], "1 Zwiebel", "ask"],
  ["2 Essl. Olivenöl", [2, "el", "Olivenöl"], "2 el Olivenöl", "sure"],
  ["1 Pr. Zucker", [1, "prise", "Zucker"], "1 prise Zucker", "sure"],
  ["½ Bd. Petersilie, gehackt", [0.5, "bund", "Petersilie"], "0.5 bund Petersilie", "sure"],
  ["1 Pck. Feta", [1, "packung", "Feta"], "1 packung Feta", "sure"],
  ["1 Pfund Butter", [1, null, "Butter"], "500 g Butter", "sure"],
  ["Ein Pfund Butter", [null, null, "Butter", null, "to_taste"], "500 g Butter", "ask"],
  ["½ Pfd. Butter", [250, "g", "Butter"], "250 g Butter", "sure"],

  // Nothing to calculate, or something that only looks like it.
  ["Salz", [null, null, "Salz", null, "to_taste"], "to taste: Salz", "sure"],
  ["1 Msp. Muskatnuss", [1, "prise", "Muskatnuss"], "1 prise Muskatnuss", "sure"],
  ["Pfeffer aus der Mühle", [null, null, "Pfeffer", null, "to_taste"], "to taste: Pfeffer", "sure"],
  ["Salz und Pfeffer", [null, null, "Salz", "Pfeffer", "to_taste"], "to taste: Salz", "ask"],
  ["Butter für die Form", [null, null, "Butter", null, "to_taste"], "to taste: Butter", "ask"],
  ["etwas Olivenöl", [null, null, "Olivenöl", null, "to_taste"], "to taste: Olivenöl", "ask"],
  ["Butter", [null, null, null, null, "not_food"], "to taste: Butter", "ask"],
  ["Backpapier", [null, null, null, null, "not_food"], "ignored", "sure"],
  ["1 Bogen Backpapier", [null, null, null, null, "not_food"], "ignored", "sure"],
  ["Für die Sauce", [null, null, null, null, "not_food"], "ignored", "sure"],
  ["Zutaten nach Wahl", [null, null, null, null, "not_food"], "ignored", "ask"],

  // As people in Switzerland write.
  ["2 Rüebli, gerüstet", [2, null, "Rüebli"], "2 Karotte", "sure"],
  ["1 Büchse Pelati (400 g)", [1, "dose", "Pelati"], "400 g Pelati", "sure"],
  ["2 dl Halbrahm", [2, "dl", "Halbrahm"], "2 dl Halbrahm", "sure"],
  ["1 Bölle, gschnätzlet", [1, null, "Zwiebel"], "1 Zwiebel", "ask"],
  ["100 g Gruyère, gerieben", [100, "g", "Gruyère"], "100 g Greyerzer", "sure"],
  ["250 g Magerquark", [250, "g", "Quark"], "250 g Magerquark", "ask"],
  ["1 Briefli Safran", [1, "packung", "Safran"], "1 packung Safran", "sure"],

  // Other languages: certain where one word means one food, and with that in the line itself.
  ["2 cups flour", [480, "ml", "Mehl"], "480 ml Mehl", "ask"],
  ["8 oz cream cheese", [8, null, "Frischkäse"], "224 g Frischkäse, Doppelrahm", "ask"],
  ["2 cloves garlic, minced", [2, "zehe", "Knoblauch"], "2 zehe Knoblauch", "sure"],
  ["1 x 400g/14oz tin chopped tomatoes", [1, "dose", "Pelati"], "400 g Pelati", "ask"],
  ["1 (14 oz) can coconut milk", [14, null, "Kokosmilch"], "392 g Kokosmilch", "sure"],
  ["225g/8oz butter, softened", [8, null, "Butter"], "225 g Butter", "sure"],
  ["1 stick butter", [1, "stueck", "Butter"], "1 stueck Butter", "ask"],
  ["salt and pepper", [null, null, "Salz", "pepper", "to_taste"], "to taste: Salz", "ask"],
  ["baking paper", [null, null, null, null, "not_food"], "ignored", "sure"],
  ["200 gr de harina", [200, "g", "Mehl"], "200 g Mehl", "sure"],
  ["2 cdas. de aceite de oliva", [2, "el", "Olivenöl"], "2 el Olivenöl", "sure"],
  ["2 dientes de ajo picados", [2, "zehe", "Knoblauch"], "2 zehe Knoblauch", "sure"],
  ["2 latas de tomate de 400 g", [2, "dose", "Pelati"], "800 g Pelati", "ask"],
  ["media cebolla", [null, null, "Zwiebel", null, "to_taste"], "0.5 Zwiebel", "ask"],
  ["sal al gusto", [null, null, "Salz", null, "to_taste"], "to taste: Salz", "sure"],
  ["2 onions, finely chopped", [2, null, "Zwiebel"], "2 Zwiebel", "sure"],
  ["200 ml cream", [200, "ml", "Rahm"], "200 ml Vollrahm", "ask"],
  ["2 red peppers", [2, null, "rote Peperoni"], "2 Peperoni, rot", "ask"],
  ["1 can lentils", [1, "dose", "Linsen"], "1 dose Linsen, gekocht", "ask"],
  ["200 ml almond milk", [200, "ml", "Milch"], "200 ml Milch", "ask"],
  ["200 ml ginger ale", [200, "ml", "Ingwer"], "200 ml Ingwer", "ask"],
  ["200 ml ginger ale", [200, "ml", "Ginger Ale"], "200 ml Limonade, mit Aroma, gezuckert", "ask"],
  ["1 can ginger ale (330 ml)", [1, "dose", "Ginger Ale"], "330 ml Limonade, mit Aroma, gezuckert", "ask"],
  ["1 tsp ginger", [1, "tl", "Ingwer"], "1 tl Ingwer", "sure"],
  ["1 cdta de pimentón", [1, "tl", "Paprikapulver"], "1 tl Paprikapulver", "ask"],
  ["1 cdta de pimentón dulce", [1, "tl", "Paprikapulver"], "1 tl Paprikapulver", "sure"],
  ["papel de horno", [null, null, null, null, "not_food"], "ignored", "sure"],
];
