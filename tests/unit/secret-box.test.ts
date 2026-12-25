import { expect, test } from "vitest";
import { open, seal } from "@/server/secret-box";

const key = Buffer.alloc(32, 1);

test("only the right key opens an unchanged secret", () => {
  const sealed = seal("secret", key);
  expect(open(sealed, key)).toBe("secret");
  expect(seal("secret", key)).not.toBe(sealed);
  expect(open(sealed, Buffer.alloc(32, 2))).toBeNull();
  const bytes = Buffer.from(sealed, "base64url");
  bytes[bytes.length - 1]! ^= 1;
  expect(open(bytes.toString("base64url"), key)).toBeNull();
  expect(open("", key)).toBeNull();
});
