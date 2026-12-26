"use client";

import { useState } from "react";
import { AnswerButton } from "@/forms/action-button";
import type { FormAction } from "@/forms/form-state";
import { useAction } from "@/forms/use-action";
import { useI18n } from "@/i18n/client";
import { CopyButton } from "@/ui/copy-button";
import { Dialog } from "@/ui/dialog";
import { ShareButton } from "@/ui/share-button";
import { TextField } from "@/ui/text-field";
import type { LinkState } from "./actions";

type LinkButtonProps = {
  action: FormAction<LinkState>;
  fields?: Record<string, string>;
  label: string;
  /** Of the dialog that shows the link. */
  title: string;
  text: string;
};

/** Creates a link and shows it once. */
export function LinkButton({ action, fields, label, title, text }: LinkButtonProps) {
  const { t } = useI18n();
  const [state, create, pending, isLate] = useAction(action, {}, { isOnce: true });
  const [seen, setSeen] = useState<LinkState>();
  const { url = "" } = state;
  return (
    <>
      <AnswerButton state={state} pending={pending} isLate={isLate} onPress={() => create(fields)} label={label} />
      <Dialog open={url !== "" && state !== seen} onOpenChange={() => setSeen(state)} title={title} text={text}>
        <TextField label={t.link.label} value={url} readOnly onFocus={(event) => event.target.select()} />
        <ShareButton url={url} />
        <CopyButton text={url} />
      </Dialog>
    </>
  );
}
