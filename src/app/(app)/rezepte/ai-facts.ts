import { startOfNextMonth } from "@/domain/dates";
import { formatDate } from "@/i18n/format";
import { getI18n } from "@/server/i18n";

/** For messages about the AI: when it is back at the latest, once the budget of the month is used up. */
export async function aiFacts() {
  const { locale } = await getI18n();
  return { date: formatDate(startOfNextMonth(new Date()), locale, { day: "numeric", month: "long" }) };
}
