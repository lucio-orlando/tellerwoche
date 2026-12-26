import { and, eq, inArray, notInArray } from "drizzle-orm";
import { picture } from "../pictures";
import { afterAll, beforeAll, describe, expect, test, vi } from "vitest";
import { db } from "@/db/client";
import { food } from "@/db/schema/foods";
import { household, person } from "@/db/schema/people";
import { mealShare, plannedMeal } from "@/db/schema/plan";
import { recipe } from "@/db/schema/recipes";
import { addDays, mondayOf, todayInZurich } from "@/domain/dates";
import { readLine } from "@/domain/ingredient-line";
import * as tokens from "@/server/access-tokens";
import * as accounts from "@/server/accounts";
import { getAi } from "@/server/ai/provider";
import { getAiUsage, reserve } from "@/server/ai/usage";
import { changeContents } from "@/server/change-contents";
import * as confirmation from "@/server/confirmation";
import { correctMeal, saveNewMeal } from "@/server/correct-meal";
import type { MemberCtx } from "@/server/ctx";
import * as devices from "@/server/devices";
import { planRecipe } from "@/server/dishes";
import { ConflictError, ForbiddenError, InvalidCodeError, NotFoundError } from "@/server/errors";
import * as foods from "@/server/foods";
import * as images from "@/server/import/images";
import * as imports from "@/server/import/import-recipe";
import { resolveLines } from "@/server/import/resolve-lines";
import * as listChange from "@/server/list-change";
import * as logins from "@/server/logins";
import * as choices from "@/server/meal-choices";
import * as settling from "@/server/meal-settling";
import * as shares from "@/server/meal-shares";
import { setMealStatus } from "@/server/meal-status";
import { readNeeds } from "@/server/needs";
import * as pantry from "@/server/pantry";
import * as people from "@/server/people";
import * as plan from "@/server/plan";
import { loadMeals } from "@/server/planned-meals";
import * as products from "@/server/products";
import { saveLocale } from "@/server/profile";
import * as purchases from "@/server/purchases";
import * as quickCheck from "@/server/quick-check";
import { recall, rememberFood } from "@/server/recipe-memory";
import * as recipes from "@/server/recipes";
import * as sections from "@/server/sections";
import { listSecurityEvents } from "@/server/security-events";
import type { Transaction } from "@/server/session";
import * as shopping from "@/server/shopping";
import { applyItemOp } from "@/server/shopping-ops";
import * as stock from "@/server/stock";
import * as suggestions from "@/server/suggestions";
import * as takingOver from "@/server/take-over";
import { loadThumbnail } from "@/server/thumbnails";
import * as twoFactor from "@/server/two-factor";
import { NEW_PASSWORD, PASSWORD, SETUP_TOKEN, tokenOf } from "./auth-helpers";
import { COMMON, type Home, type Homes, openHomes } from "./home";
import {
  type AnyFunction, type Call, call, expectCovered, expectOutcome, goalsIn, householdsFromOutside, householdTables, outcomeOf, readersOutside, readRows,
  rowsOutside, serverFunctions, textOf, titled,
} from "./isolation-checks";
import { activeList, itemsOn, newList, setItem } from "./list-helpers";
import { grams, newHousehold } from "./plan-helpers";
import { newCode, scanPackage } from "./scan-helpers";

vi.mock("next/headers", () => import("./next-headers"));
vi.mock("next/cache", () => ({ refresh: () => {} }));
vi.mock("@/server/open-food-facts", () => ({ lookupOpenFoodFacts: async () => ({ product: null, answered: true }) }));

// The order matters, so run the whole file: each case finds what those before it have left. First come those that
// are refused or only read, then the changes, of which the new password is the last, then single mistakes. The
// very last test deletes both households.

// Two complete households. `own` is the one that everything here is called for, by its administrator unless it
// says otherwise. `foreign` is the one whose IDs they have found somewhere.
let homes: Homes;
let own: Home;
let foreign: Home;
let rice: string;

beforeAll(async () => {
  homes = await openHomes();
  ({ own, foreign, rice } = homes);
});
afterAll(() => homes.close());

const today = todayInZurich();
const tomorrow = addDays(today, 1);

/** For parts of a larger change, which get its transaction. */
function part<F extends AnyFunction>(fn: F, as: string, use: (fn: F, tx: Transaction) => unknown, expected: unknown = NotFoundError): Call {
  return { fn, as, expected, run: () => listChange.changeList(own.anna, async (tx) => use(fn, tx)) };
}

const nothing = expect.toSatisfy((answer) => answer === undefined, "nothing");
const anything = expect.toSatisfy((answer) => !(answer instanceof Error), "no error");

const dishOf = (home: Home, changes = {}) => ({ ...home.dishFor(tomorrow), ...changes });
const recipeText = { title: "Meins", servings: 2, steps: [] };
const ingredient = { originalLine: "1 Stück", quantity: null, unit: null, foodId: null, status: "to_taste" } as const;
const tracked = (id: string) => ({ id, section: "vorrat", tracking: "amount" }) as const;
const op = () => ({ opId: crypto.randomUUID(), at: new Date().toISOString() });
const tick = { kind: "set_state", state: "bought", grams: null } as const;
const noGoals = { kcal: null, protein: null, fat: null, carbs: null };

// ---- With the IDs of the other household

