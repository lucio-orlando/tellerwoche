import { plainWords, withoutUmlauts } from "./food-words";
import { measureOf } from "./measures";

// Which words of an ingredient line matter. A word that is missing in these lists costs one question.
// One that does not belong here can hide a wrong value: "gekocht", "ohne" and "Öl" tell of another food.

const inPlainLetters = (word: string) => withoutUmlauts(plainWords(word).join(""));
export const setOf = (names: string) => new Set(names.split(/\s+/).map(inPlainLetters));

/** They lead to a place, a purpose or a shape. "Mit" is none of them, as "Quark mit Früchten" is another food. */
const PREPOSITIONS = setOf(
  `in im ins an am auf aus zu zum zur für fürs nach bei bis to at into a al en for para
   à au aux du dans pour sur selon per su da dal dalla alla alle allo agli ai all nel nella nelle secondo`,
);
const PURPOSE = setOf("zum zur für fürs for para pour per da");
/** Articles, sizes, how full a spoon is, and vague amounts. */
const SMALL_WORDS = setOf(
  `der die das den dem des ein eine einen einem einer von vom oder und sowie je à ca circa etwa ungefähr knapp gut wenig
   etwas bisschen mehr vorwiegend überwiegend insgesamt total zusammen nur sehr noch evtl eventuell gross grösse gr klein kl mittel mittelgross mgross m l s xl bio
   gestr gehäuft heaped heaping rasa rasas colmada colmadas
   an the of or and plus more each about approx approximately large small medium size
   el la los las un una unos unas de del o y e aprox aproximadamente más cada grande grandes pequeño pequeña pequeños
   pequeñas mediano mediana medianos medianas tamaño
   le les un une des d ou et environ env très peu plus bien gros grosse grosses petit petite petits petites moyen
   moyenne moyens moyennes grand grands taille chacun chacune rase rases rasé rasés bombé bombée bombés bombées
   il lo gli i dello della dell dei degli delle uno di molto po più piccolo piccola piccoli piccole medio media medi
   medie grandi grosso grossa grossi dimensioni ciascuno ciascuna colmo colma colmi colme raso rasi qb quanto basta altro altra`,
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
   batidas derretido derretida machacado machacada machacados machacadas tamizado tamizada separado separada separados separadas blando blanda frío fría
   haché hachés émincé émincés coupé coupés râpé râpés pelé pelés épluché épluchés lavé lavés rincé rincés pressé pressés
   écrasé écrasés fondu fondus fondues ramolli ramollis ramollie ramollies mou molle battu battus battue battues tamisé tamisés
   dénoyauté dénoyautés épépiné épépinés équeuté équeutés ciselé ciselés effeuillé effeuillés détaillé détaillés tranché
   tranchés séparé séparés paré parés nettoyé nettoyés essoré essorés décongelé décongelés finement grossièrement
   fraîchement légèrement fin fins froid froids tiède tièdes chaud chauds
   tritato tritata tritati tritate affettato affettata affettati affettate tagliato tagliata tagliati tagliate grattugiato
   grattugiata grattugiati grattugiate sbucciato sbucciata sbucciati sbucciate pelata pelate sciacquato sciacquata
   sciacquati sciacquate lavato lavata lavati lavate schiacciato schiacciata schiacciati schiacciate fuso fusa fusi fuse
   sciolto sciolta ammorbidito ammorbidita morbido sbattuto sbattuta sbattuti sbattute setacciato setacciata setacciati
   setacciate denocciolato denocciolata denocciolati denocciolate snocciolato snocciolata snocciolati snocciolate pulito
   pulita puliti pulite mondato mondata mondati mondate spezzettato spezzettata spezzettati spezzettate separato separati
   scongelato scongelata scongelati scongelate finemente grossolanamente freddo fredda freddi fredde tiepido tiepida
   tiepidi tiepide caldo calda caldi calde`,
);
/** Shapes to cut something into. */
export const SHAPES = setOf(
  `ringe ringen streifen würfel würfeln würfeli würfelchen scheiben stücke stücken stückchen rädchen spalten schnitze
   pieces chunks strips rings slices cubes trozos rodajas tiras dados cubos
   dés rondelles tranches lamelles quartiers morceaux bâtonnets julienne lanières brunoise copeaux fleurettes
   dadini cubetti fette fettine rondelle strisce striscioline pezzi pezzetti spicchi anelli bastoncini listarelle tocchetti scaglie`,
);
export const AT_ROOM_TEMPERATURE = setOf("zimmertemperatur raumtemperatur room temperature temperatura ambiente ambiante");
/** Where a food goes, or what is done with it there. It need not end up on the plate. */
export const PLACES = setOf(
  `garnieren garnitur dekoration dekorieren bestäuben bestreuen anbraten braten frittieren fritteuse wok schwimmend
   schwimmendbacken ausbacken herausbacken rausbacken andünsten dämpfen backen einfetten ausbuttern bestreichen servieren
   kochen form blech arbeitsfläche pfanne mühle belieben bedarf geschmack wahl
   taste serve serving garnish dusting greasing grease brushing drizzling fry frying fryer wok skillet fat deep deepfry deepfrying shallow shallowfrying
   tin pan gusto molde decorar servir freír fritura freidora sartén espolvorear untar engrasar
   goût garnir décorer décoration saupoudrer cuire cuisson frire friture poêle moule plaque graisser beurrer badigeonner moulin
   service servir plan travail parsemer arroser dorer dorure besoin
   guarnire guarnizione decorare decorazione spolverare spolverizzare cuocere cottura friggere frittura padella stampo
   teglia ungere imburrare spennellare servire piano lavoro bisogno piacere condire`,
);
/** Only after a preposition: "Mehl für den Teig" is flour, but "Pizza Teig" no pizza. */
const AFTER_PREPOSITION = [SHAPES, AT_ROOM_TEMPERATURE, PLACES];
/** Parts of a dish that are eaten whole. Not so a marinade, or a side dish that may be fried. */
export const EATEN_PARTS = setOf(
  `teig mürbeteig kuchenteig hefeteig biskuit sauce füllung creme buttercreme belag guss dressing topping boden streusel
   crumble glasur dough pastry crust batter cake filling base icing frosting buttercream glaze
   salsa masa bizcocho relleno crema cobertura
   pâte garniture farce glaçage crumble appareil fond nappage génoise vinaigrette
   impasto ripieno glassa farcitura sugo condimento frolla sfoglia brisée besciamella`,
);
/** They tell which one it is: "pie crust", "masa quebrada". */
export const KINDS_OF_PARTS = setOf("pie shortcrust quebrada sablée feuilletée tarte pasta");
/** Parts of a dish. They are harmless as a purpose only, and titles of a part of the list with a colon: "Teig:" */
const PARTS = new Set([
  ...EATEN_PARTS,
  ...KINDS_OF_PARTS,
  ...setOf("garnitur marinade dekoration ausserdem sonstiges zutaten beilage guarnición guarnizione décoration decorazione"),
]);
/** White flour in Switzerland, Germany, Italy and France. More of the grain in it makes it another one. */
const WHITE_FLOUR = /^typ(?:00?|45|55|65|400|405|550|630|720|812)$/;
const ENDINGS = ["", "e", "er", "es", "en", "em"];

/** They never have an ending: "pere" are pears in Italian, and no "per", and "farine bise" is a darker flour in French. */
const UNCHANGING = setOf("per pour sur les des peu plus env bis");

export function isIn(words: Set<string>, word: string): boolean {
  const plain = withoutUmlauts(word);
  return ENDINGS.some((ending) => {
    const stem = plain.slice(0, plain.length - ending.length);
    // Short words would become others: "ale" is no "al" with an ending.
    const isWord = !ending || (stem.length >= 3 && !UNCHANGING.has(stem));
    return plain.endsWith(ending) && isWord && words.has(stem);
  });
}

export const isSmallWord = (word: string) => isIn(SMALL_WORDS, word);
export const isPrepared = (word: string) => isIn(PREPARED, word);

/** "small" and "prepared" words change nothing, but only the first are never part of a name. */
export type WordKind = "small" | "prepared" | "telling";

/** Foods with a small word in their name, such as green peas. */
const NAMED_SMALL = setOf(
  `petitpois petitspois petitsuisse petitssuisses petitepeautre petitbeurre petitsbeurre petitsbeurres petitsale petitlait petitpain petitspains
   petitsfruits piccolifrutti grandmarnier`,
);
/** Foods that the second word makes what they are. Melted cheese is processed cheese, and "pain bis" is a kind of bread. */
const NAMED_BY_SECOND = setOf(
  "steakhaché steakshachés viandehachée fromagefondu formaggiofuso formaggifusi pâtemolle pastamolle painbis painsbis farinebis cheesefondue",
);
/** Words that are a food where they lead, and a remark where they follow one: "caldo de pollo" is broth, "latte caldo" is hot. */
const FOOD_WHERE_IT_LEADS = setOf("caldo rape émincé émincés haché fusi affettato affettati fondue");
/** English has "the" and "more", French has "thé", and Italian "more", which are blackberries. */
const TEA = /^thés?$/iu;
const BEFORE_BLACKBERRIES = setOf("di e le con");

/**
 * Whether such a word leads here. It then starts its part of the line, or follows an amount or "de", and more is said
 * about it. Without its accent, "râpé" looks like the monkfish, but nothing is said about that word.
 */
export function leads(words: string[], index: number): boolean {
  const [before, word, after] = [words[index - 1], words[index]!, words[index + 1]].map((one) => one && inPlainLetters(one));
  if (!FOOD_WHERE_IT_LEADS.has(word!)) return false;
  const isMore = after !== undefined && (/^d[ei]?$/.test(after) || !(isSmallWord(after) || isIn(PREPOSITIONS, after) || isPrepared(after)));
  if (before === undefined) return isMore;
  const isNamed = /^(?:d[ei]?|con|y)$/.test(before);
  return isNamed || (isMore && (/^\d/.test(before) || measureOf(before, false, 1) !== undefined));
}

/** The kinds of words that follow each other, as in "Zwiebeln in feinen Ringen". */
export function kindsOf(words: string[]): WordKind[] {
  let [isInPhrase, isPurpose] = [false, false];
  return words.map((written, index) => {
    const word = plainWords(written).join("");
    if (isNamed(words, index)) {
      isInPhrase = false;
      return "telling";
    }
    if (isIn(PREPOSITIONS, word)) [isInPhrase, isPurpose] = [true, isIn(PURPOSE, word)];
    else if (isInPhrase && (AFTER_PREPOSITION.some((names) => isIn(names, word)) || (isPurpose && isPartOfDish(word, words[index + 1])))) return "small";
    else if (isPrepared(word) || WHITE_FLOUR.test(word)) return "prepared";
    // What follows an article with an apostrophe is a name: "Vacherin Mont d’Or".
    else if (word && (!isSmallWord(word) || /^d[’']$/iu.test(words[index - 1] ?? ""))) {
      isInPhrase = false;
      return "telling";
    }
    return "small";
  });
}

/** Whether a word belongs to a name, though it is in one of the lists. */
function isNamed(words: string[], index: number): boolean {
  const [before = "", written = "", after = ""] = [words[index - 1], words[index], words[index + 1]];
  const word = inPlainLetters(written);
  if (NAMED_SMALL.has(word + inPlainLetters(after)) || NAMED_BY_SECOND.has(inPlainLetters(before) + word)) return true;
  if (TEA.test(written.normalize("NFC")) || leads(words, index)) return true;
  if (word === "more") return BEFORE_BLACKBERRIES.has(inPlainLetters(before));
  // Indian lentils, and "from the" in Italian, which stands between two words.
  return word === "dal" && (before === "" || after === "");
}

/** Pasta is a dish, but "pasta frolla" is a dough. */
const isPartOfDish = (word: string, after = "") => isIn(PARTS, word) && (word !== "pasta" || isIn(PARTS, inPlainLetters(after)));

/** Lines consisting only of these need no food: "1 Bogen Backpapier", "baking paper". */
const NO_FOOD = setOf(
  `backpapier backtrennpapier pergamentpapier alufolie aluminiumfolie frischhaltefolie klarsichtfolie küchenpapier
   haushaltpapier küchengarn küchenschnur bratschnur zahnstocher holzspiess holzspiesse holzspiesschen holzspiessli
   schaschlikspiess schaschlikspiesse grillspiess grillspiesse papierförmchen muffinförmchen springform cakeform
   backblech gugelhopfform gratinform
   baking parchment greaseproof paper foil aluminium aluminum cling film plastic wrap kitchen twine string toothpick
   toothpicks skewer skewers wooden muffin cases
   papel horno vegetal aluminio film hilo cocina palillos
   papier cuisson sulfurisé absorbant alimentaire étirable alu cuisine ficelle essuie tout cure dents
   carta forno assorbente pellicola trasparente alimenti alluminio stagnola spago cucina stuzzicadenti pirottini`,
);
const FOR_SOMETHING = /^(?:für|for|para|pour|per)(?: (?:den|die|das|the|el|la|los|las|le|les|il|lo|i|gli))? (?:l[’'])?\p{L}+(?: ?:|(?: \p{L}+){1,2} ?:)?$/iu;

/** Baking paper, a title such as "Für die Sauce", and little else. All other lines may hold food. */
export function isNoFood(line: string): boolean {
  const text = line.trim();
  if (FOR_SOMETHING.test(text)) return true;
  const words = plainWords(text).filter((word) => !/^(?:\p{N}+|cm|bogen|feuilles?|rouleau|fogli[oa]?|rotolo)$/u.test(word));
  if (text.endsWith(":") && words.length === 1) return isIn(PARTS, words[0]!);
  const kinds = kindsOf(words);
  const telling = words.filter((_word, index) => kinds[index] === "telling");
  return telling.length > 0 && telling.every((word) => NO_FOOD.has(withoutUmlauts(word)));
}
