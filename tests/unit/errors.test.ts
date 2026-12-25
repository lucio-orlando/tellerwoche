import { expect, test } from "vitest";
import { describeError } from "@/server/errors";

test("an unreachable database is named by its code", () => {
  // Node reports several failed addresses together, without a message.
  const refused = Object.assign(new AggregateError([new Error("::1"), new Error("127.0.0.1")]), { code: "ECONNREFUSED" });
  expect(describeError(refused)).toBe("ECONNREFUSED");
  expect(describeError(new AggregateError([]))).toBe("AggregateError");
  expect(describeError(new Error("message"))).toBe("message");
  expect(describeError("text")).toBe("text");
});
