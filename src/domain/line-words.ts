import { plainWords, withoutUmlauts } from "./food-words";

// Which words of an ingredient line matter. A word that is missing in these lists costs one question.
// One that does not belong here can hide a wrong value: "gekocht", "ohne" and "Öl" tell of another food.

const inPlainLetters = (word: string) => withoutUmlauts(plainWords(word).join(""));
export const setOf = (names: string) => new Set(names.split(/\s+/).map(inPlainLetters));

/** They lead to a place, a purpose or a shape. "Mit" is none of them, as "Quark mit Früchten" is another food. */
const PREPOSITIONS = setOf("in im ins an am auf aus zu zum zur für fürs nach bei bis to at into a al en for para");
const PURPOSE = setOf("zum zur für fürs for para");
/** Articles, sizes, how full a spoon is, and vague amounts. */
const SMALL_WORDS = setOf(
  `der die das den dem des ein eine einen einem einer von vom oder und sowie je à ca circa etwa ungefähr knapp gut wenig
   etwas bisschen mehr vorwiegend überwiegend insgesamt total zusammen nur sehr noch evtl eventuell gross grösse gr klein kl mittel mittelgross mgross m l s xl bio
   gestr gehäuft heaped heaping rasa rasas colmada colmadas
   an the of or and plus more each about approx approximately large small medium size
   el la los las un una unos unas de del o y e aprox aproximadamente más cada grande grandes pequeño pequeña pequeños
   pequeñas mediano mediana medianos medianas tamaño`,
);
/** How something is prepared, as long as it stays the same food. */
const PREPARED = setOf(
  `fein grob dünn dick schräg quer längs weich kalt warm lauwarm heiss flüssig zimmerwarm gekühlt kühlschrankkalt reif
   gehackt geschnitten gewürfelt gerieben geraffelt geraspelt gehobelt geschält gewaschen gerüstet geputzt halbiert
   geviertelt gepresst zerdrückt zerkleinert zerlassen zerpflückt zerzupft gezupft geschmolzen verquirlt verklopft
   geschlagen gesiebt sieben entkernt entsteint entstielt gemörsert gespült abgespült abgebraust aufgetaut gestrichen getrennt
   festkochend mehligkochend
   finely roughly coarsely thinly freshly lightly softened cold warm melted chopped diced sliced minced crushed grated
   peeled washed trimmed halved quartered cubed shredded beaten sifted pitted deseeded seeded torn rinsed thawed separated cut needed
   finamente fino fina picado picada picados picadas cortado cortada cortados cortadas rallado rallada rallados ralladas
   pelado pelada pelados peladas lavado lavada lavados lavadas enjuagado enjuagada enjuagados enjuagadas troceado troceada troceados troceadas batido batida batidos
   batidas derretido derretida machacado machacada machacados machacadas tamizado tamizada separado separada separados separadas blando blanda frío fría`,
);
/** Shapes to cut something into. */
export const SHAPES = setOf(
  `ringe ringen streifen würfel würfeln würfeli würfelchen scheiben stücke stücken stückchen rädchen spalten schnitze
   pieces chunks strips rings slices cubes trozos rodajas tiras dados cubos`,
);
export const AT_ROOM_TEMPERATURE = setOf("zimmertemperatur raumtemperatur room temperature temperatura ambiente");
/** Where a food goes, or what is done with it there. It need not end up on the plate. */
export const PLACES = setOf(
  `garnieren garnitur dekoration dekorieren bestäuben bestreuen anbraten braten frittieren fritteuse wok schwimmend
   schwimmendbacken ausbacken herausbacken rausbacken andünsten dämpfen backen einfetten ausbuttern bestreichen servieren
   kochen form blech arbeitsfläche pfanne mühle belieben bedarf geschmack wahl
   taste serve serving garnish dusting greasing grease brushing drizzling fry frying fryer wok skillet fat deep deepfry deepfrying shallow shallowfrying
   tin pan gusto molde decorar servir freír fritura freidora sartén espolvorear untar engrasar`,
);
/** Only after a preposition: "Mehl für den Teig" is flour, but "Pizza Teig" no pizza. */
const AFTER_PREPOSITION = [SHAPES, AT_ROOM_TEMPERATURE, PLACES];
/** Parts of a dish that are eaten whole. Not so a marinade, or a side dish that may be fried. */
export const EATEN_PARTS = setOf(
  `teig mürbeteig kuchenteig hefeteig biskuit sauce füllung creme buttercreme belag guss dressing topping boden streusel
   crumble glasur dough pastry crust batter cake filling base icing frosting buttercream glaze
   salsa masa bizcocho relleno crema cobertura`,
);
/** They tell which one it is: "pie crust", "masa quebrada". */
export const KINDS_OF_PARTS = setOf("pie shortcrust quebrada");
/** Parts of a dish. They are harmless as a purpose only, and titles of a part of the list with a colon: "Teig:" */
const PARTS = new Set([
  ...EATEN_PARTS,
  ...KINDS_OF_PARTS,
  ...setOf("garnitur marinade dekoration ausserdem sonstiges zutaten beilage guarnición"),
]);
/** White flour in Switzerland, Germany, Italy and France. More of the grain in it makes it another one. */
const WHITE_FLOUR = /^typ(?:00?|45|55|65|400|405|550|630|720|812)$/;
const ENDINGS = ["", "e", "er", "es", "en", "em"];

