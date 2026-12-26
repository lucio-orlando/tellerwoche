import postgres from "postgres";

/** The database of the running app, see global-setup.ts. */
export const db = postgres(process.env.DATABASE_URL!, { max: 1, idle_timeout: 1, onnotice: () => {} });

export const emptyDatabase = () => db`truncate household, "user", rate_limit, ai_usage cascade`;
