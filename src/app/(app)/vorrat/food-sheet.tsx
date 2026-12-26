"use client";

import { type FormEvent, useEffect, useRef, useState } from "react";
import { type Tracking, TRACKINGS } from "@/domain/food";
import { useAction } from "@/forms/use-action";
import { type I18n, useI18n } from "@/i18n/client";
import { fill, formatDate } from "@/i18n/format";
import type { PantryDetails, PantryFood } from "@/server/pantry";
import { Button, buttonClass } from "@/ui/button";
import { ConfirmDialog } from "@/ui/confirm-dialog";
import { FormMessage } from "@/ui/form-message";
import { LoadingState } from "@/ui/loading-state";
import { PendingButton } from "@/ui/pending-button";
import { Sheet, SheetBody, SheetFooter, SheetHeader, useSheetLock } from "@/ui/sheet";
import { Switch } from "@/ui/switch";
import { checkAmountAction, type FoodState, setRegularAction, setStateAction, setTrackingAction, undoAction } from "./actions";
import { AmountField } from "./amount-field";
import { LastChanges } from "./last-changes";
import { amountText, doubtText, readGrams, stateOfStock, stockText, writeGrams } from "./pantry-data";
import { StateButtons } from "./state-buttons";
import { useDetails } from "./use-pantry";

/** What the sheet is opened for. Of a food that was just created, only the name is known at first. */
export type Opened = { id: string; name: string; food?: PantryFood };

type FoodSheetProps = {
  opened: Opened | null;
  onClose: () => void;
  /** Somebody has said how much is there. Everything else leaves the sheet open. */
  onSaved: (food: PantryFood) => void;
};

/** Everything about the stock of one food. */
export function FoodSheet({ opened, onClose, onSaved }: FoodSheetProps) {
  return (
    <Sheet open={opened !== null} onClose={onClose}>
      {opened && <FoodStep key={opened.id} opened={opened} onSaved={onSaved} />}
    </Sheet>
  );
}

const ACTIONS = { amount: checkAmountAction, state: setStateAction, undo: undoAction, tracking: setTrackingAction, regular: setRegularAction };
type Act = keyof typeof ACTIONS;

function FoodStep({ opened, onSaved }: { opened: Opened; onSaved: FoodSheetProps["onSaved"] }) {
  const i18n = useI18n();
  const { t, locale } = i18n;
  const { details, isFailed, retry, show } = useDetails(opened.id);
  const food = details ?? opened.food;
  // Null as long as the field only shows the stock.
  const [typed, setTyped] = useState<string | null>(null);
  const [doing, setDoing] = useState<Act>("amount");
  const [answer, run, isBusy] = useAction<FoodState>(async (previous, form) => {
    const act = String(form.get("act")) as Act;
    const next = await ACTIONS[act](previous, form);
    if (next.details) show(next.details);
    if (act === "amount" && next.details && !next.error) onSaved(next.details);
    return next;
  }, {});
  const act = (kind: Act, fields: Record<string, string>) => {
    if (isBusy) return;
    setDoing(kind);
    run({ act: kind, food: opened.id, ...fields });
  };
  useSheetLock(isBusy);

  const isAmount = food?.tracking === "amount";
  const saveAmount = (grams: number) => {
    if (!food) return;
    act("amount", { grams: String(grams), seen: String(food.grams) });
  };
  const shown = food ? (typed ?? (stateOfStock(food) === "unclear" ? "" : writeGrams(food.grams, locale))) : "";
  const isUntouched = food && shown !== "" && shown === writeGrams(food.grams, locale);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    // The number of the person, also when the stock turns out to be another one meanwhile.
    setTyped(shown);
    // What only stands there may be rounded.
    saveAmount(isUntouched ? food.grams : readGrams(shown));
  };
  const message = !isBusy && <Answer answer={answer} doing={doing} i18n={i18n} />;

  return (
    <form onSubmit={submit} className="contents" noValidate>
      <SheetHeader title={opened.name} lang="de">
        {food && <p className="-mt-4 text-muted">{doubtText(food, i18n) ?? checkedText(food, i18n)}</p>}
      </SheetHeader>
      <SheetBody>
        {!food && !isFailed && <LoadingState />}
        <div aria-busy={isBusy} className="grid gap-6">
          {food && (
            <>
              {isAmount ? (
                <AmountField
                  food={food}
                  typed={shown}
                  isWrong={!isBusy && answer.error === "invalidStock"}
                  onType={(next) => !isBusy && setTyped(next)}
                />
              ) : (
                <StateButtons food={food.name} state={food.state} isDoubtful={food.isDoubtful} onPress={(state) => act("state", { state })} />
              )}
              <div className="grid gap-5 border-t-2 border-ground pt-5">
                <Switch
                  label={t.stock.regular}
                  hint={t.stock.regularHint}
                  checked={food.regular}
                  onCheckedChange={(regular) => act("regular", { regular: regular ? "yes" : "" })}
                />
                <TrackingField food={food} onChoose={(tracking) => act("tracking", { tracking })} />
              </div>
            </>
          )}
          {details && <LastChanges food={details} onUndo={(change) => act("undo", { change })} />}
          {isFailed && (
            <div className="grid justify-items-start gap-3">
              <FormMessage tone="error">{t.stock.changesFailed}</FormMessage>
              <Button variant="secondary" onClick={retry}>
                {t.plan.tryAgain}
              </Button>
            </div>
          )}
        </div>
      </SheetBody>
      {(isAmount || message) && (
        <SheetFooter>
          {message}
          {isAmount && (
            <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,9rem),1fr))] gap-3">
              {stateOfStock(food) !== "gone" && (
                <PendingButton variant="secondary" pending={isBusy} onClick={() => saveAmount(0)}>
                  {t.stock.usedUp}
                </PendingButton>
              )}
              <PendingButton type="submit" pending={isBusy}>
                {isBusy && doing === "amount" ? t.plan.pending : isUntouched ? t.stock.confirm : t.actions.save}
              </PendingButton>
            </div>
          )}
        </SheetFooter>
      )}
    </form>
  );
}

