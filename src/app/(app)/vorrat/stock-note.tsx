"use client";

import { CircleAlert } from "lucide-react";
import { useSyncExternalStore } from "react";
import { useLookAgain } from "@/client/use-look-again";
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
  const lookAgain = useLookAgain();
  const { failures: all, retry, dismiss } = useStock();
  const shopping = useShoppingStore();
  const { trouble } = useSyncExternalStore(shopping.subscribe, shopping.getState, shopping.getState);
  // Without a connection, `TroubleNote` counts those that got no answer.
  const failures = trouble === "unreachable" ? all.filter((failure) => !isLost(failure)) : all;
  const byText = Map.groupBy(failures, (failure) => failureText(failure, i18n));
  const close = () => {
    dismiss();
    // Somebody else is signed in now, and needs a page of their own.
    if (failures.some(({ error }) => error === "otherPerson")) lookAgain();
  };
  const button = "inline-flex min-h-11 items-center rounded-full text-left font-semibold underline underline-offset-4 outline-ground";
  return (
    <div role="alert" className={NOTE_REGION}>
      {failures.length > 0 && (
        <div className={`${NOTE} w-full max-w-md px-5 pt-3 pb-1 @max-[15rem]:px-4 @max-[15rem]:text-sm`}>
          {[...byText].map(([text, group]) => (
            <p key={text} className="flex items-start gap-2.5">
              <CircleAlert className="mt-0.5 size-5 shrink-0 @max-[15rem]:hidden" aria-hidden="true" />
              <span className="min-w-0 text-pretty">
                <strong lang="de" className="font-semibold">
                  {group.map(({ food }) => food.name).join(", ")}
                </strong>
                : {text}
              </span>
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
