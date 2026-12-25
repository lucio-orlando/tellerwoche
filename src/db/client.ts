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

/**
 * The data of a household fits into memory, where reading here and there costs no more than reading in a
 * row. PostgreSQL assumes a hard disk, and would read whole tables instead of using their indexes.
 */
const SETTINGS = { random_page_cost: 1.1 };

function connect(): PostgresJsDatabase {
  return (instance ??= drizzle(postgres(env.DATABASE_URL, { connect_timeout: 5, connection: SETTINGS })));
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
