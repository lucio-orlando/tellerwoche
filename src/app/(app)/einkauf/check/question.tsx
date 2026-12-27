"use client";

import { useRef, useState } from "react";
import { readGrams } from "@/forms/typed-number";
import { useI18n } from "@/i18n/client";
import { fill } from "@/i18n/format";
import type { Answer, Question as QuestionData } from "@/server/quick-check";
import { Segments } from "@/ui/segments";
import { TextField } from "@/ui/text-field";
import { amountText, occasionsText } from "../texts";
import type { Given } from "./use-answers";

type QuestionProps = { question: QuestionData; given: Given | undefined; onAnswer: (answer: Answer) => void };

/** One food and three answers. Only "some" needs an amount, and starts with what was there the last time. */
export function Question({ question, given, onAnswer }: QuestionProps) {
  const i18n = useI18n();
  const { t } = i18n;
  const texts = t.newList;
  const { name, tracking, needed, enough, portions, known, meals } = question;
  const isSimple = tracking === "simple";
  const last = known && known.state === null ? Math.round(known.grams) : null;
  const [isAsking, setIsAsking] = useState(false);
  const [typed, setTyped] = useState(last === null ? "" : String(last));
  const [isWrong, setIsWrong] = useState(false);
  const sent = useRef<number | null>(null);

  const sendAmount = () => {
    const grams = readGrams(typed);
    const isPossible = grams !== null && grams >= 0;
    setIsWrong(!isPossible);
    if (!isPossible || grams === sent.current) return;
    sent.current = grams;
    onAnswer({ kind: "some", grams });
  };
  const press = (kind: Answer["kind"]) => {
    sent.current = null;
    setIsWrong(false);
    setIsAsking(kind === "some" && !isSimple);
    if (kind === "enough") onAnswer({ kind, grams: enough });
    else if (kind === "none" || isSimple) onAnswer({ kind });
    // Without an amount from the last time, the empty field asks for one.
    else if (last !== null || typed !== "") sendAmount();
  };
  const pressed = isAsking ? "some" : given?.kind;
  const answers = [
    { value: "enough", label: texts.enough },
    { value: "some", label: isSimple ? texts.little : texts.some },
    { value: "none", label: texts.none },
  ] satisfies { value: Answer["kind"]; label: string }[];
  const facts = [
    needed ? fill(texts.needed, { amount: amountText(needed, portions, i18n) }) : null,
    meals.length === 0 ? texts.regular : null,
    last === null ? null : fill(texts.known, { amount: amountText(last, portions, i18n) }),
  ].filter((fact) => fact !== null);
  // Without any amount, the meal is all that helps to judge what is enough.
  if (facts.length === 0) facts.push(occasionsText(meals, i18n));

  return (
    <li className="grid grid-cols-[minmax(0,1fr)] gap-2 px-4 pt-3 pb-4 wide:px-5">
      <div className="flex flex-wrap items-baseline gap-x-2.5">
        <h3 lang="de" className="text-row font-semibold">
          {name}
        </h3>
        {facts.map((fact) => (
          <p key={fact} className="text-sm text-muted">
            {fact}
          </p>
        ))}
      </div>
      <Segments label={name} options={answers} value={pressed ?? null} onChange={press} />
      {isAsking && (
        <TextField
          label={texts.howMuch}
          error={isWrong ? texts.amountNeeded : undefined}
          inputMode="decimal"
          autoComplete="off"
          autoFocus={last === null}
          maxLength={12}
          value={typed}
          onChange={(event) => setTyped(event.target.value)}
          onFocus={(event) => event.target.select()}
          onBlur={sendAmount}
          onKeyDown={(event) => event.key === "Enter" && event.currentTarget.blur()}
        />
      )}
      {given?.error && (
        <p role="alert" className="font-medium text-danger">
          {given.error === "unconfirmed" ? t.errors.unconfirmed : t.shopping.notSaved}
        </p>
      )}
    </li>
  );
}
