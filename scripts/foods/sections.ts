import type { Section } from "@/domain/food";

/**
 * The shop section of each category of the source, by the beginning of its name. The first one that
 * fits counts. Single foods that are kept elsewhere are corrected in data/food-words.json.
 */
const SECTION_OF_CATEGORY: [string, Section][] = [
  ["Alkoholfreie Getränke", "getraenke"],
  ["Alkoholhaltige Getränke", "getraenke"],
  ["Brote, Flocken und Frühstückscerealien/Brote", "brot"],
  ["Brote, Flocken und Frühstückscerealien/Knäckebrote", "brot"],
  ["Brote, Flocken und Frühstückscerealien", "vorrat"],
  ["Eier", "milch_eier"],
  ["Fette und Öle/Fette", "milch_eier"],
  ["Fette und Öle/Rahm", "milch_eier"],
  ["Fette und Öle", "gewuerze_oel"],
  ["Fisch", "fleisch_fisch"],
  ["Fleisch", "fleisch_fisch"],
  ["Früchte/Fruchtsäfte", "getraenke"],
  ["Früchte/Früchte frisch", "gemuese_fruechte"],
  ["Früchte", "vorrat"],
  ["Gemüse/Gemüse getrocknet", "vorrat"],
  ["Gemüse/Gemüse tiefgekühlt", "tiefkuehl"],
  ["Gemüse", "gemuese_fruechte"],
  ["Gerichte", "sonstiges"],
  ["Gewürze", "gewuerze_oel"],
  ["Getreideprodukte, Hülsenfrüchte und Kartoffeln/Kartoffeln", "gemuese_fruechte"],
  ["Getreideprodukte, Hülsenfrüchte und Kartoffeln/Teige", "brot"],
  ["Getreideprodukte, Hülsenfrüchte und Kartoffeln", "vorrat"],
  ["Milch und Milchprodukte", "milch_eier"],
  ["Nüsse, Samen und Ölfrüchte", "vorrat"],
  ["Pflanzliche Proteinlieferanten und Alternativen zu tierischen Produkten/Alternativen zu Fleisch", "fleisch_fisch"],
  ["Pflanzliche Proteinlieferanten und Alternativen zu tierischen Produkten/Pflanzliche Proteinlieferanten", "fleisch_fisch"],
  ["Pflanzliche Proteinlieferanten und Alternativen zu tierischen Produkten", "milch_eier"],
  ["Salzige Snacks", "snacks"],
  ["Speziallebensmittel", "vorrat"],
  ["Süssigkeiten/Glacen", "tiefkuehl"],
  ["Süssigkeiten/Konfitüren", "vorrat"],
  ["Süssigkeiten/Zucker", "vorrat"],
  ["Süssigkeiten", "snacks"],
  ["Verschiedenes/Salz", "gewuerze_oel"],
  ["Verschiedenes/Saucen", "gewuerze_oel"],
  ["Verschiedenes", "vorrat"],
];

/** A food in several categories goes by the first one, but tins and jars never stand with the fresh food. */
export function sectionOf(category: string, name: string): Section {
  if (/Konserve|eingelegt|im Öl|im Wasser, abgetropft/.test(name)) return "vorrat";
  if (/, tiefgekühlt$/.test(name)) return "tiefkuehl";
  const found = SECTION_OF_CATEGORY.find(([start]) => category.startsWith(start));
  if (!found) throw new Error(`No section for the category "${category}"`);
  return found[1];
}

export const isFruit = (category: string) => category.startsWith("Früchte/");

const JUICES = /säfte(?:;|$)/;
const DRIED = /getrocknet|gedörrt/;
/**
 * Vegetables and fruit of which people should eat a lot. Potatoes are in a category of their own, dried ones and juices are
 * left out. The source has avocados with the nuts, where nobody looks for them.
 */
export const isProduce = (category: string, name: string) =>
  (/^(?:Gemüse|Früchte)\//.test(category) || name.startsWith("Avocado")) && !JUICES.test(category) && !DRIED.test(`${category} ${name}`);
