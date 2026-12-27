"use client";

import { Check, ChevronDown, CircleAlert, CircleHelp, Hourglass, type LucideIcon, Tag, Undo2 } from "lucide-react";
import Link from "next/link";
import { type ReactNode, useEffect, useState } from "react";
import { useI18n } from "@/i18n/client";
import { fill } from "@/i18n/format";
import { AfterWord, BeforeIcons } from "@/ui/after-word";
import { Button, buttonClass } from "@/ui/button";
import { FilledText } from "@/ui/filled-text";
import { Stepper } from "@/ui/stepper";
import { textLinkClass } from "@/ui/text-link";
import { withoutBreaks } from "../vorrat/pantry-data";
import { useStock } from "../vorrat/stock-provider";
import { useScans } from "./scan-provider";
import { canDismiss, countOf, failureOf, isBusy, openAmong, type ScanEntry, type ScanStatus, statusOf } from "./scan-store";
import { detailsOf, titleOf, troubleOf } from "./scan-texts";

/** `Pantry` then puts the focus into its search. */
export const SEARCH_IN_STOCK = "/vorrat#suche";
export const lineId = (entryId: string) => `scan-${entryId}`;

const LOOKS: Record<ScanStatus, { Icon: LucideIcon; sign: string }> = {
  waiting: { Icon: Hourglass, sign: "text-muted" },
  booked: { Icon: Check, sign: "text-ink" },
  takingBack: { Icon: Undo2, sign: "text-muted" },
  takenBack: { Icon: Undo2, sign: "text-muted" },
  open: { Icon: CircleHelp, sign: "text-ink" },
  label: { Icon: Tag, sign: "text-ink" },
  failed: { Icon: CircleAlert, sign: "text-danger" },
};

type ScanLineProps = {
  entry: ScanEntry;
  /** The latest one, which somebody reads with a package in the other hand, so it is large and has everything in sight. */
  isLatest?: boolean;
  /** Somebody wants to say what it is. */
  onAssign: () => void;
};

/** One scan with everything that can be done about it. */
export function ScanLine({ entry, isLatest, onAssign }: ScanLineProps) {
  const i18n = useI18n();
  const { t } = i18n;
  const { answers } = useStock();
  const [isOpen, setIsOpen] = useState(false);
  const status = statusOf(entry);
  const { Icon, sign } = LOOKS[status];
  const title = titleOf(entry, t);
  const details = entry.booked && detailsOf(entry, answers.get(entry.booked.food.id), i18n);
  const isOpenStill = openAmong([entry]).length > 0;
  const isFoldable = status === "booked" && !isLatest;
  // Foods have German names in every language. In which one strangers or the household have named a product, nobody
  // knows, and the hyphens of another one would be wrong.
  const isNameOfFood = entry.booked !== null && entry.booked.product.name === entry.booked.food.name;
  // Long names of strangers would fill the screen, and with large text the words would not fit.
  const size = isLatest && title.length <= 24 ? "text-lg @min-[15rem]:text-step" : "text-row";
  return (
    <li
      id={lineId(entry.id)}
      data-scan={entry.id}
      tabIndex={-1}
      className={`@container px-4 py-3 -outline-offset-4 wide:px-5 ${isLatest ? "animate-rise" : ""}`}
    >
      {/* With large text, the name goes below the sign and has the full width for itself. */}
      <div className="flex flex-wrap items-start gap-x-3 gap-y-1">
        <Icon className={`mt-0.5 shrink-0 ${isLatest ? "size-7" : "size-6"} ${sign}`} strokeWidth={status === "booked" ? 3 : 2} aria-hidden="true" />
        <div className={`relative min-w-0 grow ${isFoldable ? "group basis-40" : "order-last basis-full @min-[15rem]:order-none @min-[15rem]:basis-0"}`}>
          {/* As a heading is a block, the browser would close it with an invisible sign for its direction, also within a line. Some would no longer hyphenate the word before it. */}
          <h3
            lang={isNameOfFood ? "de" : undefined}
            className={`font-bold ${size} ${isFoldable ? "inline [unicode-bidi:normal]" : ""} ${isNameOfFood ? "hyphens-auto" : ""} ${status === "takenBack" ? "text-muted line-through" : ""}`}
          >
            <BeforeIcons count={isFoldable ? 1 : 0}>{title}</BeforeIcons>
          </h3>
          {isFoldable && (
            <AfterWord count={1}>
              <ChevronDown className={`ml-0.5 inline size-5 transition-transform group-hover:text-ink ${isOpen ? "rotate-180" : ""}`} aria-hidden="true" />
            </AfterWord>
          )}
          {!details && !isOpenStill && (
            <p className={`text-muted ${isLatest ? "text-row" : ""}`}>{status === "takingBack" ? t.scan.takingBack : t.scan.waiting} …</p>
          )}
          {details && (
            <p className={isLatest ? "text-row" : ""}>
              {details.amount && <strong className="font-semibold">{withoutBreaks(details.amount)}, </strong>}
              {withoutBreaks(details.effect)}
            </p>
          )}
          {details?.food && (
            <p className="text-sm text-muted">
              <FilledText text={t.scan.countsAs} name="food">
                <span lang="de">{details.food}</span>
              </FilledText>
            </p>
          )}
          {isOpenStill && <p className="text-pretty">{troubleOf(entry, i18n)}</p>}
          {isFoldable && (
            // Over all of the text, whose first line would be too low for a finger.
            <button
              type="button"
              aria-expanded={isOpen}
              aria-label={fill(t.scan.act, { action: t.scan.change, name: title })}
              onClick={() => setIsOpen(!isOpen)}
              className="absolute -inset-1.5 rounded-field"
            />
          )}
        </div>
        {isFoldable && (
          // Beside the text or, without room for both, below it.
          <div className="mt-1 ml-auto @min-[21.25rem]:-my-1">
            <Count entry={entry} name={title} />
          </div>
        )}
      </div>
      {status === "booked" && (isLatest || isOpen) && (
        <div className={isLatest ? "" : "@min-[15rem]:pl-8"}>
          <Actions>
            {isLatest && <Count entry={entry} name={title} />}
            <TakeBack entry={entry} name={title} />
          </Actions>
        </div>
      )}
      {isOpenStill && <Solve entry={entry} status={status} name={title} onAssign={onAssign} />}
    </li>
  );
}

