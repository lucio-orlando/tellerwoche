import { arePossible, isTooHeavy, questionAbout } from "@/domain/label";
import type { Macros } from "@/domain/nutrition";
import type { FormState } from "./form-state";

/** A question that may stay open, as a form asks it. */
export type Answer = "" | "yes" | "no";
export const answerOf = (value: boolean | null): Answer => (value === null ? "" : value ? "yes" : "no");
export const readAnswer = (answer: string): boolean | null => (answer === "yes" ? true : answer === "no" ? false : null);

const QUESTIONS = { no_values: "zeroNutrients", odd_energy: "oddEnergy" } as const;
type Question = (typeof QUESTIONS)[keyof typeof QUESTIONS];

/** What to ask once about values that are hardly true. About those that the server refuses anyway, there is nothing to ask. */
export function questionOf(per100g: Macros): Question | null {
  const isRefused = !arePossible(per100g) || isTooHeavy(per100g);
  const question = isRefused ? null : questionAbout(per100g);
  return question && QUESTIONS[question];
}

export const isQuestion = (error: FormState["error"]) => Object.values<unknown>(QUESTIONS).includes(error);

/** What a form sends as `sure` with its next try, once somebody has read the question about exactly these values. */
export const sureOf = ({ kcal, protein, fat, carbs }: Record<string, string>): string => [kcal, protein, fat, carbs].join("|");
