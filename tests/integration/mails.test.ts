import { eq, isNull, sql } from "drizzle-orm";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import { db } from "@/db/client";
import { session, user } from "@/db/schema/auth";
import { mail } from "@/db/schema/mail";
import { securityEvent } from "@/db/schema/security";
import { shareLastBackup } from "@/last-backup";
import { messages } from "@/messages";
import { createAdminResetLink, createInvitation, createResetLink } from "@/server/access-tokens";
import { acceptInvitation, changePassword, resetPassword } from "@/server/accounts";
import { completeLogin, login, LoginFailedError } from "@/server/auth";
import { InvalidCodeError } from "@/server/errors";
import { removeLogin, setRole, turnOffTwoFactorFor } from "@/server/logins";
import { alertAboutMissingBackup } from "@/server/mail/missing-backup";
import { sendDueMails } from "@/server/mail/outbox";
import { mailState } from "@/server/mail/state";
import { confirmTwoFactor, renewRecoveryCodes, startTwoFactor } from "@/server/two-factor";
import { openMailbox } from "../mailbox";
import {
  admin,
  codeFor,
  countRows,
  emptyDatabase,
  NEW_PASSWORD,
  PASSWORD,
  setupAdmin,
  signIn,
  startDatabase,
  tokenOf,
} from "./auth-helpers";
import { Browser } from "./browser";

vi.mock("next/headers", () => import("./next-headers"));

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const texts = messages.en.mail.about;
const pass = (ms: number) => vi.setSystemTime(Date.now() + ms);

let mailbox: Awaited<ReturnType<typeof openMailbox>>;
let database: Awaited<ReturnType<typeof startDatabase>>;
let notes: string;
beforeAll(async () => {
  mailbox = await openMailbox();
  notes = await mkdtemp(join(tmpdir(), "backup-status-"));
  database = await startDatabase({ SMTP_URL: mailbox.url, MAIL_FROM: "essen@example.ch", BACKUP_STATUS_DIR: notes });
});
afterAll(async () => {
  await database.stop();
  await mailbox.close();
  await rm(notes, { recursive: true });
});

beforeEach(async () => {
  await emptyDatabase();
  mailbox.refuse("");
  mailbox.empty();
  vi.useFakeTimers({ toFake: ["Date"] });
  return () => void vi.useRealTimers();
});

/** Sends what is due, and returns the subjects with whom they went to. */
async function sent() {
  await sendDueMails();
  return mailbox
    .empty()
    .map(({ to, subject }) => `${to.split("@")[0]}: ${subject}`)
    .sort();
}

const inEnglish = () => db.update(user).set({ locale: "en" });

/** An administrator and a member who are signed in, after all mails about that. */
async function household() {
  const annasBrowser = new Browser("203.0.113.1");
  const beatsBrowser = new Browser("203.0.113.2");
  const anna = await setupAdmin(annasBrowser);
  const { url } = await createInvitation(anna, {});
  await acceptInvitation({ token: tokenOf(url), name: "Beat", email: "beat@example.ch", password: PASSWORD });
  await inEnglish();
  const beat = await signIn("beat@example.ch", PASSWORD, beatsBrowser);
  await sendDueMails();
  mailbox.empty();
  return { anna, beat, annasBrowser, beatsBrowser };
}

/** As if everybody had just typed their password again. */
const confirmed = () => db.update(session).set({ confirmedAt: new Date() });

const enter = (email: string, browser: Browser, password = PASSWORD) =>
  login({ email, password }, { address: browser.address, userAgent: browser.userAgent }, browser.jar.get("known_device"));

describe("a sign-in", () => {
  test("in a new browser is told to the person, in their language, with time and device", async () => {
    await household();
    const phone = new Browser(undefined, "Mozilla/5.0 (iPhone; CPU iPhone OS 19_0) AppleWebKit Version/19.0 Safari/604.1");
    vi.setSystemTime(new Date("2026-12-27T22:30:00Z"));
    await enter("beat@example.ch", phone);
    await sendDueMails();
    const [received, ...others] = mailbox.empty();
    expect(others).toEqual([]);
    expect(received).toMatchObject({ from: "essen@example.ch", to: "beat@example.ch", subject: texts.login.subject });
    expect(received!.headers.from).toBe("Tellerwoche <essen@example.ch>");
    expect(received!.headers["auto-submitted"]).toBe("auto-generated");
    expect(received!.text).toContain("27 December 2026");
    expect(received!.text).toContain("Safari, iPhone");
    // Neither who else lives there nor where somebody was.
    expect(JSON.stringify(received)).not.toMatch(/Anna|Testhaushalt|203\.0\.113/);
    expect(await sent()).toEqual([]);
  });

  test("in a browser that is known is no news", async () => {
    const { beatsBrowser } = await household();
    const result = await enter("beat@example.ch", beatsBrowser);
    expect(result).toHaveProperty("tokens");
    expect(await sent()).toEqual([]);
  });

  test("that fails is not told, or strangers could fill a mailbox", async () => {
    await household();
    await expect(enter("beat@example.ch", new Browser(), "wrong password")).rejects.toThrow(LoginFailedError);
    await expect(enter("nobody@example.ch", new Browser())).rejects.toThrow(LoginFailedError);
    expect(await sent()).toEqual([]);
  });
});

