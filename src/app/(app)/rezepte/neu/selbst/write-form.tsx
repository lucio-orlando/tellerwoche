"use client";

import { FormBody, PAGE_FORM } from "@/forms/action-form";
import { useFormAction } from "@/forms/use-form-action";
import { useNewId } from "@/forms/use-new-id";
import { useI18n } from "@/i18n/client";
import { TextArea } from "@/ui/text-area";
import { writeRecipeAction } from "../actions";
import { Progress } from "../../progress";
import { ServingsField, StepsField, TitleField } from "../../recipe-fields";

export function WriteForm() {
  const { t } = useI18n();
  const [state, write, isPending, isLate] = useFormAction(useNewId(writeRecipeAction), {});
  return (
    <form action={write} {...PAGE_FORM}>
      <FormBody state={state} pending={isPending} isLate={isLate} submit={t.recipeForm.submit} isPage>
        {(field) => (
          <>
            <TitleField {...field("title")} />
            <ServingsField hint={t.recipeForm.servingsHint} required={false} {...field("servings")} />
            <TextArea
              label={t.recipeForm.ingredients}
              hint={t.recipeForm.ingredientsHint}
              autoComplete="off"
              {...field("ingredientLines")}
            />
            <StepsField {...field("steps")} />
            <Progress isRunning={isPending || isLate} text={t.recipeForm.saving} />
          </>
        )}
      </FormBody>
    </form>
  );
}
