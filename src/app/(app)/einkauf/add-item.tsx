"use client";

import { Plus } from "lucide-react";
import { type FormEvent, type Ref, useImperativeHandle, useRef, useState } from "react";
import { useTypedEarly } from "@/client/use-typed-early";
import { useI18n } from "@/i18n/client";
import { filledPillClass } from "@/ui/pill";

const MAX_LENGTH = 200;

const LOOKS = {
  /** The next empty line, at the end of what somebody has written down. */
  line: {
    form: "min-h-14 gap-3.5 px-4 -outline-offset-4 wide:px-5",
    mark: <span aria-hidden="true" className="size-7 shrink-0 rounded-[0.5625rem] border-2 border-dashed border-outline" />,
    input: "min-h-14 text-row",
    submit: "",
  },
  /** Beside the list. It looks like the search. */
  field: {
    form: "min-h-13 rounded-full border-[1.5px] border-outline bg-quiet outline-offset-1",
    mark: <Plus aria-hidden="true" className="ml-4 size-5.5 shrink-0 text-muted" />,
    input: "min-h-11 px-2.5",
    submit: "mr-0.5",
  },
};

type AddItemProps = { look: keyof typeof LOOKS; onAdd: (text: string) => void; ref?: Ref<HTMLInputElement | null> };

/** It keeps the focus and the keyboard, so that one thing after the other can be written down. */
export function AddItem({ look, onAdd, ref }: AddItemProps) {
  const { form, mark, input, submit: button } = LOOKS[look];
  const { t } = useI18n();
  const [text, setText] = useState("");
  const field = useRef<HTMLInputElement>(null);
  useTypedEarly(field, setText);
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
    <form onSubmit={submit} className={`flex items-center outline-ink has-[input:focus]:outline-3 ${form}`}>
      {mark}
      <input
        ref={field}
        value={text}
        onChange={(event) => setText(event.target.value)}
        aria-label={t.shopping.add}
        placeholder={t.shopping.add}
        maxLength={MAX_LENGTH}
        autoComplete="off"
        enterKeyHint="enter"
        className={`min-w-0 grow bg-transparent outline-none placeholder:text-muted ${input}`}
      />
      {text.trim() !== "" && (
        <button type="submit" className={`${filledPillClass} shrink-0 px-4 ${button}`}>
          {t.shopping.addSubmit}
        </button>
      )}
    </form>
  );
}