export function isIn(words: Set<string>, word: string): boolean {
  const plain = withoutUmlauts(word);
  // Short words would become others: "ale" is no "al" with an ending.
  return ENDINGS.some(
    (ending) => plain.endsWith(ending) && (!ending || plain.length - ending.length >= 3) && words.has(plain.slice(0, plain.length - ending.length)),
  );
}

export const isSmallWord = (word: string) => isIn(SMALL_WORDS, word);
export const isPrepared = (word: string) => isIn(PREPARED, word);

/** "small" and "prepared" words change nothing, but only the first are never part of a name. */
export type WordKind = "small" | "prepared" | "telling";

/** The kinds of words that follow each other, as in "Zwiebeln in feinen Ringen". */
export function kindsOf(words: string[]): WordKind[] {
  let [isInPhrase, isPurpose] = [false, false];
  return words.map((written) => {
    const word = plainWords(written).join("");
    if (isIn(PREPOSITIONS, word)) [isInPhrase, isPurpose] = [true, isIn(PURPOSE, word)];
    else if (isInPhrase && (AFTER_PREPOSITION.some((names) => isIn(names, word)) || (isPurpose && isIn(PARTS, word)))) return "small";
    else if (isPrepared(word) || WHITE_FLOUR.test(word)) return "prepared";
    else if (word && !isSmallWord(word)) {
      isInPhrase = false;
      return "telling";
    }
    return "small";
  });
}

/** Lines consisting only of these need no food: "1 Bogen Backpapier", "baking paper". */
const NO_FOOD = setOf(
  `backpapier backtrennpapier pergamentpapier alufolie aluminiumfolie frischhaltefolie klarsichtfolie küchenpapier
   haushaltpapier küchengarn küchenschnur bratschnur zahnstocher holzspiess holzspiesse holzspiesschen holzspiessli
   schaschlikspiess schaschlikspiesse grillspiess grillspiesse papierförmchen muffinförmchen springform cakeform
   backblech gugelhopfform gratinform
   baking parchment greaseproof paper foil aluminium aluminum cling film plastic wrap kitchen twine string toothpick
   toothpicks skewer skewers wooden muffin cases
   papel horno vegetal aluminio film hilo cocina palillos`,
);
const FOR_SOMETHING = /^(?:für|for|para)(?: (?:den|die|das|the|el|la|los|las))? \p{L}+:?$/iu;

/** Baking paper, a title such as "Für die Sauce", and little else. All other lines may hold food. */
export function isNoFood(line: string): boolean {
  const text = line.trim();
  if (FOR_SOMETHING.test(text)) return true;
  const words = plainWords(text).filter((word) => !/^(?:\p{N}+|cm|bogen)$/u.test(word));
  if (text.endsWith(":") && words.length === 1) return isIn(PARTS, words[0]!);
  const kinds = kindsOf(words);
  const telling = words.filter((_word, index) => kinds[index] === "telling");
  return telling.length > 0 && telling.every((word) => NO_FOOD.has(withoutUmlauts(word)));
}
