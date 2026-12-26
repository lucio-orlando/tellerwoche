"use client";

import { Search, X } from "lucide-react";
import { type RefObject, useId } from "react";
import { useI18n } from "@/i18n/client";
import { IconButton } from "./icon-button";

type SearchFieldProps = {
  label: string;
  onChange: (typed: string) => void;
  ref: RefObject<HTMLInputElement | null>;
} & (
  | { value: string }
  /** Sent by a form, also without JavaScript. The field then keeps what is typed itself. */
  | { name: string; defaultValue: string }
);

/** Searches while somebody types, so it has no button for it. The label stands in the empty field. */
export function SearchField({ label, onChange, ref, ...input }: SearchFieldProps) {
  const { t } = useI18n();
  const id = useId();
  const clear = () => {
    if (ref.current) ref.current.value = "";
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
        {...input}
        onChange={(event) => onChange(event.target.value)}
        className="peer min-h-11 w-full min-w-0 bg-transparent px-2.5 outline-none placeholder:text-muted [&::-webkit-search-cancel-button]:hidden"
      />
      <span className="contents peer-placeholder-shown:hidden">
        <IconButton label={t.actions.clearSearch} icon={X} onClick={clear} />
      </span>
    </div>
  );
}
