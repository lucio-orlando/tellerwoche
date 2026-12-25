import { DrizzleQueryError } from "drizzle-orm";
import postgres from "postgres";

/** A failed query, without the values it was about. `code` is the SQLSTATE or the connection error. */
export class DatabaseError extends Error {
  override name = "DatabaseError";

  constructor(
    message: string,
    readonly query?: string,
    readonly code?: string,
    readonly constraint?: string,
  ) {
    super(message);
  }
}

type DriverError = { message?: string; code?: string; constraint_name?: string; query?: string };

/**
 * Drizzle's errors contain all parameters, and the driver's error underneath can quote the row.
 * Whatever is not caught ends up in the log, so only the harmless parts are kept.
 */
export function withoutValues(error: unknown): unknown {
  const fromDrizzle = error instanceof DrizzleQueryError;
  if (!fromDrizzle && !(error instanceof postgres.PostgresError)) return error;
  const { message, code, constraint_name: constraint } = ((fromDrizzle ? error.cause : error) ?? {}) as DriverError;
  // Errors of class 22 are about a single value, and repeat it.
  const safe = code?.startsWith("22") ? "Invalid value" : message;
  return new DatabaseError(safe || code || "Query failed", (error as DriverError).query, code, constraint);
}
