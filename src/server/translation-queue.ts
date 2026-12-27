import type { Locale } from "@/i18n/locale";
import { getAi, type RecipeAi } from "./ai/provider";
import type { MemberCtx } from "./ctx";
import { assertAdmin, describeError } from "./errors";
import { createQueue } from "./import/queue";
import { AiOffError, type AiProblem, aiProblemOf } from "./import/resolve-lines";
import { getMissingTranslations, getRecipeLanguages, translateRecipe } from "./recipe-translations";

// Translates recipes while the app runs, as nobody should wait for that. Nothing here is stored: whatever a restart
// interrupts is missing, and an administrator can catch up on it.

/** After a change, so that somebody who corrects several things is asked about once. */
export const AFTER_CHANGE_MS = 60_000;
/** Answers take a few seconds. More at the same time would only reach the limits of the API. */
const AT_ONCE = 3;
/** So many failures in a row mean that the next ones would fail as well. */
const MAX_FAILURES = 3;
/** So long somebody who comes back sees how it ended. */
const SHOWN_MS = 60 * 60_000;

export type CatchUp = {
  total: number;
  /** Also those without an answer. */
  done: number;
  isRunning: boolean;
  /** Why some or all of the rest is still missing. */
  problem: AiProblem | null;
};

type State = {
  /** By recipe. */
  timers: Map<string, NodeJS.Timeout>;
  /** The last translation of each recipe that is waiting or running. */
  latest: Map<string, Promise<void>>;
  /** By household. */
  catchUps: Map<string, CatchUp & { endedAt: number | null }>;
  inTurn: ReturnType<typeof createQueue>;
};

/** Pages and actions can each have their own copy of this module, but there is only one server. */
const shared = globalThis as { __translations?: State };
const state = (shared.__translations ??= {
  timers: new Map(), latest: new Map(), catchUps: new Map(), inTurn: createQueue({ atOnce: AT_ONCE, waiting: 1000 }),
});

/**
 * One after the other for each recipe, so that the second one finds what the first has paid for. It can be asked for
 * twice: by the button right after an import, or by an import whose answer was lost and that is sent again.
 */
function translateInTurn(...[ctx, recipeId, ...how]: Parameters<typeof translateRecipe>): Promise<void> {
  const before = state.latest.get(recipeId)?.catch(() => {}) ?? Promise.resolve();
  const own = before
    .then(() => state.inTurn(() => translateRecipe(ctx, recipeId, ...how)))
    .finally(() => state.latest.get(recipeId) === own && state.latest.delete(recipeId));
  state.latest.set(recipeId, own);
  return own;
}

/**
 * Has a recipe translated that is new or that somebody has changed, if anything of it is missing. It counts for this
 * person like any other request. If a limit does not allow it, the recipe stays as it is.
 */
export function translateSoon(
  ctx: MemberCtx,
  recipeId: string,
  { isNew = false, ai = getAi(ctx) }: { isNew?: boolean; ai?: RecipeAi | null } = {},
): void {
  if (!ai) return;
  clearTimeout(state.timers.get(recipeId));
  const start = () => {
    state.timers.delete(recipeId);
    translateInTurn(ctx, recipeId, ai).catch(problemOf);
  };
  // Nothing waits for it when the app ends.
  state.timers.set(recipeId, setTimeout(start, isNew ? 0 : AFTER_CHANGE_MS).unref());
}

/**
 * Translates everything that is missing, without anybody having to wait. If it runs already, it just goes on. A language
 * that is chosen meanwhile is not part of it, as nobody has seen what that costs.
 */
export async function startCatchUp(ctx: MemberCtx, ai: RecipeAi | null = getAi(ctx, { isCatchUp: true })): Promise<void> {
  assertAdmin(ctx);
  if (!ai) throw new AiOffError();
  if (state.catchUps.get(ctx.householdId)?.isRunning) return;
  // Before anything takes time, so that a second tap finds it.
  const catchUp: CatchUp & { endedAt: number | null } = { total: 0, done: 0, isRunning: true, problem: null, endedAt: null };
  state.catchUps.set(ctx.householdId, catchUp);
  let languages: Locale[];
  let recipeIds: string[];
  try {
    languages = await getRecipeLanguages(ctx);
    ({ recipeIds } = await getMissingTranslations(ctx));
  } catch (error) {
    state.catchUps.delete(ctx.householdId);
    throw error;
  }
  catchUp.total = recipeIds.length;
  const translate = (id: string) => translateInTurn(ctx, id, ai, languages);
  void catchUpWith(translate, recipeIds, catchUp).finally(() => Object.assign(catchUp, { isRunning: false, endedAt: Date.now() }));
}

async function catchUpWith(translate: (id: string) => Promise<void>, recipeIds: string[], catchUp: CatchUp): Promise<void> {
  const waiting = [...recipeIds];
  let failures = 0;
  const work = async () => {
    for (let id = waiting.shift(); id !== undefined; id = waiting.shift()) {
      try {
        await translate(id);
        failures = 0;
      } catch (error) {
        catchUp.problem = problemOf(error);
        if (catchUp.problem !== "failed" || ++failures >= MAX_FAILURES) waiting.length = 0;
      }
      catchUp.done++;
    }
  };
  await Promise.all(Array.from({ length: AT_ONCE }, work));
}

/** How it is going, or how it has just ended. Null if there is nothing to tell. */
export function getCatchUp(ctx: MemberCtx): CatchUp | null {
  assertAdmin(ctx);
  const catchUp = state.catchUps.get(ctx.householdId);
  if (!catchUp || (catchUp.endedAt !== null && Date.now() - catchUp.endedAt > SHOWN_MS)) return null;
  const { endedAt: _own, ...rest } = catchUp;
  return rest;
}

/** Nobody is there to see an error, so one that is a fault of ours goes to the log. */
function problemOf(error: unknown): AiProblem {
  try {
    return aiProblemOf(error);
  } catch {
    console.error("A recipe was not translated:", describeError(error));
    return "failed";
  }
}
