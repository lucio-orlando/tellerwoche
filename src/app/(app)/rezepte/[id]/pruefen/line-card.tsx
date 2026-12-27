"use client";

import { CircleDashed } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { AnswerMessage } from "@/forms/action-button";
import { useFocusOnAnswer } from "@/forms/action-form";
import type { FormAction } from "@/forms/form-state";
import { LateNote } from "@/forms/late-note";
import { useAction } from "@/forms/use-action";
import { useI18n } from "@/i18n/client";
import { fill } from "@/i18n/format";
import type { IngredientView } from "@/server/recipes";
import { ConfirmDialog } from "@/ui/confirm-dialog";
import { PendingButton } from "@/ui/pending-button";
import { textLinkClass } from "@/ui/text-link";
import { answerIngredientAction, removeIngredientAction, saveIngredientAction } from "./actions";
import type { FoodOption } from "../../food-option";
import { lineText } from "../../line-text";
import { LineForm } from "./line-form";
import { OwnFoodDialog } from "./own-food-dialog";

/** Beside each other, or with large text on a small phone below each other. */
const BUTTONS_CLASS = "grid grid-cols-[repeat(auto-fit,minmax(min(6.5rem,100%),1fr))] gap-3";

type LineCardProps = {
  recipeId: string;
  line: IngredientView;
  foods: FoodOption[];
  /** Only where the wording comes from the household itself. */
  canRename: boolean;
  /** For a card that follows another. The first one leaves the focus where it is. */
  takesFocus: boolean;
  /** While something else is asked first, its buttons are quiet ones. */
  isQuiet: boolean;
  progress?: string;
  onSend: () => void;
  onDone: () => void;
  onLater?: () => void;
};

const ACTIONS = { save: saveIngredientAction, answer: answerIngredientAction, remove: removeIngredientAction };

/** The line that waits for an answer: a suggestion to confirm, or a form. */
export function LineCard(props: LineCardProps) {
  const { recipeId, line, foods, canRename, takesFocus, isQuiet, progress, onSend, onDone, onLater } = props;
  const i18n = useI18n();
  const { t } = i18n;
  const [isChanging, setIsChanging] = useState(false);
  const [isRemoving, setIsRemoving] = useState(false);
  // The name of a new food, as long as its dialog is open.
  const [newFood, setNewFood] = useState<string>();
  const [food, setFood] = useState<FoodOption | null>(foods.find(({ id }) => id === line.foodId) ?? null);

  const act: FormAction = async (previous, form) => {
    const state = await ACTIONS[form.get("do") as keyof typeof ACTIONS](previous, form);
    if (!state.error) onDone();
    return state;
  };
  const [state, run, isPending, isLate] = useAction(act, {});
  const send = (action: keyof typeof ACTIONS, fields: Record<string, string> = {}) => {
    onSend();
    run({ do: action, recipeId, id: line.id, version: String(line.version), ...fields });
  };
  const body = useFocusOnAnswer<HTMLDivElement>(state);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (takesFocus) heading.current?.focus();
  }, [takesFocus]);

  const isSuggestion = line.uncertain && !line.isMissing && !isChanging;
  const answerFields = { foodId: food?.id ?? "" };
  // An error of a field stands at that field, see LineForm.
  const isAtField = state.error === "foodMissing" || state.fields !== undefined;
  return (
    <div>
      <div ref={body} className="grid gap-5">
        <div>
          <div className="mb-1 flex flex-wrap justify-between gap-x-4 text-sm text-muted">
            <span>{t.review.inRecipe}</span>
            {progress && <span>{progress}</span>}
          </div>
          <h2 ref={heading} tabIndex={-1} className="scroll-mt-6 text-lg outline-none">
            {line.originalLine}
          </h2>
          {line.includesLiquid && <p className="mt-1 text-sm text-muted">{t.review.includesLiquid}</p>}
          {line.note && <p className="mt-1 text-sm text-muted">{fill(t.review.note, { note: line.note })}</p>}
        </div>
        {!isAtField && <AnswerMessage state={state} />}
        {(state.error === "conflict" || state.error === "changedMeanwhile") && (
          <p className="text-sm text-muted">{fill(t.review.storedNow, { text: lineText(line, i18n) })}</p>
        )}
        {isSuggestion ? (
          <>
            <div className="flex gap-3">
              <CircleDashed className="mt-0.5 size-5 shrink-0 text-muted" aria-hidden="true" />
              <p>
                <span className="block text-sm text-muted">{t.review.suggestion}</span>
                <span className="font-semibold">{lineText(line, i18n)}</span>
              </p>
            </div>
            <div className={BUTTONS_CLASS}>
              <PendingButton variant={isQuiet ? "secondary" : "primary"} pending={isPending} onClick={() => send("answer", { status: line.status })}>
                {t.review.accept}
              </PendingButton>
              <PendingButton variant="secondary" pending={isPending} onClick={() => setIsChanging(true)}>
                {t.review.change}
              </PendingButton>
            </div>
          </>
        ) : (
          <>
            <LineForm
              line={line}
              food={food}
              onFood={setFood}
              canRename={canRename}
              isQuiet={isQuiet}
              state={state}
              isPending={isPending}
              onSubmit={(fields) => send("save", fields)}
              onOwnFood={setNewFood}
            />
            <div className={`${BUTTONS_CLASS} border-t border-line pt-5`}>
              <PendingButton variant="secondary" pending={isPending} onClick={() => send("answer", { ...answerFields, status: "to_taste" })}>
                {t.review.noAmount}
              </PendingButton>
              <PendingButton variant="secondary" pending={isPending} onClick={() => send("answer", { status: "ignored" })}>
                {t.review.ignore}
              </PendingButton>
            </div>
          </>
        )}
        <LateNote isLate={isLate} about="form" />
        {(onLater || !isSuggestion) && (
          <div className="-mb-2 flex flex-wrap justify-between gap-x-4">
            {onLater && <TextButton label={t.review.later} onClick={onLater} />}
            {!isSuggestion && <TextButton label={t.review.remove} onClick={() => setIsRemoving(true)} />}
          </div>
        )}
      </div>
      <ConfirmDialog
        open={isRemoving}
        onOpenChange={setIsRemoving}
        title={t.review.removeTitle}
        text={fill(t.review.removeText, { line: line.originalLine })}
        confirm={t.review.remove}
        tone="danger"
        onConfirm={() => send("remove")}
      />
      <OwnFoodDialog name={newFood} onClose={() => setNewFood(undefined)} onCreated={setFood} />
    </div>
  );
}

function TextButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className={textLinkClass}>
      {label}
    </button>
  );
}
