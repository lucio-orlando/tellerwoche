"use client";

import { CloudOff, Hourglass, LogIn } from "lucide-react";
import { useSyncExternalStore } from "react";
import { useI18n } from "@/i18n/client";
import { plural } from "@/i18n/format";
import type { Refusal, ShoppingStore, Trouble } from "./shopping-store";

const ICONS = { slow: Hourglass, unreachable: CloudOff, signedOut: LogIn } satisfies Record<Trouble, unknown>;

/** Above the navigation: what is not saved yet and why, and which changes were refused. */
export function TroubleNote({ store }: { store: ShoppingStore }) {
  const { t, locale } = useI18n();
  const { trouble, unsaved, refusals } = useSyncExternalStore(store.subscribe, store.getState, store.getState);
  const texts = t.shopping.trouble;
  const Icon = trouble && ICONS[trouble];
  const button = "pointer-events-auto ml-auto min-h-11 shrink-0 rounded-control font-semibold underline underline-offset-4 outline-ground";
  // Together, so that a new reason of the server needs a text before anything is built.
  const reasons: Record<Refusal["reason"], string> = { ...t.errors, ...t.shopping.refusals };
  return (
    <>
      {/* So that the end of the page can be scrolled out from under it. */}
      {(trouble || refusals.length > 0) && <div className="h-36" />}
      <div className="pointer-events-none fixed inset-x-0 bottom-20 z-10 mb-[env(safe-area-inset-bottom)] grid justify-items-center gap-2 px-3 wide:bottom-6 wide:left-60">
        {/* Always there, so that screen readers notice what appears in them. */}
        <div role="alert" className="contents">
          {refusals.length > 0 && (
            <div className="grid max-h-[40dvh] w-full max-w-md animate-rise gap-1 overflow-y-auto rounded-control border-2 border-danger bg-surface px-4 pt-3 pb-1">
              {refusals.map(({ text, reason }, index) => (
                <p key={index}>
                  <strong lang="de">{text}</strong>: {reasons[reason]}
                </p>
              ))}
              <button type="button" onClick={store.dismiss} className={`${button} justify-self-end text-enamel outline-enamel`}>
                {t.actions.dismiss}
              </button>
            </div>
          )}
        </div>
        <div role="status" className="contents">
          {trouble && Icon && (
            <div className="flex w-full max-w-md animate-rise flex-wrap items-center justify-between gap-x-4 rounded-control bg-ink px-4 py-1.5 text-ground">
              <p className="flex min-w-0 grow basis-72 items-start gap-2.5 py-1">
                <Icon className="mt-0.5 size-5 shrink-0" aria-hidden="true" />
                <span>
                  <strong className="font-semibold">{texts[trouble]}</strong> {unsaved > 0 ? plural(texts.unsaved, unsaved, locale) : trouble === "unreachable" && texts.old}{" "}
                  {unsaved > 0 && trouble === "unreachable" && texts.keepOpen}
                </span>
              </p>
              {trouble === "unreachable" && (
                <button type="button" onClick={store.wake} className={button}>
                  {texts.retry}
                </button>
              )}
              {trouble === "signedOut" && (
                // What is not saved would be gone with this page.
                <a href="/login" {...(unsaved > 0 && { target: "_blank", rel: "noopener" })} className={`${button} flex items-center`}>
                  {unsaved > 0 ? t.login.newTab : t.actions.toLogin}
                </a>
              )}
            </div>
          )}
        </div>
      </div>
    </>
  );
}