describe("the right password without the second step", () => {
  async function withTwoFactor() {
    const { beat, beatsBrowser } = await household();
    const { uri } = await startTwoFactor(beat);
    await confirmTwoFactor(beat, { code: codeFor(uri) });
    await sendDueMails();
    mailbox.empty();
    pass(MINUTE);
    return { beat, beatsBrowser, code: () => codeFor(uri) };
  }

  async function challenge(browser = new Browser()) {
    const result = await enter("beat@example.ch", browser);
    if (!("challenge" in result)) throw new Error("Expected a challenge");
    return result.challenge;
  }

  test("is told once the time for the code is over, and three times a day at most", async () => {
    await withTwoFactor();
    await challenge();
    await challenge();
    pass(4 * MINUTE);
    expect(await sent()).toEqual([]);
    pass(2 * MINUTE);
    const once = [`beat: ${texts.login_unfinished.subject}`];
    expect(await sent()).toEqual([...once, ...once]);
    const later = async () => {
      await challenge();
      pass(6 * MINUTE);
      return sent();
    };
    expect(await later()).toEqual(once);
    expect(await later()).toEqual([]);
    pass(24 * HOUR);
    expect(await later()).toEqual(once);
  });

  test("is told again after a new password, however often it was the old one", async () => {
    const { beat } = await withTwoFactor();
    for (let n = 0; n < 4; n++) await challenge();
    pass(6 * MINUTE);
    expect(await sent()).toHaveLength(3);
    // The mail about this one still waits when the password changes, and is then about one that is worth nothing.
    await challenge();
    await confirmed();
    await changePassword(beat, { password: NEW_PASSWORD });
    expect(await sent()).toEqual([`beat: ${texts.password_changed.subject}`]);
    expect(await enter("beat@example.ch", new Browser(), NEW_PASSWORD)).toHaveProperty("challenge");
    pass(6 * MINUTE);
    expect(await sent()).toEqual([`beat: ${texts.login_unfinished.subject}`]);
  });

  test("is no news once the code follows", async () => {
    const { code } = await withTwoFactor();
    const token = await challenge();
    const another = await challenge();
    await completeLogin({ challenge: token, code: code() }, { address: null, userAgent: null });
    expect(await sent()).toEqual([`beat: ${texts.login.subject}`]);
    // Somebody else tried at the same time.
    expect(another).not.toBe(token);
    pass(6 * MINUTE);
    expect(await sent()).toEqual([`beat: ${texts.login_unfinished.subject}`]);
  });

  test("followed by ten wrong codes means that somebody knows it", async () => {
    await withTwoFactor();
    for (let n = 1; n <= 10; n++) {
      if (n === 10) pass(16 * MINUTE);
      const token = await challenge(new Browser(`203.0.113.${n}`));
      const guess = completeLogin({ challenge: token, code: "000000" }, { address: `203.0.113.${n}`, userAgent: null });
      await expect(guess).rejects.toThrow(InvalidCodeError);
    }
    expect(await sent()).toContain(`beat: ${texts.password_known.subject}`);
  });
});

