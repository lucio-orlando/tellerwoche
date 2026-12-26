"use client";

import { ActionForm } from "@/forms/action-form";
import { useI18n } from "@/i18n/client";
import { fill } from "@/i18n/format";
import type { RecipeView } from "@/server/recipes";
import { Section } from "@/ui/section";
import { saveServingsAction } from "./actions";
import { ServingsField } from "../../recipe-fields";

/** Asked first, as nothing can be said per serving without it. */
export function ServingsForm({ recipe }: { recipe: Pick<RecipeView, "id" | "version" | "servingsText"> }) {
  const { t } = useI18n();
  const { id, version, servingsText } = recipe;
  // A bare number is what the AI made of a text that does not clearly say it.
  const guess = servingsText?.match(/^[1-9]\d{0,2}$/)?.[0];
  const hint = guess ? fill(t.review.servingsGuess, { count: guess }) : servingsText && fill(t.review.servingsOnPage, { text: servingsText });
  return (
    <Section title={t.review.servingsTitle} text={t.review.servingsText}>
      <ActionForm action={saveServingsAction} initial={guess ? { servings: guess } : undefined} submit={t.actions.save}>
        {(field) => (
          <>
            <input type="hidden" name="recipeId" value={id} />
            <input type="hidden" name="version" value={version} />
            <ServingsField hint={hint ?? undefined} {...field("servings")} />
          </>
        )}
      </ActionForm>
    </Section>
  );
}
