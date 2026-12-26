import type { Unit } from "./units";

// The words for measures, with the abbreviations of large recipe sites in German, English and Spanish.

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

const CANS = "dose dosen döschen büchse büchsen konserve konserven can cans tin tins lata latas";
const JARS = "glas gläser jar jars bote botes tarro tarros frasco frascos";
const CONTAINERS = new Set(`${CANS} ${JARS}`.split(" "));
/** For patterns. */
export const CONTAINER_NAMES = [...CONTAINERS].join("|");
export const isContainer = (word: string) => CONTAINERS.has(word.toLowerCase());

const UNIT_WORDS = new Map<string, Unit>([
  ...words("g", "g gramm gram grams grs gm gms gramo gramos"),
  ...words("kg", "kg kgs kilo kilos kilogramm kilogram kilograms kilogramo kilogramos"),
  ...words("ml", "ml mls cc milliliter millilitre millilitres milliliters mililitro mililitros"),
  ...words("dl", "dl deziliter decilitre decilitres decilitro decilitros"),
  ...words("l", "l lt ltr liter litre litres liters litro litros"),
  ...words("el", "el essl esslöffel esslöffeln esslöffeli tbsp tbsps tbs tbl tblsp tablespoon tablespoons cucharada cucharadas cda cdas"),
  ...words("tl", "tl teel teelöffel teelöffeln teelöffeli kaffeelöffel kaffeelöffeli kaffeel tsp tsps teaspoon teaspoons cucharadita cucharaditas cdta cdtas cdita cditas"),
  // The tip of a knife holds about as much as three fingers do.
  ...words("prise", "prise prisen pr msp messerspitze messerspitzen pinch pinches pizca pizcas"),
  ...words("stueck", "stück stücke stk stck st piece pieces pc pcs pce unidad unidades ud uds pieza piezas pza pzas"),
  ...words("zehe", "zehe zehen clove cloves diente dientes"),
  ...words("bund", "bund bd büschel büscheli bündel bunch bunches manojo manojos"),
  ...words("dose", CANS),
  ...words(
    "packung",
    "packung packungen pack packs pck pckg pkg pkt pkts pk päckchen päckli paket pakete beutel briefli briefchen " +
      "packet packets package packages sachet sachets paquete paquetes pqte sobre sobres",
  ),
]);

/** What is always the same amount of one of our units. */
const CONVERTED = new Map<string, readonly [Unit, number]>([
  ...words(["g", 500], "pfund pfd"),
  ...words(["g", 10], "dag dkg deka"),
  ...words(["g", 454], "lb lbs pound pounds"),
  ...words(["g", 28], "oz ounce ounces onza onzas"),
  ...words(["ml", 10], "cl zentiliter centilitre centilitres centilitro centilitros"),
  ...words(["ml", 28], "floz"),
]);

/** They differ from country to country. */
const CUPS = new Set("cup cups tasse tassen taza tazas".split(" "));
/** Measures without a unit of ours. "2 slices" of ham would otherwise be two pieces. */
const OTHER = new Set(
  (`${JARS} ` +
    "pint pints quart quarts stick sticks dessertspoon dessertspoons knob dash splash drizzle handful " +
    "handfuls slice slices sprig sprigs stalk stalks head heads bulb bulbs leaf leaves cube cubes dozen box boxes bag bags " +
    "bottle bottles inch " +
    "vaso vasos copa copas puñado puñados rebanada rebanadas loncha lonchas rodaja rodajas rama " +
    "ramas ramita ramitas hoja hojas chorro chorrito cabeza cabezas docena libra libras cm mm " +
    "becher schale schalen handvoll scheibe scheiben tranche tranchen zweig zweige zweiglein " +
    "blatt blätter stange stangen stängel stengel tropfen schuss spritzer würfel knolle knollen kopf köpfe kugel kugeln " +
    "flasche flaschen riegel rippe rippen dutzend gutsch bogen").split(" "),
);

/** Pieces of a food by another name, for foods whose usual weight is that of such a piece. */
const PIECES = new Map<string, RegExp>([
  ...words(/(?:^| )lauch$/i, "stange stangen"),
  ...words(/(?:^| )hefe$/i, "würfel"),
  ...words(/(?:^| )mozzarella$/i, "kugel kugeln"),
  ...words(/(?:^| )fenchel$/i, "knolle knollen"),
]);

/** `word` stands right after the amount, and `hasStop` says whether a full stop follows it. */
export function measureOf(word: string, hasStop: boolean, amount: number): Measure | undefined {
  const known = word.toLowerCase();
  if (known === "gr") return gramsOrBig(hasStop, amount);
  // "2 KL Zucker" are spoons for coffee, and "1 kl. Zwiebel" is a small one.
  if (word === "KL") return { unit: "tl", factor: 1, clear: false };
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
export const isMeasureWord = (word: string) =>
  word.length > 3 && [UNIT_WORDS, CONVERTED, CUPS, OTHER].some((known) => known.has(word.toLowerCase()));
