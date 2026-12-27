import type { ChildProcess } from "node:child_process";
import { appendFileSync, readFileSync } from "node:fs";
import { API_KEY } from "../claude-api";
import { MAIL_PASSWORD } from "../mailbox";
import { admin, AUTH_SECRET, AUTH_SECRET_PREVIOUS, member, NEW_PASSWORD, SETUP_TOKEN } from "./app";

/** Everything that the servers of these tests have written so far. global-setup.ts says where it is, and looks into it at the end. */
export const serverLog = () => readFileSync(process.env.SERVER_LOG!, "utf8");

/** Errors are shown as well, so that whoever runs the tests sees them. */
export function keepLog({ stdout, stderr }: ChildProcess): void {
  for (const stream of [stdout, stderr]) stream!.on("data", (part: Buffer) => appendFileSync(process.env.SERVER_LOG!, part));
  stderr!.pipe(process.stderr, { end: false });
}

/** Goals that nothing else in the log can be mistaken for. For tests about what must not get out. */
export const HIDDEN_GOALS = { kcal: 13471, protein: 1733, fat: 911, carbs: 3557 };
/** In kilos, for the same tests. */
export const HIDDEN_WEIGHT = 317.9;
/** In kilos as people type or read it, or in grams. */
export const HIDDEN_WEIGHT_FORM = /(?<![\w.-])317([.,]9|900)(?![\w-])/;

/**
 * The settings that nobody may see, with what they are in these tests. The database is new in every run, and its
 * address goes without the parameters, as a page writes the "&" between them in another way. Of that of the mail
 * server, only the password counts.
 */
export const secretSettings = () => ({
  DATABASE_URL: process.env.DATABASE_URL!.split("?")[0]!, AUTH_SECRET, AUTH_SECRET_PREVIOUS, SETUP_TOKEN, ANTHROPIC_API_KEY: API_KEY,
  SMTP_URL: MAIL_PASSWORD,
});

/** What the tests type in or start the server with. */
export const secrets = () => [admin.password, member.password, NEW_PASSWORD, ...Object.values(secretSettings())];

/** What is new in every run, by its form. */
const FORMS: Record<string, RegExp> = {
  "an email address": /[\w.+-]+@[\w-]+\.[\w.]+/,
  "a hidden goal": new RegExp(`(?<![\\w-])(${Object.values(HIDDEN_GOALS).join("|")})(?![\\w-])`),
  "a goal beside its name": /(goal_?|\b)(kcal|protein|fat|carbs)\W{1,4}\d/i,
  "a hidden weight": HIDDEN_WEIGHT_FORM,
  // Not that of a font.
  "a weight beside its name": /(?<!font-)\bweight\W{1,4}\d/i,
  // As the database quotes the row that it refuses, and as the parameters of a query.
  "a weight beside its day": /\b\d{4}-\d\d-\d\d\W{1,4}[1-9]\d{2,3}00\b/,
  "a cookie": /(access_token|refresh_token|login_challenge|known_device)=/,
  "an access token": /\beyJ[\w-]+\.[\w-]+\.[\w-]+/,
  // Of a session, an invitation or a link for a password.
  "a token": /(?<![\w-])[\w-]{43}(?![\w-])/,
  "a hash of a password": /\$argon2/,
  "a hash or a secret in hex": /\b[0-9a-f]{64}\b/,
  "a two-factor secret": /otpauth:|\b([A-Z2-7]{4} ?){8}\b/,
  "a code for signing in": /(?<![\w-])\d{3} ?\d{3}(?![\w-])/,
  "a recovery code": /(?<![\w-])[a-km-z2-9]{5}-[a-km-z2-9]{5}(?![\w-])/i,
  "a key for the AI": /sk-ant-/,
  "the address of the database with its password": /postgres(ql)?:\/\//,
};

/** As it was before somebody put it into an address or a form. What cannot be decoded stays. */
const decoded = (text: string) =>
  text.replaceAll("+", " ").replace(/(%[0-9a-f]{2})+/gi, (part) => {
    try {
      return decodeURIComponent(part);
    } catch {
      return part;
    }
  });

/** The lines of a log that nobody may write, each with the reason. */
export const secretsIn = (log: string): string[] =>
  log.split("\n").flatMap((line) => {
    // Where in the built code an error comes from could be any number.
    const text = line.replace(/:\d+:\d+\)?( \{)?$/, "");
    const texts = [text, decoded(text)];
    const found = Object.keys(FORMS).filter((what) => texts.some((one) => FORMS[what]!.test(one)));
    // Errors of JSON.parse quote the first ten characters. With fewer, "correct " would be found in any sentence.
    if (secrets().some((value) => texts.some((one) => one.includes(value.slice(0, 10))))) found.push("a value that the tests use");
    return found.map((what) => `${what}: ${line}`);
  });
