import { expect, test } from "vitest";
import { passwordInput, typedPasswordInput } from "@/server/credentials";

const composed = "vier Kühe tanzen".normalize("NFC");

test("passwords come out the same however they were typed", () => {
  for (const input of [passwordInput, typedPasswordInput]) {
    expect(input.parse(composed.normalize("NFD"))).toBe(composed);
    // A no-break space and full-width letters, as some keyboards produce them.
    expect(input.parse("vier\u00a0Kühe ｔanzen")).toBe(composed);
  }
});

test("the length counts after that", () => {
  const short = "üüüüüüüüüü!"; // 11 characters, but 21 when decomposed
  expect(passwordInput.safeParse(short.normalize("NFD")).success).toBe(false);
  expect(passwordInput.safeParse(`${short}!`.normalize("NFD")).success).toBe(true);
  expect(passwordInput.safeParse("ü".repeat(128).normalize("NFD")).success).toBe(true);
  expect(typedPasswordInput.safeParse("ü".repeat(128).normalize("NFD")).success).toBe(true);
  expect(typedPasswordInput.safeParse("ü".repeat(129)).success).toBe(false);
});
