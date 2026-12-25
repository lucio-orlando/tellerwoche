import { DrizzleQueryError } from "drizzle-orm";

/** A failed query, without the values it was about. `code` is the SQLSTATE or the connection error. */
export class DatabaseError extends Error {
  override name = "DatabaseError";

  constructor(
    message: string,
    readonly query: string,
    readonly code?: string,
    readonly constraint?: string,
  ) {
    super(message);
  }
}

type DriverError = { message?: string; code?: string; constraint_name?: string };

/**
 * Drizzle's errors contain all parameters, and the driver's error underneath can quote the row.
 * Whatever is not caught ends up in the log, so only the harmless parts are kept.
 */
export function withoutValues(error: unknown): unknown {
  if (!(error instanceof DrizzleQueryError)) return error;
  const { message, code, constraint_name: constraint } = (error.cause ?? {}) as DriverError;
  // Errors of class 22 are about a single value, and repeat it.
  const safe = code?.startsWith("22") ? "Invalid value" : message;
  return new DatabaseError(safe || code || "Query failed", error.query, code, constraint);
}
