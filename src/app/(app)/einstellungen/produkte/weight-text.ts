import type { I18n } from "@/i18n/client";
import type { ProductView } from "@/server/products";
import { amountText, NO_PIECES } from "../../vorrat/pantry-data";

/** What is in a package, or that nobody knows it. */
export const weightText = ({ grams }: ProductView, i18n: I18n): string =>
  grams === null ? i18n.t.products.noWeight : amountText(grams, NO_PIECES, i18n);
