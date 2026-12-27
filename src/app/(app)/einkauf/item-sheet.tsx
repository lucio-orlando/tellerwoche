"use client";

import { CircleHelp } from "lucide-react";
import { type FormEvent, useState } from "react";
import { packageSizes } from "@/domain/package-sizes";
import { isGone, MAX_STOCK_GRAMS } from "@/domain/stock";
import { readGrams } from "@/forms/typed-number";
import { useI18n } from "@/i18n/client";
import { fill, formatNumber } from "@/i18n/format";
import type { ListMeal } from "@/server/shopping";
import { Button } from "@/ui/button";
import { DayTag } from "@/ui/day-tag";
import { Sheet, SheetBody, SheetFooter, SheetHeader } from "@/ui/sheet";
import { TextField } from "@/ui/text-field";
import type { Row } from "./rows";
import { useShoppingStore } from "./shopping-provider";
import type { Amount } from "./shopping-store";
import { amountText, doubtText, mayBeThere, plannedText, settledText } from "./texts";

type ItemSheetProps = { row: Row | null; meals: ListMeal[]; today: string; onClose: () => void };

/** Everything about a line but the plain tick: another amount, that it is still there, and what it is for. */
export function ItemSheet({ row, meals, today, onClose }: ItemSheetProps) {
  return (
    <Sheet open={row !== null} onClose={onClose} isShort>
      {row && <Details row={row} meals={meals.filter(({ id }) => row.mealIds.includes(id))} today={today} onClose={onClose} />}
    </Sheet>
  );
}

/**
 * Shows the line as it was when it was opened. If somebody else ticks it meanwhile, "take back" would
 * otherwise appear under the finger that is about to tap "bought".
 */
function Details({ row: current, meals, today, onClose }: ItemSheetProps & { row: Row }) {
  const [row] = useState(current);
  const i18n = useI18n();
  const { t, locale } = i18n;
  const store = useShoppingStore();
  const shown = row.grams;
  const written = shown === null ? "" : formatNumber(shown, locale, { useGrouping: false, maximumFractionDigits: 1 });
  /** Null until somebody has entered an amount, which can be the one that stands there. */
  const [entered, setEntered] = useState<string | null>(null);
  const typed = entered ?? written;
  const [isWrong, setIsWrong] = useState(false);
  const isOpen = row.state === "needed";
  // What stands there already is the exact amount, which the field only shows rounded.
  const grams = typed === written ? shown : readGrams(typed);
  const isPossible = shown === null || (grams !== null && grams > 0 && grams <= MAX_STOCK_GRAMS);

  const settle = (state: "bought" | "have", amount: Amount) => {
    store.settle(row, state, amount);
    onClose();
  };
  const settleTyped = (state: "bought" | "have") =>
    isPossible ? settle(state, { grams, ...(entered === null && { isAssumed: true }) }) : setIsWrong(true);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!isOpen && entered === null) return onClose();
    settleTyped(row.state === "have" ? "have" : "bought");
  };
  const takeBack = () => {
    store.takeBack(row);
    onClose();
  };
  const remove = () => {
    store.remove(row);
    onClose();
  };
  const boughtText = isPossible && grams !== null ? fill(t.shopping.boughtAmount, { amount: amountText(grams, row.portions, i18n) }) : t.shopping.bought;

  return (
    <form onSubmit={submit} noValidate className="contents">
      <SheetHeader title={row.text} lang={row.origin === "plan" ? "de" : undefined}>
        {!isOpen && <p className="-mt-4 text-muted">{settledText(row, i18n)}</p>}
      </SheetHeader>
      <SheetBody>
        <div className="grid gap-5">
          <AtHome row={row} />
          {meals.length > 0 && (
            <section>
              <h3 className="flex flex-wrap justify-between gap-x-3 font-semibold">
                {t.shopping.neededFor}
                {shown === null && isOpen && <span className="font-normal">{plannedText(row, i18n)}</span>}
              </h3>
              <ul className="mt-1.5 grid gap-1.5">
                {meals.map(({ id, title, date }) => (
                  <li key={id} className="flex items-baseline gap-2.5">
                    <DayTag date={date} today={today} withDate />{" "}
                    <span lang="de" className="min-w-0 hyphens-auto">
                      {title}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {shown !== null && (
            <div className="grid gap-3">
              {isOpen && (
                <div role="group" aria-label={t.shopping.larger} className="flex flex-wrap gap-2">
                  <p aria-hidden="true" className="w-full font-semibold">{t.shopping.larger}</p>
                  {packageSizes(shown, row.portions).map((size) => (
                    <button
                      key={size}
                      type="button"
                      onClick={() => settle("bought", { grams: size })}
                      className="min-h-12 grow rounded-full bg-quiet px-3 font-semibold hover:bg-line active:bg-line forced-colors:border-2"
                    >
                      {amountText(size, row.portions, i18n)}
                    </button>
                  ))}
                </div>
              )}
              <TextField
                label={t.shopping.grams}
                error={isWrong && !isPossible ? t.errors.invalidWeight : undefined}
                inputMode="decimal"
                autoComplete="off"
                value={typed}
                maxLength={12}
                onChange={(event) => setEntered(event.target.value)}
                onFocus={(event) => event.target.select()}
              />
            </div>
          )}
        </div>
      </SheetBody>
      <SheetFooter>
        {isOpen ? (
          <>
            <Button type="submit">{boughtText}</Button>
            {row.origin === "plan" ? (
              <Button variant="secondary" onClick={() => settleTyped("have")}>
                {t.shopping.have}
              </Button>
            ) : (
              <Button variant="secondary" onClick={remove}>
                {t.shopping.remove}
              </Button>
            )}
          </>
        ) : (
          <>
            {entered !== null && <Button type="submit">{t.shopping.changeAmount}</Button>}
            <Button variant="secondary" onClick={takeBack}>
              {t.shopping.takeBack}
            </Button>
            {row.origin === "manual" && (
              <Button variant="secondary" onClick={remove}>
                {t.shopping.remove}
              </Button>
            )}
          </>
        )}
      </SheetFooter>
    </form>
  );
}

/** What the stock says, as far as it helps to decide. */
function AtHome({ row }: { row: Row }) {
  const i18n = useI18n();
  const { t } = i18n;
  const { state, atHome, portions } = row;
  if (state !== "needed" || !atHome) return null;
  const amount = atHome.state === null && !isGone(atHome) ? amountText(atHome.grams, portions, i18n) : null;
  const isDoubtful = mayBeThere(atHome);
  const text = isDoubtful
    ? doubtText(row, i18n)
    : !atHome.doubtful && (atHome.state === "low" ? t.shopping.lowAtHome : amount && fill(t.shopping.atHome, { amount }));
  if (!text) return null;
  return (
    <p className="flex items-start gap-2.5">
      {isDoubtful && <CircleHelp className="mt-0.5 size-5 shrink-0" aria-hidden="true" />}
      {text}
    </p>
  );
}
