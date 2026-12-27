import { type Locale, LOCALES } from "@/i18n/locale";

// In which language a recipe is written, by its small words. That costs nothing, and the AI is only asked for the others.

const setOf = (words: string) => new Set(words.split(/\s+/));

/** The last ones are not languages of the app, but look much like one that is. */
type Known = Locale | "fr" | "it" | "pt" | "nl";

/** Words that hardly any recipe does without. Several languages can have the same one. */
const WORDS: Record<Known, Set<string>> = {
  "de-CH": setOf(
    `und der das mit den dem die ein eine einen einer für auf zum zur nach bis oder aus von vom im in ins ca nicht noch dann
     dazu alles beiseite geben dazugeben beigeben schneiden mischen rühren kochen backen lassen stellen minuten etwas gehackt
     gerieben fein zwiebel zwiebeln knoblauch mehl zucker eier milch öl olivenöl salz pfeffer wasser rahm käse butter`,
  ),
  en: setOf(
    `and the with until for into or from then of to at on over it is in a add stir bake cook mix heat place about minutes cup
     cups tbsp tsp chopped sliced finely onion onions garlic flour sugar eggs milk oil salt pepper water cream cheese butter`,
  ),
  es: setOf(
    `y el la los las con del de en un una por para hasta al que se sin unos unas bien todo añadir añade agregar agrega mezclar
     mezcla cocer cocinar hornear cortar corta picar pica poner batir minutos cucharada cucharadas cucharadita cucharaditas taza
     tazas picado picada picados picadas cebolla cebollas ajo harina azúcar huevos leche aceite sal pimienta agua nata queso`,
  ),
  fr: setOf(
    `et le la les un une de du des en dans avec aux au sur jusqu puis pendant bien que se cuire ajouter mélanger verser mettre
     minutes cuillère cuillères soupe oignon oignons ail farine sucre œufs lait huile sel poivre eau crème fromage beurre`,
  ),
  it: setOf(
    `e il la le lo gli i un una con di del nel nella dei delle della al per fino in che se aggiungere mescolare cuocere tagliare
     versare mettere minuti cucchiaio cucchiai cucchiaino cipolla cipolle aglio farina zucchero uova latte olio sale pepe acqua
     burro`,
  ),
  pt: setOf(
    `e o a os as um uma com de do da em no na por para até que se sem bem adicione junte misture corte leve minutos colher
     colheres sopa chá cebola cebolas alho farinha açúcar ovos leite azeite óleo sal pimenta água queijo manteiga`,
  ),
  nl: setOf(
    `en de het een van met in op voor tot uit of over dan nog alles snijd bak kook roer meng voeg toe laat minuten eetlepel
     theelepel ui uien knoflook bloem suiker eieren melk olie zout peper water boter kaas`,
  ),
};
const LANGUAGES = Object.keys(WORDS) as Known[];
const LANGUAGES_OF = new Map(LANGUAGES.flatMap((language) => [...WORDS[language]]).map((word) => [word, LANGUAGES.filter((one) => WORDS[one].has(word))]));

/** Fewer say nothing: many dishes have a foreign name. */
const MIN_WORDS = 3;
/** Of the words that only one of two languages has, it needs more than so many times those of the other. */
const MIN_LEAD = 2;
/** Nothing that comes later changes the answer. */
const ENOUGH = 40;

/** Null if it is none of the languages of the app, or not clear. */
export function languageOfTexts(texts: string[]): Locale | null {
  const found = wordsOf(texts).map((word) => LANGUAGES_OF.get(word)).filter((own) => own !== undefined).take(ENOUGH).toArray();
  const count = (language: Known, other?: Known) => found.filter((own) => own.includes(language) && !own.includes(other!)).length;
  const isClear = (language: Known) =>
    count(language) >= MIN_WORDS &&
    LANGUAGES.every((other) => other === language || count(language, other) > MIN_LEAD * count(other, language));
  return LOCALES.find(isClear) ?? null;
}

function* wordsOf(texts: string[]): Generator<string> {
  for (const text of texts) for (const [word] of text.toLowerCase().matchAll(/\p{L}+/gu)) yield word;
}
