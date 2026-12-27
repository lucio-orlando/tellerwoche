import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { MemberCtx } from "@/server/ctx";
import { API_KEY, stubApi } from "../claude-api";

const anna: MemberCtx = { userId: "", householdId: "", personId: "", role: "admin", sessionId: "", locale: null, language: "de-CH" };

beforeEach(() => {
  vi.resetModules();
  vi.stubEnv("DATABASE_URL", "postgres://user:password@localhost:5432/meal");
  vi.stubEnv("APP_URL", "https://essen.example.ch");
  vi.stubEnv("AUTH_SECRET", "a".repeat(32));
  vi.stubEnv("SETUP_TOKEN", "s".repeat(32));
  vi.stubEnv("ANTHROPIC_API_KEY", "");
  vi.stubEnv("AI_MODEL", "");
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("getAi", () => {
  test("without a key there is no AI, even if this computer could sign in otherwise", async () => {
    const api = stubApi(() => Response.json({}));
    vi.stubEnv("ANTHROPIC_AUTH_TOKEN", "token-of-somebody-else");
    vi.stubEnv("ANTHROPIC_PROFILE", "somebody-else");
    const { getAi } = await import("@/server/ai/provider");
    expect(getAi(anna)).toBeNull();
    expect(api.count()).toBe(0);
  });

  test("with a key there is", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", API_KEY);
    const { getAi } = await import("@/server/ai/provider");
    expect(getAi(anna)).not.toBeNull();
  });
});

describe("fakeAi, for the tests of what uses the AI", () => {
  const ONION = { quantity: { min: 2, max: 2 }, unit: null, foodName: "Zwiebel", note: null, kind: "food" as const };

  test("splits the lines it knows, and leaves the others as the real one would", async () => {
    const { fakeAi } = await import("../fake-ai");
    const ai = fakeAi({ lines: { "2 Zwiebeln": ONION } });
    expect(await ai.splitLines([{ index: 4, text: "2 Zwiebeln" }, { index: 6, text: "etwas" }])).toEqual([
      { index: 4, ...ONION },
      { index: 6, quantity: null, unit: null, foodName: null, note: null, kind: "food" },
    ]);
    expect(await ai.readRecipe("Impressum")).toBeNull();
  });

  test("gives a recipe with its split lines", async () => {
    const { fakeAi } = await import("../fake-ai");
    const recipe = { title: "Suppe", servings: 4, ingredientLines: ["2 Zwiebeln"], steps: ["Kochen."], imageUrl: null };
    const ai = fakeAi({ recipe, lines: { "2 Zwiebeln": ONION } });
    expect(await ai.readRecipe("Suppe")).toEqual({ recipe, lines: [{ index: 0, ...ONION }], isCut: false });
    expect(await fakeAi({ recipe, isCut: true }).readRecipe("Suppe")).toMatchObject({ isCut: true });
  });

  test("fails as told", async () => {
    const { fakeAi } = await import("../fake-ai");
    const { AiUnavailableError } = await import("@/server/ai/errors");
    const ai = fakeAi({ error: new AiUnavailableError("test") });
    await expect(ai.readRecipe("Suppe")).rejects.toThrow(AiUnavailableError);
    await expect(ai.splitLines([])).rejects.toThrow(AiUnavailableError);
  });
});
