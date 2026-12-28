import { readAddition } from "./addition";
import { withoutUmlauts, wordingOf } from "./food-words";
import { AT_ROOM_TEMPERATURE, EATEN_PARTS, isIn, isPrepared, isSmallWord, KINDS_OF_PARTS, leads, PLACES, setOf, SHAPES } from "./line-words";

// What a line says beside its food and its amount, and what can make either mean something else. Whether it
// does depends on the food, see doubts.ts. A word that is in no list here or in line-words.ts belongs to the
// name of the food, which nobody knows then, so it leads to a question as well.

/** The words between commas and brackets, each part on its own. */
const partsOf = (line: string) =>
  line.split(/[,;:()[\]]/).map((part) => withoutUmlauts(wordingOf(part)).split(" ").filter(Boolean));

/** What a food is for: a bath in the pan, or anything else that need not end up on the plate. */
export type Purpose = "frying" | "other";

/** Also what is taken as needed, or is hot. */
const LEADS_TO_PURPOSE = setOf(
  "zum zur z für fürs f for to para needed required necesario heiss hot caliente pour per nécessaire necessario bouillant bollente chaud caldo",
);
/** Leads to a question if the food is a fat, see doubts.ts. "El pan" is bread, and "beurre fondu" is melted, but not "pour fondue". */
const FRYING = new RegExp(
  String.raw`frit+ier|frit+eu|fritur|ausback|rausback|schwimmend|brat|pfanne|fry|fried|sofre|(?:^| )(?:frei[rd]|frit[ao]s?(?: |$)|wok|skillet|sarten)|(?<!(?:^| )el)(?:^| )pan(?: |$)|(?:^| )(?:frire|pol(?:e|es|er|on)|rissol\S*|saute?r?|revenir|saltare|rosolare)(?: |$)|padell|frigg|frittur|fritt[aoei]|(?:^| )(?:fur|pour|for|per|para) (?:\S+ )?fondu(?: |$)`,
);
/** Rice for that was cooked before. What only goes into a pan or a wok can be dry. */
const FRIED = /(?:^| )(?:(?:zum|z) braten|for (?:pan )?frying|to (?:pan )?fry|para freir|(?:pour|a) (?:frire|sauter)|(?:per|da) (?:friggere|saltare))(?: |$)/;
/** "200 g butter, plus extra for the pan": the amount is about the rest. */
const MORE = /(?:^| )(?:plus|more|mehr|etwas|mas|peu|po|piu|altr[aoei]|encore|extra(?! (?:virgin|virgen|vergine|nativ)))(?: |$)/;

/** Null if the line names no purpose and no place, or only a part of the dish. */
export function purposeOf(line: string): Purpose | null {
  const parts = partsOf(line);
  const text = parts.flat().join(" ");
  const frying = FRYING.exec(text);
  if (frying) return MORE.test(text.slice(0, frying.index + 1)) ? "other" : "frying";
  const isOpen = parts.some((words) => {
    if (words.some((word) => isIn(PLACES, word))) return true;
    const start = words.findIndex((word, index) => isIn(LEADS_TO_PURPOSE, word) && !leads(words, index) && !NO_PURPOSE.test(`${word} ${words[index + 1]}`));
    return start >= 0 && !isEatenPart(words.slice(start + 1));
  });
  return isOpen ? "other" : null;
}

/** "100 to 150 g", "softened to room temperature" and "z. B. Rapsöl" */
const NO_PURPOSE = /^(?:to (?:\d|room$)|z b$)/;

/** One part, which can take several words: "crumble topping". "Teig und Belag" are two. */
function isEatenPart(words: string[]): boolean {
  const isTelling = (word: string) => !isSmallWord(word);
  const telling = words.slice(words.findIndex(isTelling), words.findLastIndex(isTelling) + 1);
  return telling.some((word) => isIn(EATEN_PARTS, word)) && telling.every((word) => isIn(EATEN_PARTS, word) || isIn(KINDS_OF_PARTS, word));
}

/**
 * What was done to a food, as far as it can tell that the food is cooked: it is called that, it is cold or
 * warm, it is pulled apart like cooked meat, it is prepared or cut in a way that dry goods never are, or it
 * is for frying.
 */
export type State = "served" | "pulled" | "worked" | "fried";

