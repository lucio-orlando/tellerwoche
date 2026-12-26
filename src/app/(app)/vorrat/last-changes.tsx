import Link from "next/link";
import { type I18n, useI18n } from "@/i18n/client";
import { fill, formatDate } from "@/i18n/format";
import type { PantryChange, PantryDetails, Undo } from "@/server/pantry";
import { Button } from "@/ui/button";
import { FormMessage } from "@/ui/form-message";
import { dateOf } from "../plan/week-data";
import { LoadingLine } from "./loading-line";
import { amountText } from "./pantry-data";

type LastChangesProps = {
  /** Without it, the changes are still on their way, or `isFailed`. */
  food: PantryDetails | undefined;
  isFailed: boolean;
  onRetry: () => void;
  onUndo: (changeId: string) => void;
  /** Asks before somebody goes to a meal, where that would drop what is typed. */
  onLeave?: (href: string) => void;
};

/** What has happened to the stock of a food, and how to take it back. */
export function LastChanges({ food, isFailed, onRetry, ...toDo }: LastChangesProps) {
  const { t } = useI18n();
  return (
    <section className="grid gap-2 border-t-2 border-ground pt-5">
      <h3 className="font-semibold">{t.stock.changes}</h3>
      {food && <Changes food={food} {...toDo} />}
      {!food && !isFailed && <LoadingLine />}
      {isFailed && (
        <div className="grid justify-items-start gap-3">
          <FormMessage tone="error">{t.stock.changesFailed}</FormMessage>
          <Button variant="secondary" onClick={onRetry}>
            {t.plan.tryAgain}
          </Button>
        </div>
      )}
    </section>
  );
}

const OVER = new Set<Undo>(["overtaken", "beforeSwitch"]);

/** Whatever cannot be taken back says why. */
function Changes({ food, onUndo, onLeave }: Pick<LastChangesProps, "onUndo" | "onLeave"> & { food: PantryDetails }) {
  const i18n = useI18n();
  const { t } = i18n;
  const { changes } = food;
  if (changes.length === 0) return <p className="text-muted">{t.stock.noChanges}</p>;
  const has = (undo: Undo) => changes.some((change) => change.undo === undo);
  const explained = (["cooked", "mealDeleted", "closedList", "switched"] as const).filter(has);
  return (
    <>
      <ul className="grid gap-1">
        {changes.map((change, index) => {
          const what = whatText(change, food, i18n);
          const when = whenText(change, i18n);
          const isOver = OVER.has(change.undo);
          const mealHref = change.undo === "cooked" && change.meal ? `/?woche=${change.meal.date}` : null;
          return (
            <li key={change.id ?? `open-${index}`} className="flex flex-wrap items-center justify-between gap-x-4 py-1">
              <p className={isOver ? "min-w-0 grow basis-40 text-muted" : "min-w-0 grow basis-40"}>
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
                  onClick={() => onUndo(change.id!)}
                  className="min-h-11 rounded-control font-semibold text-enamel underline underline-offset-4"
                >
                  {t.stock.undo}
                </button>
              )}
              {mealHref && (
                <Link
                  href={mealHref}
                  replace
                  onClick={(event) => {
                    if (!onLeave) return;
                    event.preventDefault();
                    onLeave(mealHref);
                  }}
                  className="inline-flex min-h-11 items-center font-semibold text-enamel underline underline-offset-4"
                >
                  {t.stock.toMeal}
                </Link>
              )}
              {isOver && <span className="text-sm text-muted">{t.stock.overtaken}</span>}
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
    </>
  );
}

/** Such as "Gekauft: +300 g", "Gekocht: −200 g" or "Geprüft: Knapp". */
function whatText({ reason, mode, grams, state, meal, undo }: PantryChange, food: PantryDetails, i18n: I18n): string {
  const { t } = i18n;
  if (undo === "switched") return t.stock.switched;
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
