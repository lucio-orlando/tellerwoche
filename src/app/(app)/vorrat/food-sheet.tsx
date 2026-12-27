"use client";

import { useRouter } from "next/navigation";
import { type FormEvent, useRef, useState } from "react";
import type { StockState } from "@/domain/stock";
import { readGrams } from "@/forms/typed-number";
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
import { doubtText, failureText, problemOf, stateOfStock, stockText, writeGrams } from "./pantry-data";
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
  /** Before something else changes the stock: a press on "there", "low" or "out", an undo, or another way to count. */
  onPress: (food: PantryFood) => void;
};

/** Everything about the stock of one food. */
export function FoodSheet({ opened, onClose: leave, ...on }: FoodSheetProps) {
  const { readUnsure } = useStock();
  const onClose = () => {
    readUnsure();
    leave();
  };
  return (
    <Sheet open={opened !== null} onClose={onClose}>
      {opened && <FoodStep key={opened.id} opened={opened} onClose={onClose} {...on} />}
    </Sheet>
  );
}

const ACTIONS = { undo: undoAction, tracking: setTrackingAction, regular: setRegularAction };
type Act = keyof typeof ACTIONS;
type AmountButton = "submit" | "usedUp";
type Seen = Pick<PantryFood, "grams" | "confirmedAt">;

/** Looks inactive while something is saved, but not for the blink of an eye. Nothing is disabled, or the focus would be lost. */
const WAITING = "transition-opacity aria-busy:pointer-events-none aria-busy:opacity-60 aria-busy:delay-200";

