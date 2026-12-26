"use client";

import { Check, Refrigerator } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import { useI18n } from "@/i18n/client";
import { TextField } from "@/ui/text-field";

const PAUSE_MS = 250;

type Wanted = {
  search: string;
  /** Only recipes with what is at home. */
  isAtHome: boolean;
};

const addressOf = ({ search, isAtHome }: Wanted) =>
  `/rezepte?${new URLSearchParams({ ...(isAtHome && { da: "1" }), ...(search && { suche: search }) })}`;

/**
 * Searches after a short pause, and filters at once. Without JavaScript, the enter key and the link do it. Until
 * the next list is there, the address is still the old one, so what somebody wants is kept here: neither the
 * text nor the filter gets lost if both change on a slow connection.
 */
export function RecipeSearch({ search, isAtHome }: Wanted) {
  const { t } = useI18n();
  const router = useRouter();
  const wanted = useRef<Wanted>({ search, isAtHome });
  const field = useRef<HTMLInputElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  useEffect(() => {
    // Whoever is typing is ahead of the page.
    if (timer.current !== undefined) return;
    // After going back, the list is for another text. Otherwise what was typed stays, with the space at its end.
    if (search !== wanted.current.search && field.current) field.current.value = search;
    wanted.current = { search, isAtHome };
  }, [search, isAtHome]);

  const look = (typed: string) => {
    clearTimeout(timer.current);
    wanted.current.search = typed.trim();
    timer.current = setTimeout(() => {
      timer.current = undefined;
      router.replace(addressOf(wanted.current), { scroll: false });
    }, PAUSE_MS);
  };
  const filter = () => {
    clearTimeout(timer.current);
    timer.current = undefined;
    // From what is on the screen, so that a second tap out of impatience does not undo the first.
    wanted.current.isAtHome = !isAtHome;
    router.push(addressOf(wanted.current), { scroll: false });
  };
  const Icon = isAtHome ? Check : Refrigerator;
  return (
    <div className="grid justify-items-start gap-3">
      <form action="/rezepte" role="search" className="w-full">
        {isAtHome && <input type="hidden" name="da" value="1" />}
        <TextField
          ref={field}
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
      {/* A link, as the list comes from the server, and going back leads to where one was. */}
      <Link
        href={addressOf({ search, isAtHome: !isAtHome })}
        onNavigate={(event) => {
          event.preventDefault();
          filter();
        }}
        aria-current={isAtHome || undefined}
        className="flex min-h-11 items-center gap-2 rounded-control border-2 border-outline px-3 py-1 font-semibold hover:bg-enamel-soft aria-[current]:border-enamel aria-[current]:bg-enamel-soft"
      >
        <Icon className="size-5 shrink-0 text-enamel" aria-hidden="true" />
        {t.recipes.atHome}
      </Link>
      {isAtHome && <p className="text-sm text-muted">{t.recipes.atHomeHint}</p>}
    </div>
  );
}
