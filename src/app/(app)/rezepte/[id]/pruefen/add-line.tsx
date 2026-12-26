"use client";

import { ActionForm } from "@/forms/action-form";
import { useNewId } from "@/forms/use-new-id";
import { useI18n } from "@/i18n/client";
import { Section } from "@/ui/section";
import { TextField } from "@/ui/text-field";
import { type AddedState, addIngredientAction } from "./actions";

/** Takes a line as people write it. It then opens above, like every other line. */
export function AddLine({ recipeId, onAdded }: { recipeId: string; onAdded: (id: string) => void }) {
  const { t } = useI18n();
  const add = useNewId(async (previous: AddedState, form: FormData) => {
    const state = await addIngredientAction(previous, form);
    if (state.id) onAdded(state.id);
    return state;
  }, "originalLine");
  return (
    <Section title={t.review.addTitle}>
      <ActionForm action={add} submit={t.review.add}>
        {(field) => (
          <>
            <input type="hidden" name="recipeId" value={recipeId} />
            <TextField
              label={t.review.line}
              hint={t.review.lineHint}
              autoComplete="off"
              maxLength={500}
              {...field("originalLine")}
            />
          </>
        )}
      </ActionForm>
    </Section>
  );
}
