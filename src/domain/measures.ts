import type { Unit } from "./units";

// The words for measures, with the abbreviations of large recipe sites in the languages of the app.

/**
 * What a word after an amount means: `factor` of a unit, or without one, a measure that is none of our
 * units. If it is not `clear`, the word can also mean something else.
 */
export type Measure = ({ unit: Unit; factor: number; clear: boolean } | { unit: null; isCup: boolean }) & {
  /** A can or jar. What stands on it is often the weight with the liquid. */
  isContainer?: boolean;
  /** The food of which this is one piece, such as leek for a "Stange". */
  pieceOf?: RegExp;
};

const words = <const T>(value: T, names: string) => names.split(" ").map((name) => [name, value] as const);

const CANS =
  "dose dosen döschen büchse büchsen konserve konserven can cans tin tins lata latas boîte boîtes boite boites conserve conserves " +
  "scatola scatole scatoletta scatolette lattina lattine";
const JARS = "glas gläser jar jars bote botes tarro tarros frasco frascos bocal bocaux barattolo barattoli";
const CONTAINERS = new Set(`${CANS} ${JARS}`.split(" "));
/** For patterns. */
export const CONTAINER_NAMES = [...CONTAINERS].join("|");
export const isContainer = (word: string) => CONTAINERS.has(word.toLowerCase());

const UNIT_WORDS = new Map<string, Unit>([
  ...words("g", "g gramm gram grams grs gm gms gramo gramos gramme grammes grammo grammi"),
  ...words("kg", "kg kgs kilo kilos kilogramm kilogram kilograms kilogramo kilogramos kilogramme kilogrammes chilo chilogrammo chilogrammi"),
  ...words("ml", "ml mls milliliter millilitre millilitres milliliters mililitro mililitros millilitro millilitri"),
  ...words("dl", "dl deziliter decilitre decilitres décilitre décilitres decilitro decilitros decilitri"),
  ...words("l", "l lt ltr liter litre litres liters litro litros litri"),
  ...words("el", "el essl esslöffel esslöffeln esslöffeli tbsp tbsps tbs tbl tblsp tablespoon tablespoons cucharada cucharadas cda cdas cs cucchiaio cucchiai cucch"),
  ...words("tl", "tl teel teelöffel teelöffeln teelöffeli kaffeelöffel kaffeelöffeli kaffeel tsp tsps teaspoon teaspoons cucharadita cucharaditas cdta cdtas cdita cditas cucchiaino cucchiaini"),
  // The tip of a knife holds about as much as three fingers do.
  ...words("prise", "prise prisen pr msp messerspitze messerspitzen pinch pinches pizca pizcas pincée pincées pizzico pizzichi presa prese"),
  ...words("stueck", "stück stücke stk stck st piece pieces pc pcs pce unidad unidades ud uds pieza piezas pza pzas pièce pièces pezzo pezzi"),
  ...words("zehe", "zehe zehen clove cloves diente dientes gousse gousses spicchio spicchi"),
  ...words("bund", "bund bd büschel büscheli bündel bunch bunches manojo manojos bouquet bouquets botte bottes mazzo mazzi mazzetto mazzetti"),
  ...words("dose", CANS),
  ...words(
    "packung",
    "packung packungen pack packs pck pckg pkg pkt pkts pk päckchen päckli paket pakete beutel briefli briefchen " +
      "packet packets package packages sachet sachets paquete paquetes pqte sobre sobres paquet paquets " +
      "confezione confezioni pacco pacchi pacchetto pacchetti busta buste bustina bustine",
  ),
]);

/** What is always the same amount of one of our units. */
const CONVERTED = new Map<string, readonly [Unit, number]>([
  ...words(["g", 500], "pfund pfd livre livres"),
  ...words(["g", 100], "etto etti"),
  ...words(["g", 10], "dag dkg deka"),
  ...words(["g", 454], "lb lbs pound pounds"),
  ...words(["g", 28], "oz ounce ounces onza onzas onces oncia"),
  ...words(["ml", 10], "cl zentiliter centilitre centilitres centilitro centilitros centilitri"),
  ...words(["ml", 28], "floz"),
]);

/** Without a word for what it is for, nobody knows its size. */
const SOME_SPOON = new Set("cuillère cuillères cuillerée cuillerées".split(" "));
/** They differ from country to country. */
const CUPS = new Set("cup cups tasse tassen tasses taza tazas tazza tazze tazzina tazzine verre verres vaso vasos bicchiere bicchieri".split(" "));
/** Measures without a unit of ours. "2 slices" of ham would otherwise be two pieces. */
const OTHER = new Set(
  (`${JARS} ` +
    "pint pints quart quarts stick sticks dessertspoon dessertspoons knob dash splash drizzle handful " +
    "handfuls slice slices sprig sprigs stalk stalks head heads bulb bulbs leaf leaves cube cubes dozen box boxes bag bags " +
    "bottle bottles inch " +
    "copa copas puñado puñados rebanada rebanadas loncha lonchas rodaja rodajas rama " +
    "ramas ramita ramitas hoja hojas chorro chorrito cabeza cabezas docena libra libras cm mm " +
    "becher schale schalen handvoll scheibe scheiben tranche tranchen zweig zweige zweiglein " +
    "blatt blätter stange stangen stängel stengel tropfen schuss spritzer würfel knolle knollen kopf köpfe kugel kugeln " +
    "flasche flaschen riegel rippe rippen dutzend gutsch bogen " +
    "pot pots tranches feuille feuilles branche branches brin brins tige tiges poignée poignées goutte gouttes " +
    "bouteille bouteilles tête têtes rondelle rondelles douzaine dizaine quinzaine vingtaine trentaine quarantaine cinquantaine centaine boule boules " +
    "vasetto vasetti fetta fette foglia foglie rametto rametti gambo gambi manciata manciate ciuffo " +
    "ciuffi goccia gocce bottiglia bottiglie testa cubetto cubetti panetto panetti dozzina decina quindicina ventina trentina cinquantina centinaio costa coste paio").split(" "),
);

