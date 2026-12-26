import { isTooHeavy, questionAbout } from "@/domain/label";
import type { Macros } from "@/domain/nutrition";
import type { FormState } from "./form-state";

const QUESTIONS = { no_values: "zeroNutrients", odd_energy: "oddEnergy" } as const;
type Question = (typeof QUESTIONS)[keyof typeof QUESTIONS];

/** What to ask once about values that are hardly true. About those that the server refuses anyway, there is nothing to ask. */
export function questionOf(per100g: Macros): Question | null {
  const isRefused = Object.values(per100g).some(Number.isNaN) || isTooHeavy(per100g);
  const question = isRefused ? null : questionAbout(per100g);
  return question && QUESTIONS[question];
}

export const isQuestion = (error: FormState["error"]) => Object.values<unknown>(QUESTIONS).includes(error);

/** What a form sends as `sure` with its next try, once somebody has read the question about exactly these values. */
export const sureOf = ({ kcal, protein, fat, carbs }: Record<string, string>): string => [kcal, protein, fat, carbs].join("|");
