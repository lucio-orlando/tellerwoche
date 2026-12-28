import type { Quantity, Unit } from "@/domain/units";
import type { I18n } from "./client";
import { formatNumber } from "./format";
import type { Locale } from "./locale";

const FRACTIONS = [
  [1 / 2, "½"], [1 / 4, "¼"], [3 / 4, "¾"], [1 / 3, "⅓"], [2 / 3, "⅔"], [1 / 8, "⅛"], [3 / 8, "⅜"], [5 / 8, "⅝"], [7 / 8, "⅞"],
] as const;

/** An amount for a field: `readAmount` reads the same amount back. */
export const writeAmount = (quantity: Quantity, locale: Locale): string => write(quantity, locale, false);

/** Half a pack is still "pack". In French, so is one and a half. */
export const isSingular = ({ max }: NonNullable<Quantity>, locale: Locale): boolean => (locale === "fr" ? max < 2 : max <= 1);

/** An amount with its unit, for reading. */
export function amountText(quantity: NonNullable<Quantity>, unit: Unit | null, { locale, t }: I18n): string {
  const { one, other } = t.units[unit ?? "stueck"];
  return `${write(quantity, locale, true)} ${isSingular(quantity, locale) ? one : other}`;
}

function write(quantity: Quantity, locale: Locale, useGrouping: boolean): string {
  if (!quantity) return "";
  const [from, to] = [quantity.min, quantity.max].map((amount) => writeNumber(amount, locale, useGrouping));
  return from === to ? from! : `${from}–${to}`;
}

/** Small amounts with fractions, as recipes write them. */
function writeNumber(amount: number, locale: Locale, useGrouping: boolean): string {
  const whole = Math.floor(amount);
  const sign = FRACTIONS.find(([part]) => Math.abs(amount - whole - part) < 1e-6)?.[1];
  if (sign && whole < 10) return `${whole || ""}${sign}`;
  return formatNumber(amount, locale, { useGrouping, maximumFractionDigits: 2 });
}
