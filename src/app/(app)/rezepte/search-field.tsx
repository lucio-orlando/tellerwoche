"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import { useI18n } from "@/i18n/client";
import { TextField } from "@/ui/text-field";

const PAUSE_MS = 250;

/** Searches after a short pause. Without JavaScript, the enter key does it. */
export function SearchField({ search }: { search: string }) {
  const { t } = useI18n();
  const router = useRouter();
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const look = (typed: string) => {
    clearTimeout(timer.current);
    const query = new URLSearchParams(typed.trim() ? { suche: typed.trim() } : {});
    timer.current = setTimeout(() => router.replace(`/rezepte?${query}`, { scroll: false }), PAUSE_MS);
  };
  return (
    <form action="/rezepte" role="search">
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