const MEALS: Call[] = [
  call(plan.saveMeal, "their recipe", (f) => f(own.anna, dishOf(own, { recipeId: foreign.recipe }))),
  call(plan.saveMeal, "their person beside an own one", (f) => f(own.anna, dishOf(own, { eaters: [own.anna.personId, foreign.anna.personId] }))),
  call(plan.saveMeal, "their meal", (f) => f(own.anna, dishOf(own, { id: foreign.dish, version: 1 }))),
  call(plan.saveMeal, "own meal, their recipe", (f) => f(own.anna, dishOf(own, { id: own.dish, version: 1, recipeId: foreign.recipe }))),
  call(
    plan.saveMeal, "a leftover of their dish",
    (f) => f(own.anna, { type: "leftover", date: tomorrow, slot: "snack", sourceMealId: foreign.dish, shares: { [own.anna.personId]: 100 } }),
  ),
  call(
    plan.saveMeal, "their person eats an own leftover",
    (f) => f(own.anna, { type: "leftover", date: tomorrow, slot: "snack", sourceMealId: own.dish, shares: { [foreign.mia]: 100 } }),
  ),
  call(
    plan.saveMeal, "their food",
    (f) => f(own.anna, { type: "food", date: tomorrow, slot: "snack", foodId: foreign.lentils, gramsByPerson: { [own.anna.personId]: 10 } }),
  ),
  call(
    plan.saveMeal, "their person eats a shared food",
    (f) => f(own.anna, { type: "food", date: tomorrow, slot: "snack", foodId: rice, gramsByPerson: { [foreign.mia]: 10 } }),
  ),
  call(correctMeal, "their meal", (f) => f(own.anna, dishOf(own, { id: foreign.dish, version: 1 }) as never)),
  call(correctMeal, "own meal, their recipe", (f) => f(own.anna, dishOf(own, { id: own.dish, version: 1, recipeId: foreign.recipe }) as never)),
  call(saveNewMeal, "their recipe", (f) => f(own.anna, dishOf(own, { recipeId: foreign.recipe }), { newId: crypto.randomUUID(), isAgain: false })),
  call(saveNewMeal, "the ID of their meal", (f) => f(own.anna, dishOf(own), { newId: foreign.dish, isAgain: false })),
  call(saveNewMeal, "the ID of their meal again", (f) => f(own.anna, dishOf(own), { newId: foreign.dish, isAgain: true })),
  ...(["dish", "leftover", "snack", "cooked"] as const).flatMap((meal) => [
    call(setMealStatus, `their ${meal}`, (f) => f(own.anna, foreign[meal], "skipped", { version: 1, removeLeftovers: true })),
    call(plan.deleteMeal, `their ${meal}`, (f) => f(own.anna, foreign[meal], { version: 1, withLeftovers: true })),
    call(choices.findMeal, `their ${meal}`, (f) => f(own.anna, foreign[meal]), nothing),
    part(plan.lockWithSource, `their ${meal}`, (f, tx) => f(tx, own.anna, foreign[meal])),
  ]),
  call(
    choices.whatIsGone, "their dish",
    (f) => f(own.anna, { type: "leftover", date: tomorrow, slot: "snack", sourceMealId: foreign.dish, shares: {} }), "dishGone",
  ),
  call(choices.whatIsGone, "their person", (f) => f(own.anna, dishOf(own, { eaters: [foreign.mia] })), "eaterGone"),
  call(loadMeals, "their meals", (f) => f(own.anna, {}, inArray(plannedMeal.id, [foreign.dish, foreign.leftover])), []),
  call(plan.changePlan, "their person", (f) => f(own.anna, [foreign.mia], async (_tx, found) => found), []),
  part(
    plan.changeMeal, "their meal",
    (f, tx) => f(tx, own.anna, dishOf(own, { eaters: [], guests: 1 }) as never, { id: foreign.dish, version: 1 }, { people: [], evenIfSettled: true }),
  ),
  part(planRecipe, "their recipe", (f, tx) => f(tx, own.anna, dishOf(foreign) as never, [], undefined)),
  part(shares.lockEaters, "their people", (f, tx) => f(tx, own.householdId, [foreign.anna.personId, foreign.mia]), []),
  part(shares.splitAgain, "their person", (f, tx) => f(tx, own.householdId, foreign.anna.personId), nothing),
  part(shares.leaveMeals, "their person", (f, tx) => f(tx, own.householdId, foreign.anna.personId), nothing),
  part(settling.markCooked, "their meal", (f, tx) => f(tx, own.anna, [foreign.dish]), nothing),
  part(settling.renewFigures, "their meal", (f, tx) => f(tx, own.anna, [foreign.cooked]), nothing),
  part(settling.giveBack, "their meal", (f, tx) => f(tx, own.anna, foreign.cooked), nothing),
  part(settling.countFrom, "their meal", (f, tx) => f(tx, own.anna, foreign.cooked, new Date(0)), nothing),
];

const RECIPES: Call[] = [
  call(recipes.getRecipe, "their recipe", (f) => f(own.anna, foreign.recipe)),
  call(recipes.getRecipes, "their recipe", (f) => f(own.anna, [foreign.recipe]), new Map()),
  call(recipes.listRecipes, "a title of theirs", (f) => f(own.anna, foreign.word), []),
  call(choices.suggestRecipes, "a title of theirs", (f) => f(own.anna, foreign.word), []),
  call(recipes.saveRecipe, "their recipe", (f) => f(own.anna, { ...recipeText, id: foreign.recipe, version: 1 })),
  call(recipes.archiveRecipe, "their recipe", (f) => f(own.anna, foreign.recipe)),
  call(recipes.restoreRecipe, "their recipe", (f) => f(own.anna, foreign.recipe)),
  call(recipes.saveIngredient, "a new line in their recipe", (f) => f(own.anna, foreign.recipe, ingredient)),
  call(recipes.saveIngredient, "their line", (f) => f(own.anna, foreign.recipe, { ...ingredient, id: foreign.ingredient.id, version: 1 })),
  call(recipes.saveIngredient, "their line, own recipe", (f) => f(own.anna, own.recipe, { ...ingredient, id: foreign.ingredient.id, version: 1 })),
  call(recipes.saveIngredient, "their food in an own recipe", (f) => f(own.anna, own.recipe, { ...ingredient, foodId: foreign.lentils })),
  call(recipes.removeIngredient, "their line", (f) => f(own.anna, foreign.recipe, { id: foreign.ingredient.id, version: 1 })),
  call(recipes.removeIngredient, "their line, own recipe", (f) => f(own.anna, own.recipe, { id: foreign.ingredient.id, version: 1 })),
  call(recipes.findUntouchedLines, "their recipe", (f) => f(own.anna, foreign.recipe)),
  call(imports.retrySplit, "their recipe", (f) => f(own.anna, foreign.recipe)),
  call(
    recipes.fillUntouchedLines, "their line",
    (f) => f(own.anna, foreign.recipe, new Map([[foreign.unreadLine.id, { ...foreign.unreadLine, quantity: null }]])), nothing,
  ),
  call(
    resolveLines, "lines of their recipe",
    async (f) => {
      const { lines } = await f(own.anna, [`200 g Hülsenfrucht ${foreign.word}`, foreign.ingredient.originalLine], null);
      return lines.map(({ foodId }) => foodId);
    },
    [null, null],
  ),
  call(images.loadImage, "their picture", (f) => f(own.anna, foreign.image)),
  call(images.removeImage, "their picture", (f) => f(own.anna, foreign.image)),
  call(loadThumbnail, "their picture", (f) => f(own.anna, foreign.image)),
];

const FOODS: Call[] = [
  call(foods.searchFoods, "the name of their food", (f) => f(own.anna, foreign.word), []),
  call(foods.matchFood, "their wording", (f) => f(own.anna, `Hülsenfrucht ${foreign.word}`), null),
  call(foods.findConfirmedNames, "their wording", (f) => f(own.anna, [`Hülsenfrucht ${foreign.word}`]), new Map()),
  call(foods.forgetFoodNames, "their wording", (f) => f(own.anna, [`Hülsenfrucht ${foreign.word}`], db), nothing),
  call(foods.confirmFoodName, "their food", (f) => f(own.anna, "Linse", foreign.lentils)),
  call(foods.updateFoodPrefs, "their food", (f) => f(own.anna, foreign.lentils, { regular: true })),
  call(foods.getPortions, "their food", (f) => f(own.anna, foreign.lentils)),
  call(foods.savePortion, "their food", (f) => f(own.anna, foreign.lentils, "stueck", 5)),
  call(foods.getFoods, "their food", (f) => f(own.anna, [foreign.lentils]), new Map()),
  call(foods.visibleFood, "their food", (f) => f(own.anna, foreign.lentils)),
  part(rememberFood, "their food", (f, tx) => f(own.anna, "200 g Verwechslung", foreign.lentils, tx)),
  part(foods.lockFoods, "their food beside a shared one", (f, tx) => f(tx, own.anna, [rice, foreign.lentils])),
];

