/** Working copies that are tested at the same time each need a port of their own. */
export const APP_URL = `http://localhost:${process.env.E2E_PORT ?? 3100}`;
export const SETUP_TOKEN = "setup-token-".padEnd(32, "s");
export const admin = { name: "Anna", email: "anna@example.ch", password: "correct horse battery" };
export const member = { ...admin, name: "Beat", email: "beat@example.ch" };
