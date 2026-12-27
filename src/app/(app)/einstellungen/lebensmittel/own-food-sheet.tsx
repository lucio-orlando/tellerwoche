"use client";

import { type FormEvent, useState } from "react";
import { NUTRIENTS } from "@/domain/nutrition";
import { answerOf, isQuestion, sureOf } from "@/forms/food-values";
import type { FormState } from "@/forms/form-state";
import { useTimedAction } from "@/forms/use-timed-action";
import { useI18n } from "@/i18n/client";
import { fill, formatNumber } from "@/i18n/format";
import type { OwnFoodView } from "@/server/own-foods";
import { Button } from "@/ui/button";
import { ConfirmDialog } from "@/ui/confirm-dialog";
import { FormMessage } from "@/ui/form-message";
import { PendingButton } from "@/ui/pending-button";
import { Sheet, SheetBody, SheetFooter, SheetHeader, useAskBeforeClosing, useSheetLock } from "@/ui/sheet";
import { type OwnFood, OwnFoodFields, problemsOfFood, typedValues } from "../../scannen/own-food-fields";
import { useSections } from "../../sections";
import { changeOwnFoodAction, removeOwnFoodAction } from "./actions";

type OwnFoodSheetProps = {
  /** As it is stored now, also after somebody else has changed it. */
  food: OwnFoodView | null;
  onClose: () => void;
  /** With what to say about it. */
  onDone: (note: string) => void;
};

/** Corrects a food that the household has typed in, or removes it. */
export function OwnFoodSheet({ food, onClose, onDone }: OwnFoodSheetProps) {
  return (
    <Sheet open={food !== null} onClose={onClose}>
      {food && <OwnFoodForm key={food.id} food={food} onClose={onClose} onDone={onDone} />}
    </Sheet>
  );
}

function OwnFoodForm({ food, onClose, onDone }: OwnFoodSheetProps & { food: OwnFoodView }) {
  const { t, locale } = useI18n();
  const texts = t.scan.sheet;
  const sections = useSections();
  const timed = useTimedAction();
  const [draft, setDraft] = useState<OwnFood>(() => ({
    name: food.name, section: food.section, per100g: typedValues(food.per100g, food.extras, locale), isProduce: answerOf(food.isProduce),
  }));
  const [isTouched, setIsTouched] = useState(false);
  const [problems, setProblems] = useState<string[]>([]);
  const [error, setError] = useState<FormState["error"]>();
  /** The values that somebody has read the question about. */
  const [asked, setAsked] = useState("");
  const [busyWith, setBusyWith] = useState<"saving" | "removing" | null>(null);
  const [asking, setAsking] = useState<"leave" | "remove" | null>(null);
  useSheetLock(busyWith !== null);
  useAskBeforeClosing(isTouched ? () => setAsking("leave") : null);

  const change = (next: OwnFood) => {
    if (busyWith) return;
    setDraft(next);
    setIsTouched(true);
    setProblems([]);
    setError(undefined);
  };
  const send = async (doing: "saving" | "removing", work: ReturnType<typeof timed>, note: string) => {
    setBusyWith(doing);
    setError(undefined);
    const state = await work;
    if (state === "leaving") return;
    setBusyWith(null);
    if (!state.error) return onDone(note);
    setError(state.error);
    if (isQuestion(state.error)) setAsked(sureOf(draft.per100g));
    setProblems(state.fields ?? []);
  };
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busyWith) return;
    const form = event.currentTarget;
    const wrong = problemsOfFood(draft);
    setProblems(wrong);
    if (wrong.length === 0) {
      const { name, section, per100g, isProduce } = draft;
      const typed = sureOf(per100g);
      const isAnswered = typed === asked || typed === sureOf(typedValues(food.per100g, food.extras, locale));
      const sure = isAnswered ? typed : "";
      const sent = { id: food.id, version: String(food.version), name, section, ...per100g, isProduce, sure };
      await send("saving", timed(changeOwnFoodAction, sent), fill(t.ownFoods.saved, { name: name.trim() }));
    }
    setTimeout(() => form.querySelector<HTMLElement>("[aria-invalid], [role=alert]")?.focus());
  };
  const remove = () => send("removing", timed(removeOwnFoodAction, { id: food.id }), fill(t.ownFoods.removed, { name: food.name }));

  const now = [
    food.name,
    sections.find(({ section }) => section === food.section)!.name,
    ...NUTRIENTS.map((nutrient) => fill(t.goals.amounts[nutrient], { amount: formatNumber(food.per100g[nutrient], locale) })),
  ].join(", ");
  const messageOf = (code: NonNullable<FormState["error"]>) =>
    code === "conflict" ? fill(t.ownFoods.conflict, { now })
    : code === "zeroNutrients" || code === "oddEnergy" ? texts[code]
    : t.errors[code];
  return (
    <form onSubmit={submit} noValidate className="contents">
      <SheetHeader title={food.name} />
      <SheetBody>
        <div className="grid gap-6">
          <OwnFoodFields food={draft} problems={problems} onChange={change} />
          {food.isUsed ? (
            <p className="text-sm text-muted">{t.ownFoods.used}</p>
          ) : (
            <div>
              <Button variant="dangerQuiet" onClick={() => setAsking("remove")}>
                {t.ownFoods.remove}
              </Button>
            </div>
          )}
        </div>
      </SheetBody>
      <SheetFooter>
        {error && problems.length === 0 && <FormMessage tone="error">{messageOf(error)}</FormMessage>}
        <PendingButton type="submit" pending={busyWith !== null}>
          {t.actions.save}
        </PendingButton>
      </SheetFooter>
      <ConfirmDialog
        open={asking === "leave"}
        onOpenChange={() => setAsking(null)}
        title={texts.discardTitle}
        text={texts.discardText}
        confirm={texts.discard}
        tone="danger"
        onConfirm={onClose}
      />
      <ConfirmDialog
        open={asking === "remove"}
        onOpenChange={() => setAsking(null)}
        title={fill(t.ownFoods.removeTitle, { name: food.name })}
        text={t.ownFoods.removeText}
        confirm={t.ownFoods.remove}
        tone="danger"
        onConfirm={() => void remove()}
      />
    </form>
  );
}
