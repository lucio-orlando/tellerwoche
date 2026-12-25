import { drizzle, type PostgresJsDatabase, PostgresJsPreparedQuery } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { env } from "@/env";
import { withoutValues } from "./errors";

// Every query passes through these two, inside transactions as well. Drizzle has no setting for it.
for (const method of ["execute", "all"] as const) {
  const original = PostgresJsPreparedQuery.prototype[method];
  PostgresJsPreparedQuery.prototype[method] = async function (...args) {
    try {
      return await original.apply(this, args);
    } catch (error) {
      throw withoutValues(error);
    }
  };
}

type Database = PostgresJsDatabase & { $client: postgres.Sql };

let instance: Database | undefined;

function connect(): Database {
  return (instance ??= drizzle(postgres(env.DATABASE_URL, { connect_timeout: 5 })));
}

/** The Drizzle client. It connects on first use, so importing it needs no settings. */
export const db = new Proxy({} as Database, {
  get(_target, property) {
    const database = connect();
    const value = Reflect.get(database, property, database);
    return typeof value === "function" ? value.bind(database) : value;
  },
  getPrototypeOf: () => Reflect.getPrototypeOf(connect()),
});
