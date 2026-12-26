"use client";

import { ClipboardPaste } from "lucide-react";
import { useActionState } from "react";
import { FormBody } from "@/forms/action-form";
import { useI18n } from "@/i18n/client";
import { Card } from "@/ui/card";
import { Section } from "@/ui/section";
import { TextArea } from "@/ui/text-area";
import { TextField } from "@/ui/text-field";
import { importLinkAction, importTextAction } from "../actions";
import { Progress } from "../progress";

/** A link first. If a page cannot be read, its text can be pasted below, and the link stays with it. */
export function ImportForms() {
  const { t } = useI18n();
  const [linkState, importLink, isOpening] = useActionState(importLinkAction, {});
  const [textState, importText, isReading] = useActionState(importTextAction, {});
  const source = linkState.error === "pageUnsafe" ? "" : (linkState.values?.link ?? "");
  return (
    <>
      <Card>
        <form action={importLink}>
          <FormBody state={linkState} pending={isOpening} submit={t.newRecipe.import}>
            {(field) => (
              <>
                <TextField
                  label={t.newRecipe.link}
                  hint={t.newRecipe.linkHint}
                  // Not "url", which would refuse an address without https before we can complete it.
                  inputMode="url"
                  autoComplete="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  maxLength={2048}
                  {...field("link")}
                />
                <Progress isRunning={isOpening} text={t.newRecipe.working} />
              </>
            )}
          </FormBody>
        </form>
      </Card>
      <Section title={t.newRecipe.paste} text={t.newRecipe.pasteText} icon={ClipboardPaste}>
        <form action={importText}>
          <FormBody state={textState} pending={isReading} submit={t.newRecipe.read}>
            {(field) => (
              <>
                <input type="hidden" name="link" value={source} />
                <TextArea label={t.newRecipe.text} autoComplete="off" {...field("text")} />
                <Progress isRunning={isReading} text={t.newRecipe.reading} />
              </>
            )}
          </FormBody>
        </form>
      </Section>
    </>
  );
}
