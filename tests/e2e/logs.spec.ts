import { readFileSync } from "node:fs";
import { expect, type Page, test } from "@playwright/test";
import { messages } from "@/messages";
import { admin, AUTH_SECRET, member, NEW_PASSWORD } from "./app";
import { totpCode } from "./authenticator";
import { db } from "./db";
import { createHousehold, signIn } from "./household";
import { HIDDEN_GOALS, HIDDEN_WEIGHT, secretsIn, serverLog } from "./server-log";

const TOKEN = "q".repeat(43);

/** The ID under which the browser calls a form of the login. */
function actionId(name: string): string {
  const { node } = JSON.parse(readFileSync(".next/server/server-reference-manifest.json", "utf8")) as { node: Record<string, { exportedName?: string }> };
  return Object.keys(node).find((id) => node[id]!.exportedName === name)!;
}

// global-setup.ts looks for secrets in what the server writes during all browser tests. Here it gets every reason
// to write some: the database refuses what people enter, and its error quotes the whole row.

const t = messages.en;
let people: Awaited<ReturnType<typeof createHousehold>>;
test.beforeEach(async () => {
  people = await createHousehold();
});

/** Does something while no row of a table can be written. Returns what the server has logged about it. */
async function whileRefusing(table: string, act: () => Promise<void>): Promise<string> {
  const before = serverLog().length;
  await db`alter table ${db(table)} add constraint broken check (false) not valid`;
  try {
    await act();
    await expect.poll(() => serverLog().slice(before)).toContain("broken");
  } finally {
    await db`alter table ${db(table)} drop constraint broken`;
  }
  return serverLog().slice(before);
}

const refused = (page: Page) => expect(page.getByText(t.errors.unavailable)).toBeVisible();

async function arrive(page: Page, login = admin) {
  await signIn({ page, t }, login);
  await expect(page.getByRole("heading", { level: 1, name: t.week.current })).toBeVisible();
}

test("a code for signing in is found in the log, and a place in the built code is not taken for one", () => {
  expect(secretsIn("Refused 130476")).toHaveLength(1);
  for (const end of [")", ") {", ""]) expect(secretsIn(`    at async handle (/app/server.js:1:130476${end}`)).toEqual([]);
});

test("a login that fails leaves no email, password or token in the log", async ({ page }) => {
  const log = await whileRefusing("session", async () => {
    await signIn({ page, t });
    await refused(page);
  });
  expect(secretsIn(log)).toEqual([]);
});

test("goals that cannot be saved are not in the log", async ({ page }) => {
  await arrive(page);
  await page.goto("/einstellungen/ziele");
  for (const [goal, value] of Object.entries(HIDDEN_GOALS)) {
    await page.getByLabel(t.goals.fields[goal as keyof typeof HIDDEN_GOALS]).fill(String(value));
  }
  const log = await whileRefusing("person", async () => {
    await page.getByRole("button", { name: t.actions.save }).click();
    await refused(page);
  });
  expect(secretsIn(log)).toEqual([]);
});

test("a weight that cannot be saved is not in the log", async ({ page }) => {
  await arrive(page);
  await page.goto("/einstellungen/gewicht");
  await page.getByLabel(t.weight.field).fill(String(HIDDEN_WEIGHT));
  const log = await whileRefusing("weight", async () => {
    await page.getByRole("main").getByRole("button", { name: t.actions.save }).click();
    await expect(page.getByText(t.errors.unconfirmed)).toBeVisible();
  });
  expect(secretsIn(log)).toEqual([]);
});

test("a link that cannot be created or used is not in the log", async ({ page }) => {
  await arrive(page);
  await page.goto(`/einstellungen/personen/${people.beat}`);
  const create = page.getByRole("button", { name: t.person.resetSubmit });
  const creating = await whileRefusing("access_token", async () => {
    await create.click();
    await refused(page);
  });
  await create.click();
  const link = await page.getByLabel(t.link.label, { exact: true }).inputValue();
  await page.goto(link);
  await page.getByLabel(t.fields.newPassword, { exact: true }).fill(NEW_PASSWORD);
  const using = await whileRefusing("user", async () => {
    await page.getByRole("button", { name: t.reset.submit }).click();
    await refused(page);
  });
  expect(secretsIn(creating + using)).toEqual([]);
  expect(using).not.toContain(new URL(link).pathname.split("/").at(-1));
});

test("neither is what belongs to two-factor login", async ({ page }) => {
  await arrive(page, member);
  await page.goto("/einstellungen/zwei-faktor");
  await page.getByRole("button", { name: t.twoFactor.start }).click();
  const secret = await page.getByRole("definition").innerText();
  const code = totpCode(secret);
  await page.getByRole("textbox", { name: t.fields.code }).fill(code);
  const log = await whileRefusing("user", async () => {
    await page.getByRole("button", { name: t.twoFactor.confirm }).click();
    await refused(page);
  });
  expect(secretsIn(log)).toEqual([]);
  for (const one of [code, secret, secret.replaceAll(" ", "")]) expect(log).not.toContain(one);
});

