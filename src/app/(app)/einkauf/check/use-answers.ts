import { useRef, useState } from "react";
import { keepInput } from "@/forms/keep-input";
import type { ErrorCode } from "@/messages";
import type { Answer, Question } from "@/server/quick-check";
import { answerQuestionAction } from "../actions";

/** What somebody has said about a food, or why it could not be saved. */
export type Given = { kind: Answer["kind"]; error?: undefined } | { kind: null; error: ErrorCode };

const save = keepInput(answerQuestionAction);

/**
 * Answers are saved one by one, so that whoever is called away has not said anything in vain. A question with
 * an answer stays, although the server does not ask it any more, as people correct themselves.
 */
export function useAnswers(questions: Question[]) {
  const [answers, setAnswers] = useState<Record<string, Given>>({});
  const [seen, setSeen] = useState({ questions, shown: questions });
  if (seen.questions !== questions) {
    const kept = seen.shown.filter(({ foodId }) => answers[foodId]?.kind);
    const isNew = ({ foodId }: Question) => !kept.some((question) => question.foodId === foodId);
    setSeen({ questions, shown: [...kept, ...questions.filter(isNew)] });
  }
  /** One after the other, so that the last answer counts. False once one of them has failed. */
  const saved = useRef<Promise<boolean>>(Promise.resolve(true));

  const send = async (foodId: string, given: Answer) => {
    const form = new FormData();
    form.set("foodId", foodId);
    form.set("kind", given.kind);
    if ("grams" in given && given.grams != null) form.set("grams", String(given.grams));
    const { error } = await save({}, form);
    if (error) setAnswers((all) => ({ ...all, [foodId]: { kind: null, error } }));
    return !error;
  };
  return {
    shown: seen.shown,
    answers,
    answer(foodId: string, given: Answer) {
      setAnswers((all) => ({ ...all, [foodId]: { kind: given.kind } }));
      saved.current = saved.current.then(async (before) => (await send(foodId, given)) && before);
    },
    /** Waits for all of them. A failure is told once, and does not stand in the way a second time. */
    async allSaved() {
      const isComplete = await saved.current;
      saved.current = Promise.resolve(true);
      return isComplete;
    },
  };
}
