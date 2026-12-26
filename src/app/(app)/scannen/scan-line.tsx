"use client";

import { Check, ChevronDown, CircleAlert, CircleHelp, Hourglass, type LucideIcon, Tag, Undo2 } from "lucide-react";
import Link from "next/link";
import { type ReactNode, useEffect, useState } from "react";
import { useI18n } from "@/i18n/client";
import { fill } from "@/i18n/format";
import { Button, buttonClass } from "@/ui/button";
import { Stepper } from "@/ui/stepper";
import { useStock } from "../vorrat/stock-provider";
import { useScans } from "./scan-provider";
import { canDismiss, countOf, failureOf, isBusy, openAmong, type ScanEntry, type ScanStatus, statusOf } from "./scan-store";
import { detailsOf, titleOf, troubleOf } from "./scan-texts";

/** `Pantry` then puts the focus into its search. */
export const SEARCH_IN_STOCK = "/vorrat#suche";
export const lineId = (entryId: string) => `scan-${entryId}`;

const LOOKS: Record<ScanStatus, { Icon: LucideIcon; sign: string; card: string }> = {
  waiting: { Icon: Hourglass, sign: "text-muted", card: "border-rim bg-surface" },
  booked: { Icon: Check, sign: "text-success", card: "border-rim bg-surface" },
  takingBack: { Icon: Undo2, sign: "text-muted", card: "border-rim bg-surface" },
  takenBack: { Icon: Undo2, sign: "text-muted", card: "border-rim bg-surface" },
  open: { Icon: CircleHelp, sign: "text-enamel", card: "border-enamel bg-enamel-soft" },
  label: { Icon: Tag, sign: "text-enamel", card: "border-enamel bg-enamel-soft" },
  failed: { Icon: CircleAlert, sign: "text-danger", card: "border-danger bg-danger-soft" },
};

type ScanLineProps = {
  entry: ScanEntry;
  /** The latest one, which somebody reads with a package in the other hand, so it is large and has everything in sight. */
  isLatest?: boolean;
  /** In a list with others instead of on a card of its own. */
  isRow?: boolean;
  /** Somebody wants to say what it is. */
  onAssign: () => void;
};

/** One scan with everything that can be done about it. */
export function ScanLine({ entry, isLatest, isRow, onAssign }: ScanLineProps) {
  const i18n = useI18n();
  const { t } = i18n;
  const { answers } = useStock();
  const [isOpen, setIsOpen] = useState(false);
  const status = statusOf(entry);
  const { Icon, sign, card } = LOOKS[status];
  const title = titleOf(entry, t);
  const details = entry.booked && detailsOf(entry, answers.get(entry.booked.food.id), i18n);
  const isOpenStill = openAmong([entry]).length > 0;
  const isFoldable = status === "booked" && !isLatest;
  // Long names of strangers would fill the screen, and with large text the words would not fit.
  const size = isLatest && title.length <= 24 ? "text-lg @min-[15rem]:text-xl" : "text-lg";
  return (
    <li
      id={lineId(entry.id)}
      data-scan={entry.id}
      tabIndex={-1}
      className={`@container px-4 py-3 ${isRow ? "-outline-offset-4" : `rounded-card border-2 ${card}`} ${isLatest ? "animate-rise" : ""}`}
    >
      {/* With large text, the sign and the arrow share a row, and the name below has the full width for itself. */}
      <div className="flex flex-wrap items-start gap-x-3 gap-y-1">
        <Icon className={`mt-0.5 shrink-0 ${isLatest ? "size-7" : "size-6"} ${sign}`} strokeWidth={status === "booked" ? 3 : 2} aria-hidden="true" />
        <div className="order-last min-w-0 grow basis-full @min-[15rem]:order-none @min-[15rem]:basis-0">
          <h3 className={`font-bold [font-stretch:80%] ${size} ${status === "takenBack" ? "text-muted line-through" : ""}`}>{title}</h3>
          {!details && !isOpenStill && (
            <p className={`text-muted ${isLatest ? "text-lg" : ""}`}>{status === "takingBack" ? t.scan.takingBack : t.scan.waiting} …</p>
          )}
          {details && (
            <p className={isLatest ? "text-lg" : ""}>
              {details.amount && <strong className="font-semibold">{withoutBreaks(details.amount)}, </strong>}
              {withoutBreaks(details.effect)}
            </p>
          )}
          {details?.food && (
            <p className="text-sm text-muted">
              <FoodName text={t.scan.countsAs} food={details.food} />
            </p>
          )}
          {isOpenStill && <p className="text-pretty">{troubleOf(entry, i18n)}</p>}
        </div>
        {isFoldable && (
          <button
            type="button"
            aria-expanded={isOpen}
            aria-label={fill(t.scan.act, { action: t.scan.change, name: title })}
            onClick={() => setIsOpen(!isOpen)}
            className="group -my-1 -mr-2 ml-auto grid size-12 shrink-0 place-items-center rounded-control text-enamel hover:bg-enamel-soft"
          >
            <ChevronDown className="size-6 transition-transform group-aria-expanded:rotate-180" aria-hidden="true" />
          </button>
        )}
      </div>
      {status === "booked" && (isLatest || isOpen) && <Change entry={entry} name={title} />}
      {isOpenStill && <Solve entry={entry} status={status} name={title} onAssign={onAssign} />}
    </li>
  );
}

