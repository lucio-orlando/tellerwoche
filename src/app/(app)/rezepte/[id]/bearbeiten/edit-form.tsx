"use client";

import { FormBody } from "@/forms/action-form";
import { useFormAction } from "@/forms/use-form-action";
import { useI18n } from "@/i18n/client";
import { fill, plural } from "@/i18n/format";
import type { RecipeView } from "@/server/recipes";
import { saveRecipeAction } from "../actions";
import { ServingsField, StepsField, TitleField } from "../../recipe-fields";

type EditFormProps = { recipe: Pick<RecipeView, "id" | "version" | "title" | "servings" | "steps"> };

export function EditForm({ recipe }: EditFormProps) {
  const { t, locale } = useI18n();
  const [state, save, isPending, isLate] = useFormAction(saveRecipeAction, {});
  const { id, version, title, servings, steps } = recipe;
  const initial = { title, servings: servings?.toString() ?? "", steps: steps.join("\n") };
  const stored = [title, servings ? plural(t.recipes.servings, servings, locale) : t.recipes.noServings, ...steps];
  return (
    <form action={save}>
      <FormBody state={state} initial={initial} pending={isPending} isLate={isLate} submit={t.actions.save}>
        {(field) => (
          <>
            <input type="hidden" name="recipeId" value={id} />
            {/* After a conflict, the version that is shown below. Saving again then replaces it knowingly. */}
            <input type="hidden" name="version" value={version} />
            {state.error === "conflict" && (
              <p className="max-h-60 overflow-y-auto rounded-control bg-ground px-3.5 py-3 text-sm whitespace-pre-line" tabIndex={0}>
                {fill(t.review.storedNow, { text: stored.join("\n") })}
              </p>
            )}
            <TitleField {...field("title")} />
            <ServingsField hint={t.recipeForm.servingsHint} required={false} {...field("servings")} />
            <StepsField {...field("steps")} />
          </>
        )}
      </FormBody>
    </form>
  );
}
