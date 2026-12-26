"use client";

import { type FormEvent, useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { FormState } from "@/forms/form-state";
import { useAction } from "@/forms/use-action";
import { useI18n } from "@/i18n/client";
import { plural } from "@/i18n/format";
import { ConfirmDialog } from "@/ui/confirm-dialog";
import { FormMessage } from "@/ui/form-message";
import { PendingButton } from "@/ui/pending-button";
import { signOutAction } from "../actions";
import { useShoppingStore } from "../einkauf/shopping-provider";

/** Asks first if there are ticks that would be lost. */
export function SignOut() {
  const { t, locale } = useI18n();
  const store = useShoppingStore();
  const { unsaved } = useSyncExternalStore(store.subscribe, store.getState, store.getState);
  const [isAsking, setIsAsking] = useState(false);
  const [state, signOut, isBusy] = useAction<FormState>(async () => {
    await signOutAction();
    return {};
  }, {});
  const texts = t.shopping.leaving;

  // Not before it has worked. Without a connection, nobody is signed out, and the ticks can still be saved.
  const isGivingUp = useRef(false);
  useEffect(() => {
    if (state.error) isGivingUp.current = false;
  }, [state]);
  useEffect(() => () => {
    if (isGivingUp.current) store.stop();
  }, [store]);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (isBusy) return;
    if (unsaved === 0) return signOut();
    setIsAsking(true);
    store.wake();
  };
  const signOutAnyway = () => {
    isGivingUp.current = true;
    signOut();
  };
  return (
    <form action={signOutAction} onSubmit={submit} className="grid gap-3">
      {state.error && !isBusy && <FormMessage tone="error">{t.errors[state.error]}</FormMessage>}
      <PendingButton type="submit" variant="secondary" pending={isBusy}>
        {t.actions.signOut}
      </PendingButton>
      <ConfirmDialog
        open={isAsking && unsaved > 0}
        onOpenChange={setIsAsking}
        title={plural(texts.title, unsaved, locale)}
        text={texts.text}
        confirm={texts.confirm}
        cancel={texts.wait}
        tone="danger"
        onConfirm={signOutAnyway}
      />
    </form>
  );
}