const isUnknown = expect.objectContaining({ grams: 0, confirmedAt: null });
const STOCK: Call[] = [
  call(pantry.getPantryFood, "their food", (f) => f(own.anna, foreign.lentils)),
  call(pantry.searchPantry, "the name of their food", (f) => f(own.anna, foreign.word), []),
  call(pantry.checkAmount, "their food", (f) => f(own.anna, { foodId: foreign.lentils, grams: 1, seen: 400, seenAt: null })),
  call(pantry.checkState, "their food", (f) => f(own.anna, { foodId: foreign.salt, state: "out", seenAt: null })),
  call(pantry.undoChange, "their change", (f) => f(own.anna, foreign.change)),
  call(stock.getStock, "their food", (f) => f(own.anna, [foreign.lentils])),
  call(stock.recordChange, "their food", (f) => f(own.anna, { reason: "check", foodId: foreign.lentils, grams: 1 })),
  call(stock.voidChange, "their change", (f) => f(own.anna, foreign.change)),
  call(stock.voidChange, "their change of a shared food", (f) => f(own.anna, foreign.riceChange)),
  call(pantry.undoChange, "their change of a shared food", (f) => f(own.anna, foreign.riceChange)),
  part(stock.takeOut, "their change of a shared food", (f, tx) => f(tx, own.anna, tracked(rice), foreign.riceChange)),
  part(stock.restate, "their change of a shared food", (f, tx) => f(tx, own.anna, tracked(rice), foreign.riceItem, 1)),
  part(purchases.correctTick, "their tick of a shared food", (f, tx) => f(tx, own.anna, tracked(rice), foreign.riceItem, 1)),
  part(purchases.scansIn, "their change of a shared food", (f, tx) => f(tx, own.anna, { id: foreign.riceChange, foodId: rice }), []),
  part(purchases.takeOutScans, "their scan of a shared food", (f, tx) => f(tx, own.anna, tracked(rice), [foreign.riceScan]), nothing),
  call(purchases.takeBackScan, "their scan of a shared food", (f) => f(own.anna, foreign.riceScan)),
  call(stock.setTracking, "their food", (f) => f(own.anna, foreign.lentils, "simple")),
  call(stock.ledgersOf, "their food", (f) => f(db, own.anna, [foreign.lentils], [], new Date()), new Map()),
  call(stock.stocksOf, "their food", async (f) => [...(await f(db, own.anna, [tracked(foreign.lentils)], [], new Date())).values()], [isUnknown]),
  call(stock.stocksAt, "their food", async (f) => [...(await f(db, own.anna, [tracked(foreign.lentils)], new Date())).values()], [isUnknown]),
  part(stock.lockedStock, "their food", (f, tx) => f(tx, own.anna, tracked(foreign.lentils), new Date()), isUnknown),
  part(stock.takeOut, "their change", (f, tx) => f(tx, own.anna, tracked(foreign.lentils), foreign.change)),
  part(stock.restate, "their change", (f, tx) => f(tx, own.anna, tracked(foreign.lentils), { stockChangeId: foreign.change, grams: 400 }, 1)),
  part(purchases.scansIn, "their change", (f, tx) => f(tx, own.anna, { id: foreign.change, foodId: foreign.lentils }), []),
  part(purchases.takeOutScans, "their scan", (f, tx) => f(tx, own.anna, tracked(foreign.lentils), [foreign.scan]), nothing),
  part(purchases.closePurchases, "their food", (f, tx) => f(tx, own.anna, foreign.lentils), nothing),
  call(purchases.takeBackScan, "their scan", (f) => f(own.anna, foreign.scan)),
  call(quickCheck.answerQuickCheck, "their food", (f) => f(own.anna, foreign.lentils, { kind: "none" })),
  // The barcode is on every package in the shop, so only what they have made of it is theirs.
  call(products.handleScan, "their barcode and scan", (f) => f(own.anna, { opId: foreign.scan, barcode: foreign.product.code }), { result: "unknown", code: anything }),
  call(
    products.linkProduct, "their food",
    (f) => f(own.anna, { opId: crypto.randomUUID(), barcode: newCode(), name: "X", grams: 1, food: { id: foreign.lentils } }),
  ),
  call(
    products.linkProduct, "their barcode and scan, own food",
    async (f) => ({
      ...(await f(own.anna, { opId: foreign.scan, barcode: foreign.product.code, name: null, grams: 1, food: { id: rice } })),
      scanId: "as sent",
    }),
    expect.objectContaining({ result: "booked", product: { id: anything, name: "Reis Quitte" } }),
  ),
  call(products.changeProduct, "their product", (f) => f(own.anna, { id: foreign.product.id, version: 1, name: "X", grams: 1, foodId: rice })),
  call(
    products.changeProduct, "own product, their food",
    (f) => f(own.anna, { id: own.product.id, version: 1, name: "X", grams: 1, foodId: foreign.lentils }),
  ),
];

const isGone = { result: "rejected", reason: "gone" };
const LISTS: Call[] = [
  call(shopping.getList, "active", (f) => f(own.anna, foreign.list)),
  call(shopping.getList, "closed", (f) => f(own.anna, foreign.closedList)),
  call(shopping.mealsOf, "their meal", (f) => f(db, own.anna, [foreign.dish]), []),
  // Whoever sees another list than the active one gets that.
  call(
    shopping.createList, "in place of their list",
    (f) => f(own.anna, { endDate: tomorrow, carryOver: true, replaces: foreign.list }), expect.toSatisfy((id) => id === own.list),
  ),
  call(applyItemOp, "tick their item", (f) => f(own.anna, { ...op(), ...tick, itemIds: [foreign.item] }), isGone),
  // Only the own one, as if the other had left the list.
  call(applyItemOp, "tick an own item with theirs", (f) => f(own.anna, { ...op(), ...tick, itemIds: [own.item, foreign.item] }), { result: "applied" }),
  call(
    applyItemOp, "add to their list",
    (f) => f(own.anna, { ...op(), kind: "add_manual", itemId: crypto.randomUUID(), listId: foreign.list, text: "X" }), isGone,
  ),
  // The browser chooses these IDs, so each household has its own.
  call(
    applyItemOp, "an own item with the ID of theirs",
    (f) => f(own.anna, { ...op(), kind: "add_manual", itemId: foreign.manualItem, listId: own.list, text: "X" }), { result: "applied" },
  ),
  call(
    applyItemOp, "remove an own item with the ID of theirs",
    (f) => f(own.anna, { ...op(), kind: "remove_manual", itemId: foreign.manualItem }), { result: "applied" },
  ),
];

const PEOPLE: Call[] = [
  call(people.savePerson, "their person", (f) => f(own.anna, { id: foreign.mia, name: "X" })),
  call(people.removePerson, "without a login", (f) => f(own.anna, foreign.mia)),
  call(people.removePerson, "with a login", (f) => f(own.anna, foreign.beat.personId)),
  call(people.getManagedGoals, "their person", (f) => f(own.anna, foreign.mia)),
  call(people.saveGoals, "their person", (f) => f(own.anna, foreign.mia, noGoals)),
  call(people.setGoalVisibility, "their person", (f) => f(own.anna, foreign.mia, true)),
  call(logins.setRole, "their login", (f) => f(own.anna, foreign.beat.userId, "admin")),
  call(logins.turnOffTwoFactorFor, "their login", (f) => f(own.anna, foreign.beat.userId)),
  call(logins.removeLogin, "their login", (f) => f(own.anna, foreign.beat.userId)),
  call(tokens.createInvitation, "their person", (f) => f(own.anna, { personId: foreign.mia })),
  call(tokens.revokeInvitation, "their invitation", (f) => f(own.anna, foreign.invitationId)),
  call(tokens.createResetLink, "their login", (f) => f(own.anna, foreign.beat.userId)),
  call(devices.endDevice, "their device", (f) => f(own.anna, foreign.otherDevice), nothing),
];

