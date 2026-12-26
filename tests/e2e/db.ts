import postgres from "postgres";

/** The database of the running app, see global-setup.ts. */
export const db = postgres(process.env.DATABASE_URL!, { max: 1, idle_timeout: 1, onnotice: () => {} });

const TRIES = 5;
const DEADLOCK = "40P01";

/** The app can still be reading for a page of the test before. If both wait for each other, PostgreSQL ends one of them. */
export async function emptyDatabase() {
  for (let left = TRIES - 1; ; left--) {
    try {
      return await db`truncate household, "user", rate_limit, ai_usage cascade`;
    } catch (error) {
      if (left === 0 || !(error instanceof postgres.PostgresError) || error.code !== DEADLOCK) throw error;
    }
  }
}