describe("what happens to a login", () => {
  test("is told to its owner, whoever did it", async () => {
    const { anna, beat } = await household();
    const { url } = await createResetLink(anna, beat.userId);
    expect(await sent()).toEqual([`beat: ${texts.reset_link_created.subject}`]);
    await resetPassword({ token: tokenOf(url), password: NEW_PASSWORD });
    expect(await sent()).toEqual([`beat: ${texts.password_reset.subject}`]);
    const again = await signIn("beat@example.ch", NEW_PASSWORD);
    await sent();
    await changePassword(again, { password: "another long sentence" });
    expect(await sent()).toEqual([`beat: ${texts.password_changed.subject}`]);
    const { uri } = await startTwoFactor(again);
    await confirmTwoFactor(again, { code: codeFor(uri) });
    expect(await sent()).toEqual([`beat: ${texts.two_factor_enabled.subject}`]);
    await renewRecoveryCodes(again);
    expect(await sent()).toEqual([`beat: ${texts.recovery_codes_renewed.subject}`]);
    await turnOffTwoFactorFor(anna, beat.userId);
    expect(await sent()).toEqual([`beat: ${texts.two_factor_disabled.subject}`]);
  });

  test("on the server as well, by a command that ends at once", async () => {
    await household();
    await createAdminResetLink(admin.email, { disableTwoFactor: true });
    expect(await sent()).toEqual([
      `anna: ${texts.reset_link_created.subject}`,
      `anna: ${texts.two_factor_disabled.subject}`,
    ]);
  });

  test("a stolen sign-in ends with a mail", async () => {
    const { beatsBrowser } = await household();
    const thief = new Browser("203.0.113.66");
    thief.jar.set("refresh_token", beatsBrowser.jar.get("refresh_token")!);
    beatsBrowser.loseAccessToken();
    await beatsBrowser.request();
    pass(31_000);
    // Several pages at once, as a browser asks for them.
    await Promise.all(Array.from({ length: 5 }, () => thief.request()));
    expect(await sent()).toEqual([`beat: ${texts.refresh_reused.subject}`]);
    expect(await db.$count(securityEvent, eq(securityEvent.type, "refresh_reused"))).toBe(1);
  });

  test("new logins and new rights are told to all administrators", async () => {
    const { anna, beat } = await household();
    await setRole(anna, beat.userId, "admin");
    expect(await sent()).toEqual([`anna: ${texts.admin_added.subject}`, `beat: ${texts.admin_added.subject}`]);
    const { url } = await createInvitation(anna, {});
    await acceptInvitation({ token: tokenOf(url), name: "Mia", email: "mia@example.ch", password: PASSWORD });
    expect(await sent()).toEqual([`anna: ${texts.invitation_used.subject}`, `beat: ${texts.invitation_used.subject}`]);
  });

  test("a mail to a login that is gone meanwhile is dropped", async () => {
    const { anna, beat } = await household();
    await createResetLink(anna, beat.userId);
    await removeLogin(anna, beat.userId);
    expect(await sent()).toEqual([]);
    expect(await db.$count(mail, isNull(mail.sentAt))).toBe(0);
  });

  test("if the change fails, there is no mail either", async () => {
    const { beat } = await household();
    await db.execute(sql`alter table security_event add constraint broken check (false) not valid`);
    await expect(changePassword(beat, { password: NEW_PASSWORD })).rejects.toThrow();
    await db.execute(sql`alter table security_event drop constraint broken`);
    expect(await sent()).toEqual([]);
  });
});

