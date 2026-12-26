import { plainWords, withoutUmlauts, wordingOf } from "./food-words";

// Which words of an ingredient line matter. A word that is missing in these lists costs one question.
// One that does not belong here can hide a wrong value: "gekocht", "ohne" and "Öl" tell of another food.

const inPlainLetters = (word: string) => withoutUmlauts(plainWords(word).join(""));
const setOf = (names: string) => new Set(names.split(/\s+/).map(inPlainLetters));

/** They lead to a place, a purpose or a shape. "Mit" is none of them, as "Quark mit Früchten" is another food. */
const PREPOSITIONS = setOf("in im ins an am auf aus zu zum zur für fürs nach bei bis to at into a al en for para");
const PURPOSE = setOf("zum zur für fürs for para");
/** Articles, sizes and vague amounts. */
const SMALL_WORDS = setOf(
  `der die das den dem des ein eine einen einem einer von vom oder und sowie je à ca circa etwa ungefähr knapp gut wenig
   etwas bisschen mehr vorwiegend überwiegend insgesamt total zusammen nur sehr noch evtl eventuell gross grösse gr klein kl mittel mittelgross m l s xl bio
   an the of or and plus more each about approx approximately large small medium size
   el la los las un una unos unas de del o y e aprox aproximadamente más cada grande grandes pequeño pequeña pequeños
   pequeñas mediano mediana medianos medianas tamaño`,
);
/** How something is prepared, as long as it stays the same food. */
const PREPARED = setOf(
  `fein grob dünn dick schräg quer längs weich kalt warm lauwarm heiss flüssig zimmerwarm gekühlt kühlschrankkalt reif
   gehackt geschnitten gewürfelt gerieben geraffelt geraspelt gehobelt geschält gewaschen gerüstet geputzt halbiert
   geviertelt gepresst zerdrückt zerkleinert zerlassen zerpflückt zerzupft gezupft geschmolzen verquirlt verklopft
   geschlagen gesiebt entkernt entsteint entstielt gemörsert abgespült aufgetaut gestrichen getrennt
   festkochend mehligkochend
   finely roughly coarsely thinly freshly lightly softened cold warm melted chopped diced sliced minced crushed grated
   peeled washed trimmed halved quartered cubed shredded beaten sifted pitted deseeded seeded torn rinsed thawed separated cut needed
   finamente fino fina picado picada picados picadas cortado cortada cortados cortadas rallado rallada rallados ralladas
   pelado pelada pelados peladas lavado lavada lavados lavadas troceado troceada troceados troceadas batido batida batidos
   batidas derretido derretida machacado machacada machacados machacadas tamizado tamizada separado separada separados separadas blando blanda frío fría`,
);
/** Only after a preposition: "Mehl für den Teig" is flour, but "Pizza Teig" no pizza. */
const PLACES = setOf(
  `ringe ringen streifen würfel würfeln würfeli würfelchen scheiben stücke stücken stückchen rädchen spalten schnitze
   garnieren garnitur dekoration dekorieren bestäuben bestreuen anbraten braten frittieren fritteuse schwimmend schwimmendbacken ausbacken andünsten dämpfen backen einfetten
   ausbuttern bestreichen servieren kochen form blech arbeitsfläche pfanne mühle belieben bedarf geschmack wahl
   zimmertemperatur raumtemperatur
   taste serve serving garnish dusting greasing fry frying deep deepfry deepfrying shallow shallowfrying tin pan room temperature pieces chunks strips rings slices cubes
   gusto trozos rodajas tiras dados cubos molde decorar servir freír espolvorear untar temperatura ambiente`,
);
/** Parts of a dish. They are harmless as a purpose only, and titles of a part of the list with a colon: "Teig:" */
const PARTS = setOf(
  `teig sauce füllung belag guss garnitur marinade dressing dekoration topping boden streusel glasur ausserdem sonstiges
   zutaten beilage dough filling base icing glaze salsa masa relleno cobertura guarnición`,
);
/** White flour in Switzerland, Germany and Italy. More of the grain in it makes it another one. */
const WHITE_FLOUR = /^typ(?:00?|400|405|550|630|720|812)$/;
const ENDINGS = ["", "e", "er", "es", "en", "em"];

function isIn(words: Set<string>, word: string): boolean {
  const plain = withoutUmlauts(word);
  // Short words would become others: "ale" is no "al" with an ending.
  return ENDINGS.some(
    (ending) => plain.endsWith(ending) && (!ending || plain.length - ending.length >= 3) && words.has(plain.slice(0, plain.length - ending.length)),
  );
}

/** "small" and "prepared" words change nothing, but only the first are never part of a name. */
export type WordKind = "small" | "prepared" | "telling";

/** The kinds of words that follow each other, as in "Zwiebeln in feinen Ringen". */
export function kindsOf(words: string[]): WordKind[] {
  let [isInPhrase, isPurpose] = [false, false];
  return words.map((written) => {
    const word = plainWords(written).join("");
    if (isIn(PREPOSITIONS, word)) [isInPhrase, isPurpose] = [true, isIn(PURPOSE, word)];
    else if (isInPhrase && (isIn(PLACES, word) || (isPurpose && isIn(PARTS, word)))) return "small";
    else if (isIn(PREPARED, word) || WHITE_FLOUR.test(word)) return "prepared";
    else if (word && !isIn(SMALL_WORDS, word)) {
      isInPhrase = false;
      return "telling";
    }
    return "small";
  });
}

const FRYING =
  /(?:^| )(?:(?:zum|fürs|for|to|para) (?:(?:deep|shallow) ?)?(?:frittieren|ausbacken|fry(?:ing)?|freir)|für die fritteuse|schwimmend(?:en)? ?(?:\p{L}+ ){0,2}(?:aus)?backen)(?: |$)/u;
/** Most of the oil for this stays in the pan. */
export const isForFrying = (line: string) => FRYING.test(wordingOf(line));

const SMALL = /(?:^| )(?:klein(?:e[nmrs]?)?|kl|mini|döschen|small|little|pequen[ao]s?)(?: |$)/;
/** Whether something in the line is small. The word may stand far from what it is about. */
export const saysSmall = (line: string) => SMALL.test(wordingOf(line));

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
