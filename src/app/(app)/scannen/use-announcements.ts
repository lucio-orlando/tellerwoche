import { useEffect, useEffectEvent, useRef, useState } from "react";
import { useI18n } from "@/i18n/client";
import { useStock } from "../vorrat/stock-provider";
import { useScans } from "./scan-provider";
import { countOf, failureOf, isBusy, type ScanEntry, statusOf } from "./scan-store";
import { announce } from "./scan-texts";

/** Some screen readers read late, so a few stay. */
const KEPT = 6;
/** The phone vibrates at once. Only when nothing more comes for so long, somebody has to hear that the scan has counted. */
const LONG_MS = 1_000;

/** What screen readers hear about the scans: what came of each, and if that takes long, first that it has counted. Each is a new element. */
export function useAnnouncements(): { id: number; text: string }[] {
  const i18n = useI18n();
  const { entries } = useScans();
  const { answers } = useStock();
  const [spoken, setSpoken] = useState<{ id: number; text: string }[]>([]);
  const lastId = useRef(0);
  const told = useRef<Map<string, string>>(null);
  const timers = useRef(new Set<ReturnType<typeof setTimeout>>());
  const tell = useEffectEvent((news: ScanEntry[]) => {
    const texts = news.map((entry) => announce(entry, entry.booked ? answers.get(entry.booked.food.id) : undefined, i18n));
    setSpoken((before) => [...before, ...texts.map((text) => ({ id: ++lastId.current, text }))].slice(-KEPT));
  });
  const tellIfWaiting = useEffectEvent((id: string) => tell(entries.filter((entry) => entry.id === id && statusOf(entry) === "waiting")));
  useEffect(() => {
    const before = told.current;
    // One more or one less is only true once it has arrived.
    const isOnItsWay = (entry: ScanEntry) => before?.has(entry.id) && isBusy(entry);
    told.current = new Map(entries.map((entry) => [entry.id, isOnItsWay(entry) ? before!.get(entry.id)! : signOf(entry)]));
    // What is there already when the page opens is no news.
    const news = before ? entries.filter(({ id }) => before.get(id) !== told.current!.get(id)).toReversed() : [];
    const known = news.filter((entry) => statusOf(entry) !== "waiting");
    if (known.length > 0) tell(known);
    for (const { id } of news.filter((entry) => !known.includes(entry))) {
      const timer = setTimeout(() => {
        timers.current.delete(timer);
        tellIfWaiting(id);
      }, LONG_MS);
      timers.current.add(timer);
    }
  }, [entries]);
  useEffect(() => {
    const running = timers.current;
    return () => running.forEach(clearTimeout);
  }, []);
  return spoken;
}

const signOf = (entry: ScanEntry) => [statusOf(entry), countOf(entry), entry.missing?.result, failureOf(entry)?.error].join();