/** Links work without a login, but only for what they were made for. */
const LINKS: Call[] = [
  call(tokens.invitedName, "a link for a password", (f) => f(foreign.resetLink), null),
  call(
    accounts.acceptInvitation, "a link for a password",
    (f) => f({ token: foreign.resetLink, name: "X", email: "x@example.ch", password: NEW_PASSWORD }), tokens.InvalidTokenError,
  ),
  call(accounts.resetPassword, "an invitation", (f) => f({ token: foreign.invitation, password: NEW_PASSWORD }), tokens.InvalidTokenError),
  part(tokens.resetLinkUser, "an invitation", (f, tx) => f(tx, foreign.invitation), tokens.InvalidTokenError),
  part(tokens.invitedPerson, "a link for a password", (f, tx) => f(tx, foreign.resetLink), tokens.InvalidTokenError),
  part(tokens.claimToken, "an invitation", (f, tx) => f(tx, "reset", foreign.invitation), tokens.InvalidTokenError),
  call(
    accounts.completeSetup, "a second time",
    (f) => f({ setupToken: SETUP_TOKEN, householdName: "X", name: "X", email: "x@example.ch", password: NEW_PASSWORD }), accounts.SetupClosedError,
  ),
  call(accounts.isSetupOpen, "after the setup", (f) => f(), false),
];

/** Takes meals of the week in which `day` is over to the next one, as they are now. Each gets a new ID unless one is given. */
async function weekAgain(day: string, ...meals: { from: string; id?: string }[]) {
  const { id, version } = plannedMeal;
  const stored = await db.select({ from: id, version }).from(plannedMeal).where(inArray(id, meals.map(({ from }) => from)));
  const versions = new Map(stored.map((meal) => [meal.from, meal.version]));
  const wanted = meals.map((meal) => ({ version: versions.get(meal.from)!, beside: 9, id: crypto.randomUUID(), ...meal }));
  return { monday: addDays(mondayOf(day), 7), weeksAgo: 1, meals: wanted };
}

const TAKING_OVER: Call[] = [
  ...(["dish", "snack", "note"] as const).map((meal) =>
    call(takingOver.takeOver, `their ${meal}`, async (f) => f(own.anna, await weekAgain(tomorrow, { from: foreign[meal] })), ConflictError)),
  call(takingOver.takeOver, "their leftover", async (f) => f(own.anna, await weekAgain(addDays(today, 2), { from: foreign.leftover })), ConflictError),
  call(takingOver.takeOver, "their dish beside an own one", async (f) => f(own.anna, await weekAgain(tomorrow, { from: own.dish }, { from: foreign.dish })), ConflictError),
  call(takingOver.takeOver, "an own dish as their meal", async (f) => f(own.anna, await weekAgain(tomorrow, { from: own.dish, id: foreign.note })), ConflictError),
  call(takingOver.undoTakeOver, "their meals", (f) => f(own.anna, [foreign.dish, foreign.leftover, foreign.note]), { removed: 0, kept: 0 }),
  call(
    takingOver.undoTakeOver, "their meal beside an own one",
    async (f) => {
      const [taken] = await takingOver.takeOver(own.anna, await weekAgain(tomorrow, { from: own.note }));
      return f(own.anna, [taken!, foreign.note]);
    },
    { removed: 1, kept: 0 },
  ),
];

/** After everything that is planned, so that something can be suggested. */
const lunch = { date: addDays(today, 6), slot: "mittagessen" } as const;
const tableOf = (...eaters: string[]) => ({ eaters, guests: 0, servingsToCook: 2 });
const SUGGESTIONS: Call[] = [
  call(suggestions.suggestFor, "for their people", (f) => f(own.anna, { ...lunch, table: tableOf(foreign.anna.personId, foreign.mia) }), anything),
  call(
    suggestions.suggestFor, "their person beside an own one",
    (f) => f(own.anna, { ...lunch, table: { ...tableOf(own.anna.personId, foreign.mia), shares: { [foreign.mia]: 5000 } } }), anything,
  ),
  call(suggestions.suggestFor, "instead of their meal", (f) => f(own.anna, { ...lunch, insteadOf: foreign.dish }), anything),
  call(
    suggestions.recipesByStock, "a title of theirs", (f) => f(own.anna, foreign.word),
    { recipes: [], leftOut: { withoutServings: 0, withoutStock: 0, unclear: 0 } },
  ),
  call(recipes.findRecipes, "a title of theirs", (f) => f(own.anna, foreign.word), []),
];

const ATTACKS = [...MEALS, ...SUGGESTIONS, ...TAKING_OVER, ...RECIPES, ...FOODS, ...STOCK, ...LISTS, ...PEOPLE, ...LINKS];

// ---- Without any ID: every reading, for a member and their home

type Reading = { fn: AnyFunction; read: (me: MemberCtx, home: Home) => Promise<unknown>; isAboutNobody: boolean };

/** `aboutNobody` is for an answer without a name or an ID, such as a number. */
const reading = <F extends AnyFunction>(
  fn: F, use: (fn: F, me: MemberCtx, home: Home) => unknown, { aboutNobody = false } = {},
): Reading => ({ fn, read: async (me, home) => use(fn, me, home), isAboutNobody: aboutNobody });
const aboutNobody = { aboutNobody: true };

