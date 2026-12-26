import { hash } from "@node-rs/argon2";
import { expect } from "@playwright/test";
import { laterCookie } from "@/server/cookies";
import { admin, APP_URL, AUTH_SECRET, member, SETUP_TOKEN } from "./app";
import { db, emptyDatabase } from "./db";
import type { Visit } from "./everywhere";
import { failOnViolations } from "./policy";

// The functions of the app run in this process too, and want to see complete settings.
Object.assign(process.env, { APP_URL, SETUP_TOKEN, AUTH_SECRET });

/** Anna, who is the administrator, Beat, and Mia, who has no login. Returns the ids of the people. */
export async function createHousehold() {
  await emptyDatabase();
  const passwordHash = await hash(admin.password);
  const [household] = await db`insert into household (name) values ('Zuhause') returning id`;
  const add = async (name: string, role: string, email?: string) => {
    const [user] = email
      ? await db`insert into "user" (email, password_hash) values (${email}, ${passwordHash}) returning id`
      : [];
    const [person] = await db`
      insert into person (household_id, user_id, name, role, goals_visible)
      values (${household!.id}, ${user?.id ?? null}, ${name}, ${role}, ${email ? false : null}) returning id`;
    return person!.id as string;
  };
  return {
    anna: await add(admin.name, "admin", admin.email),
    beat: await add(member.name, "member", member.email),
    mia: await add("Mia", "member"),
  };
}

type Screen = Pick<Visit, "page" | "t">;

/**
 * Fills in the login. Where it leads differs, so the test waits for that itself. From here on, pages must keep to
 * their policy. The advice to turn on two-factor login is put away, as it would stand above every page.
 */
export async function signIn({ page, t }: Screen, { email, password } = admin) {
  await failOnViolations(page.context());
  await page.goto("/login");
  const [user] = await db`select id from "user" where email = ${email}`;
  if (user) {
    const { name, value } = laterCookie(user.id as string);
    await page.context().addCookies([{ name, value, url: page.url(), httpOnly: true, sameSite: "Lax" }]);
  }
  await page.getByLabel(t.fields.email).fill(email);
  await page.getByLabel(t.fields.password, { exact: true }).fill(password);
  await page.getByRole("button", { name: t.login.submit }).click();
}

export async function signOut({ page, t }: Screen) {
  await page.goto("/einstellungen");
  await page.getByRole("button", { name: t.actions.signOut }).click();
  await expect(page).toHaveURL("/login");
}

/** As if the last confirmation of every session was too long ago for protected actions. */
export const expireConfirmations = () => db`update session set confirmed_at = now() - interval '1 hour'`;
