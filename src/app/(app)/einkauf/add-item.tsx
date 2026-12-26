"use client";

import { type FormEvent, type Ref, useImperativeHandle, useRef, useState } from "react";
import { useI18n } from "@/i18n/client";

const MAX_LENGTH = 200;

/** The next empty line. It keeps the focus and the keyboard, so that one thing after the other can be written down. */
export function AddItem({ onAdd, ref }: { onAdd: (text: string) => void; ref: Ref<HTMLInputElement | null> }) {
  const { t } = useI18n();
  const [text, setText] = useState("");
  const field = useRef<HTMLInputElement>(null);
  useImperativeHandle(ref, () => field.current!);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (text.trim() !== "") {
      onAdd(text.trim());
      setText("");
    }
    field.current!.focus();
    // The new line above has pushed it down.
    requestAnimationFrame(() => field.current?.scrollIntoView({ block: "nearest" }));
  };
  return (
    <form onSubmit={submit} className="flex min-h-16 items-center gap-2 rounded-b-[1.125rem] pr-2.5 pl-3.5 outline-enamel -outline-offset-4 has-[input:focus]:outline-3">
      <span aria-hidden="true" className="size-8 shrink-0 rounded-full border-2 border-dashed border-outline" />
      <input
        ref={field}
        value={text}
        onChange={(event) => setText(event.target.value)}
        aria-label={t.shopping.add}
        placeholder={t.shopping.add}
        maxLength={MAX_LENGTH}
        autoComplete="off"
        enterKeyHint="enter"
        className="min-h-14 min-w-0 grow scroll-mt-32 scroll-mb-28 bg-transparent pl-1.5 text-lg outline-none [font-stretch:88%] placeholder:text-muted"
      />
      {text.trim() !== "" && (
        <button type="submit" className="min-h-11 shrink-0 rounded-control bg-enamel px-4 font-semibold text-on-enamel hover:bg-enamel-strong">
          {t.shopping.addSubmit}
        </button>
      )}
    </form>
  );
}
