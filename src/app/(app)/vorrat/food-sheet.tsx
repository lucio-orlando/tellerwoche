"use client";

import { useRouter } from "next/navigation";
import { type FormEvent, useRef, useState } from "react";
import { useTimedAction } from "@/forms/use-timed-action";
import { type I18n, useI18n } from "@/i18n/client";
import { fill, formatDate } from "@/i18n/format";
import type { PantryFood } from "@/server/pantry";
import { ConfirmDialog } from "@/ui/confirm-dialog";
import { LoadingState } from "@/ui/loading-state";
import { PendingButton } from "@/ui/pending-button";
import { Sheet, SheetBody, SheetFooter, SheetHeader, useAskBeforeClosing, useSheetLock } from "@/ui/sheet";
import { Switch } from "@/ui/switch";
import { type FoodState, setRegularAction, setTrackingAction, undoAction } from "./actions";
import { AmountField } from "./amount-field";
import { LastChanges } from "./last-changes";
import { doubtText, problemOf, readGrams, stateOfStock, stockText, writeGrams } from "./pantry-data";
import { SheetAnswer } from "./sheet-answer";
import { StateButtons } from "./state-buttons";
import { useStock } from "./stock-provider";
import { TrackingField } from "./tracking-field";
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
      {opened && <FoodStep key={opened.id} opened={opened} onClose={onClose} onSaved={onSaved} />}
    </Sheet>
  );
}

const ACTIONS = { undo: undoAction, tracking: setTrackingAction, regular: setRegularAction };
type Act = keyof typeof ACTIONS;
type AmountButton = "submit" | "usedUp";