const READINGS: Reading[] = [
  reading(plan.getWeek, (f, me) => f(me, today)),
  reading(plan.getPlannedLines, (f, me) => f(me, {})),
  reading(loadMeals, (f, me) => f(me, {})),
  reading(takingOver.getEarlierWeek, (f, me) => f(me, { monday: addDays(mondayOf(tomorrow), 7) })),
  reading(takingOver.hasEarlierMeals, (f, me) => f(me, addDays(mondayOf(tomorrow), 7)), aboutNobody),
  reading(choices.suggestRecipes, (f, me) => f(me)),
  reading(choices.likingOf, (f, me) => f(me)),
  reading(suggestions.suggestFor, (f, me) => f(me, lunch)),
  reading(suggestions.recipesByStock, (f, me) => f(me)),
  reading(recipes.findRecipes, (f, me) => f(me)),
  reading(choices.hasRecipes, (f, me) => f(me), aboutNobody),
  reading(choices.leftoversToPlan, (f, me) => f(me, addDays(today, 2))),
  reading(choices.findMeal, (f, me, home) => f(me, home.dish)),
  reading(recipes.getRecipe, (f, me, home) => f(me, home.recipe)),
  reading(recipes.getRecipes, (f, me, home) => f(me, [home.recipe])),
  reading(recipes.listRecipes, (f, me) => f(me)),
  reading(recipes.findUntouchedLines, (f, me, home) => f(me, home.recipe)),
  reading(foods.searchFoods, (f, me) => f(me, "linsen")),
  reading(foods.matchFood, (f, me, home) => f(me, `Linsen ${home.word}`)),
  reading(foods.findConfirmedNames, (f, me, home) => f(me, [`Hülsenfrucht ${home.word}`])),
  reading(recall, async (f, me) => (await f(me, new Map([[COMMON.line, readLine(COMMON.line)]]))).answerOf(COMMON.line)),
  reading(foods.getPortions, (f, me, home) => f(me, home.lentils), aboutNobody),
  reading(foods.getFoods, (f, me, home) => f(me, [home.lentils])),
  reading(pantry.getPantry, (f, me) => f(me)),
  reading(pantry.searchPantry, (f, me) => f(me, "linsen")),
  reading(pantry.getPantryFood, (f, me, home) => f(me, home.lentils)),
  reading(pantry.getPantryFood, (f, me) => f(me, rice)),
  reading(stock.getStock, (f, me) => f(me)),
  reading(stock.readStock, (f, me) => f(me, new Date(), (tx, planned) => stock.knownFoods(tx, me, planned, new Date()))),
  reading(stock.readSettled, (f, me) => f(me, new Date(), (tx) => stock.knownFoods(tx, me, [], new Date()))),
  reading(stock.knownFoods, (f, me) => f(db, me, [], new Date())),
  reading(stock.ledgersOf, (f, me, home) => f(db, me, [home.lentils], [], new Date())),
  reading(purchases.lastScan, (f, me) => f(db, me), aboutNobody),
  reading(products.getProducts, (f, me) => f(me)),
  reading(quickCheck.getQuickCheck, (f, me) => f(me, { endDate: tomorrow })),
  reading(shopping.getActiveList, (f, me) => f(me)),
  reading(shopping.getList, (f, me, home) => f(me, home.closedList)),
  reading(shopping.getClosedLists, (f, me) => f(me)),
  reading(shopping.mealsOf, (f, me, home) => f(db, me, [home.dish, home.snack])),
  reading(shopping.getMealDays, (f, me) => f(me), aboutNobody),
  reading(listChange.findActiveList, (f, me) => f(db, me)),
  reading(readNeeds, (f, me) => listChange.changeList(me, (tx) => f(tx, me, tomorrow))),
  reading(sections.getSections, (f, me) => f(me)),
  reading(people.listPeople, (f, me) => f(me)),
  reading(people.listEveryone, (f, me) => f(me)),
  reading(people.getManagedGoals, (f, me) => f(me, me.personId)),
  reading(people.needsWelcome, (f, me) => f(me), aboutNobody),
  reading(logins.listLogins, (f, me) => f(me)),
  reading(tokens.listInvitations, (f, me) => f(me)),
  reading(devices.listDevices, (f, me) => f(me)),
  reading(listSecurityEvents, (f, me) => f(me)),
  reading(twoFactor.getTwoFactor, (f, me) => f(me), aboutNobody),
  reading(accounts.getResetNotice, (f, me) => f(me), aboutNobody),
  reading(getAiUsage, (f, me) => f(me), aboutNobody),
];

// ---- Changes that name nothing, and so can only be about the own household

const CHANGES: Call[] = [
  // Of what both households have.
  call(foods.updateFoodPrefs, "a shared food", (f) => f(own.anna, rice, { displayName: "Reis" }), nothing),
  call(foods.savePortion, "a shared food", (f) => f(own.anna, rice, "packung", 500), nothing),
  call(
    pantry.checkAmount, "a shared food",
    async (f) => {
      const { grams: seen, confirmedAt } = (await stock.getStock(own.anna, [rice])).get(rice)!;
      return f(own.anna, { foodId: rice, grams: 1, seen, seenAt: confirmedAt?.toISOString() ?? null });
    },
    nothing,
  ),
  call(quickCheck.answerQuickCheck, "a shared food", (f) => f(own.anna, rice, { kind: "none" }), anything),
  call(products.handleScan, "a barcode that both know", (f) => f(own.anna, { opId: crypto.randomUUID(), barcode: COMMON.barcode }), anything),
  call(
    products.linkProduct, "a barcode that both know",
    (f) => f(own.anna, { opId: crypto.randomUUID(), barcode: COMMON.barcode, name: null, grams: 300, food: { id: own.lentils } }),
    expect.objectContaining({ result: "booked" }),
  ),
  call(stock.voidChange, "a shared food", (f) => f(own.anna, own.riceChange), nothing),
  call(applyItemOp, "a new item", (f) => f(own.anna, { ...op(), kind: "add_manual", itemId: crypto.randomUUID(), listId: own.list, text: "Salz" }), anything),
  part(purchases.closePurchases, "a shared food", (f, tx) => f(tx, own.anna, rice), nothing),
  call(stock.setTracking, "a shared food", (f) => f(own.anna, rice, "simple"), nothing),
  // Theirs is no replacement.
  part(
    logins.assertAdminLeft, "without an administrator of their own",
    async (f, tx) => {
      await tx.update(person).set({ role: "member" }).where(eq(person.householdId, own.householdId));
      return f(tx, own.householdId);
    },
    ForbiddenError,
  ),
  call(takingOver.takeOver, "", async (f) => f(own.anna, await weekAgain(tomorrow, { from: own.dish })), [anything]),
  call(settling.settlePastMeals, "", (f) => f(own.anna), nothing),
  call(changeContents, "", (f) => f(own.anna, async () => "done"), "done"),
  call(listChange.changeList, "", (f) => f(own.anna, async () => "done"), "done"),
  call(shopping.createList, "", (f) => f(own.anna, { endDate: tomorrow, carryOver: true, replaces: own.list }), anything),
  call(shopping.changeRange, "", (f) => f(own.anna, { endDate: addDays(today, 3) }), nothing),
  call(sections.saveSections, "", (f) => f(own.anna, own.sections, own.sections), nothing),
  call(foods.createFood, "", (f) => f(own.anna, { name: "Mehl", section: "vorrat", per100g: { kcal: 1, protein: 1, fat: 1, carbs: 1 } }), anything),
  call(images.saveImage, "", async (f) => f(own.anna, await picture().png().toBuffer()), anything),
  call(imports.writeRecipe, "", (f) => f(own.anna, { ...recipeText, ingredientLines: ["200 g Linsen"] }), anything),
  call(imports.importFromText, "", (f) => f(own.anna, "Suppe\nZutaten\n200 g Linsen\n1 Prise Salz"), anything),
  call(imports.importFromUrl, "", (f) => f(own.anna, "http://127.0.0.1/"), { failed: "unsafe_url" }),
  call(reserve, "", (f) => f(own.anna, 1), anything),
  call(getAi, "", (f) => f(own.anna), null),
  call(saveLocale, "", (f) => f(own.anna, "es"), nothing),
  // What an administrator may do, as far as it goes well.
  call(people.savePerson, "a new one", (f) => f(own.anna, { name: "Noa" }), anything),
  call(people.savePerson, "a new name", (f) => f(own.anna, { id: own.beat.personId, name: "Beat" }), anything),
  call(people.removePerson, "a new one", async (f) => f(own.anna, await people.savePerson(own.anna, { name: "Noa" })), nothing),
  call(people.saveGoals, "of Mia", (f) => f(own.anna, own.mia, { ...noGoals, kcal: 2000 }), nothing),
  call(people.setGoalVisibility, "of Mia", (f) => f(own.anna, own.mia, false), nothing),
  call(tokens.createInvitation, "", (f) => f(own.anna, {}), anything),
  call(tokens.revokeInvitation, "", (f) => f(own.anna, own.invitationId), nothing),
  call(tokens.createResetLink, "", (f) => f(own.anna, own.beat.userId), anything),
  call(logins.setRole, "", (f) => f(own.anna, own.beat.userId, "member"), nothing),
  call(logins.turnOffTwoFactorFor, "", (f) => f(own.anna, own.beat.userId), nothing),
  call(
    logins.removeLogin, "a new one",
    async (f) => {
      const token = tokenOf((await tokens.createInvitation(own.anna, {})).url);
      await accounts.acceptInvitation({ token, name: "Noa", email: "noa@example.ch", password: PASSWORD });
      return f(own.anna, (await logins.listLogins(own.anna)).find(({ email }) => email === "noa@example.ch")!.userId);
    },
    nothing,
  ),
  call(accounts.dismissResetNotice, "", (f) => f(own.anna), nothing),
  call(confirmation.confirmIdentity, "", (f) => f(own.anna, { password: PASSWORD }), nothing),
  call(confirmation.whenConfirmed, "", (f) => f(own.anna, async (_tx, { id }) => id), expect.toSatisfy((id) => id === own.anna.userId)),
  call(twoFactor.startTwoFactor, "", (f) => f(own.anna), anything),
  call(twoFactor.confirmTwoFactor, "", (f) => f(own.anna, { code: "000000" }), InvalidCodeError),
  call(twoFactor.renewRecoveryCodes, "", (f) => f(own.anna), twoFactor.TwoFactorStateError),
  call(twoFactor.disableTwoFactor, "", (f) => f(own.anna), nothing),
  call(twoFactor.dismissTwoFactorNotice, "", (f) => f(own.anna), nothing),
  call(devices.endOtherDevices, "", (f) => f(own.anna), nothing),
  call(accounts.changePassword, "", (f) => f(own.anna, { password: NEW_PASSWORD }), nothing),
];

