import {
  drizzle,
  type PostgresJsDatabase,
  PostgresJsPreparedQuery,
  PostgresJsSession,
  PostgresJsTransaction,
} from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { env } from "@/env";
import { withoutValues } from "./errors";

/** Makes a method of Drizzle, which has no setting for this, throw errors without values. */
function guard(prototype: object, method: string) {
  const original = Reflect.get(prototype, method);
  Reflect.set(prototype, method, async function (this: unknown, ...args: unknown[]) {
    try {
      return await original.apply(this, args);
    } catch (error) {
      throw withoutValues(error);
    }
  });
}

// Every query passes through one of the first two.
guard(PostgresJsPreparedQuery.prototype, "execute");
guard(PostgresJsPreparedQuery.prototype, "all");
// If the app catches a query's error inside a transaction, the driver throws its own at the end.
guard(PostgresJsSession.prototype, "transaction");
guard(PostgresJsTransaction.prototype, "transaction");

let instance: PostgresJsDatabase | undefined;

function connect(): PostgresJsDatabase {
  return (instance ??= drizzle(postgres(env.DATABASE_URL, { connect_timeout: 5 })));
}

/** The Drizzle client. It connects on first use, so importing it needs no settings. */
export const db = new Proxy({} as PostgresJsDatabase, {
  get(_target, property) {
    const database = connect();
    const value = Reflect.get(database, property, database);
    return typeof value === "function" ? value.bind(database) : value;
  },
  getPrototypeOf: () => Reflect.getPrototypeOf(connect()),
});

export type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];
/** The database, or the transaction that a read is part of. It must not wait there for a second connection. */
export type Reader = Pick<typeof db, "select" | "selectDistinct">;
