import type { I18n } from "@/i18n/client";
import { fill, plural } from "@/i18n/format";
import type { Messages } from "@/messages";
import type { PantryDetails } from "@/server/pantry";
import { amountText, stockText } from "../vorrat/pantry-data";
import { countOf, effectOf, failureOf, openAmong, type ScanEntry, statusOf } from "./scan-store";

/** What the line is about. Names of products come from strangers or from the household, and are only ever text. */
export function titleOf({ booked, missing, code }: ScanEntry, t: Messages): string {
  if (booked) return booked.product.name;
  if (code === null) return t.scanner.shopLabel;
  if (!missing) return code;
  if (missing.result === "needs_weight") return missing.product.name;
  return (missing.result === "needs_food" && missing.name) || t.scan.newProduct;
}

type Details = {
  amount: string | null;
  /** The name of the food, if the product is called something else. */
  food: string | null;
  /** What happened to the list, or what is there now. */
  effect: string;
};

/** What a booked line says below its name. `stock` is the last that is known about its food. */
export function detailsOf(entry: ScanEntry, stock: PantryDetails | undefined, i18n: I18n): Details {
  const { t, locale } = i18n;
  const { grams, food, product } = entry.booked!;
  const status = statusOf(entry);
  if (status === "takingBack") return { amount: null, food: null, effect: `${t.scan.takingBack} …` };
  if (status === "takenBack") return { amount: null, food: null, effect: takenBackText(entry, t) };
  const count = countOf(entry);
  const weight = grams === null ? null : amountText(grams, { gramsPerPiece: null }, i18n);
  const several = weight ? fill(t.scan.times, { count, amount: weight }) : plural(t.scan.packages, count, locale);
  return {
    amount: count > 1 ? several : weight,
    food: food.name === product.name ? null : food.name,
    effect: effectText(entry, stock, i18n),
  };
}

const takenBackText = ({ hasTicked }: ScanEntry, { scan }: Messages) => (hasTicked ? `${scan.takenBack}, ${scan.reopened}` : scan.takenBack);

/** Where the list says nothing, the amount at home does, above all if it has not gone up. */
function effectText(entry: ScanEntry, stock: PantryDetails | undefined, i18n: I18n): string {
  const { effects } = i18n.t.scan;
  const effect = effectOf(entry);
  if (effect === "ticked" || effect === "counted" || stock?.tracking !== "amount") return effects[effect];
  return fill(effects[`${effect}WithStock`], { stock: stockText(stock, i18n) });
}

/** What is still open or went wrong, and what to do about it. */
export function troubleOf(entry: ScanEntry, { t }: I18n): string {
  const { questions, failures } = t.scan;
  const failure = failureOf(entry);
  if (failure) {
    const isTakingBack = failure.during === "takingBack";
    if (failure.error === "signedOut" || failure.error === "otherPerson") return failures[failure.error];
    if (failure.error !== "unconfirmed") return isTakingBack ? failures.takeBackRefused : failures.refused;
    if (isTakingBack) return failures.lostTakeBack;
    return entry.booked ? failures.lostMore : failures.lost;
  }
  const { missing, askAgain } = entry;
  if (!missing) return questions.shopLabel;
  if (missing.result === "needs_food") return questions.needsFood;
  if (missing.result === "needs_weight") return questions.needsWeight;
  if (missing.result === "unknown") return questions.unknown;
  if (missing.reason === "service") return questions.service;
  return askAgain?.isByItself ? questions.limitShort : questions.limitLong;
}

/** The whole line in one sentence, for screen readers. */
export function announce(entry: ScanEntry, stock: PantryDetails | undefined, i18n: I18n): string {
  const status = statusOf(entry);
  const title = titleOf(entry, i18n.t);
  if (status === "waiting") return i18n.t.scanner.counted;
  if (openAmong([entry]).length > 0) return `${title}. ${troubleOf(entry, i18n)}`;
  if (!entry.booked) return `${title}, ${i18n.t.scan.takingBack} …`;
  const { amount, effect } = detailsOf(entry, stock, i18n);
  return [title, amount, effect].filter(Boolean).join(", ");
}