/** Exported functions that no table above calls, by the reason why that is enough. */
const EXCEPTIONS = {
  "calculates with what it is given": [
    "cookies challengeCookie", "cookies cookieName", "cookies expiredCookie", "cookies localeCookie", "cookies sessionCookies",
    "dishes isSameMeal", "foods readNewFood", "import/images toWebp", "import/resolve-lines aiProblemOf", "meal-choices choiceOf",
    "plan eatersOf", "planned-meals figuresOf", "planned-meals linesOf", "planned-meals linesOfRecipe", "planned-meals viewOf",
    "rate-limit loginLimits", "recipes summaryOf", "second-factor openTotpSecret", "shopping endFrom", "user-lock assertListLocked",
  ],
  "part of a change, for rows that its caller has found as own ones": [
    "access-tokens lockLinks", "access-tokens voidLinks", "dishes leftoversOf", "dishes planLeftover", "dishes takeBack",
    "list-calculation recalculate", "meal-shares leaveRemoved", "meal-shares raiseVersions",
    "meal-shares splitAutomatic", "meal-shares updateShares", "plan deleteLeftovers", "purchases bookPackage", "security-events recordEvent",
    "user-lock lockList", "user-lock lockPerson", "user-lock lockUser", "user-lock lockUsers",
  ],
  "leaves it to its callers to check the IDs, see the last test": ["recipes createRecipe"],
  "knows only the shared foods": ["cooked-foods findCookedForms", "cooked-foods isCookedFood"],
  "says who is asking, see isolation-network.test.ts": ["ctx currentMember", "ctx memberOfPage", "ctx requireAdmin", "ctx requireMember", "i18n getI18n"],
  "for whoever knows the password, the code or the token, see auth.test.ts and session.test.ts": [
    "auth completeLogin", "auth login", "second-factor spendSecondFactor", "session createSession", "session endPresentedSession",
    "session endSessions", "session refreshSession", "session verifyAccessToken",
  ],
  "counts attempts, and answers nothing else": [
    "rate-limit enforceRateLimit", "rate-limit isWithinLimit", "rate-limit limitClient", "rate-limit reserveAttempt",
    "rate-limit reserveUserAttempt", "rate-limit tryAttempt",
  ],
  "only for the command on the server": ["access-tokens createAdminResetLink"],
};

// ---- Within the household

/** What only administrators may do, tried by a member. */
const FOR_ADMINISTRATORS: Call[] = [
  call(tokens.createInvitation, "for a new person", (f) => f(own.beat, {}), ForbiddenError),
  call(tokens.createInvitation, "for Mia", (f) => f(own.beat, { personId: own.mia }), ForbiddenError),
  call(tokens.listInvitations, "", (f) => f(own.beat), ForbiddenError),
  call(tokens.revokeInvitation, "", (f) => f(own.beat, own.invitationId), ForbiddenError),
  call(tokens.createResetLink, "for an administrator", (f) => f(own.beat, own.anna.userId), ForbiddenError),
  call(logins.listLogins, "", (f) => f(own.beat), ForbiddenError),
  call(logins.setRole, "of oneself", (f) => f(own.beat, own.beat.userId, "admin"), ForbiddenError),
  call(logins.setRole, "of an administrator", (f) => f(own.beat, own.anna.userId, "member"), ForbiddenError),
  call(logins.turnOffTwoFactorFor, "", (f) => f(own.beat, own.anna.userId), ForbiddenError),
  call(logins.removeLogin, "", (f) => f(own.beat, own.anna.userId), ForbiddenError),
  call(people.savePerson, "a new one", (f) => f(own.beat, { name: "X" }), ForbiddenError),
  call(people.savePerson, "somebody else", (f) => f(own.beat, { id: own.mia, name: "X" }), ForbiddenError),
  call(people.removePerson, "", (f) => f(own.beat, own.mia), ForbiddenError),
  call(people.saveGoals, "of Mia", (f) => f(own.beat, own.mia, noGoals), ForbiddenError),
  call(sections.saveSections, "", (f) => f(own.beat, own.sections, own.sections), ForbiddenError),
  call(getAiUsage, "", (f) => f(own.beat), ForbiddenError),
];

