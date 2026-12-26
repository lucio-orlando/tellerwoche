import { z } from "zod";

/** Reads a form field that holds JSON. What is in it still has to be checked. */
export const sentJson = (maxLength: number) =>
  z
    .string()
    .max(maxLength)
    .transform((sent, { issues }) => {
      try {
        return JSON.parse(sent) as unknown;
      } catch {
        issues.push({ code: "custom", message: "Not JSON", input: sent });
        return z.NEVER;
      }
    });