function FoodStep({ opened, onClose, onSaved, onPress }: Omit<FoodSheetProps, "opened"> & { opened: Opened }) {
  const router = useRouter();
  const i18n = useI18n();
  const { t, locale } = i18n;
  const stock = useStock();
  const { details, isFailed, retry } = useDetails(opened.id);
  const food = details ?? opened.food;

  // What somebody has typed, with the stock that they saw when they began.
  const [draft, setDraft] = useState<{ typed: string; seen: Seen } | null>(null);
  const [problem, setProblem] = useState<"wrong" | "tooMuch" | null>(null);
  const field = useRef<HTMLInputElement>(null);
  const [doing, setDoing] = useState<Act | AmountButton | null>(null);
  const isBusy = doing !== null;
  useSheetLock(isBusy);
  // What was just pressed counts as done until the server says something else.
  const [pressed, setPressed] = useState<Partial<PantryFood>>({});
  const [answer, setAnswer] = useState<{ to: Act | AmountButton; state: FoodState; says?: Partial<PantryFood> } | null>(null);

  const isAmount = food?.tracking === "amount";
  const stands = food && stateOfStock(food) !== "unclear" ? writeGrams(food.grams, locale) : "";
  const shown = draft?.typed ?? stands;
  const isUntouched = shown !== "" && shown === stands;
  const isUnsaved = isAmount && shown !== stands;
  const failure = stock.failures.find((failure) => failure.food.id === opened.id);
  // The typed amount was sent without an answer, so nobody knows whether closing the sheet drops it.
  const isSent = failure?.error === "unconfirmed" && "grams" in failure.said && failure.said.grams === readGrams(shown);
  // Nobody knew at first whether it had arrived, but the stock says by now what counts.
  const isKnownAgain = answer?.state.error === "unconfirmed" && !failure && !stock.unsure.has(opened.id);
  // What to do once the typed amount may be dropped.
  const [leave, setLeave] = useState<{ go: () => void } | null>(null);
  useAskBeforeClosing(isUnsaved ? () => setLeave({ go: onClose }) : null);

  const type = (typed: string) => {
    if (isBusy) return;
    setProblem(null);
    setDraft((before) => ({ typed, seen: before?.seen ?? food! }));
  };
  const save = async (button: AmountButton, grams: number) => {
    if (isBusy) return;
    setDoing(button);
    const seen: Seen = (isKnownAgain ? null : draft?.seen) ?? food!;
    const { error, details } = await stock.save(opened, { grams, seen: seen.grams, seenAt: seen.confirmedAt });
    setDoing(null);
    if (details && !error) return onSaved(details);
    setAnswer({ to: button, state: { error, details } });
    // The answer says what is there now, so saving again is a decision.
    if (details) setDraft((before) => before && { ...before, seen: details });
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
    void save("submit", isUntouched ? food.grams : readGrams(shown)!);
  };

  const timed = useTimedAction();
  const act = async (kind: Act, fields: Record<string, string>, says: Partial<PantryFood> = {}) => {
    if (isBusy) return;
    setDoing(kind);
    setAnswer(null);
    setPressed(says);
    if (kind !== "regular") onPress(food!);
    const state: FoodState | "leaving" = await timed(ACTIONS[kind], { food: opened.id, person: stock.personId, ...fields });
    if (state === "leaving") return;
    // Whether something is regular says nothing about the stock, and an error leaves open what was open.
    if (state.details) (state.error || kind === "regular" ? stock.learn : stock.settle)(state.details);
    else if (state.error === "unconfirmed") stock.doubt(opened.id);
    // The question before has said that the amount goes.
    if (kind === "tracking" && !state.error) setDraft(null);
    setDoing(null);
    setPressed({});
    setAnswer({ to: kind, state, says });
  };

  const tap = (state: StockState) => {
    setAnswer(null);
    onPress(food!);
    stock.tap(food!, state);
  };

  const said = stock.taps.get(opened.id)?.said.state;
  const isUnsure = !said && stock.unsure.has(opened.id);
  const submitText = isUntouched ? t.stock.confirm : t.actions.save;
  const message = messageOf();
  function messageOf() {
    const error = answer?.state.error;
    // The latest comes first, and that is an answer to one of the actions.
    if (failure && !(answer && error && answer.to in ACTIONS)) return { error: failure.error, text: failureText(failure, i18n) };
    if (!answer || isBusy) return null;
    const { to, state, says } = answer;
    if (!error) return to === "undo" ? { text: fill(t.stock.undone, { stock: stockText(state.details!, i18n) }) } : null;
    // At the switch, it can be seen that it has arrived. If it goes back, somebody has to say why.
    const isInDoubt = to === "regular" && food!.regular !== says?.regular;
    if (isKnownAgain && !isInDoubt) return to === "regular" ? null : { text: fill(t.stock.now, { food: opened.name, stock: stockText(food!, i18n) }) };
    const facts = { stock: state.details ? stockText(state.details, i18n) : "", button: to === "usedUp" ? t.stock.usedUp : submitText };
    return { error, text: fill(t.errors[error], facts) };
  }

  return (
    <form onSubmit={submit} className="contents" noValidate>
      <SheetHeader title={opened.name} lang="de">
        {food && (
          <p className="-mt-4 text-muted">{isUnsure ? t.stock.unconfirmed : (doubtText(food, i18n) ?? checkedText(food, i18n))}</p>
        )}
      </SheetHeader>
      <SheetBody>
        {!food && !isFailed && <LoadingState />}
        <div className="grid gap-6">
          {food &&
            (isAmount ? (
              <div aria-busy={isBusy} className={WAITING}>
                <AmountField food={food} typed={shown} problem={problem} field={field} onType={type} />
              </div>
            ) : (
              <StateButtons food={food.name} state={said ?? food.state} isDoubtful={!said && (food.isDoubtful || isUnsure)} onPress={tap} />
            ))}
          <div aria-busy={isBusy} className={`grid gap-6 ${WAITING}`}>
            {food && (
              <div className="grid gap-5 border-t border-line pt-5">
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
        title={isSent ? t.stock.closeTitle : t.stock.discardTitle}
        text={isSent ? t.errors.unconfirmed : t.stock.discardText}
        confirm={isSent ? t.actions.close : t.stock.discard}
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
