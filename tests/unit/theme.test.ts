import { expect, test } from "vitest";
import { readTheme } from "@/theme";

test("a chosen theme is read from its cookie", () => {
  expect(readTheme("light")).toBe("light");
  expect(readTheme("dark")).toBe("dark");
});

test.each([undefined, "", "auto", "purple", "Dark", "toString"])("without a known choice, the app follows the device: %s", (value) => {
  expect(readTheme(value)).toBe("auto");
});
