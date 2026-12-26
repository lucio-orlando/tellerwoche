import { expect, test } from "vitest";
import { z } from "zod";
import { newId } from "@/app/(app)/plan/new-id";

test("an ID from the browser is a random UUID", () => {
  const ids = Array.from({ length: 50 }, newId);
  for (const id of ids) expect(z.uuidv4().safeParse(id).success, id).toBe(true);
  expect(new Set(ids).size).toBe(50);
});