const Actions = ({ children }: { children: ReactNode }) => <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2">{children}</div>;

type OneLineProps = { entry: ScanEntry; name: string };

/** One package more or less. The last one is only taken back on purpose. */
function Count({ entry, name }: OneLineProps) {
  const { t } = useI18n();
  const { store } = useScans();
  const count = countOf(entry);
  return (
    <Stepper
      isQuiet
      less={fill(t.scan.act, { action: t.scan.less, name })}
      more={fill(t.scan.act, { action: t.scan.more, name })}
      value={String(count)}
      onLess={count > 1 ? () => store.less(entry.id) : undefined}
      onMore={() => store.more(entry.id)}
    />
  );
}

function TakeBack({ entry, name }: OneLineProps) {
  const { t } = useI18n();
  const { store } = useScans();
  return (
    <button type="button" aria-label={fill(t.scan.act, { action: t.scan.takeBack, name })} onClick={() => store.takeBack(entry.id)} className={textLinkClass}>
      {t.scan.takeBack}
    </button>
  );
}

type SolveProps = { entry: ScanEntry; status: ScanStatus; name: string; onAssign: () => void };

/** The one thing to do is a button, though not the main one of the page, and whatever else is possible is only a word beside it. */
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
    <button type="button" aria-label={act(text)} onClick={onClick} className={textLinkClass}>
      {text}
    </button>
  );
  return (
    <Actions>
      {status === "label" && (
        <Link href={SEARCH_IN_STOCK} className={buttonClass("secondary")}>
          {t.scan.findInStock}
        </Link>
      )}
      {status === "open" && (
        <Button variant="secondary" aria-label={act(entry.missing!.result === "needs_weight" ? t.scan.addWeight : t.scan.assign)} onClick={onAssign}>
          {entry.missing!.result === "needs_weight" ? t.scan.addWeight : t.scan.assign}
        </Button>
      )}
      {status === "open" && canAskAgain && quiet(t.scan.askAgain, () => store.retry(entry.id))}
      {status === "failed" && !isRefused && (
        <Button variant="secondary" aria-label={act(t.plan.tryAgain)} onClick={() => store.retry(entry.id)}>
          {t.plan.tryAgain}
        </Button>
      )}
      {(error === "signedOut" || error === "otherPerson") && (
        <a href="/login" target="_blank" rel="noopener" className={textLinkClass}>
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