describe("a mail server that does not take a mail", () => {
  const log = () => vi.spyOn(console, "error").mockImplementation(() => {});

  test("gets it again later, and the settings and the log say so", async () => {
    const { anna, beat } = await household();
    const written = log();
    mailbox.refuse("550 5.1.1 <beat@example.ch>: Mailbox unknown");
    await createResetLink(anna, beat.userId);
    expect(await mailState()).toBe("on");
    expect(await sent()).toEqual([]);
    expect(await mailState()).toBe("failing");
    expect(written.mock.calls.flat().join(" ")).toMatch(/Mailbox unknown/);
    // The log is no place for addresses.
    expect(written.mock.calls.flat().join(" ")).not.toContain("beat@");
    mailbox.refuse("");
    expect(await sent()).toEqual([]);
    pass(2 * MINUTE);
    expect(await sent()).toEqual([`beat: ${texts.reset_link_created.subject}`]);
    expect(await mailState()).toBe("on");
    written.mockRestore();
  });

  test("does not get it forever", async () => {
    const { anna, beat } = await household();
    const written = log();
    mailbox.refuse("451 Later");
    await createResetLink(anna, beat.userId);
    let attempts = 0;
    for (let quarter = 0; quarter < 4 * 49; quarter++) {
      const before = written.mock.calls.length;
      await sendDueMails();
      attempts += written.mock.calls.length - before;
      pass(15 * MINUTE);
    }
    expect(attempts).toBeLessThan(12);
    expect(written.mock.calls.filter((line) => line.join(" ").includes("given up"))).toHaveLength(1);
    // It still did not get through, and stays the only thing that says so until another one does.
    expect(await mailState()).toBe("failing");
    await confirmed();
    await createResetLink(anna, beat.userId);
    pass(49 * HOUR);
    await sendDueMails();
    expect(await countRows("mail")).toBe(1);
    mailbox.refuse("");
    await confirmed();
    await setRole(anna, beat.userId, "admin");
    expect(await sent()).toEqual([`anna: ${texts.admin_added.subject}`, `beat: ${texts.admin_added.subject}`]);
    expect(await mailState()).toBe("on");
    written.mockRestore();
  });

  test("is asked less and less often to take the same one if the database has no room for a note", async () => {
    const { anna, beat } = await household();
    await createResetLink(anna, beat.userId);
    await db.execute(sql`alter table mail add constraint full_disk check (sent_at is null) not valid`);
    try {
      await expect(sendDueMails()).rejects.toThrow();
      for (let n = 0; n < 24 * 6; n++) {
        pass(10 * MINUTE);
        await sendDueMails().catch(() => {});
      }
    } finally {
      await db.execute(sql`alter table mail drop constraint full_disk`);
    }
    expect(mailbox.empty().length).toBeLessThan(12);
  });

  test("gets nothing at all if it cannot encrypt, unless it is on the same computer", async () => {
    vi.resetModules();
    // The same mailbox under a name that the app does not take for this computer.
    vi.stubEnv("SMTP_URL", mailbox.url.replace("127.0.0.1", "0.0.0.0"));
    try {
      const { sendMail } = await import("@/server/mail/send");
      const mail = { to: "beat@example.ch", subject: "Test", text: "Test" };
      await expect(sendMail(mail)).rejects.toThrow(/TLS/);
      expect(mailbox.empty()).toEqual([]);
    } finally {
      vi.stubEnv("SMTP_URL", mailbox.url);
    }
  });
});

describe("a missing backup", () => {
  const madeBefore = (ms: number) => shareLastBackup({ state: "made", at: new Date(Date.now() - ms) }, notes);

  test("is told to the administrators, once a day", async () => {
    await household();
    await madeBefore(47 * HOUR);
    await alertAboutMissingBackup();
    expect(await sent()).toEqual([]);
    await madeBefore(49 * HOUR);
    await alertAboutMissingBackup();
    expect(await sent()).toEqual([`anna: ${texts.backup_missing.subject}`]);
    pass(23 * HOUR);
    await alertAboutMissingBackup();
    expect(await sent()).toEqual([]);
    pass(2 * HOUR);
    await shareLastBackup({ state: "none" }, notes);
    await alertAboutMissingBackup();
    expect(await sent()).toEqual([`anna: ${texts.backup_missing.subject}`]);
  });

  test("is told as well when nobody can tell, as with a folder that the backup service may not open", async () => {
    await household();
    await rm(join(notes, "last-backup"), { force: true });
    await alertAboutMissingBackup();
    expect(await sent()).toEqual([`anna: ${texts.backup_missing.subject}`]);
  });

  test("is not told twice in a day because the first mail had to wait long", async () => {
    await household();
    await madeBefore(49 * HOUR);
    const written = vi.spyOn(console, "error").mockImplementation(() => {});
    mailbox.refuse("451 Later");
    await alertAboutMissingBackup();
    const start = Date.now();
    const subjects: string[] = [];
    while (subjects.length === 0) {
      subjects.push(...(await sent()));
      pass(HOUR);
      if (Date.now() - start > 36 * HOUR) mailbox.refuse("");
    }
    // It was written more than two days ago then, but sent only a few hours ago.
    expect(Date.now() - start).toBeGreaterThan(39 * HOUR);
    pass(10 * HOUR);
    await alertAboutMissingBackup();
    expect(await sent()).toEqual([]);
    written.mockRestore();
  });
});

test("without a mail server, nothing is kept for later", async () => {
  vi.resetModules();
  vi.stubEnv("SMTP_URL", "");
  vi.stubEnv("MAIL_FROM", "");
  try {
    const { createAdminResetLink: create } = await import("@/server/access-tokens");
    const { mailState: state } = await import("@/server/mail/state");
    await setupAdmin();
    await db.execute(sql`delete from mail`);
    await create(admin.email);
    expect(await countRows("mail")).toBe(0);
    expect(await state()).toBe("off");
  } finally {
    vi.stubEnv("SMTP_URL", mailbox.url);
    vi.stubEnv("MAIL_FROM", "essen@example.ch");
  }
});
