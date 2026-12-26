import Link from "next/link";
import { type I18n, useI18n } from "@/i18n/client";
import { fill, formatDate } from "@/i18n/format";
import type { PantryChange, PantryDetails } from "@/server/pantry";
import { dateOf } from "../plan/week-data";
import { amountText } from "./pantry-data";

/** What has happened to the stock of a food, and how to take it back. Whatever cannot be taken back says why. */
export function LastChanges({ food, isBusy, onUndo }: { food: PantryDetails; isBusy: boolean; onUndo: (changeId: string) => void }) {
  const i18n = useI18n();
  const { t } = i18n;
  const { changes } = food;
  const has = (undo: PantryChange["undo"]) => changes.some((change) => change.undo === undo);
  const explained = (["cooked", "mealDeleted", "switched"] as const).filter(has);
  return (
    <section className="grid gap-2 border-t-2 border-ground pt-5">
      <h3 className="font-semibold">{t.stock.changes}</h3>
      {changes.length === 0 && <p className="text-muted">{t.stock.noChanges}</p>}
      <ul className="grid gap-1">
        {changes.map((change, index) => {
          const what = whatText(change, food, i18n);
          const when = whenText(change, i18n);
          return (
            <li key={change.id ?? `open-${index}`} className="flex flex-wrap items-center justify-between gap-x-4 py-1">
              <p className={change.undo === "overtaken" ? "min-w-0 grow basis-40 text-muted" : "min-w-0 grow basis-40"}>
                <span className="block font-medium tabular-nums">{what}</span>
                <span className="block text-sm text-muted">
                  {change.meal && change.meal.title !== food.name && (
                    <>
                      {fill(t.stock.cookedFor, { title: change.meal.title })}
                      <br />
                    </>
                  )}
                  {when}
                </span>
              </p>
              {change.undo === "possible" && (
                <button
                  type="button"
                  aria-label={fill(t.stock.undoOf, { change: `${what}, ${when}` })}
                  aria-disabled={isBusy || undefined}
                  onClick={() => onUndo(change.id!)}
                  className="min-h-11 rounded-control font-semibold text-enamel underline underline-offset-4 aria-disabled:opacity-60"
                >
                  {t.stock.undo}
                </button>
              )}
              {change.undo === "cooked" && change.meal && (
                <Link
                  href={`/?woche=${change.meal.date}`}
                  replace
                  className="inline-flex min-h-11 items-center font-semibold text-enamel underline underline-offset-4"
                >
                  {t.stock.toMeal}
                </Link>
              )}
              {change.undo === "overtaken" && <span className="text-sm text-muted">{t.stock.overtaken}</span>}
            </li>
          );
        })}
      </ul>
      <div className="grid gap-2 text-sm text-pretty text-muted">
        {has("possible") && <p>{t.stock.undoText}</p>}
        {explained.map((undo) => (
          <p key={undo}>{t.stock.noUndo[undo]}</p>
        ))}
        {has("overtaken") && <p>{t.stock.overtakenText}</p>}
      </div>
    </section>
  );
}

/** Such as "Gekauft: +300 g", "Gekocht: −200 g" or "Geprüft: Knapp". */
function whatText({ reason, mode, grams, state, meal, undo }: PantryChange, food: PantryDetails, i18n: I18n): string {
  const { t } = i18n;
  if (grams === null && state === null) return t.stock.switched;
  const said = state ? t.stock.states[state] : amountText(Math.abs(grams!), food, i18n);
  const sign = mode === "delta" ? (grams! < 0 ? "−" : "+") : "";
  // A food that is planned by itself is not cooked for any dish.
  const isAlone = meal?.title === food.name;
  const name = undo === "mealDeleted" ? t.stock.deletedMeal : isAlone ? t.stock.eaten : t.stock.reasons[reason];
  return `${name}: ${sign}${said}`;
}

/** The day of the meal, or else the moment of the change. */
function whenText({ at, meal }: PantryChange, { t, locale }: I18n): string {
  const day = { weekday: "short", day: "numeric", month: "short" } as const;
  if (meal) return `${t.slots[meal.slot]}, ${formatDate(dateOf(meal.date), locale, day)}`;
  return formatDate(new Date(at), locale, { ...day, hour: "2-digit", minute: "2-digit" });
}
