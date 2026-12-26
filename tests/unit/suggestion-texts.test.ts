import { describe, expect, test } from "vitest";
import { atHomeText } from "@/app/(app)/rezepte/at-home-text";
import { reasonsText } from "@/app/(app)/plan/reasons-text";
import type { AtHome } from "@/domain/at-home";
import type { Reason } from "@/domain/suggestions";
import type { Locale } from "@/i18n/locale";
import { messages } from "@/messages";

const i18n = (locale: Locale) => ({ locale, t: messages[locale] });
const ALL: AtHome = { missing: [], unclear: 0, isSure: true, isAnyKnown: true, isNearlyAll: true };
const say = (given: Partial<AtHome>, locale: Locale = "de-CH") => atHomeText({ ...ALL, ...given }, i18n(locale));

describe("what is at home, in words", () => {
  test.each([
    [{}, "Alles da", ""],
    [{ isSure: false }, "Vermutlich alles da", ""],
    [{ missing: ["Lauch"] }, "Fast alles da", "Es fehlt: Lauch"],
    [{ missing: ["Lauch", "Ei"], isSure: false }, "Vermutlich fast alles da", "Es fehlen: Lauch und Ei"],
    // Nobody can say whether that is there, so it is not all.
    [{ unclear: 1 }, "Fast alles da", "1 Zutat ohne Angabe"],
    [{ missing: ["Lauch"], unclear: 2, isNearlyAll: false }, null, "Es fehlt: Lauch · 2 Zutaten ohne Angabe"],
  ])("%j", (given, summary, gaps) => {
    expect(say(given)).toEqual({ summary, gaps });
  });

  test("foods are called as people call them, each only once", () => {
    expect(say({ missing: ["Rahm, Durchschnitt", "Kuchenteig (mit Butter), ungebacken", "Rahm, sauer"] }).gaps).toBe("Es fehlen: Rahm und Kuchenteig");
    expect(say({ missing: ["Rahm, Durchschnitt", "Rahm, sauer"] }).gaps).toBe("Es fehlt: Rahm");
  });

  test("in the other languages", () => {
    expect(say({ missing: ["Lauch"], isSure: false }, "en")).toEqual({ summary: "Probably nearly everything at home", gaps: "Missing: Lauch" });
    expect(say({ missing: ["Lauch", "Ei"] }, "es")).toEqual({ summary: "Casi todo en casa", gaps: "Faltan: Lauch y Ei" });
  });
});

describe("why a recipe is suggested", () => {
  const people = [{ id: "a", name: "Anna" }, { id: "b", name: "Beat" }, { id: "m", name: "Mia" }];
  const because = (reasons: Reason[], eaters = ["a", "b", "m"]) => reasonsText(reasons, { people, eaters, viewerId: "a" }, i18n("de-CH"));
  const day = (...personIds: string[]): Reason => ({ kind: "day", personIds });

  test("one or two reasons, and below them what is missing", () => {
    expect(because([{ kind: "atHome", atHome: { ...ALL, missing: ["Lauch"] } }, day("a", "b", "m")])).toEqual({
      reasons: "Fast alles da · Passt zum Tag", gaps: "Es fehlt: Lauch",
    });
    expect(because([{ kind: "atHome", atHome: ALL }, { kind: "longAgo" }])).toEqual({ reasons: "Alles da · Lange nicht gekocht", gaps: "" });
  });

  test("whose day it is, unless it is that of everybody who eats", () => {
    expect(because([day("a")]).reasons).toBe("Passt zu deinem Tag");
    expect(because([day("a")], ["a"]).reasons).toBe("Passt zu deinem Tag");
    expect(because([day("a", "b")]).reasons).toBe("Passt zum Tag von Anna und Beat");
    expect(because([day("a", "b")], ["a", "b"]).reasons).toBe("Passt zum Tag");
    expect(because([day("b")], ["b"]).reasons).toBe("Passt zum Tag von Beat");
  });
});
