import { DrizzleQueryError } from "drizzle-orm";

export class ForbiddenError extends Error {
  constructor() {
    super("Only the administrator may do this");
  }
}

/** Also thrown for records of another household, so as not to reveal that they exist. */
export class NotFoundError extends Error {
  constructor() {
    super("Not found");
  }
}

/** The code is wrong or was used before. */
export class InvalidCodeError extends Error {
  constructor() {
    super("Invalid code");
  }
}

/**
 * Describes an error for the log. Drizzle puts all query parameters into its own message, which can
 * include tokens, password hashes and goals. Only the driver's error underneath is safe to show.
 */
export function describeError(error: unknown): string {
  if (!(error instanceof Error)) return String(error);
  if (error.cause) return describeError(error.cause);
  return error instanceof DrizzleQueryError ? "Database query failed" : error.message;
}
