"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import { useI18n } from "@/i18n/client";
import { TextField } from "@/ui/text-field";

const PAUSE_MS = 250;

/** Searches after a short pause. Without JavaScript, the enter key does it. */
export function SearchField({ search, isAtHome }: { search: string; isAtHome: boolean }) {
  const { t } = useI18n();
  const router = useRouter();
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const look = (typed: string) => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      // The filter may have changed during the pause.
      const query = new URLSearchParams(location.search);
      if (typed.trim()) query.set("suche", typed.trim());
      else query.delete("suche");
      router.replace(`/rezepte?${query}`, { scroll: false });
    }, PAUSE_MS);
  };
  return (
    <form action="/rezepte" role="search">
      {isAtHome && <input type="hidden" name="da" value="1" />}
      <TextField
        label={t.recipes.search}
        name="suche"
        type="search"
        required={false}
        maxLength={200}
        autoComplete="off"
        enterKeyHint="search"
        defaultValue={search}
        onChange={(event) => look(event.target.value)}
      />
    </form>
  );
}