function checkedText({ confirmedAt }: PantryFood, { t, locale }: I18n): string {
  if (confirmedAt === null) return t.stock.neverChecked;
  return fill(t.stock.lastChecked, { when: formatDate(new Date(confirmedAt), locale, { day: "numeric", month: "long" }) });
}

/** What went wrong, or what is true after an undo, whose button is gone. All else can be seen where it was pressed. */
function Answer({ answer: { error, details }, doing, i18n }: { answer: FoodState & { details?: PantryDetails }; doing: Act; i18n: I18n }) {
  const { t } = i18n;
  const message = useRef<HTMLDivElement>(null);
  const isUndone = doing === "undo" && details !== undefined;
  useEffect(() => {
    if (isUndone || error) message.current?.querySelector<HTMLElement>("[role]")?.focus();
  }, [details, error, isUndone]);
  if (!error && !isUndone) return null;
  const stock = details ? stockText(details, i18n) : "";
  return (
    <div ref={message} className="grid gap-3">
      <FormMessage tone={error ? "error" : "success"}>{fill(error ? t.errors[error] : t.stock.undone, { stock })}</FormMessage>
      {error === "signedOut" && (
        <a href="/login" target="_blank" rel="noopener" className={buttonClass("secondary")}>
          {t.login.newTab}
        </a>
      )}
    </div>
  );
}

/** How the food is counted. A press counts at once, but asks first if an amount would be lost. */
function TrackingField({ food, onChoose }: { food: PantryFood; onChoose: (tracking: Tracking) => void }) {
  const i18n = useI18n();
  const { t } = i18n;
  const [isAsking, setIsAsking] = useState(false);
  const press = (tracking: Tracking) => {
    if (tracking === food.tracking) return;
    if (food.grams >= 1) setIsAsking(true);
    else onChoose(tracking);
  };
  return (
    <div role="group" aria-label={t.stock.tracking} className="grid gap-2">
      <p className="font-semibold">{t.stock.tracking}</p>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,8rem),1fr))] gap-1.5">
        {TRACKINGS.map((tracking) => (
          <button
            key={tracking}
            type="button"
            aria-pressed={tracking === food.tracking}
            onClick={() => press(tracking)}
            className="min-h-11 rounded-control border-2 border-outline px-2 py-1 text-sm font-semibold [font-stretch:88%] hover:bg-enamel-soft aria-pressed:border-enamel aria-pressed:bg-enamel-soft"
          >
            {t.stock.trackings[tracking]}
          </button>
        ))}
      </div>
      <p className="text-sm text-muted">{t.stock.trackingHints[food.tracking]}</p>
      <ConfirmDialog
        open={isAsking}
        onOpenChange={setIsAsking}
        title={t.stock.switchTitle}
        text={fill(t.stock.switchText, { amount: amountText(food.grams, food, i18n) })}
        confirm={t.stock.switchTracking}
        tone="primary"
        onConfirm={() => onChoose("simple")}
      />
    </div>
  );
}
