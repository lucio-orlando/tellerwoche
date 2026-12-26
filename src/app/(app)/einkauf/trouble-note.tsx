"use client";

import { CloudOff, Hourglass, LogIn, UserRound } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { useSyncExternalStore } from "react";
import { useI18n } from "@/i18n/client";
import { fill, plural } from "@/i18n/format";
import { useShoppingStore } from "./shopping-provider";
import type { Refusal, Trouble } from "./shopping-store";
import { amountText, NO_BREAK } from "./texts";

const ICONS = { slow: Hourglass, unreachable: CloudOff, signedOut: LogIn, otherPerson: UserRound } satisfies Record<Trouble, unknown>;

/** Stands right above the navigation of a phone, and says what is not saved yet and why, and which changes were refused. */
export function TroubleNote() {
  const store = useShoppingStore();
  const i18n = useI18n();
  const { t, locale } = i18n;
  const router = useRouter();
  const path = usePathname();
  const { trouble, unsaved, refusals } = useSyncExternalStore(store.subscribe, store.getState, store.getState);
  const texts = t.shopping.trouble;
  const Icon = trouble && ICONS[trouble];
  const button = "ml-auto min-h-11 shrink-0 rounded-control font-semibold underline underline-offset-4 outline-ground";
  // Together, so that a new reason of the server needs a text before anything is built.
  const reasons: Record<Refusal["reason"], string> = { ...t.errors, ...t.shopping.refusals };
  const why = ({ reason, booked }: Refusal) =>
    booked?.settled?.by && booked.grams !== null
      ? fill(t.shopping.alreadyBy, { name: booked.settled.by, amount: amountText(booked.grams, booked.portions, i18n) })
      : reasons[reason];
  const change = (id: string) => {
    store.dismiss();
    store.open(id);
    if (path !== "/einkauf") router.push("/einkauf");
  };
  return (
    <div
      data-note={trouble || refusals.length > 0 || undefined}
      className="@container pointer-events-none absolute inset-x-0 bottom-full grid max-h-[50dvh] justify-items-center gap-2 overflow-y-auto px-3 pb-3 wide:fixed wide:bottom-0 wide:left-60 wide:pb-6"
    >
      {/* Always there, so that screen readers notice what appears in them. */}
      <div role="alert" className="contents">
        {refusals.length > 0 && (
          <div className="pointer-events-auto grid w-full max-w-md animate-rise gap-1 rounded-control border-2 border-danger bg-surface px-4 pt-3 pb-1">
            {refusals.map((refusal, index) => (
              <div key={index} className="flex flex-wrap items-center gap-x-4">
                <p className="grow basis-60">
                  <strong lang="de" className="block">
                    {refusal.text}
                  </strong>
                  {why(refusal)}
                </p>
                {refusal.booked && (
                  <button type="button" onClick={() => change(refusal.booked!.id)} className={`${button} text-enamel outline-enamel`}>
                    {t.shopping.changeAmount}
                  </button>
                )}
              </div>
            ))}
            <button type="button" onClick={store.dismiss} className={`${button} justify-self-end text-enamel outline-enamel`}>
              {t.actions.dismiss}
            </button>
          </div>
        )}
      </div>
      <div role="status" className="contents">
        {trouble && Icon && (
          <div className="pointer-events-auto flex w-full max-w-md animate-rise flex-wrap items-center justify-between gap-x-4 rounded-control bg-ink px-4 py-1.5 text-ground @max-[15rem]:px-3 @max-[15rem]:py-0.5 @max-[15rem]:text-sm">
            <p className="flex min-w-0 grow basis-72 items-start gap-2.5 py-1">
              <Icon className="mt-0.5 size-5 shrink-0 @max-[15rem]:hidden" aria-hidden="true" />
              <span>
                <strong className="font-semibold">{texts[trouble]}</strong>{" "}
                <span className="@max-[15rem]:hidden">
                  {unsaved > 0 && plural(texts.unsaved, unsaved, locale).replace(" ", NO_BREAK)}{" "}
                  {trouble === "unreachable" && (unsaved > 0 ? texts.keepOpen : texts.old)}
                </span>
                {/* With large text, the sentences would leave little of the list. */}
                {unsaved > 0 && <span className="@min-[15rem]:hidden">{fill(texts.unsavedShort, { count: unsaved })}</span>}
              </span>
            </p>
            {trouble === "unreachable" && (
              <button type="button" onClick={store.wake} className={button}>
                {texts.retry}
              </button>
            )}
            {trouble === "otherPerson" && unsaved === 0 && (
              <button type="button" onClick={() => location.reload()} className={button}>
                {texts.reload}
              </button>
            )}
            {(trouble === "signedOut" || (trouble === "otherPerson" && unsaved > 0)) && (
              // What is not saved would be gone with this page.
              <a href="/login" {...(unsaved > 0 && { target: "_blank", rel: "noopener" })} className={`${button} flex items-center`}>
                {unsaved > 0 ? t.login.newTab : t.actions.toLogin}
              </a>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
