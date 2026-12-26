"use client";

import { type FormEvent, useRef, useState } from "react";
import { numberProblem, withoutGaps } from "@/domain/barcode";
import { useI18n } from "@/i18n/client";
import { Button } from "@/ui/button";
import { TextField } from "@/ui/text-field";

/** For codes that the camera cannot read, or without a camera. */
export function NumberEntry({ onEnter }: { onEnter: (number: string) => void }) {
  const { t } = useI18n();
  const input = useRef<HTMLInputElement>(null);
  const [typed, setTyped] = useState("");
  const [isChecked, setIsChecked] = useState(false);
  const problem = numberProblem(typed);
  // The longest number is complete with 13 digits, so a mistake in it shows without asking.
  const isComplete = withoutGaps(typed).length >= 13;
  const error = problem && (isChecked || isComplete) ? t.scanner.numberProblems[problem] : undefined;

  function enter(event: FormEvent) {
    event.preventDefault();
    setIsChecked(problem !== null);
    // The button must not close the keyboard, as the next number may follow.
    input.current?.focus();
    if (problem) return;
    setTyped("");
    onEnter(typed);
  }

  return (
    <form onSubmit={enter} noValidate>
      <TextField
        ref={input}
        label={t.scanner.number}
        hint={t.scanner.numberHint}
        error={error}
        required={false}
        // Numbers only, but as text, which keeps spaces and zeros at the start.
        inputMode="numeric"
        autoComplete="off"
        maxLength={40}
        value={typed}
        onChange={(event) => {
          setTyped(event.target.value);
          setIsChecked(false);
        }}
        end={<Button type="submit">{t.scanner.enter}</Button>}
      />
      {/* The focus stays in the field, so nothing else would read the mistake out. */}
      <p role="alert" className="sr-only">
        {error}
      </p>
    </form>
  );
}
