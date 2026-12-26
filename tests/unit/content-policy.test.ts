import { afterEach, expect, test, vi } from "vitest";
import { contentPolicy } from "@/content-policy";

afterEach(() => {
  vi.unstubAllEnvs();
});

const directives = (policy: string) =>
  Object.fromEntries(policy.split("; ").map((directive) => {
    const [name, ...sources] = directive.split(" ");
    return [name, sources];
  }));

test("a page runs only its own scripts, and loads only from the app", () => {
  expect(directives(contentPolicy("abc="))).toEqual({
    "default-src": ["'none'"],
    "script-src": ["'nonce-abc='", "'strict-dynamic'", "'wasm-unsafe-eval'"],
    "style-src": ["'self'", "'nonce-abc='"],
    "img-src": ["'self'"],
    "font-src": ["'self'"],
    "connect-src": ["'self'"],
    "manifest-src": ["'self'"],
    "worker-src": ["'none'"],
    "object-src": ["'none'"],
    "base-uri": ["'none'"],
    "form-action": ["'self'"],
    "frame-ancestors": ["'none'"],
  });
});

test.each(["production", "test", ""])("NODE_ENV=%s loosens nothing", (mode) => {
  vi.stubEnv("NODE_ENV", mode);
  expect(contentPolicy("abc=")).not.toMatch(/'unsafe-/);
});

test("only the development server may evaluate code and write styles into the page", () => {
  vi.stubEnv("NODE_ENV", "development");
  const policy = directives(contentPolicy("abc="));
  expect(policy["script-src"]).toEqual(["'nonce-abc='", "'strict-dynamic'", "'wasm-unsafe-eval'", "'unsafe-eval'"]);
  // Next to a nonce, browsers would ignore 'unsafe-inline'.
  expect(policy["style-src"]).toEqual(["'self'", "'unsafe-inline'"]);
});
