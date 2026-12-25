import { expect, test } from "vitest";
import { t } from "@/messages/de-CH";

test("no message contains ß", () => {
  expect(JSON.stringify(t)).not.toContain("ß");
});
