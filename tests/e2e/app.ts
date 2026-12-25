export const APP_URL = "http://localhost:3100";
export const SETUP_TOKEN = "setup-token-".padEnd(32, "s");
export const admin = { name: "Anna", email: "anna@example.ch", password: "correct horse battery" };
export const member = { ...admin, name: "Beat", email: "beat@example.ch" };
