"use client";

import { useState } from "react";
import { NUTRIENTS } from "@/domain/nutrition";
import { EXTRAS } from "@/domain/strengths";
import { FormBody } from "@/forms/action-form";
import { isQuestion, sureOf } from "@/forms/food-values";
import { useFormAction } from "@/forms/use-form-action";
import { useNewId } from "@/forms/use-new-id";
import { useI18n } from "@/i18n/client";
import { Dialog } from "@/ui/dialog";
import { SelectField } from "@/ui/select-field";
import { TextField } from "@/ui/text-field";
import { createFoodAction, type OwnFoodState } from "./actions";
import { ProduceField } from "../../../produce-field";
import { useSections } from "../../../sections";
import type { FoodOption } from "../../food-option";

type OwnFoodDialogProps = {
  /** What was typed so far. Without it, the dialog is closed. */
  name?: string;
  onClose: () => void;
  onCreated: (food: FoodOption) => void;
};

export function OwnFoodDialog({ name, onClose, onCreated }: OwnFoodDialogProps) {
  const { t } = useI18n();
  const finish = (food: FoodOption) => {
    onCreated(food);
    onClose();
  };
  return (
    <Dialog open={name !== undefined} onOpenChange={onClose} title={t.ownFood.title} text={t.ownFood.text}>
      <OwnFoodForm name={name} onCreated={finish} />
    </Dialog>
  );
}

function OwnFoodForm({ name = "", onCreated }: { name?: string; onCreated: (food: FoodOption) => void }) {
  const { t } = useI18n();
  const sections = useSections();
  // Whoever has read the question about some values is not asked again, also if the next try fails on something else.
  const [sure, setSure] = useState("");
  const create = async (previous: OwnFoodState, form: FormData) => {
    const state = await createFoodAction(previous, form);
    if (state.food) onCreated(state.food);
    if (isQuestion(state.error)) setSure(sureOf(state.values ?? {}));
    return state;
  };
  const [state, dispatch, isPending, isLate] = useFormAction(useNewId(create), {});
  return (
    <form action={dispatch}>
      <FormBody state={state} initial={{ name, section: "sonstiges" }} pending={isPending} isLate={isLate} submit={t.ownFood.submit}>
        {(field) => (
          <>
            <input type="hidden" name="sure" value={sure} />
            <TextField label={t.ownFood.name} autoComplete="off" maxLength={100} {...field("name")} />
            <SelectField
              label={t.ownFood.section}
              options={sections.map(({ section, name }) => ({ value: section, label: name }))}
              {...field("section")}
            />
            <div className="grid grid-cols-2 items-start gap-x-4 gap-y-5">
              {NUTRIENTS.map((nutrient) => (
                <TextField
                  key={nutrient}
                  label={t.goals.fields[nutrient]}
                  inputMode="decimal"
                  autoComplete="off"
                  maxLength={10}
                  {...field(nutrient)}
                />
              ))}
              <p className="col-span-2 text-sm text-muted">{t.ownFood.extrasHint}</p>
              {EXTRAS.map((extra) => (
                <TextField
                  key={extra}
                  label={t.ownFood.extras[extra]}
                  required={false}
                  inputMode="decimal"
                  autoComplete="off"
                  maxLength={10}
                  {...field(extra)}
                />
              ))}
              <div className="col-span-2">
                <ProduceField {...field("isProduce")} />
              </div>
            </div>
          </>
        )}
      </FormBody>
    </form>
  );
}
