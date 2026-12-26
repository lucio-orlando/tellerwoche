"use client";

import Link from "next/link";
import { type FocusEvent, type MouseEvent, useEffect, useRef, useState } from "react";
import { Scanner } from "@/client/scanner/scanner";
import { useComingBack } from "@/client/use-fresh-page";
import { useI18n } from "@/i18n/client";
import { fill } from "@/i18n/format";
import { Button } from "@/ui/button";
import { ListHeading } from "@/ui/list-heading";
import { List } from "@/ui/list";
import { ProductCredit } from "@/ui/product-credit";
import { useStock } from "../vorrat/stock-provider";
import { LinkSheet } from "./link-sheet";
import { ScanLine, lineId } from "./scan-line";
import { useScans } from "./scan-provider";
import { canPass, failureOf, openAmong, type ScanEntry } from "./scan-store";
import { useAnnouncements } from "./use-announcements";

/** So long after a line has come in, a finger was still meant for the one that stood there before. */
const MOVING_MS = 500;

/** Packages into the stock, one after the other. Only what the app does not know needs a word. */
export function ScanScreen() {
  const { t } = useI18n();
  const { entries, store } = useScans();
  const announcements = useAnnouncements();
  const [assigning, setAssigning] = useState<string | null>(null);
  // The package can be booked while its sheet is open, which then closes by itself.
  const assigned = entries.find(({ id, missing }) => id === assigning && missing) ?? null;
  const keepFocus = useKeptFocus(entries, assigned !== null);
  const cameInAt = useRef(-MOVING_MS);
  useEffect(() => store.tidy(), [store]);
  const { boughtAt } = useStock();
  // Whoever has undone something and comes here faster than that is saved needs the answer from after it.
  useEffect(() => void store.check(), [store, boughtAt]);
  useComingBack(store.check);

  const ignoreMistaps = (event: MouseEvent) => {
    // A key has no finger that could be too late.
    if (event.detail === 0 || performance.now() - cameInAt.current > MOVING_MS) return;
    event.preventDefault();
    event.stopPropagation();
  };
  const add = (code: string, isTyped: boolean) => {
    if (!isTyped) cameInAt.current = performance.now();
    store.add(code);
  };
  const [latest, ...earlier] = entries;
  const open = openAmong(earlier);
  const done = earlier.filter((entry) => !open.includes(entry));
  const lost = entries.filter((entry) => canPass(failureOf(entry)?.error));
  const line = (entry: ScanEntry) => <ScanLine key={entry.id} entry={entry} onAssign={() => setAssigning(entry.id)} />;
  return (
    <div onFocus={keepFocus} className="grid grid-cols-[minmax(0,1fr)] items-start gap-6 wide:grid-cols-2 wide:gap-8">
      <Scanner onCode={add} onShopLabel={store.addLabel} isPaused={assigned !== null}>
        {latest && (
          <section aria-labelledby="latest-scan" onClickCapture={ignoreMistaps}>
            <h2 id="latest-scan" className="sr-only">
              {t.scan.latest}
            </h2>
            <ul>
              <ScanLine key={latest.id} entry={latest} isLatest onAssign={() => setAssigning(latest.id)} />
            </ul>
          </section>
        )}
      </Scanner>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-6" onClickCapture={ignoreMistaps}>
        {!latest && <p className="text-muted">{t.scan.empty}</p>}
        {open.length > 0 && (
          <section aria-labelledby="open-scans">
            <ListHeading id="open-scans">{fill(t.scan.open, { count: openAmong(entries).length })}</ListHeading>
            {lost.length > 1 && (
              <div className="mb-3 grid">
                <Button variant="secondary" onClick={() => lost.forEach(({ id }) => store.retry(id))}>
                  {t.scan.retryAll}
                </Button>
              </div>
            )}
            <ul className="grid gap-3">{open.map(line)}</ul>
          </section>
        )}
        {done.length > 0 && (
          <section aria-labelledby="scans">
            <ListHeading id="scans">{t.scan.list}</ListHeading>
            <List>
              {done.map((entry) => (
                <ScanLine key={entry.id} entry={entry} isRow onAssign={() => setAssigning(entry.id)} />
              ))}
            </List>
          </section>
        )}
        <div>
          <Link href="/einstellungen/produkte" className="inline-flex min-h-11 items-center font-semibold text-enamel underline underline-offset-4">
            {t.products.title}
          </Link>
          <ProductCredit text={t.productSource.text} />
        </div>
      </div>
      <LinkSheet entry={assigned} onClose={() => setAssigning(null)} />
      <div role="status" aria-atomic="false" className="sr-only">
        {announcements.map(({ id, text }) => (
          <p key={id}>{text}</p>
        ))}
      </div>
    </div>
  );
}

/** Lines move and their buttons go. Whoever uses a keyboard then stays at the same line. */
function useKeptFocus(entries: readonly ScanEntry[], isSheetOpen: boolean) {
  const last = useRef<string | null>(null);
  useEffect(() => {
    if (isSheetOpen || !last.current) return;
    // After a closing sheet has given the focus back to what opened it.
    const timer = setTimeout(() => {
      if (document.activeElement === document.body) document.getElementById(lineId(last.current!))?.focus({ preventScroll: true });
    });
    return () => clearTimeout(timer);
  }, [entries, isSheetOpen]);
  return ({ target }: FocusEvent) => {
    last.current = target.closest<HTMLElement>("[data-scan]")?.dataset.scan ?? null;
  };
}