test("a page that fails says why in the log, and nothing about who asked", async ({ page }) => {
  await arrive(page);
  const before = serverLog().length;
  await db`alter table food_pref rename to food_pref_gone`;
  try {
    await page.goto("/vorrat");
    await expect.poll(() => serverLog().slice(before)).toContain("food_pref");
  } finally {
    await db`alter table food_pref_gone rename to food_pref`;
  }
  expect(secretsIn(serverLog().slice(before))).toEqual([]);
});

test("requests that are too large or broken leave a few short lines, however many come", async ({ request, baseURL }) => {
  const before = serverLog().length;
  const large = "a".repeat(1.2e6);
  const post = (path: string, data: string, headers: Record<string, string> = {}) =>
    request.post(path, { data, headers: { origin: baseURL!, "content-type": "text/plain", ...headers } });
  for (let n = 1; n <= 10; n++) {
    await post("/login", large, { "content-type": "multipart/form-data; boundary=x" });
    await post("/login", "--x", { "content-type": "multipart/form-data; boundary=x" });
    await post("/login", "[", { "next-action": "60".padEnd(42, "a") });
  }
  // Next.js would write this address, and the end of it is a secret.
  await post(`/einladung/${TOKEN}`, "a".repeat(11e6));
  expect((await request.get("/api/health")).ok()).toBe(true);
  const log = serverLog().slice(before);
  expect(log.length).toBeLessThan(1000);
  expect(log).not.toMatch(/\n\s+at /);
  expect(log).not.toContain(TOKEN);
});

test("a stranger who causes ever new errors neither fills the log nor hides those of the app", async ({ page, request, baseURL }) => {
  await arrive(page);
  const before = serverLog().length;
  const headers = { origin: baseURL!, "content-type": "text/plain", "next-action": actionId("loginAction") };
  const send = (n: number, data: string) => request.post("/login", { data: data.replaceAll("#", String(n)), headers });
  for (let n = 1; n <= 210; n++) await send(n, '[null,"$ny#"]');
  expect(serverLog().slice(before).length).toBeLessThan(1000);
  await db`alter table shopping_list rename to shopping_list_gone`;
  try {
    await page.goto("/einkauf");
    await expect.poll(() => serverLog().slice(before)).toContain("shopping_list");
  } finally {
    await db`alter table shopping_list_gone rename to shopping_list`;
  }
});

const EXAMPLES = {
  password: `Form failed: ${admin.password}`,
  "password in an address": "POST /login?password=correct+horse+battery",
  "beginning of a password": `Unexpected token 'c', "${admin.password.slice(0, 10)}"... is not valid JSON`,
  "setting of the server": `AUTH_SECRET ${AUTH_SECRET}`,
  email: "Key (email)=(anna@example.ch) already exists.",
  "email in an address": "GET /login?email=anna%40example.ch",
  "email in an address that is cut off": "GET /login?email=anna%40example.ch&next=%E0%A4%A",
  goal: `Failing row contains (Beat, ${HIDDEN_GOALS.kcal}, null)`,
  "goal beside its name": '{"goalKcal":2100}',
  "goal without that word": "{ kcal: 2100 }",
  "weight in kilos": `Form failed: ${HIDDEN_WEIGHT} is too much`,
  "weight in grams": `Failing row contains (Beat, ${HIDDEN_WEIGHT * 1000})`,
  "weight beside its name": '{"day":"today","weight":"72400"}',
  "weight in a row of the database": "Failing row contains (Beat, 2026-12-26, 72400).",
  "weight in a query": "Failed query: insert into weight params: Beat,2026-12-26,72400",
  cookie: "cookie: refresh_token=x",
  "cookie of a known device": "cookie: known_device=x",
  "access token": "eyJhbGciOi.eyJzdWIi.c2ln",
  "address of an invitation": `GET /einladung/${TOKEN} 500`,
  "hash of a password": "$argon2id$v=19$m=19456",
  "hash of a token": "a1".repeat(32),
  "two-factor secret": "JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP",
  "two-factor secret as it is shown": "JBSW Y3DP EHPK 3PXP JBSW Y3DP EHPK 3PXP",
  "code for signing in": "code 123456 is wrong",
  "code for signing in as it is shown": "code 123 456 is wrong",
  "recovery code": "code abcde-fgh23 is wrong",
  "recovery code in capitals": "code ABCDE-FGH23 is wrong",
  "key for the AI": "x-api-key: sk-ant-api03-another",
  "address of the database": "postgres://app:x@db/app",
};
for (const [what, line] of Object.entries(EXAMPLES)) {
  test(`the check notices a ${what}`, () => expect(secretsIn(`Ready\n${line}\n`)).not.toEqual([]));
}
test("the check lets ordinary lines pass", () => {
  const lines = ['Form failed: relation "session" does not exist', "    at a (/app/.next/server/chunks/1.js:1:123456)", "digest: '1234567890'", "2026-12-26 10:00:00 Ready in 317ms"];
  expect(secretsIn(lines.join("\n"))).toEqual([]);
});
