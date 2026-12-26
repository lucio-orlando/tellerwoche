"use client";

import { Search, X } from "lucide-react";
import { type RefObject, useId } from "react";
import { useI18n } from "@/i18n/client";
import { IconButton } from "./icon-button";

type SearchFieldProps = { label: string; value: string; onChange: (typed: string) => void; ref: RefObject<HTMLInputElement | null> };

/** Searches while somebody types, so it has no button for it. The label stands in the empty field. */
export function SearchField({ label, value, onChange, ref }: SearchFieldProps) {
  const { t } = useI18n();
  const id = useId();
  const clear = () => {
    onChange("");
    // The button is gone, and the next word can be typed right away.
    ref.current?.focus();
  };
  return (
    <div className="flex items-center rounded-control border-2 border-outline bg-surface outline-enamel has-[input:focus]:outline-3 has-[input:focus]:outline-offset-1">
      <label htmlFor={id} className="shrink-0 pl-3 text-muted">
        <Search className="size-5" aria-hidden="true" />
        <span className="sr-only">{label}</span>
      </label>
      <input
        ref={ref}
        id={id}
        type="search"
        enterKeyHint="search"
        autoComplete="off"
        maxLength={200}
        placeholder={label}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="min-h-11 w-full min-w-0 bg-transparent px-2.5 outline-none placeholder:text-muted [&::-webkit-search-cancel-button]:hidden"
      />
      {value && <IconButton label={t.actions.clearSearch} icon={X} onClick={clear} />}
    </div>
  );
}
