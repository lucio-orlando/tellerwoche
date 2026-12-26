"use client";

import { useRouter } from "next/navigation";
import { useSyncExternalStore } from "react";
import { useI18n } from "@/i18n/client";
import { NOTE, NOTE_REGION } from "@/ui/notes";
import { useShoppingStore } from "../einkauf/shopping-provider";
import { failureText } from "./pantry-data";
import { useStock } from "./stock-provider";
import { canPass, isLost, needsLogin } from "./stock-store";

/** One of the `Notes`: says of which foods something is not saved, or may not be, until somebody has dealt with them. */
export function StockNote() {
  const i18n = useI18n();
  const { t } = i18n;
  const router = useRouter();
  const { failures: all, retry, dismiss } = useStock();
  const shopping = useShoppingStore();
  const { trouble } = useSyncExternalStore(shopping.subscribe, shopping.getState, shopping.getState);
  // Without a connection, `TroubleNote` counts those that got no answer.
  const failures = trouble === "unreachable" ? all.filter((failure) => !isLost(failure)) : all;
  const byText = Map.groupBy(failures, (failure) => failureText(failure, i18n));
  const close = () => {
    dismiss();
    // Then it is up to whoever is signed in now, and they need a page of their own.
    if (failures.some(({ error }) => error === "otherPerson")) router.refresh();
  };
  const button = "inline-flex min-h-11 items-center rounded-control text-left font-semibold text-enamel underline underline-offset-4";
  return (
    <div role="alert" className={NOTE_REGION}>
      {failures.length > 0 && (
        <div className={`${NOTE} w-full max-w-md border-2 border-danger bg-surface px-4 pt-3 pb-1 @max-[15rem]:px-3 @max-[15rem]:text-sm`}>
          {[...byText].map(([text, group]) => (
            <p key={text} className="text-pretty">
              <strong lang="de" className="font-semibold">
                {group.map(({ food }) => food.name).join(", ")}
              </strong>
              : {text}
            </p>
          ))}
          <div className="flex flex-wrap items-center gap-x-5">
            {failures.some(({ error }) => needsLogin(error)) && (
              <a href="/login" target="_blank" rel="noopener" className={button}>
                {t.login.newTab}
              </a>
            )}
            {failures.some(canPass) && (
              <button type="button" onClick={retry} className={button}>
                {t.plan.tryAgain}
              </button>
            )}
            <button type="button" onClick={close} className={`${button} ml-auto`}>
              {t.actions.dismiss}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
