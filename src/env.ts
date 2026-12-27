import { z } from "zod";
import { AI_LIMITS, AI_MODELS, highestCostOf, MICRO_USD } from "@/domain/ai-cost";

const isThisComputer = (host: string) => /^(localhost|.+\.localhost|127\.0\.0\.1|\[::1\])$/.test(host);

/** Always in the form https://host or https://host:port, however it was written. */
const appUrl = z
  .url({ protocol: /^https?$/ })
  .transform((written) => new URL(written))
  .refine(({ username, password, pathname, search, hash }) => !username && !password && pathname + search + hash === "/", {
    message: "write only https://, the host and maybe a port",
  })
  // Over http, everyone on the network could read the login cookies.
  .refine(({ protocol, hostname }) => protocol === "https:" || isThisComputer(hostname), {
    message: "http is only allowed for localhost, use https",
  })
  .transform(({ origin }) => origin);

/** The limits in code are the highest there are. A limit of nothing would only cause confusing messages. */
const aiLimit = (max: number) =>
  z.coerce
    .number({ error: "write a number" })
    .positive({ error: "must be more than 0, to use no AI leave ANTHROPIC_API_KEY empty" })
    .max(max, { error: `must be at most ${max}` })
    .default(max);

/** Always the same length. The message must not repeat the value, as it could be the private key. */
const backupKey = z.string().regex(/^age1[02-9ac-hj-np-z]{58}$/, "is not a public key, which starts with age1 and has 62 characters");

/**
 * Such as smtps://user:password@mail.example.ch. Taken apart here, as the mail library would also read options from it,
 * for example one that trusts any certificate.
 */
const mailServer = z.string().transform((written, { addIssue }) => {
  const parts = URL.parse(written);
  const isEncrypted = parts?.protocol === "smtps:";
  try {
    if (parts && (isEncrypted || parts.protocol === "smtp:") && parts.hostname && ["", "/"].includes(parts.pathname) && !parts.search && !parts.hash) {
      const [user, pass] = [decodeURIComponent(parts.username), decodeURIComponent(parts.password)];
      if (!user === !pass) {
        return {
          host: parts.hostname,
          port: Number(parts.port) || (isEncrypted ? 465 : 587),
          /** From the first byte. Otherwise the connection has to be encrypted before anything is said. */
          isEncrypted,
          mayBeOpen: isThisComputer(parts.hostname),
          account: user ? { user, pass } : undefined,
        };
      }
    }
  } catch {
    // Not decodable. The error would repeat the value.
  }
  addIssue({
    code: "custom",
    message:
      "must look like smtps://user:password@mail.example.ch. Special characters in the user or the password are written " +
      "as in any address, for example %40 for @ and %23 for #",
  });
  return z.NEVER;
});

/** All that is needed to migrate the database and to load the foods. compose.yaml gives that service nothing else. */
const databaseSettings = z.object({
  DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
  DATA_DIR: z.string().default("/data"),
});

const settings = databaseSettings.extend({
  APP_URL: appUrl,
  AUTH_SECRET: z.string().min(32),
  AUTH_SECRET_PREVIOUS: z.string().min(32).optional(),
  // Only needed until there is a household, see src/db/migrate.ts.
  SETUP_TOKEN: z.string().min(32).optional(),
  TRUSTED_PROXIES: z
    .string()
    .default("")
    .transform((list) => list.split(",").map((entry) => entry.trim()).filter(Boolean))
    // A mistyped entry must not go unnoticed: the login limits depend on this list.
    .pipe(z.array(z.union([z.ipv4(), z.ipv6(), z.cidrv4(), z.cidrv6()]))),
  // Anything else could not be sent, and the error about it would contain the key.
  ANTHROPIC_API_KEY: z.string().regex(/^[\w-]+$/, "contains spaces or other characters that no key has").optional(),
  AI_MODEL: z.enum(AI_MODELS, { error: `must be one of ${AI_MODELS.join(", ")}` }).default(AI_MODELS[0]),
  AI_MONTHLY_LIMIT_USD: aiLimit(AI_LIMITS.usdPerMonth),
  AI_DAILY_REQUESTS: aiLimit(AI_LIMITS.requestsPerPersonAndDay).pipe(z.int({ error: "must be a whole number" })),
  SMTP_URL: mailServer.optional(),
  MAIL_FROM: z.email({ error: "must be an email address and nothing else" }).optional(),
  // Only to say whether there is one. The app makes no backups and cannot see them.
  BACKUP_PUBLIC_KEY: backupKey.optional(),
});

const schema = settings.superRefine(({ AI_MODEL: model, AI_MONTHLY_LIMIT_USD: limit, SMTP_URL, MAIL_FROM }, { addIssue }) => {
  if (!SMTP_URL !== !MAIL_FROM) {
    const [missing, other] = SMTP_URL ? ["MAIL_FROM", "SMTP_URL"] : ["SMTP_URL", "MAIL_FROM"];
    addIssue({ code: "custom", path: [missing], message: `is missing, and ${other} needs it` });
  }
  // With a lower limit, every request would be refused as if the month were used up, even in the next one.
  const cost = highestCostOf(model) / MICRO_USD;
  if (limit >= cost) return;
  addIssue({
    code: "custom",
    path: ["AI_MONTHLY_LIMIT_USD"],
    message: `${limit} US dollars are too little for one request to ${model}, which can cost ${cost}`,
  });
});

export type Env = z.infer<typeof schema>;

/** Validates the settings of the app. The error names the faulty keys, and no value that could be secret. */
export const parseEnv = (raw: RawSettings): Env => parse(schema, raw);

export const parseDatabaseEnv = (raw: RawSettings): DatabaseEnv => parse(databaseSettings, raw);

type RawSettings = Record<string, string | undefined>;
type DatabaseEnv = z.infer<typeof databaseSettings>;

function parse<T>(expected: z.ZodType<T>, raw: RawSettings): T {
  // Compose passes unset variables through as empty strings.
  const set = Object.fromEntries(Object.entries(raw).filter(([, value]) => value !== ""));
  const result = expected.safeParse(set);
  if (result.success) return result.data;
  const problems = result.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`);
  throw new Error(`Invalid settings. ${problems.join("; ")}`);
}

let database: DatabaseEnv | undefined;
let all: Env | undefined;

const read = (key: keyof Env) =>
  key in databaseSettings.shape
    ? (database ??= parseDatabaseEnv(process.env))[key as keyof DatabaseEnv]
    : (all ??= parseEnv(process.env))[key];

/** Settings of this process, read on first access so that `next build` needs none. */
export const env = Object.defineProperties(
  {} as Env,
  Object.fromEntries(
    Object.keys(schema.shape).map((key) => [key, { enumerable: true, get: () => read(key as keyof Env) }]),
  ),
);

/** Whether others can reach the app, and not only whoever sits at this computer. Http is only allowed there. */
export const isOnServer = (): boolean => env.APP_URL.startsWith("https:");
