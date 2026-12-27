/** Working copies that are tested at the same time each need a port of their own. */
const PORT = Number(process.env.E2E_PORT ?? 3100);
export const APP_URL = `http://localhost:${PORT}`;
/** For a second app beside that one, at one of the next ports. */
export const besideApp = (offset: 1 | 2 | 3, protocol = "http") => `${protocol}://localhost:${PORT + offset}`;
export const SETUP_TOKEN = "setup-token-".padEnd(32, "s");
export const AUTH_SECRET = "a".repeat(32);
/** As after a change of it. */
export const AUTH_SECRET_PREVIOUS = "b".repeat(32);
export const admin = { name: "Anna", email: "anna@example.ch", password: "correct horse battery" };
export const member = { ...admin, name: "Beat", email: "beat@example.ch" };
/** For whoever changes theirs. */
export const NEW_PASSWORD = "a completely new sentence";