const SERVED = setOf(
  `kalt eiskalt kühlschrankkalt gekühlt abgekühlt ausgekühlt erkaltet warm lauwarm heiss
   cold chilled cooled refrigerated warm lukewarm hot
   frío fría fríos frías tibio tibia tibios tibias caliente calientes enfriado enfriada enfriados enfriadas
   gekocht cooked cocido cocida cocidos cocidas
   froid froids tiède tièdes chaud chauds refroidi refroidis refroidie refroidies cuit cuits
   freddo fredda freddi fredde raffreddato raffreddata raffreddati raffreddate tiepido tiepida tiepidi tiepide caldo calda
   caldi calde cotto cotta cotti cotte lesso lessa lessi lesse lessato lessata lessati lessate bollito bollita bolliti bollite`,
);
const PULLED = setOf("zerzupft gezupft zerpflückt pulled shredded torn desmenuzado desmenuzada desmenuzados desmenuzadas effiloché effilochés sfilacciato sfilacciata sfilacciati sfilacciate");
/** Dry goods are washed, and come in fine and coarse kinds. */
const DONE_TO_DRY_GOODS = setOf(
  `fein grob dünn dick gewaschen gespült abgespült abgebraust finely roughly coarsely thinly washed rinsed needed
   finamente fino fina lavado lavada lavados lavadas enjuagado enjuagada enjuagados enjuagadas
   fin fins finement grossièrement lavé lavés rincé rincés
   finemente grossolanamente lavato lavata lavati lavate sciacquato sciacquata sciacquati sciacquate`,
);
/** Only dry pasta is broken into pieces. */
const BROKEN = setOf("gebrochen zerbrochen broken partido partida partidos partidas cassé cassés spezzato spezzata spezzati spezzate spezzettato spezzettata spezzettati spezzettate");

const GERMAN_RINSED = "(?:ab|aus)?(?:gespult|gebraust|gewaschen|spulen|brausen|waschen)(?:e[mnrs]?)?(?= |$)";
/**
 * "Kalt abgespült" and "rinsed in cold water": the water was cold, not the food. In "kalter gewaschener Reis",
 * "cold rinsed rice" and "arroz frío lavado" it can be the food.
 */
const RINSED = [
  String.raw`(?:eiskalt|kalt|lauwarm|warm|heiss) (?:(?:gut|grundlich|kurz) )*GERMAN`,
  String.raw`(?:cold|lukewarm|warm|hot) (?:rinsed|washed)$`,
  String.raw`(?:eiskalt|kalt|lauwarm|warm|heiss)e[mnrs](?: \S+)? wasser(?: \S+){0,2} GERMAN`,
  String.raw`(?:GERMAN|rinsed|washed|lavad[oa]s?|enjuagad[oa]s?|rincee?s?|lavee?s?|lavat[aoei]|sciacquat[aoei])(?: \S+){0,2} (?:in|im|mit|unter|under|with|en|con|bajo|a|sous|sotto)(?: \S+){0,2} (?:(?:eis)?kalt|lauwarm|warm|heiss|cold|lukewarm|hot|fri[oa]|tibi[oa]|caliente|froide|tiede|chaude|fredda|tiepida|calda)(?:e[mnrs])?(?= |$)`,
].map((words) => new RegExp(`(?:^| )${words.replace("GERMAN", GERMAN_RINSED)}`, "g"));

const withoutRinsing = (words: string[]) => RINSED.reduce((text, rinsed) => text.replace(rinsed, " "), words.join(" ")).split(" ");

export function stateOf(line: string): State | null {
  const words = partsOf(line).map((part) => part.filter((_word, index) => !leads(part, index))).flatMap(withoutRinsing);
  if (words.some((word) => isIn(SERVED, word))) return "served";
  if (words.some((word) => isIn(PULLED, word))) return "pulled";
  const isBroken = words.some((word) => isIn(BROKEN, word));
  const isWorked = (word: string) => AT_ROOM_TEMPERATURE.has(word) || (SHAPES.has(word) && !isBroken) || (isPrepared(word) && !isIn(DONE_TO_DRY_GOODS, word));
  if (words.some(isWorked)) return "worked";
  const { own } = readAddition(line);
  return purposeOf(own) === "frying" && FRIED.test(wordingOf(own)) ? "fried" : null;
}

const SMALL = /(?:^| )(?:klein(?:e[nmrs]?)?|kl|mini|döschen|small|little|pequen[ao]s?|petite?s?|piccol[aoei]|scatolett[ae])(?: |$)/;
/** Whether something in the line is small. The word may stand far from what it is about. */
export const saysSmall = (line: string) => SMALL.test(wordingOf(line));
