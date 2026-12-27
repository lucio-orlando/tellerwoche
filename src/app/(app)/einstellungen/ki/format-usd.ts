import { MICRO_USD } from "@/domain/ai-cost";
import { formatNumber } from "@/i18n/format";
import type { Locale } from "@/i18n/locale";

/** Rounded up to cents, so that a small amount never looks like nothing. */
export const formatUsd = (microUsd: number, locale: Locale) =>
  formatNumber(Math.ceil(microUsd / (MICRO_USD / 100)) / 100, locale, {
    style: "currency",
    currency: "USD",
    currencyDisplay: "code",
  });