/** Pieces of a food by another name, for foods whose usual weight is that of such a piece. */
const PIECES = new Map<string, RegExp>([
  ...words(/(?:^| )lauch$/i, "stange stangen"),
  ...words(/(?:^| )hefe$/i, "würfel"),
  ...words(/(?:^| )mozzarella$/i, "kugel kugeln"),
  ...words(/(?:^| )fenchel$/i, "knolle knollen"),
]);

/** Measures of several words, in patterns that ignore case. */
const SPOON = String.raw`c(?:uill?i?(?:[eèé]r(?:es?|[ée]es?))?)?\.?[ -]?[aà]\.?[ -]?`;
const TABLESPOON = String.raw`${SPOON}s(?:oupe)?|c\. ?s|cucchiaio? d[ai] (?:tavola|minestra)`;
const TEASPOON = String.raw`${SPOON}(?:c(?:af[ée]s?)?|th[ée])|cucchiain[oi] d[ai] (?:t[eèé]|caff[eèé])|cucchiaio? d[ai] (?:t[eèé]|caff[eèé])|cucch\.(?:ino|ini|ni)`;
/** Spoons for coffee, or cubic centimetres. */
const CC = String.raw`c\. ?c|cc`;
const KNIFE_TIP = String.raw`pointes? de couteau|punt[ae] di coltello`;
/**
 * Words that are a measure, but not here: a cheese that is called a monk's head, herbs in a bundle, the florets of
 * broccoli, the wedges of an apple, vanilla pods, and in Spanish a piece of meat.
 */
const NO_MEASURE = [
  "t[eê]tes? de moine", "bouquets? garnis?", "bouquets? de (?:brocolis?|choux?)", "gousses? de vanille", "doses? d[e’']",
  "spicchio? d[i’'] ?(?:mel[ae]|limon[ei]|aranci[ae]|arance|lime|per[ae]|mandarin[oi])", "pres[ae](?! di(?!\\p{L}))",
].join("|");
const ANY_WORD = String.raw`(?!(?:${NO_MEASURE})(?!\p{L}))\p{L}+`;
/** One measure after an amount, without its full stop. All other words are taken one by one. */
export const MEASURE = String.raw`(?:${TABLESPOON}|${TEASPOON}|${CC}|${KNIFE_TIP})(?!\p{L})|${ANY_WORD}`;
/** The same wherever they stand in a line. */
export const MEASURE_OF_WORDS = new RegExp(String.raw`(?<!\p{L})(?:${TABLESPOON}|${TEASPOON}|${CC}|${KNIFE_TIP})(?!\p{L})`, "giu");
const SEVERAL_WORDS = ([["el", TABLESPOON], ["tl", TEASPOON], ["prise", KNIFE_TIP]] as const).map(
  ([unit, words]) => [unit, new RegExp(`^(?:${words})$`, "iu")] as const,
);

/** `word` stands right after the amount, and `hasStop` says whether a full stop follows it. */
export function measureOf(word: string, hasStop: boolean, amount: number): Measure | undefined {
  const known = word.toLowerCase();
  const several = SEVERAL_WORDS.find(([, words]) => words.test(known));
  if (several) return { unit: several[0], factor: 1, clear: true };
  if (known === "gr") return gramsOrBig(hasStop, amount);
  // "2 KL Zucker" are spoons for coffee, and "1 kl. Zwiebel" is a small one.
  if (word === "KL") return { unit: "tl", factor: 1, clear: false };
  // "2 cc de sel" are spoons for coffee, and "100 cc" are millilitres.
  if (/^c\.? ?c$/.test(known)) return amount < 10 ? { unit: "tl", factor: 1, clear: false } : { unit: "ml", factor: 1, clear: true };
  if (SOME_SPOON.has(known)) return { unit: "el", factor: 1, clear: false };
  const unit = UNIT_WORDS.get(known);
  if (unit) return { unit, factor: 1, clear: true, isContainer: isContainer(known) };
  const converted = CONVERTED.get(known);
  if (converted) return { unit: converted[0], factor: converted[1], clear: true };
  if (!CUPS.has(known) && !OTHER.has(known)) return undefined;
  return { unit: null, isCup: CUPS.has(known), isContainer: isContainer(known), pieceOf: PIECES.get(known) };
}

/** "200 gr. Mehl" are grams, "1 gr. Zwiebel" is a big one, and what stands between them can be both. */
function gramsOrBig(hasStop: boolean, amount: number): Measure | undefined {
  if (hasStop && amount < 10) return undefined;
  return { unit: "g", factor: 1, clear: amount >= (hasStop ? 20 : 10) };
}

/** For a line that starts with the measure, as in "Prise Salz". Short words can mean anything else. */
export function startsWithMeasure(text: string): boolean {
  const [word = ""] = START.exec(text) ?? [];
  return word.length > 3 && [UNIT_WORDS, CONVERTED, CUPS, OTHER].some((known) => known.has(word.toLowerCase()));
}
const START = new RegExp(`^${ANY_WORD}`, "iu");
