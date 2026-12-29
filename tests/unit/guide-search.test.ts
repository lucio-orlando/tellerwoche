import { describe, expect, test } from "vitest";
import { excerptOf, prepare } from "../../guide/find.js";
import { makePages } from "../../guide/pages";
import { placesOf } from "../../guide/places";

const places = placesOf(makePages());
const find = prepare(places);
const addressesFor = (typed: string) => find(typed).map(({ file, id }: { file: string; id: string }) => `${file}#${id}`);

describe("what people look for comes first", () => {
  test.each([
    ["port", "settings.html#APP_PORT"],
    ["how do I change the port?", "settings.html#APP_PORT"],
    ["app_port", "settings.html#APP_PORT"],
    ["lost phone", "safety.html#lost-phone"],
    ["my phone is gone", "safety.html#lost-phone"],
    ["2fa", "safety.html#lost-phone"],
    ["authenticator", "safety.html#lost-phone"],
    ["update", "backups.html#updating"],
    ["upgrade", "backups.html#updating"],
    ["new version", "backups.html#updating"],
    ["restore", "backups.html#restoring"],
    ["get my data back", "backups.html#restoring"],
    ["forgot password", "safety.html#forgotten"],
    ["reset password", "safety.html#forgotten"],
    ["traefik", "server.html#way-docker"],
    ["nginx", "server.html#way-proxy"],
    ["cloudflare", "server.html#way-tunnel"],
    ["raspberry pi", "server.html#a-server-with-docker"],
    ["unhealthy", "safety.html#the-backup-is-unhealthy"],
    ["form refused", "safety.html#every-form-is-refused"],
    ["does not start", "safety.html#the-app-does-not-start"],
    ["home screen", "server.html#phone"],
    ["iphone", "server.html#iphone"],
    ["offline", "how-it-works.html#without-reception"],
    ["supermarket without reception", "how-it-works.html#without-reception"],
    ["languages", "how-it-works.html#in-your-language"],
    ["invite", "how-it-works.html#invite-somebody"],
    ["barcode", "how-it-works.html#scanning"],
    ["ai cost", "settings.html#ai-cost"],
    ["price", "settings.html#ai-cost"],
    ["smtp", "settings.html#SMTP_URL"],
    ["windows", "computer.html#windows"],
    ["uninstall", "computer.html#remove"],
    ["hacked", "safety.html#break-in"],
    ["rsync", "backups.html#copies"],
    ["Zürich", "backups.html#backups"],
    ["ssl", "safety.html#there-is-no-certificate"],
    ["leftovers", "how-it-works.html#what-is-left-over"],
    ["kids", "how-it-works.html#children"],
    ["change domain", "settings.html#APP_URL"],
    ["delete account", "how-it-works.html#remove-somebody"],
    ["dark mode", "how-it-works.html#light-or-dark"],
    ["password", "safety.html#forgotten"],
    ["admin", "safety.html#administrators"],
    ["disk broke", "backups.html#new-server"],
    ["only administrator", "safety.html#locked-out"],
    ["code is wrong", "safety.html#every-code-from-the-phone-is-wrong"],
    ["budget", "settings.html#AI_MONTHLY_LIMIT_USD"],
  ])("%s", (typed, wanted) => {
    expect(addressesFor(typed).slice(0, 3)).toContain(wanted);
  });

  test.each([["port", "settings.html#APP_PORT"], ["update", "backups.html#updating"], ["restore", "backups.html#restoring"], ["traefik", "server.html#way-docker"], ["smtp", "settings.html#SMTP_URL"]])("%s, at the very top", (typed, wanted) => {
    expect(addressesFor(typed)[0]).toBe(wanted);
  });
});

test("finds nothing for what nobody has written about, and for nothing at all", () => {
  expect(find("xylophone")).toEqual([]);
  expect(find("  ")).toEqual([]);
  expect(find("?!")).toEqual([]);
});

test("shows at most a dozen places, and none of them twice", () => {
  const found = addressesFor("backup");
  expect(found).toHaveLength(12);
  expect(new Set(found).size).toBe(12);
});

test("knows every heading below the head of a page", () => {
  for (const [file, html] of makePages()) {
    if (file === "index.html") continue;
    const headings = [...html.slice(html.indexOf('<section class="part')).matchAll(/<h[234]/g)].length;
    expect(places.filter((place) => place.file === file && !/^(way-|windows$)/.test(place.id)), file).toHaveLength(headings);
  }
});

test("names the section of a place, but no button and no shorthand", () => {
  const port = places.find(({ id }) => id === "APP_PORT")!;
  expect(port).toMatchObject({ title: "APP_PORT", path: "Reaching the app", day: 4 });
  expect(port.text).toMatch(/^The port at which/);
  expect(places.filter(({ text }) => /\bCopy$|[<>]\/?(part|pre)\b/.test(text))).toEqual([]);
});

describe("the text beside a place", () => {
  const text = "The first sentence says little. After that, the port at which the app listens is explained in more words than fit beside it, so that the end of it is cut off somewhere.";

  test("shows where the word stands, and marks it", () => {
    const pieces = excerptOf(text, "ports", 60);
    expect(pieces.filter(({ isFound }: { isFound: boolean }) => isFound)).toEqual([{ text: "port", isFound: true }]);
    const shown = pieces.map((piece: { text: string }) => piece.text).join("");
    expect(shown).toMatch(/^… .* …$/);
    expect(shown.length).toBeLessThan(75);
  });

  test("starts at the beginning if the word is only in the title", () => {
    expect(excerptOf(text, "backup", 30)).toEqual([{ text: "The first sentence says …", isFound: false }]);
    expect(excerptOf("Short.", "backup", 30)).toEqual([{ text: "Short.", isFound: false }]);
  });
});
