import { hash } from "@node-rs/argon2";
import { expect, test } from "vitest";
import { assertStrongPassword, BusyError, hashPassword, needsRehash, verifyPassword } from "@/server/password";

const refuses = (password: string, email = "anna.muster@example.ch") => {
  try {
    assertStrongPassword(password, email);
    return false;
  } catch {
    return true;
  }
};

test.each([
  "password1234",
  "Passwort!!!!",
  "Password1234",
  "2024Sommer2024",
  "passwordpassword",
  "iloveyou1234",
  "aaaaaaaaaaaa",
  "121212121212",
  "abcabcabcabc",
  "123456789012",
  "210987654321",
  "qwertzuiopas",
  "31.12.1999 1",
  "xx-Anna.Muster-xx",
  "meine Tellerwoche 7",
])("%s is refused", (password) => {
  expect(refuses(password)).toBe(true);
});

test.each(["correct horse battery", "kettle-ablaz", "839201748365", "Vier Kühe tanzen leise"])(
  "%s is accepted",
  (password) => {
    expect(refuses(password)).toBe(false);
  },
);

test("a very short email name does not rule out passwords", () => {
  expect(refuses("vier alte kühe tanzen", "al@example.ch")).toBe(false);
});

test("hashes and verifies", async () => {
  const stored = await hashPassword("correct horse battery");
  expect(stored).toMatch(/^\$argon2id\$v=19\$m=65536,t=3,p=1\$/);
  expect(await verifyPassword(stored, "correct horse battery")).toBe(true);
  expect(await verifyPassword(stored, "correct horse")).toBe(false);
  expect(await verifyPassword(undefined, "correct horse battery")).toBe(false);
});

test.each(["none", "", "$argon2id$v=19$m=65536,t=3,p=1$XjHSqZpAPd6gVTu5hODokw$", "$2b$12$abc"])(
  "a hash that cannot be read (%s) is like none: wrong, after the same work",
  async (unreadable) => {
    const timeOf = async (stored: string | undefined) => {
      const start = performance.now();
      expect(await verifyPassword(stored, "correct horse battery")).toBe(false);
      return performance.now() - start;
    };
    await timeOf(undefined);
    expect(await timeOf(unreadable)).toBeGreaterThan((await timeOf(undefined)) / 3);
  },
);

test("only hashes with other settings need replacing", async () => {
  expect(needsRehash(await hashPassword("x"))).toBe(false);
  expect(needsRehash(await hash("x", { memoryCost: 19456, timeCost: 2 }))).toBe(true);
});

test("a flood of checks is turned away instead of piling up", async () => {
  const results = await Promise.allSettled(Array.from({ length: 30 }, () => hashPassword("x")));
  expect(results.filter(({ status }) => status === "fulfilled")).toHaveLength(22);
  expect((results.at(-1) as PromiseRejectedResult).reason).toBeInstanceOf(BusyError);
  await hashPassword("x");
});
