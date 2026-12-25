import { createHash } from "node:crypto";

/** For random secrets, which need no slow hash. Passwords go through password.ts. */
export const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");