function FoodStep({ opened, onClose, onSaved }: Omit<FoodSheetProps, "opened"> & { opened: Opened }) {
  const router = useRouter();
  const i18n = useI18n();
  const { t, locale } = i18n;
  const stock = useStock();
  const { details, isFailed, retry, show } = useDetails(opened.id);
  const food = details ?? opened.food;

  // What somebody has typed, with the stock that they saw when they began.
  const [draft, setDraft] = useState<{ typed: string; seen: number } | null>(null);
  const [problem, setProblem] = useState<"wrong" | "tooMuch" | null>(null);
  const field = useRef<HTMLInputElement>(null);
  const [doing, setDoing] = useState<Act | AmountButton | null>(null);
  const isBusy = doing !== null;
  useSheetLock(isBusy);
  // What was just pressed counts as done until the server says something else.
  const [pressed, setPressed] = useState<Partial<PantryFood>>({});
  const [answer, setAnswer] = useState<{ to: Act | AmountButton; state: FoodState } | null>(null);

  const isAmount = food?.tracking === "amount";
  const stands = food && stateOfStock(food) !== "unclear" ? writeGrams(food.grams, locale) : "";
  const shown = draft?.typed ?? stands;
  const isUntouched = shown !== "" && shown === stands;
  const isUnsaved = isAmount && shown !== stands;
  // What to do once the typed amount may be dropped.
  const [leave, setLeave] = useState<{ go: () => void } | null>(null);
  useAskBeforeClosing(isUnsaved ? () => setLeave({ go: onClose }) : null);

  const type = (typed: string) => {
    if (isBusy) return;
    setProblem(null);
    setDraft((before) => ({ typed, seen: before?.seen ?? food!.grams }));
  };
  const save = async (button: AmountButton, grams: number) => {
    if (isBusy) return;
    setDoing(button);
    const { error, details } = await stock.save(opened.id, { grams, seen: draft?.seen ?? food!.grams });
    setDoing(null);
    if (details && !error) return onSaved(details);
    setAnswer({ to: button, state: { error, details } });
    // The answer says what is there now, so saving again is a decision.
    if (details) setDraft((before) => before && { ...before, seen: details.grams });
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!isAmount) return;
    const wrong = problemOf(shown);
    setProblem(wrong);
    if (wrong) return field.current?.focus();
    // The number of the person, also when the stock turns out to be another one meanwhile.
    type(shown);
    // What only stands there may be rounded.
    void save("submit", isUntouched ? food.grams : readGrams(shown));
  };

  const timed = useTimedAction();
  const act = async (kind: Act, fields: Record<string, string>, says: Partial<PantryFood> = {}) => {
    if (isBusy) return;
    setDoing(kind);
    setPressed(says);
    const state: FoodState | "leaving" = await timed(ACTIONS[kind], { food: opened.id, ...fields });
    if (state === "leaving") return;
    if (state.details) show(state.details);
    // The question before has said that the amount goes.
    if (kind === "tracking" && !state.error) setDraft(null);
    setDoing(null);
    setPressed({});
    setAnswer({ to: kind, state });
  };

  const submitText = isUntouched ? t.stock.confirm : t.actions.save;
  const failure = stock.failures.find((failure) => failure.food.id === opened.id);
  const message = messageOf();
  function messageOf() {
    if (failure) return { error: failure.error, text: failure.error === "noConnection" ? t.stock.noAnswer : t.errors[failure.error] };
    if (!answer || isBusy) return null;
    const { to, state } = answer;
    if (!state.error) return to === "undo" ? { text: fill(t.stock.undone, { stock: stockText(state.details!, i18n) }) } : null;
    if (state.error === "noConnection") return { error: state.error, text: t.stock.noAnswer };
    const facts = { stock: state.details ? stockText(state.details, i18n) : "", button: to === "usedUp" ? t.stock.usedUp : submitText };
    return { error: state.error, text: fill(t.errors[state.error], facts) };
  }

  return (
    <form onSubmit={submit} className="contents" noValidate>
      <SheetHeader title={opened.name} lang="de">
        {food && <p className="-mt-4 text-muted">{doubtText(food, i18n) ?? checkedText(food, i18n)}</p>}
      </SheetHeader>
      <SheetBody>
        {!food && !isFailed && <LoadingState />}
        <div className="grid gap-6">
          {food &&
            (isAmount ? (
              <AmountField food={food} typed={shown} problem={problem} field={field} onType={type} />
            ) : (
              <StateButtons
                food={food.name}
                state={stock.taps.get(food.id)?.state ?? food.state}
                isDoubtful={!stock.taps.has(food.id) && food.isDoubtful}
                onPress={(state) => stock.tap({ id: food.id, name: food.name }, state)}
              />
            ))}
          <div aria-busy={isBusy} className="grid gap-6 aria-busy:pointer-events-none">
            {food && (
              <div className="grid gap-5 border-t-2 border-ground pt-5">
                <Switch
                  label={t.stock.regular}
                  hint={t.stock.regularHint}
                  checked={pressed.regular ?? food.regular}
                  onCheckedChange={(regular) => void act("regular", { regular: regular ? "yes" : "" }, { regular })}
                />
                <TrackingField
                  food={food}
                  chosen={pressed.tracking ?? food.tracking}
                  onChoose={(tracking) => void act("tracking", { tracking }, { tracking })}
                />
              </div>
            )}
            {(food || isFailed) && (
              <LastChanges
                food={details}
                isFailed={isFailed}
                onRetry={retry}
                onUndo={(change) => void act("undo", { change })}
                onLeave={isUnsaved ? (href) => setLeave({ go: () => router.replace(href) }) : undefined}
              />
            )}
          </div>
        </div>
      </SheetBody>
      {(isAmount || message) && (
        <SheetFooter>
          {message && <SheetAnswer key={message.text} {...message} />}
          {isAmount && (
            <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,9rem),1fr))] gap-3">
              {stateOfStock(food) !== "gone" && (
                <PendingButton variant="secondary" pending={isBusy} onClick={() => void save("usedUp", 0)}>
                  {t.stock.usedUp}
                </PendingButton>
              )}
              <PendingButton type="submit" pending={isBusy}>
                {doing === "submit" ? t.plan.pending : submitText}
              </PendingButton>
            </div>
          )}
        </SheetFooter>
      )}
      <ConfirmDialog
        open={leave !== null}
        onOpenChange={(isOpen) => !isOpen && setLeave(null)}
        title={t.stock.discardTitle}
        text={t.stock.discardText}
        confirm={t.stock.discard}
        tone="danger"
        onConfirm={() => leave?.go()}
      />
    </form>
  );
}

function checkedText({ confirmedAt }: PantryFood, { t, locale }: I18n): string {
  if (confirmedAt === null) return t.stock.neverChecked;
  return fill(t.stock.lastChecked, { when: formatDate(new Date(confirmedAt), locale, { day: "numeric", month: "long" }) });
}
