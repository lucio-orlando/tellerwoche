"use client";

import { Check } from "lucide-react";
import { type FormEvent, useRef, useState } from "react";
import { numberProblem, withoutGaps } from "@/domain/barcode";
import { useI18n } from "@/i18n/client";
import { TextField } from "@/ui/text-field";
import { useTypedEarly } from "../use-typed-early";
import { useKeptInSight } from "./use-kept-in-sight";

type NumberEntryProps = {
  onEnter(number: string): void;
  /** What a number has just added, as a sign that it worked. */
  added?: string;
};

/** For codes that the camera cannot read, or without a camera. */
export function NumberEntry({ onEnter, added }: NumberEntryProps) {
  const { t } = useI18n();
  const input = useRef<HTMLInputElement>(null);
  useKeptInSight(input);
  const [typed, setTyped] = useState("");
  useTypedEarly(input, setTyped);
  /** What was entered last, until somebody types again. */
  const [entered, setEntered] = useState<"right" | "wrong" | null>(null);
  const problem = numberProblem(typed);
  // The longest number is complete with 13 digits, so a mistake in it shows without asking.
  const isComplete = withoutGaps(typed).length >= 13;
  const error = problem && (entered === "wrong" || isComplete) ? t.scanner.numberProblems[problem] : undefined;

  function enter(event: FormEvent) {
    event.preventDefault();
    // The button must not close the keyboard, as the next number may follow.
    input.current?.focus();
    // The second half of a double tap finds the field empty, which is no mistake.
    if (entered === "right") return;
    setEntered(problem ? "wrong" : "right");
    if (problem) return;
    setTyped("");
    onEnter(typed);
  }

  return (
    <form onSubmit={enter} noValidate>
      <TextField
        ref={input}
        label={t.scanner.number}
        hint={added ? <Added text={added} /> : t.scanner.numberHint}
        error={error}
        required={false}
        // Numbers only, but as text, which keeps spaces and zeros at the start.
        inputMode="numeric"
        autoComplete="off"
        maxLength={40}
        value={typed}
        onChange={(event) => {
          setTyped(event.target.value);
          setEntered(null);
        }}
        end={
          // Inside the border of the field.
          <button type="submit" className="m-1 ml-auto min-h-11 rounded-full bg-ground px-4 font-semibold text-ink hover:bg-line forced-colors:border-2">
            {t.scanner.enter}
          </button>
        }
      />
      {/* The focus stays in the field, so nothing else would read the mistake out. */}
      <p role="alert" className="sr-only">
        {error}
      </p>
    </form>
  );
}

/** Screen readers hear it from the page around. */
function Added({ text }: { text: string }) {
  return (
    <span aria-hidden="true" className="flex items-center gap-1 font-bold text-ink">
      <Check className="size-4 shrink-0" strokeWidth={3} />
      {text}
    </span>
  );
}
