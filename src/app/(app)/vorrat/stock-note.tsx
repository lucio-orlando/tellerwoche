"use client";

import { useRouter } from "next/navigation";
import { useI18n } from "@/i18n/client";
import { failureText } from "./pantry-data";
import { useStock } from "./stock-provider";
import { canPass, needsLogin } from "./stock-store";

/** Says of which foods something is not saved, or may not be, right above the navigation of a phone, until somebody has dealt with them. */
export function StockNote() {
  const i18n = useI18n();
  const { t } = i18n;
  const router = useRouter();
  const { failures, retry, dismiss } = useStock();
  const byText = Map.groupBy(failures, (failure) => failureText(failure, i18n));
  const close = () => {
    dismiss();
    // Then it is up to whoever is signed in now, and they need a page of their own.
    if (failures.some(({ error }) => error === "otherPerson")) router.refresh();
  };
  const button = "inline-flex min-h-11 items-center rounded-control text-left font-semibold text-enamel underline underline-offset-4";
  return (
    // Always there, so that screen readers notice what appears in it.
    <div
      role="alert"
      data-note={failures.length > 0 || undefined}
      className="pointer-events-none absolute inset-x-0 bottom-full grid justify-items-center px-3 pb-3 wide:fixed wide:bottom-0 wide:left-60 wide:pb-6"
    >
      {failures.length > 0 && (
        <div className="pointer-events-auto max-h-[50dvh] w-full max-w-md animate-rise overflow-y-auto rounded-control border-2 border-danger bg-surface px-4 pt-3 pb-1">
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
