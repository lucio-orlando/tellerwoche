"use client";

import { CookingPot } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { isPlannable } from "@/domain/meal";
import { useI18n } from "@/i18n/client";
import { Button, buttonClass } from "@/ui/button";
import { usePlanner } from "./planner";
import type { WeekData } from "./week-data";

/** What an empty week has to say that its days do not. An ordinary one is for planning, and each of its days says so. */
export function WeekInvitation({ week: { monday, days, today, hasRecipes } }: { week: WeekData }) {
  const { t } = useI18n();
  const { open } = usePlanner();
  if (days.some(({ meals }) => meals.length > 0)) return null;
  if (!days.some(({ date }) => isPlannable(date, today))) return <Invitation title={t.week.tooFarTitle} text={t.week.tooFarText} />;
  if (days.at(-1)!.date < today) return <Invitation title={t.week.emptyPastTitle} text={t.week.emptyPastText} />;
  if (hasRecipes) return null;
  return (
    <Invitation title={t.week.noRecipesTitle} text={t.week.noRecipesText}>
      <Link href="/rezepte/neu" className={buttonClass()}>
        <CookingPot className="size-5" aria-hidden="true" />
        {t.recipes.add}
      </Link>
      <Button variant="secondary" onClick={() => open({ date: monday < today ? today : monday, slot: "abendessen" })}>
        {t.week.noRecipesOther}
      </Button>
    </Invitation>
  );
}

function Invitation({ title, text, children }: { title: string; text: string; children?: ReactNode }) {
  return (
    <div className="grid gap-1.5 pt-3 pr-safe-5 pb-5 pl-safe-5 wide:pt-1 wide:pl-safe-7 week:pt-6">
      <h2 className="text-lg">{title}</h2>
      <p className="max-w-lg text-muted">{text}</p>
      {/* With very large text, one long word would make the whole week wider than the screen, so it breaks, and has no icon. */}
      {children && <div className="mt-2.5 flex flex-wrap gap-2 *:hyphens-auto *:wrap-anywhere @max-[14rem]:[&_svg]:hidden">{children}</div>}
    </div>
  );
}
