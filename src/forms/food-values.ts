import { questionAbout } from "@/domain/label";
import type { Macros } from "@/domain/nutrition";
import type { FormState } from "./form-state";

const QUESTIONS = { no_values: "zeroNutrients", odd_energy: "oddEnergy" } as const;
type Question = (typeof QUESTIONS)[keyof typeof QUESTIONS];

/** Asks once about values of a food that are hardly true. Without a question, there is no error. */
export function questionOf(per100g: Macros): { error?: Question } {
  const question = Object.values(per100g).some(Number.isNaN) ? null : questionAbout(per100g);
  return question ? { error: QUESTIONS[question] } : {};
}

export const isQuestion = (error: FormState["error"]) => Object.values<unknown>(QUESTIONS).includes(error);

/** What a form sends with its next try, once somebody has read the question about exactly these values. */
export const sureOf = ({ kcal, protein, fat, carbs }: Record<string, string>): string => [kcal, protein, fat, carbs].join("|");
