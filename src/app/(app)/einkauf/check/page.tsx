import { z } from "zod";
import { todayInZurich } from "@/domain/dates";
import { isPossibleEnd, suggestedEnd } from "@/domain/list-days";
import { requireMember } from "@/server/ctx";
import { getI18n } from "@/server/i18n";
import { getQuickCheck } from "@/server/quick-check";
import { getActiveList, getMealDays } from "@/server/shopping";
import { NewList } from "./new-list";

export const generateMetadata = async () => ({ title: (await getI18n()).t.newList.title });

/** `bis` is the last day of the new list. Without a possible one, it is the one that most would choose. */
export default async function NewListPage({ searchParams }: { searchParams: Promise<{ bis?: unknown }> }) {
  const ctx = await requireMember();
  const today = todayInZurich();
  const { bis } = await searchParams;
  const [active, mealDays] = await Promise.all([getActiveList(ctx), getMealDays(ctx)]);
  const endDate = typeof bis === "string" && isDay(bis) && isPossibleEnd(bis, today) ? bis : suggestedEnd(mealDays, today);
  return (
    <NewList
      endDate={endDate}
      today={today}
      mealDays={mealDays}
      questions={await getQuickCheck(ctx, { endDate })}
      replaces={active?.id ?? null}
      hasOpenNotes={active?.items.some(({ origin, state }) => origin === "manual" && state === "needed") ?? false}
    />
  );
}

const isDay = (text: string) => z.iso.date().safeParse(text).success;