/** Everything else, which any member may do, or which is a part of it. Whoever adds a function decides here. */
const FOR_MEMBERS = [
  "foods forgetFoodNames", "meal-choices likingOf", "recipes findRecipes", "stock readSettled", "suggestions recipesByStock", "suggestions suggestFor",
  "access-tokens claimToken", "access-tokens invitedName", "access-tokens invitedPerson", "access-tokens resetLinkUser",
  "accounts acceptInvitation", "accounts changePassword", "accounts completeSetup", "accounts dismissResetNotice",
  "accounts getResetNotice", "accounts isSetupOpen", "accounts resetPassword", "ai/provider getAi", "ai/usage reserve",
  "change-contents changeContents", "confirmation confirmIdentity", "confirmation whenConfirmed", "correct-meal correctMeal",
  "correct-meal saveNewMeal", "devices endDevice", "devices endOtherDevices", "devices listDevices", "dishes planRecipe",
  "foods confirmFoodName", "foods createFood", "foods findConfirmedNames", "foods getFoods", "foods getPortions", "foods lockFoods",
  "foods matchFood", "foods savePortion", "foods searchFoods", "foods updateFoodPrefs", "foods visibleFood", "import/images loadImage",
  "import/images removeImage", "import/images saveImage", "import/import-recipe importFromText", "import/import-recipe importFromUrl",
  "import/import-recipe retrySplit", "import/import-recipe writeRecipe", "import/resolve-lines resolveLines", "list-change changeList",
  "list-change findActiveList", "logins assertAdminLeft", "meal-choices findMeal", "meal-choices hasRecipes",
  "meal-choices leftoversToPlan", "meal-choices suggestRecipes", "meal-choices whatIsGone", "meal-settling countFrom",
  "meal-settling giveBack", "meal-settling markCooked", "meal-settling renewFigures", "meal-settling settlePastMeals",
  "meal-shares leaveMeals", "meal-shares lockEaters", "meal-shares splitAgain", "meal-status setMealStatus", "needs readNeeds",
  "pantry checkAmount", "pantry checkState", "pantry getPantry", "pantry getPantryFood", "pantry searchPantry", "pantry undoChange",
  "people getManagedGoals", "people listEveryone", "people listPeople", "people needsWelcome", "people setGoalVisibility",
  "plan changeMeal", "plan changePlan", "plan deleteMeal", "plan getPlannedLines", "plan getWeek", "plan lockWithSource", "plan saveMeal",
  "planned-meals loadMeals", "products changeProduct", "products getProducts", "products handleScan", "products linkProduct",
  "profile saveLocale", "purchases closePurchases", "purchases correctTick", "purchases lastScan", "purchases scansIn",
  "purchases takeBackScan", "purchases takeOutScans", "quick-check answerQuickCheck", "quick-check getQuickCheck", "recipe-memory recall",
  "recipe-memory rememberFood", "recipes archiveRecipe", "recipes fillUntouchedLines", "recipes findUntouchedLines", "recipes getRecipe",
  "recipes getRecipes", "recipes listRecipes", "recipes removeIngredient", "recipes restoreRecipe", "recipes saveIngredient",
  "recipes saveRecipe", "sections getSections", "security-events listSecurityEvents", "shopping changeRange", "shopping createList",
  "shopping getActiveList", "shopping getClosedLists", "shopping getList", "shopping getMealDays", "shopping mealsOf",
  "shopping-ops applyItemOp", "stock getStock", "stock knownFoods", "stock ledgersOf", "stock lockedStock", "stock readStock",
  "stock recordChange", "stock restate", "stock setTracking", "stock stocksAt", "stock stocksOf", "stock takeOut", "stock voidChange",
  "take-over getEarlierWeek", "take-over hasEarlierMeals", "take-over takeOver", "take-over undoTakeOver", "thumbnails loadThumbnail",
  "two-factor confirmTwoFactor", "two-factor disableTwoFactor", "two-factor dismissTwoFactorNotice", "two-factor getTwoFactor",
  "two-factor renewRecoveryCodes", "two-factor startTwoFactor",
];

/** Goals that belong to somebody with a login are theirs, also for an administrator. */
const HIDDEN_GOALS: Call[] = [
  ["a member", () => own.beat, () => own.anna.personId] as const,
  ["a member, of a person without a login", () => own.beat, () => own.mia] as const,
  ["an administrator", () => own.anna, () => own.beat.personId] as const,
].flatMap(([who, me, whose]) => [
  call(people.getManagedGoals, who, (f) => f(me(), whose()), ForbiddenError),
  call(people.saveGoals, who, (f) => f(me(), whose(), noGoals), ForbiddenError),
  call(people.setGoalVisibility, who, (f) => f(me(), whose(), true), ForbiddenError),
]);

test("both households have something in every table, and it can be found in an answer", async () => {
  const rows = await readRows();
  const tablesOf = (home: Home) => new Set(rows.filter(({ owner }) => owner === home.householdId).map(({ table }) => table));
  const all = new Set((await householdTables()).map(({ name }) => name));
  expect([tablesOf(own), tablesOf(foreign)]).toEqual([all, all]);
  expect(all.size).toBeGreaterThan(20);
});

test("every function that can reach the data of a household is in one of these tables", async () => {
  const tested = [...ATTACKS, ...CHANGES, ...READINGS].map(({ fn }) => fn);
  expectCovered(await serverFunctions(), tested, Object.values(EXCEPTIONS).flat());
});

test("every one of them is only for administrators, or in the list of what members may do", async () => {
  const onlyAdministrators = new Set<unknown>(FOR_ADMINISTRATORS.map(({ fn }) => fn));
  const tested = new Set<unknown>([...ATTACKS, ...CHANGES, ...READINGS].map(({ fn }) => fn));
  const others = [...(await serverFunctions())].filter(([, fn]) => tested.has(fn) && !onlyAdministrators.has(fn)).map(([name]) => name);
  expect(others.filter((name) => !FOR_MEMBERS.includes(name)), "Add these to one of the two").toEqual([]);
  expect(FOR_MEMBERS.filter((name) => !others.includes(name)), "Not in the list any more").toEqual([]);
});

test("nothing else reads the database", async () => {
  // The route asks only whether the database answers.
  expect(await readersOutside()).toEqual(["src/app/api/health/route.ts"]);
});

test("which household it is about comes from the session, never from whoever asks", async () => {
  expect(await householdsFromOutside()).toEqual([]);
});

describe("nobody without the right changes or learns anything within the household", () => {
  test.each(titled([...FOR_ADMINISTRATORS, ...HIDDEN_GOALS]))("$title", async ({ run, expected }) => {
    const before = await readRows();
    const outcome = await outcomeOf(run);
    expectOutcome(outcome, expected);
    expect(await readRows()).toEqual(before);
    // Whoever is refused does not even need their own.
    expect(goalsIn(outcome, [...own.goals.Anna, ...own.goals.Beat, ...own.goals.Mia])).toEqual([]);
  });
});

describe("with an ID of another household", () => {
  test.each(titled(ATTACKS))("$title", async ({ run, expected }) => void (await expectSeparate(run, expected)));
});

describe("a reading shows one's own household and nothing of others", () => {
  test.each(READINGS.map((one) => ({ ...one, title: one.fn.name })))("$title", async ({ read, isAboutNobody }) => {
    const answer = await expectSeparate(() => read(own.anna, own), anything);
    expect(homes.findOwn(answer).length > 0).toBe(!isAboutNobody);
  });
});

/** The answers of all readings by their names. */
async function readEverything(me: MemberCtx, home: Home): Promise<Record<string, string>> {
  const answers: Record<string, string> = {};
  for (const [i, { fn, read }] of READINGS.entries()) answers[`${i} ${fn.name}`] = textOf(await outcomeOf(() => read(me, home)));
  return answers;
}

/** Says first which readings are different. */
function expectSame(now: Record<string, string>, before: Record<string, string>) {
  const different = Object.keys(before).filter((name) => now[name] !== before[name]);
  expect(now, `No longer the same: ${different.join(", ")}`).toEqual(before);
}

