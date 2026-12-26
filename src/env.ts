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

const settings = z.object({
  DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
  APP_URL: appUrl,
  AUTH_SECRET: z.string().min(32),
  AUTH_SECRET_PREVIOUS: z.string().min(32).optional(),
  SETUP_TOKEN: z.string().min(32),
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
  DATA_DIR: z.string().default("/data"),
});

/** With a lower limit, every request would be refused as if the month were used up, even in the next one. */
const schema = settings.superRefine(({ AI_MODEL: model, AI_MONTHLY_LIMIT_USD: limit }, { addIssue }) => {
  const cost = highestCostOf(model) / MICRO_USD;
  if (limit >= cost) return;
  addIssue({
    code: "custom",
    path: ["AI_MONTHLY_LIMIT_USD"],
    message: `${limit} US dollars are too little for one request to ${model}, which can cost ${cost}`,
  });
});

export type Env = z.infer<typeof schema>;

/** Validates settings. The error names the faulty keys, and no value that could be secret. */
export function parseEnv(raw: Record<string, string | undefined>): Env {
  // Compose passes unset variables through as empty strings.
  const set = Object.fromEntries(Object.entries(raw).filter(([, value]) => value !== ""));
  const result = schema.safeParse(set);
  if (result.success) return result.data;
  const problems = result.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`);
  throw new Error(`Invalid settings. ${problems.join("; ")}`);
}

let parsed: Env | undefined;

/** Settings of this process, read on first access so that `next build` needs none. */
export const env = Object.defineProperties(
  {} as Env,
  Object.fromEntries(
    Object.keys(schema.shape).map((key) => [
      key,
      { enumerable: true, get: () => (parsed ??= parseEnv(process.env))[key as keyof Env] },
    ]),
  ),
);
