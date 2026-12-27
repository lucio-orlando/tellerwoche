"use client";

import { Search, X } from "lucide-react";
import { type RefObject, useId } from "react";
import { useTypedEarly } from "@/client/use-typed-early";
import { useI18n } from "@/i18n/client";
import { IconButton } from "./icon-button";

type SearchFieldProps = {
  label: string;
  /** Stands in the empty field instead, where a narrow page or large text leaves no room for all of the label. */
  shortLabel?: string;
  onChange: (typed: string) => void;
  ref: RefObject<HTMLInputElement | null>;
} & (
  | { value: string }
  /** Sent by a form, also without JavaScript. The field then keeps what is typed itself. */
  | { name: string; defaultValue: string }
);

/** Searches while somebody types, so it has no button for it. The label stands in the empty field. */
export function SearchField({ label, shortLabel, onChange, ref, ...input }: SearchFieldProps) {
  const { t } = useI18n();
  const id = useId();
  useTypedEarly(ref, onChange);
  const clear = () => {
    if (ref.current) ref.current.value = "";
    onChange("");
    // The button is gone, and the next word can be typed right away.
    ref.current?.focus();
  };
  return (
    <div className="relative flex min-h-13 items-center rounded-full border-[1.5px] border-outline bg-quiet outline-ink has-[input:focus]:outline-3 has-[input:focus]:outline-offset-1">
      <label htmlFor={id} className="shrink-0 pl-4 text-muted">
        <Search className="size-5.5" aria-hidden="true" />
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
        className={`peer min-h-11 w-full min-w-0 self-stretch rounded-full bg-transparent px-2.5 outline-none placeholder:text-muted [&::-webkit-search-cancel-button]:hidden ${shortLabel ? "@max-[15.5rem]:placeholder:text-transparent" : ""}`}
      />
      {shortLabel && (
        // Right where the text of the field begins, behind the icon.
        <span aria-hidden="true" className="pointer-events-none absolute left-12 hidden text-muted @max-[15.5rem]:peer-placeholder-shown:block">
          {shortLabel}
        </span>
      )}
      <span className="contents peer-placeholder-shown:hidden">
        <IconButton label={t.actions.clearSearch} icon={X} onClick={clear} />
      </span>
    </div>
  );
}
