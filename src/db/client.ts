import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { env } from "@/env";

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
