import { z } from "zod";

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

const schema = z.object({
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
  ANTHROPIC_API_KEY: z.string().optional(),
  AI_MODEL: z.string().default("claude-opus-5-6"),
  DATA_DIR: z.string().default("/data"),
});

export type Env = z.infer<typeof schema>;

/** Validates settings. The error names the faulty keys and never their values. */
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
