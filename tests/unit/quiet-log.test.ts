import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { quietLog } from "@/server/quiet-log";

/** Everything that was written, and how to write. */
function quietConsole() {
  const written: unknown[][] = [];
  const target = { error: (...parts: unknown[]) => void written.push(parts), warn: (...parts: unknown[]) => void written.push(parts) };
  quietLog(target);
  return { target, written };
}

beforeEach(() => void vi.useFakeTimers({ toFake: ["Date"] }));
afterEach(() => void vi.useRealTimers());

const syntaxError = () => {
  try {
    JSON.parse("correct horse");
  } catch (error) {
    return error;
  }
};

// As Next.js writes them, see logs.spec.ts for the real ones.
test.each([
  ["too large", new Error("Body exceeded 1 MB limit.\nTo configure the body size limit for Server Actions, see: https://nextjs.org/"), /too large/],
  ["much too large", "Request body exceeded 10MB for /einladung/secret. Only the first 10MB will be available", /too large/],
  ["no JSON", syntaxError(), /broken/],
  ["a form that ends too early", new Error("Unexpected end of form"), /broken/],
  ["a connection that ends too early", new Error("aborted"), /broken/],
  ["for something that does not exist", new Error('Failed to find Server Action "secret". This request might be from an older or newer deployment.'), /update/],
  ["for another host", "`host` header with value `secret` does not match `origin` header with value `x` from a forwarded Server Actions request.", /reverse proxy/],
])("a request that is %s gets one short line an hour, without anything from it", (_what, problem, line) => {
  const { target, written } = quietConsole();
  for (let n = 1; n <= 50; n++) target.error("⨯", problem);
  target.warn(problem);
  expect(written).toEqual([[expect.stringMatching(line)]]);
  const [text] = written[0] as [string];
  expect(text.length).toBeLessThan(200);
  expect(text).not.toMatch(/secret|correct/);
  vi.setSystemTime(Date.now() + 60 * 60 * 1000);
  target.error(problem);
  expect(written).toHaveLength(2);
});

test("any other error is written as it is, five times an hour", () => {
  const { target, written } = quietConsole();
  const error = new TypeError("Cannot read properties of undefined (reading 'get')");
  for (let n = 1; n <= 50; n++) target.error("⨯", error);
  expect(written).toEqual([...Array.from({ length: 5 }, () => ["⨯", error]), [expect.stringMatching(/not written any more/)]]);
  // Another one is not hidden by it.
  const other = new Error('relation "session" does not exist');
  target.error(other);
  expect(written.at(-1)).toEqual([other]);
  vi.setSystemTime(Date.now() + 60 * 60 * 1000);
  target.error("⨯", error);
  expect(written.at(-1)).toEqual(["⨯", error]);
});

test("ever new errors do not fill the log either", () => {
  const { target, written } = quietConsole();
  for (let n = 1; n <= 5000; n++) target.error(new Error(`Number ${n}`));
  expect(written.length).toBeLessThan(250);
});

test("what the app itself says is written every time", () => {
  const { target, written } = quietConsole();
  for (let n = 1; n <= 20; n++) {
    target.error("Form failed:", "Query failed");
    target.warn("Refused a form that was sent from https://evil.example.");
  }
  expect(written).toHaveLength(40);
});
