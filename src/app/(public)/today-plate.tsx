import { weekdayOf } from "@/domain/dates";
import { formatDate } from "@/i18n/format";
import { getI18n } from "@/server/i18n";
import { Plate } from "@/ui/plate";

/** Names today in the middle of the plate and marks it on the rim. */
export async function TodayPlate() {
  const { locale } = await getI18n();
  const today = new Date();
  return (
    <div className="grid aspect-square w-32 min-w-0 place-items-center rounded-full bg-plate p-1.5 text-rim *:col-start-1 *:row-start-1 wide:w-96 wide:p-5">
      <Plate day={weekdayOf(today)} className="size-full" />
      <p className="text-lg font-bold first-letter:uppercase wide:text-display">{formatDate(today, locale, { weekday: "short" })}</p>
    </div>
  );
}