/** Whose goals somebody may see: their own, and an administrator those of people without a login. */
const VIEWERS = [
  { who: "a member", me: () => own.beat, seen: () => [own.beat.personId] },
  { who: "an administrator", me: () => own.anna, seen: () => [own.anna.personId, own.mia] },
];

test.each(VIEWERS)("no reading of $who depends on a goal that is hidden from them", async ({ me, seen }) => {
  vi.setSystemTime(new Date());
  const others = and(eq(person.householdId, own.householdId), notInArray(person.id, seen()));
  const readAll = () => readEverything(me(), own);
  const unchanged = await db.select().from(person).where(others);
  const before = await readAll();
  const change = { goalKcal: 1234, goalProtein: 123, goalFat: 45, goalCarbs: null };
  await db.update(person).set(change).where(others);
  expectSame(await readAll(), before);
  // Once they are visible, the same readings show them.
  await db.update(person).set({ goalsVisible: true }).where(others);
  expect(textOf(await readAll())).toContain("1234");
  for (const one of unchanged) await db.update(person).set(one).where(eq(person.id, one.id));
  vi.useRealTimers();
});

describe("a change of one's own leaves other households alone", () => {
  test.each(titled(CHANGES))("$title", async ({ run, expected }) => void (await expectSeparate(run, expected)));
});

/** Other households keep every row, and the answer to Anna holds nothing of them, nor what Beat hides from her. */
async function expectSeparate(run: () => Promise<unknown>, expected: unknown): Promise<unknown> {
  const before = await rowsOutside(own.householdId);
  const outcome = await outcomeOf(run);
  expect(await rowsOutside(own.householdId)).toEqual(before);
  expectOutcome(outcome, expected);
  expect(homes.findForeign(outcome)).toEqual([]);
  expect(goalsIn(outcome, own.goals.Beat)).toEqual([]);
  return outcome;
}

test("a foreign ID that got into an own recipe by mistake shows nothing of what it stands for", async () => {
  const fields = { ...recipeText, servingsText: null, sourceUrl: null, imageId: foreign.image };
  const id = await recipes.createRecipe(own.anna, fields, [grams(1, foreign.lentils)]);
  const shown = await recipes.getRecipe(own.anna, id);
  await db.delete(recipe).where(eq(recipe.id, id));
  expect(shown.ingredients).toEqual([expect.objectContaining({ foodId: foreign.lentils, foodName: null, grams: null })]);
  expect(textOf(shown)).not.toContain(foreign.word);
});

test("a corrected purchase leaves alone what others have said later about the same food", async () => {
  const [flour] = await db.insert(food).values({
    householdId: null, sourceId: 2, name: "Mehl", section: "vorrat", tracking: "amount", kcal: 350, protein: 10, fat: 1, carbs: 72,
  }).returning();
  const itemOf = async (home: Home) => {
    const list = await activeList(home.anna);
    return (await itemsOn(list!.id)).find(({ foodId }) => foodId === flour!.id)!.id;
  };
  for (const { anna } of [own, foreign]) {
    await plan.saveMeal(anna, { type: "food", date: tomorrow, slot: "snack", foodId: flour!.id, gramsByPerson: { [anna.personId]: 500 } });
    await newList(anna, tomorrow);
  }
  await setItem(own.anna, await itemOf(own), "bought", { grams: 500 });
  await setItem(foreign.anna, await itemOf(foreign), "have", { grams: 500 });
  await expectSeparate(async () => setItem(own.anna, await itemOf(own), "bought", { grams: 2000, corrects: 500 }), "applied");
  expect((await stock.getStock(own.anna, [flour!.id])).get(flour!.id)!.grams).toBe(2000);
});

test("what they have taken back of the same food does not decide what can be undone", async () => {
  const values = { householdId: null, sourceId: 3, name: "Griess", section: "vorrat", tracking: "simple", kcal: 350, protein: 10, fat: 1, carbs: 72 } as const;
  const [semolina] = await db.insert(food).values(values).returning();
  const foodId = semolina!.id;
  await stock.setTracking(foreign.anna, foodId, "amount");
  await stock.recordChange(own.anna, { reason: "check", foodId, state: "have" });
  await stock.voidChange(foreign.anna, await stock.recordChange(foreign.anna, { reason: "check", foodId, grams: 100 }));
  await stock.recordChange(own.anna, { reason: "check", foodId, state: "low" });
  // After an amount, the last one would look like a change of the tracking.
  expect((await pantry.getPantryFood(own.anna, foodId)).changes[0]).toMatchObject({ state: "low", undo: "possible" });
});

test("their recipe and people that got into own meals by mistake are not taken over", async () => {
  await db.insert(mealShare).values({ householdId: own.householdId, mealId: own.note, personId: foreign.mia });
  const [taken] = await takingOver.takeOver(own.anna, await weekAgain(tomorrow, { from: own.note }));
  const eaters = await db.select({ id: mealShare.personId }).from(mealShare).where(eq(mealShare.mealId, taken!));
  expect(eaters).toEqual([{ id: own.anna.personId }]);
  await db.delete(mealShare).where(eq(mealShare.personId, foreign.mia));

  const isDish = eq(plannedMeal.id, own.dish);
  await db.update(plannedMeal).set({ recipeId: foreign.recipe }).where(isDish);
  const outcome = await expectSeparate(async () => takingOver.takeOver(own.anna, await weekAgain(tomorrow, { from: own.dish })), Error);
  expect(textOf(outcome)).not.toContain(foreign.word);
  await db.update(plannedMeal).set({ recipeId: own.recipe }).where(isDish);
});

test("an earlier week says what there was, and not who ate how much of it", async () => {
  const week = await takingOver.getEarlierWeek(own.beat, { monday: addDays(mondayOf(tomorrow), 7), weeksAgo: 1 });
  const known = ["beside", "date", "dishId", "id", "obstacle", "slot", "title", "version", "wasSkipped"];
  expect(week!.meals.length).toBeGreaterThan(2);
  for (const meal of week!.meals) expect(Object.keys(meal).sort()).toEqual(known);
});

// Finds what shows no ID and no name, such as a number that counts the rows of all households. Has to be the last test.
test("every reading answers the same once there is no other household any more", async () => {
  vi.setSystemTime(new Date());
  const newcomer = await newHousehold("Neu");
  // The tests before have changed much about the food that both have. The last package is theirs.
  for (const [{ anna }, packageGrams] of [[own, 500], [foreign, 900]] as const) {
    await stock.setTracking(anna, rice, "amount");
    await foods.updateFoodPrefs(anna, rice, { regular: true });
    await scanPackage(anna, rice, packageGrams);
  }
  await stock.recordChange(own.anna, { reason: "check", foodId: rice, grams: 0 });
  // Where an earlier meal of one's own would go, they have planned one already.
  await takingOver.takeOver(foreign.anna, await weekAgain(tomorrow, { from: foreign.dish }));
  const remove = (home: Home) => db.delete(household).where(eq(household.id, home.householdId));
  const [ofOwn, ofNewcomer] = [await readEverything(own.anna, own), await readEverything(newcomer, foreign)];
  await remove(foreign);
  expectSame(await readEverything(own.anna, own), ofOwn);
  await remove(own);
  expectSame(await readEverything(newcomer, foreign), ofNewcomer);
  vi.useRealTimers();
});
