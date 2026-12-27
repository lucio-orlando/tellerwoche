"use client";

import { CircleAlert, CloudOff, Hourglass, LogIn, UserRound } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { useSyncExternalStore } from "react";
import { useI18n } from "@/i18n/client";
import { fill, plural } from "@/i18n/format";
import { NOTE, NOTE_REGION } from "@/ui/notes";
import { useScans } from "../scannen/scan-provider";
import { waitingAmong } from "../scannen/scan-store";
import { useStock } from "../vorrat/stock-provider";
import { countWaiting } from "../vorrat/stock-store";
import { useShoppingStore } from "./shopping-provider";
import type { Refusal, Trouble } from "./shopping-store";
import { amountText, NO_BREAK } from "./texts";

const ICONS = { slow: Hourglass, unreachable: CloudOff, signedOut: LogIn, otherPerson: UserRound } satisfies Record<Trouble, unknown>;

/**
 * One of the `Notes`: says what is not saved yet and why, and which changes were refused. Without a connection, it
 * speaks for the stock and the scans as well, so that one thing is told once.
 */
export function TroubleNote() {
  const store = useShoppingStore();
  const i18n = useI18n();
  const { t, locale } = i18n;
  const router = useRouter();
  const path = usePathname();
  const { trouble, unsaved, refusals } = useSyncExternalStore(store.subscribe, store.getState, store.getState);
  const stock = useStock();
  const scans = useScans();
  const isOffline = trouble === "unreachable";
  const isOnList = path === "/einkauf";
  const waiting = unsaved + (isOffline ? countWaiting(stock) + waitingAmong(scans.entries).length : 0);
  const texts = t.shopping.trouble;
  const Icon = trouble && ICONS[trouble];
  const button = "ml-auto min-h-11 shrink-0 rounded-full font-semibold underline underline-offset-4 outline-ground";
  // Together, so that a new reason of the server needs a text before anything is built.
  const reasons: Record<Refusal["reason"], string> = { ...t.errors, ...t.shopping.refusals };
  const why = ({ reason, booked, isCorrection }: Refusal) => {
    if (!booked || booked.grams === null) return reasons[reason];
    const amount = amountText(booked.grams, booked.portions, i18n);
    // Whoever has ticked it need not know this amount.
    if (isCorrection || booked.isCorrected) return fill(t.shopping.changedMeanwhile, { amount });
    return booked.settled?.by ? fill(t.shopping.alreadyBy, { name: booked.settled.by, amount }) : reasons[reason];
  };
  // A tick and its corrections can all be refused for one reason, which is told once.
  const told = refusals.filter((one, i) => refusals.findIndex(({ text, reason }) => text === one.text && reason === one.reason) === i);
  const retry = () => {
    store.wake();
    stock.retry();
    scans.store.retryLost();
  };
  const change = (id: string) => {
    store.dismiss();
    store.open(id);
    if (!isOnList) router.push("/einkauf");
  };
  return (
    <>
      <div role="alert" className={NOTE_REGION}>
        {told.length > 0 && (
          <div className={`${NOTE} grid w-full max-w-md gap-1 px-5 pt-3 pb-1`}>
            {told.map((refusal, index) => (
              <div key={index} className="flex flex-wrap items-center gap-x-4">
                <p className="flex min-w-0 grow basis-60 items-start gap-2.5">
                  <CircleAlert className="mt-0.5 size-5 shrink-0 @max-[15rem]:hidden" aria-hidden="true" />
                  <span className="min-w-0">
                    <strong lang="de" className="block">
                      {refusal.text}
                    </strong>
                    {why(refusal)}
                  </span>
                </p>
                {refusal.booked && (
                  <button type="button" onClick={() => change(refusal.booked!.id)} className={button}>
                    {t.shopping.changeAmount}
                  </button>
                )}
              </div>
            ))}
            <button type="button" onClick={store.dismiss} className={`${button} justify-self-end`}>
              {t.actions.dismiss}
            </button>
          </div>
        )}
      </div>
      <div role="status" className={NOTE_REGION}>
        {trouble && Icon && (
          <div className={`${NOTE} flex w-full max-w-md flex-wrap items-center justify-between gap-x-4 px-5 py-1.5 @max-[15rem]:px-4 @max-[15rem]:py-0.5 @max-[15rem]:text-sm`}>
            <p className={`flex min-w-0 grow ${isOffline ? "basis-40" : "basis-72"} items-start gap-2.5 py-1 @max-[15rem]:pb-0`}>
              <Icon className="mt-0.5 size-5 shrink-0 @max-[15rem]:hidden" aria-hidden="true" />
              <span>
                <strong className="font-semibold">{texts[trouble]}</strong>{" "}
                <span className="@max-[15rem]:hidden">
                  {waiting > 0 && plural(isOffline ? texts.waiting : texts.unsaved, waiting, locale).replace(" ", NO_BREAK)}{" "}
                  {/* Only the list goes on by itself, the stock and the scans do not always. */}
                  {isOffline && isOnList && (waiting === 0 ? texts.old : waiting === unsaved && texts.keepOpen)}
                </span>
                {/* With large text, the sentences would leave little of the list. */}
                {waiting > 0 && <span className="@min-[15rem]:hidden">{fill(texts.unsavedShort, { count: waiting })}</span>}
              </span>
            </p>
            {isOffline && (
              <button type="button" onClick={retry} className={`${button} @max-[15rem]:min-h-[max(44px,2.25rem)]`}>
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
    </>
  );
}