/** A number stays on the same line as its unit. */
const withoutBreaks = (text: string) => text.replace(/(\d) (?=k?g\b|×)|(×) /g, "$1$2\u00a0");

/** The name of a food is German in every language. */
function FoodName({ text, food }: { text: string; food: string }) {
  const [before, after] = text.split("{food}");
  return (
    <>
      {before}
      <span lang="de">{food}</span>
      {after}
    </>
  );
}

const Actions = ({ children }: { children: ReactNode }) => <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2">{children}</div>;

const QUIET = "inline-flex min-h-11 items-center rounded-control px-1 text-left font-semibold text-enamel underline underline-offset-4";

function Change({ entry, name }: { entry: ScanEntry; name: string }) {
  const { t } = useI18n();
  const { store } = useScans();
  const count = countOf(entry);
  const act = (action: string) => fill(t.scan.act, { action, name });
  return (
    <Actions>
      <Stepper
        isQuiet
        less={act(t.scan.less)}
        more={act(t.scan.more)}
        value={String(count)}
        onLess={count > 1 ? () => store.less(entry.id) : undefined}
        onMore={() => store.more(entry.id)}
      />
      <button type="button" aria-label={act(t.scan.takeBack)} onClick={() => store.takeBack(entry.id)} className={QUIET}>
        {t.scan.takeBack}
      </button>
    </Actions>
  );
}

type SolveProps = { entry: ScanEntry; status: ScanStatus; name: string; onAssign: () => void };

/** The one thing to do is a button, and whatever else is possible stays quiet beside it. */
function Solve({ entry, status, name, onAssign }: SolveProps) {
  const { t } = useI18n();
  const { store } = useScans();
  const canAskAgain = useIsPast(entry.askAgain?.isByItself === false ? entry.askAgain.at : null);
  const act = (action: string) => fill(t.scan.act, { action, name });
  const failure = failureOf(entry);
  const error = failure?.error;
  const isRefused = error === "refused" || error === "conflict" || error === "notFound";
  // Then nothing is left out, and the packages stay as they are.
  const isOnlyRead = status === "label" || (failure?.during === "takingBack" && entry.booked !== null);
  const quiet = (text: string, onClick: () => void) => (
    <button type="button" aria-label={act(text)} onClick={onClick} className={QUIET}>
      {text}
    </button>
  );
  return (
    <Actions>
      {status === "label" && (
        <Link href={SEARCH_IN_STOCK} className={buttonClass()}>
          {t.scan.findInStock}
        </Link>
      )}
      {status === "open" && (
        <Button aria-label={act(entry.missing!.result === "needs_weight" ? t.scan.addWeight : t.scan.assign)} onClick={onAssign}>
          {entry.missing!.result === "needs_weight" ? t.scan.addWeight : t.scan.assign}
        </Button>
      )}
      {status === "open" && canAskAgain && quiet(t.scan.askAgain, () => store.retry(entry.id))}
      {status === "failed" && !isRefused && (
        <Button aria-label={act(t.plan.tryAgain)} onClick={() => store.retry(entry.id)}>
          {t.plan.tryAgain}
        </Button>
      )}
      {(error === "signedOut" || error === "otherPerson") && (
        <a href="/login" target="_blank" rel="noopener" className={QUIET}>
          {t.login.newTab}
        </a>
      )}
      {!isBusy(entry) &&
        canDismiss(entry) &&
        quiet(isOnlyRead ? t.actions.dismiss : t.scan.leaveOut, () => store.dismiss(entry.id))}
    </Actions>
  );
}

/** Whether this time has come, and draws the component again when it does. */
function useIsPast(at: number | null): boolean {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (at === null || at <= now) return;
    const timer = setTimeout(() => setNow(Date.now()), at - Date.now());
    return () => clearTimeout(timer);
  }, [at, now]);
  return at !== null && at <= now;
}
