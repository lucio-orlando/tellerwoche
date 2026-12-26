import { redirect } from "next/navigation";
import { expect, test } from "vitest";
import type { FormState } from "@/forms/form-state";
import { keepInput } from "@/forms/keep-input";

const form = (fields: Record<string, string>) => {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) data.set(name, value);
  return data;
};
const offline = async (): Promise<FormState> => {
  throw new TypeError("Failed to fetch");
};

test("without a connection, a form keeps what was typed and says so", async () => {
  expect(await keepInput(offline)({}, form({ title: "Lauchwähe", steps: "Backen." }))).toEqual({
    error: "noConnection", values: { title: "Lauchwähe", steps: "Backen." },
  });
});

test("passwords and codes are never kept", async () => {
  const typed = { email: "anna@example.ch", password: "geheim", code: "123456", setupToken: "x" };
  expect((await keepInput(offline)({}, form(typed))).values).toEqual({ email: "anna@example.ch" });
});

test("the step of a form stays, but not its last answer", async () => {
  const previous = { step: "code", success: "saved", fields: ["title"], facts: { date: "1. Januar" } } as const;
  const action = keepInput<FormState & { step?: "code" }>(offline);
  expect(await action(previous as never, form({}))).toEqual({ step: "code", error: "noConnection", values: {} });
});

test("an answer of the server, and the way to another page, pass through", async () => {
  expect(await keepInput(async (): Promise<FormState> => ({ error: "conflict" }))({}, form({ title: "x" }))).toEqual({ error: "conflict" });
  await expect(keepInput(async (): Promise<FormState> => redirect("/rezepte"))({}, form({}))).rejects.toThrow("NEXT_REDIRECT");
});
