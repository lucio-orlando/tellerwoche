import type { Unit } from "@/domain/units";

export class ForbiddenError extends Error {
  constructor() {
    super("Only the administrator may do this");
  }
}

export function assertAdmin({ role }: { role: "admin" | "member" }): void {
  if (role !== "admin") throw new ForbiddenError();
}

/** Also thrown for records of another household, so as not to reveal that they exist. */
export class NotFoundError extends Error {
  constructor() {
    super("Not found");
  }
}

/** Somebody else has changed it since it was opened. Nothing was overwritten. */
export class ConflictError extends Error {
  constructor() {
    super("Changed meanwhile");
  }
}

/** This person's last import still runs. */
export class ImportRunningError extends Error {
  constructor() {
    super("An import is running");
  }
}

/** The code is wrong or was used before. */
export class InvalidCodeError extends Error {
  constructor() {
    super("Invalid code");
  }
}

/** One line for the log. Database errors carry no values, see src/db/errors.ts. */
export function describeError(error: unknown): string {
  if (!(error instanceof Error)) return String(error);
  // Node leaves the message empty when several addresses of a host refuse the connection.
  return error.message || ("code" in error ? String(error.code) : error.name);
}

/** A weight that would count in all recipes, and looks like a slip. Send it again with `isWeightSure`. */
export class UnusualWeightError extends Error {
  override name = "UnusualWeightError";
  constructor(
    readonly unit: Unit,
    /** For one of this unit. */
    readonly grams: number,
  ) {
    super("The weight is far from usual");
  }
}
