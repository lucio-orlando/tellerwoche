"use client";

import { useI18n } from "@/i18n/client";
import type { ErrorCode } from "@/messages";
import { useStock } from "./stock-provider";
import { canPass } from "./stock-store";

/** Says which taps are not saved, right above the navigation of a phone, until somebody has dealt with them. */
export function StockNote() {
  const { t } = useI18n();
  const { failures, retry, dismiss } = useStock();
  const reasons: Partial<Record<ErrorCode, string>> = { noConnection: t.stock.maybeUnsaved, signedOut: t.stock.signedOut };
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
          {[...Map.groupBy(failures, ({ error }) => error)].map(([error, group]) => (
            <p key={error} className="text-pretty">
              <strong lang="de" className="font-semibold">
                {group.map(({ food }) => food.name).join(", ")}
              </strong>
              : {reasons[error] ?? t.errors[error]}
            </p>
          ))}
          <div className="flex flex-wrap items-center gap-x-5">
            {failures.some(({ error }) => error === "signedOut") && (
              <a href="/login" target="_blank" rel="noopener" className={button}>
                {t.login.newTab}
              </a>
            )}
            {failures.some(canPass) && (
              <button type="button" onClick={retry} className={button}>
                {t.plan.tryAgain}
              </button>
            )}
            <button type="button" onClick={dismiss} className={`${button} ml-auto`}>
              {t.actions.dismiss}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
