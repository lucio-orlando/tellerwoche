"use client";

import { ActionForm } from "@/forms/action-form";
import { useI18n } from "@/i18n/client";
import { ChoiceField } from "@/ui/choice-field";
import { chooseVisibilityAction } from "./actions";

/** Neither answer is chosen beforehand, so that nobody shares something without meaning to. */
export function WelcomeForm() {
  const { t } = useI18n();
  return (
    <ActionForm action={chooseVisibilityAction} submit={t.welcome.submit} isPage>
      {(field) => (
        <ChoiceField
          label={t.welcome.question}
          options={[
            { value: "yes", label: t.welcome.yes, hint: t.welcome.yesHint },
            { value: "no", label: t.welcome.no, hint: t.welcome.noHint },
          ]}
          {...field("visible")}
        />
      )}
    </ActionForm>
  );
}
