import { expect, test } from "vitest";
import { databaseVariables } from "@/backup";

test("the database address is split for the PostgreSQL programs", () => {
  expect(databaseVariables("postgres://meal:p%40ss@db/meal")).toEqual({
    PGHOST: "db",
    PGPORT: "5432",
    PGUSER: "meal",
    PGPASSWORD: "p@ss",
    PGDATABASE: "meal",
  });
});
