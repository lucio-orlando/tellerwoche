import { and, eq, inArray, notInArray, sql } from "drizzle-orm";
import { fakeAi } from "../fake-ai";
import { picture } from "../pictures";
import { beforeAll, describe, expect, test, vi } from "vitest";
import { db, type Transaction } from "@/db/client";
import { session, user } from "@/db/schema/auth";
import { food } from "@/db/schema/foods";
import { household, person } from "@/db/schema/people";
import { mealShare, plannedMeal } from "@/db/schema/plan";
import { recipe } from "@/db/schema/recipes";
import { rateLimit, securityEvent } from "@/db/schema/security";
import { weight } from "@/db/schema/weight";
import { NO_EXTRAS } from "@/domain/strengths";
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
import { ConflictError, ForbiddenError, NotFoundError } from "@/server/errors";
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
import * as ownFoods from "@/server/own-foods";
import * as pantry from "@/server/pantry";
import { dismissPasswordNotice, getPasswordNotice } from "@/server/password-notice";
import * as people from "@/server/people";
import * as plan from "@/server/plan";
import { loadMeals } from "@/server/planned-meals";
import * as products from "@/server/products";
import { getEmail, saveLocale } from "@/server/profile";
import * as purchases from "@/server/purchases";
import * as quickCheck from "@/server/quick-check";
import { nextDays } from "@/server/recipe-days";
import { recall, rememberFood } from "@/server/recipe-memory";
import * as ranking from "@/server/ranking";
import * as translations from "@/server/recipe-translations";
import * as recipes from "@/server/recipes";
import * as sections from "@/server/sections";
import { listSecurityEvents } from "@/server/security-events";
import * as shopping from "@/server/shopping";
import { applyItemOp } from "@/server/shopping-ops";
import * as stock from "@/server/stock";
import * as suggestions from "@/server/suggestions";
import * as takingOver from "@/server/take-over";
import { loadThumbnail } from "@/server/thumbnails";
import * as translating from "@/server/translation-queue";
import * as twoFactor from "@/server/two-factor";
import * as weights from "@/server/weights";
import { codeFor, NEW_PASSWORD, PASSWORD, SETUP_TOKEN, tokenOf } from "./auth-helpers";
import { COMMON, type Home, type Homes, openHomes } from "./home";
import {
  type AnyFunction, type Call, call, expectCovered, expectOutcome, householdsFromOutside, householdTables, numbersIn, outcomeOf, readersOutside, readRows,
  rowsOutside, serverFunctions, textOf, titled, usedOutside,
} from "./isolation-checks";
import { activeList, itemsOn, newList, setItem } from "./list-helpers";
import { grams, newHousehold } from "./plan-helpers";
import { newCode, scanPackage } from "./scan-helpers";

vi.mock("next/headers", () => import("./next-headers"));
vi.mock("next/cache", () => ({ refresh: () => {} }));
vi.mock("@/server/open-food-facts", () => ({ lookupOpenFoodFacts: async () => ({ product: null, answered: true }) }));

// The order matters, so run the whole file: each case finds what those before it have left. First come those that
// are refused or only read, then the changes, first those of Anna's own and then those that sign Beat out, then
// single mistakes. The very last test deletes both households.

// Two complete households. `own` is the one that everything here is called for, by its administrator unless it
// says otherwise. `foreign` is the one whose IDs they have found somewhere.
let homes: Homes;
let own: Home;
let foreign: Home;
let rice: string;

beforeAll(async () => {
  homes = await openHomes();
  ({ own, foreign, rice } = homes);
  return homes.close;
});

const today = todayInZurich();
const tomorrow = addDays(today, 1);

/** For parts of a larger change, which get its transaction. */
function part<F extends AnyFunction>(fn: F, as: string, use: (fn: F, tx: Transaction) => unknown, expected: unknown = NotFoundError): Call {
  return { fn, as, expected, run: () => listChange.changeList(own.anna, async (tx) => use(fn, tx)) };
}

/** That this browser is known, which says nothing about anybody. */
const proof = expect.stringMatching(/^[\w-]{60,120}$/);
const nothing = expect.toSatisfy((answer) => answer === undefined, "nothing");
const anything = expect.toSatisfy((answer) => !(answer instanceof Error), "no error");

const dishOf = (home: Home, changes = {}) => ({ ...home.dishFor(tomorrow), ...changes });
const recipeText = { title: "Meins", servings: 2, steps: [] };
const ingredient = { originalLine: "1 Stück", quantity: null, unit: null, foodId: null, status: "to_taste" } as const;
const tracked = (id: string) => ({ id, section: "vorrat", tracking: "amount" }) as const;
const op = () => ({ opId: crypto.randomUUID(), at: new Date().toISOString() });
const tick = { kind: "set_state", state: "bought", grams: null } as const;
const FOOD = { name: "Mehl", section: "vorrat", per100g: { kcal: 1, protein: 1, fat: 1, carbs: 1 } } as const;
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
  call(plan.isStoredAs, "their meal", (f) => f(own.anna, foreign.dish, dishOf(foreign) as never), false),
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
  part(shares.leaveMeals, "their person", (f, tx) => f(tx, own.anna, foreign.anna.personId), nothing),
  part(settling.markCooked, "their meal", (f, tx) => f(tx, own.anna, [foreign.dish]), nothing),
  part(settling.renewFigures, "their meal", (f, tx) => f(tx, own.anna, [foreign.cooked]), nothing),
  // Beside it, the foods of the own shopping list are locked.
  part(settling.lockFoodsOf, "their meal", async (f, tx) => (await f(tx, own.anna, foreign.cooked)).filter(({ name }) => name.includes(foreign.word)), []),
  part(settling.giveBack, "their meal", (f, tx) => f(tx, own.anna, foreign.cooked), nothing),
  part(settling.countFrom, "their meal", (f, tx) => f(tx, own.anna, foreign.cooked, new Date(0)), nothing),
];

const RECIPES: Call[] = [
  call(recipes.getRecipe, "their recipe", (f) => f(own.anna, foreign.recipe)),
  call(recipes.findAdded, "their recipe", (f) => f(own.anna, foreign.recipe)),
  call(recipes.getRecipes, "their recipe", (f) => f(own.anna, [foreign.recipe]), new Map()),
  call(recipes.listRecipes, "a title of theirs", (f) => f(own.anna, foreign.word), []),
  call(choices.suggestRecipes, "a title of theirs", (f) => f(own.anna, foreign.word), []),
  call(choices.recipeToPlan, "their recipe", (f) => f(own.anna, foreign.recipe), null),
  call(nextDays, "their recipe", (f) => f(own.anna, [foreign.recipe], today), new Map()),
  call(recipes.saveRecipe, "their recipe", (f) => f(own.anna, { ...recipeText, id: foreign.recipe, version: 1 })),
  call(recipes.archiveRecipe, "their recipe", (f) => f(own.anna, foreign.recipe)),
  call(recipes.restoreRecipe, "their recipe", (f) => f(own.anna, foreign.recipe)),
  call(recipes.saveIngredient, "a new line in their recipe", (f) => f(own.anna, foreign.recipe, ingredient)),
  call(recipes.saveIngredient, "the ID of their line for a new one", (f) => f(own.anna, own.recipe, { ...ingredient, newId: foreign.ingredient.id })),
  call(recipes.saveIngredient, "their line", (f) => f(own.anna, foreign.recipe, { ...ingredient, id: foreign.ingredient.id, version: 1 })),
  call(recipes.saveIngredient, "their line, own recipe", (f) => f(own.anna, own.recipe, { ...ingredient, id: foreign.ingredient.id, version: 1 })),
  call(recipes.saveIngredient, "their food in an own recipe", (f) => f(own.anna, own.recipe, { ...ingredient, foodId: foreign.lentils })),
  call(recipes.removeIngredient, "their line", (f) => f(own.anna, foreign.recipe, { id: foreign.ingredient.id, version: 1 })),
  call(recipes.removeIngredient, "their line, own recipe", (f) => f(own.anna, own.recipe, { id: foreign.ingredient.id, version: 1 })),
  call(recipes.findUntouchedLines, "their recipe", (f) => f(own.anna, foreign.recipe)),
  call(translations.translateRecipe, "their recipe", (f) => f(own.anna, foreign.recipe, fakeAi()), nothing),
  call(imports.writeRecipe, "the ID of their recipe", (f) => f(own.anna, { ...recipeText, ingredientLines: [], newId: foreign.recipe })),
  call(imports.importFromText, "the ID of their recipe", (f) => f(own.anna, "Suppe\nZutaten\n200 g Linsen", { newId: foreign.recipe })),
  call(imports.importFromUrl, "the ID of their recipe", (f) => f(own.anna, "https://kueche.example/", { newId: foreign.recipe })),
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
  call(foods.createFood, "the ID of their food", (f) => f(own.anna, { ...FOOD, newId: foreign.lentils })),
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
  call(stock.stocksForList, "their food", async (f) => [...(await f(db, own.anna, [tracked(foreign.lentils)], { madeAt: new Date(), meals: new Map() }, new Date())).values()], [isUnknown]),
  part(stock.lockedStock, "their food", (f, tx) => f(tx, own.anna, tracked(foreign.lentils), new Date()), isUnknown),
  part(stock.takeOut, "their change", (f, tx) => f(tx, own.anna, tracked(foreign.lentils), foreign.change)),
  part(stock.restate, "their change", (f, tx) => f(tx, own.anna, tracked(foreign.lentils), { stockChangeId: foreign.change, grams: 400 }, 1)),
  part(purchases.scansIn, "their change", (f, tx) => f(tx, own.anna, { id: foreign.change, foodId: foreign.lentils }), []),
  part(purchases.takeOutScans, "their scan", (f, tx) => f(tx, own.anna, tracked(foreign.lentils), [foreign.scan]), nothing),
  part(purchases.closePurchases, "their food", (f, tx) => f(tx, own.anna, foreign.lentils), nothing),
  call(purchases.takeBackScan, "their scan", (f) => f(own.anna, foreign.scan)),
  call(
    purchases.scansNow, "their scans and foods",
    (f) => f(own.anna, { opIds: [foreign.scan, foreign.riceScan], foodIds: [foreign.lentils, foreign.salt] }), { counting: [], changedFoods: [], openFoods: [] },
  ),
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
  call(ownFoods.changeOwnFood, "their food", (f) => f(own.anna, { id: foreign.lentils, version: 1, ...FOOD, extras: NO_EXTRAS, isProduce: null })),
  call(ownFoods.changeOwnFood, "a shared food", (f) => f(own.anna, { id: rice, version: 1, ...FOOD, extras: NO_EXTRAS, isProduce: null })),
  call(ownFoods.removeOwnFood, "their food", (f) => f(own.anna, foreign.salt)),
  call(ownFoods.removeOwnFood, "a shared food", (f) => f(own.anna, rice)),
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
  call(people.savePerson, "the ID of their person for a new one", (f) => f(own.anna, { newId: foreign.mia, name: "X" })),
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
  call(tokens.openInvitation, "a link for a password", (f) => f(foreign.resetLink), null),
  call(tokens.isResetLinkOpen, "an invitation", (f) => f(foreign.invitation), false),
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
  call(
    ranking.placesOf, "their recipe", (f) => f(own.anna, foreign.recipe),
    { protein: null, fibre: null, produce: null, saturatedFat: null, kcal: null },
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
  reading(ranking.rankRecipes, (f, me) => f(me, "protein")),
  reading(ranking.placesOf, (f, me, home) => f(me, home.recipe), aboutNobody),
  reading(choices.hasRecipes, (f, me) => f(me), aboutNobody),
  reading(choices.leftoversToPlan, (f, me) => f(me, addDays(today, 2))),
  reading(choices.findMeal, (f, me, home) => f(me, home.dish)),
  reading(choices.recipeToPlan, (f, me, home) => f(me, home.recipe)),
  reading(recipes.getRecipe, (f, me, home) => f(me, home.recipe)),
  reading(recipes.getRecipes, (f, me, home) => f(me, [home.recipe])),
  reading(recipes.listRecipes, (f, me) => f(me)),
  reading(nextDays, (f, me, home) => f(me, [home.recipe], today)),
  reading(recipes.findUntouchedLines, (f, me, home) => f(me, home.recipe)),
  reading(translations.getRecipeLanguages, (f, me) => f(me), aboutNobody),
  reading(translations.getMissingTranslations, (f, me) => f(me)),
  reading(translating.getCatchUp, (f, me) => f(me), aboutNobody),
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
  reading(ownFoods.getOwnFoods, (f, me) => f(me)),
  reading(purchases.scansNow, (f, me, { scan, riceScan, lentils }) => f(me, { opIds: [scan, riceScan], foodIds: [lentils, rice] })),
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
  reading(getPasswordNotice, (f, me) => f(me), aboutNobody),
  reading(getEmail, (f, me) => f(me)),
  reading(getAiUsage, (f, me) => f(me), aboutNobody),
  reading(weights.getWeights, (f, me) => f(me)),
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
  call(foods.createFood, "", (f) => f(own.anna, FOOD), anything),
  call(images.saveImage, "", async (f) => f(own.anna, await picture().png().toBuffer()), anything),
  call(imports.writeRecipe, "", (f) => f(own.anna, { ...recipeText, ingredientLines: ["200 g Linsen"] }), anything),
  call(imports.importFromText, "", (f) => f(own.anna, "Suppe\nZutaten\n200 g Linsen\n1 Prise Salz"), anything),
  call(imports.importFromUrl, "", (f) => f(own.anna, "http://127.0.0.1/"), { failed: "unsafe_url" }),
  call(translations.setRecipeLanguage, "", (f) => f(own.anna, { language: "en", isOn: true }), nothing),
  call(
    translating.startCatchUp, "",
    async (f) => {
      await f(own.anna, ["en", "es"], fakeAi());
      await vi.waitFor(() => expect(translating.getCatchUp(own.anna)?.isRunning).toBe(false), { timeout: 10_000 });
    },
    nothing,
  ),
  call(reserve, "", (f) => f(own.anna, 1), anything),
  call(getAi, "", (f) => f(own.anna), null),
  call(saveLocale, "", (f) => f(own.anna, "es"), nothing),
  call(accounts.dismissResetNotice, "", (f) => f(own.anna), nothing),
  call(dismissPasswordNotice, "", (f) => f(own.anna), nothing),
  call(confirmation.confirmIdentity, "", (f) => f(own.anna, { password: PASSWORD }), nothing),
  call(confirmation.whenConfirmed, "", (f) => f(own.anna, async (_tx, { id }) => id), expect.toSatisfy((id) => id === own.anna.userId)),
  // Before the others that end these sessions.
  call(devices.endOtherDevices, "", (f) => f(own.anna), nothing),
  call(twoFactor.startTwoFactor, "", (f) => f(own.anna), anything),
  call(
    twoFactor.confirmTwoFactor, "",
    async (f) => f(own.anna, { code: codeFor((await twoFactor.startTwoFactor(own.anna)).uri) }), { device: proof, recoveryCodes: anything },
  ),
  // From here on it is on, until it is turned off.
  call(twoFactor.renewRecoveryCodes, "", (f) => f(own.anna), { recoveryCodes: anything }),
  call(twoFactor.disableTwoFactor, "", (f) => f(own.anna), proof),
  call(twoFactor.dismissTwoFactorNotice, "", (f) => f(own.anna), nothing),
  call(accounts.changePassword, "", (f) => f(own.anna, { password: NEW_PASSWORD }), proof),
  // Beat has weights on these days as well.
  call(
    weights.setWeight, "another", (f) => f(own.anna, { day: today, weight: 88_100, seen: own.weights.Anna[0]! }),
    expect.toSatisfy((before) => before === own.weights.Anna[0], "what stood there"),
  ),
  call(weights.setWeight, "none", (f) => f(own.anna, { day: today, weight: null, seen: 88_100 }), 88_100),
  call(weights.deleteAllWeights, "", (f) => f(own.anna), nothing),
  // What an administrator may do, as far as it goes well. Afterwards, Beat is signed out.
  call(people.savePerson, "a new one", (f) => f(own.anna, { name: "Noa" }), anything),
  call(people.savePerson, "a new name", (f) => f(own.anna, { id: own.beat.personId, name: "Beat" }), anything),
  call(people.removePerson, "a new one", async (f) => f(own.anna, await people.savePerson(own.anna, { name: "Noa" })), nothing),
  call(people.saveGoals, "of Mia", (f) => f(own.anna, own.mia, { ...noGoals, kcal: 2000 }), nothing),
  call(people.setGoalVisibility, "of Mia", (f) => f(own.anna, own.mia, false), nothing),
  call(tokens.createInvitation, "", (f) => f(own.anna, {}), anything),
  call(tokens.revokeInvitation, "a new one", async (f) => f(own.anna, (await tokens.listInvitations(own.anna))[0]!.id), nothing),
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
];

/** Exported functions that no table above calls, by the reason why that is enough. */
const EXCEPTIONS = {
  "calculates with what it is given": [
    "cookies challengeCookie", "cookies cookieName", "cookies deviceCookie", "cookies expiredCookie", "cookies isPutAway", "cookies laterCookie",
    "cookies localeCookie", "cookies sessionCookies", "cookies themeCookie", "dishes isSameMeal", "foods nameFor", "foods ownTerms", "foods readNewFood", "import/images toWebp",
    "import/resolve-lines aiProblemOf", "locks assertListLocked",
    "meal-choices choiceOf", "person-rows columnsOf", "person-rows goalsOf", "person-rows inHousehold",
    "plan eatersOf", "planned-meals figuresOf", "planned-meals linesOf", "planned-meals linesOfRecipe", "planned-meals snapshotOf", "planned-meals viewOf",
    "rate-limit codeLimits", "rate-limit confirmationLimits", "rate-limit loginLimits", "rate-limit setupLimits", "rate-limit suspiciousCodes",
    "recipe-translations translationFor", "recipes inOriginal", "recipes summaryOf", "second-factor openTotpSecret", "shopping endFrom",
  ],
  "part of a change, for rows that its caller has found as own ones": [
    "access-tokens lockLinks", "access-tokens voidLinks", "dishes leftoversOf", "dishes planLeftover", "dishes takeBack",
    "list-calculation recalculate", "locks lockList", "locks lockPerson", "locks lockUser", "locks lockUsers",
    "mail/queue administrators", "mail/queue forgetPasswordMails", "mail/queue queueMail",
    "meal-shares leaveRemoved", "meal-shares raiseVersions", "meal-shares sharesInServings",
    "meal-shares splitAutomatic", "meal-shares updateShares", "password-notice forgetPasswordNotice", "password-notice notePasswordKnown",
    "plan deleteLeftovers", "purchases bookPackage", "security-events recordEvent",
  ],
  "leaves it to its callers to check the IDs, see the last test": ["recipes createRecipe"],
  "leaves everything to `translateRecipe`, but later": ["translation-queue translateSoon"],
  "reads what this device has chosen, and nothing of a household": ["language languageOfRequest", "theme getTheme"],
  "knows only the texts of the app": ["i18n forBrowser"],
  "knows only the shared foods": ["cooked-foods findCookedForms", "cooked-foods isCookedFood"],
  "says who is asking, see isolation-network.test.ts": ["ctx currentLogin", "ctx currentMember", "ctx entrance", "ctx loginOfPage", "ctx memberOfPage", "ctx requireLogin", "ctx requireMember", "i18n getI18n"],
  "for whoever knows the password, the code or the token, see auth.test.ts and session.test.ts": [
    "auth completeLogin", "auth login", "second-factor spendSecondFactor", "session createSession", "session endPresentedSession",
    "session endSessions", "session refreshSession", "session verifyAccessToken",
  ],
  "counts attempts, and answers nothing else": [
    "rate-limit forgetGuesses", "rate-limit isReached", "rate-limit isWithinLimit", "rate-limit limitClient",
    "rate-limit reserveAttempt", "rate-limit reserveSignIn", "rate-limit tryAttempt",
  ],
  "only for the command on the server": ["access-tokens createAdminResetLink"],
  "runs by itself, and answers nobody, see mails.test.ts": ["mail/loop runMails", "mail/missing-backup alertAboutMissingBackup", "mail/outbox sendDueMails"],
  "says whether mails get through, and nothing about any of them": ["mail/state mailState"],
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
  // Of somebody without a login.
  call(people.getManagedGoals, "of Mia", (f) => f(own.beat, own.mia), ForbiddenError),
  call(people.saveGoals, "of Mia", (f) => f(own.beat, own.mia, noGoals), ForbiddenError),
  call(people.setGoalVisibility, "of Mia", (f) => f(own.beat, own.mia, true), ForbiddenError),
  call(sections.saveSections, "", (f) => f(own.beat, own.sections, own.sections), ForbiddenError),
  call(getAiUsage, "", (f) => f(own.beat), ForbiddenError),
  call(translations.setRecipeLanguage, "", (f) => f(own.beat, { language: "de-CH", isOn: true }), ForbiddenError),
  call(translations.getMissingTranslations, "", (f) => f(own.beat), ForbiddenError),
  call(translating.startCatchUp, "", (f) => f(own.beat, ["es"], fakeAi()), ForbiddenError),
  call(translating.getCatchUp, "", async (f) => f(own.beat), ForbiddenError),
];

type Personal = {
  fn: AnyFunction;
  /** For a reading: changes all that it answers to this person, as another reading could tell any part of it. */
  change?: (whose: MemberCtx) => Promise<unknown>;
  /** If it takes an ID: what comes of it with one that belongs to somebody else in the household. */
  reach?: (me: MemberCtx, other: MemberCtx) => Call;
  /** What an administrator sees of everybody, and members only of themselves. */
  isForAdministrators?: boolean;
};
type Reach<F> = { reach: (fn: F, me: MemberCtx, other: MemberCtx) => unknown; expected: unknown };
const personal = <F extends AnyFunction>(fn: F, { reach, expected, ...how }: Partial<Reach<F>> & Omit<Personal, "fn" | "reach"> = {}): Personal => ({
  fn, ...how, reach: reach && ((me, other) => call(fn, "", (f) => reach(f, me, other), expected)),
});

/** Between not having chosen yet who sees the goals, and having hidden them. */
const chooseAgain = ({ personId }: MemberCtx) =>
  db.update(person).set({ goalsVisible: sql`case when ${person.goalsVisible} is null then false end` }).where(eq(person.id, personId));
const useOtherDevice = ({ userId }: MemberCtx) => {
  const yesterday = new Date(Date.now() - 24 * 60 * 60 * 1000);
  return db.update(session).set({ userAgent: "Neu", createdAt: yesterday, rotatedAt: yesterday }).where(eq(session.userId, userId));
};
const changeLogin = (fields: Partial<typeof user.$inferInsert>) => ({ userId }: MemberCtx) => db.update(user).set(fields).where(eq(user.id, userId));

/** What is only about the person themselves. Nobody else sees or changes it, not even an administrator. */
const FOR_THEMSELVES: Personal[] = [
  personal(people.getManagedGoals, { change: chooseAgain, reach: (f, me, other) => f(me, other.personId), expected: ForbiddenError }),
  personal(people.saveGoals, { reach: (f, me, other) => f(me, other.personId, noGoals), expected: ForbiddenError }),
  personal(people.setGoalVisibility, { reach: (f, me, other) => f(me, other.personId, true), expected: ForbiddenError }),
  personal(people.needsWelcome, { change: chooseAgain }),
  personal(devices.listDevices, { change: useOtherDevice }),
  personal(devices.endDevice, { reach: (f, me, other) => f(me, other.sessionId), expected: nothing }),
  personal(devices.endOtherDevices),
  personal(listSecurityEvents, {
    change: ({ householdId, personId }) => db.insert(securityEvent).values({ householdId, personId, type: "device_ended", createdAt: new Date() }),
    isForAdministrators: true,
  }),
  personal(accounts.getResetNotice, { change: changeLogin({ resetLinkBy: "Neu", resetLinkAt: new Date() }) }),
  personal(accounts.dismissResetNotice),
  personal(getPasswordNotice, {
    change: ({ userId }) =>
      db.insert(rateLimit).values({ key: `notice:password-known:${userId}`, attempts: [new Date()], expiresAt: new Date(Date.now() + 60_000) }),
  }),
  personal(dismissPasswordNotice),
  personal(accounts.changePassword),
  personal(confirmation.confirmIdentity),
  personal(confirmation.whenConfirmed),
  personal(twoFactor.getTwoFactor, { change: changeLogin({ recoveryCodes: ["one", "two", "three"], totpRemovedAt: new Date() }) }),
  personal(twoFactor.startTwoFactor),
  personal(twoFactor.confirmTwoFactor),
  personal(twoFactor.renewRecoveryCodes),
  personal(twoFactor.disableTwoFactor),
  personal(twoFactor.dismissTwoFactorNotice),
  personal(getEmail, {
    change: ({ userId }) => db.update(user).set({ email: sql`'neu-' || ${user.email}` }).where(eq(user.id, userId)),
    isForAdministrators: true,
  }),
  personal(saveLocale),
  personal(weights.getWeights, {
    change: ({ householdId, personId, userId }) =>
      db.insert(weight).values({ householdId, personId, userId, day: addDays(today, -9), grams: 90_100 }),
  }),
  personal(weights.setWeight),
  personal(weights.deleteAllWeights),
];

/** What pages, routes and actions use of everything else. Every member may do it, to the whole household. */
const FOR_MEMBERS = [
  "access-tokens isResetLinkOpen", "access-tokens openInvitation", "accounts acceptInvitation", "accounts completeSetup", "accounts isSetupOpen", "accounts resetPassword",
  "ai/provider getAi", "correct-meal correctMeal", "correct-meal saveNewMeal", "foods createFood", "foods getFoods", "foods searchFoods",
  "foods updateFoodPrefs", "import/images loadImage", "import/import-recipe importFromText", "import/import-recipe importFromUrl",
  "import/import-recipe retrySplit", "import/import-recipe writeRecipe", "meal-choices findMeal", "meal-choices hasRecipes",
  "meal-choices leftoversToPlan", "meal-choices recipeToPlan", "meal-choices suggestRecipes", "meal-choices whatIsGone", "meal-status setMealStatus",
  "own-foods changeOwnFood", "own-foods getOwnFoods", "own-foods removeOwnFood",
  "pantry checkAmount", "pantry checkState", "pantry getPantry", "pantry getPantryFood", "pantry searchPantry", "pantry undoChange",
  "people listEveryone", "people listPeople", "plan deleteMeal", "plan getWeek", "products changeProduct", "products getProducts",
  "products handleScan", "products linkProduct", "purchases scansNow", "purchases takeBackScan", "quick-check answerQuickCheck",
  "quick-check getQuickCheck", "ranking placesOf", "ranking rankRecipes", "recipe-days nextDays", "recipe-translations getRecipeLanguages", "recipes archiveRecipe", "recipes getRecipe", "recipes listRecipes", "recipes removeIngredient",
  "recipes restoreRecipe", "recipes saveIngredient", "recipes saveRecipe", "sections getSections", "shopping changeRange",
  "shopping createList", "shopping getActiveList", "shopping getClosedLists", "shopping getList", "shopping getMealDays",
  "shopping-ops applyItemOp", "stock setTracking", "suggestions recipesByStock", "suggestions suggestFor",
  "take-over getEarlierWeek", "take-over hasEarlierMeals", "take-over takeOver", "take-over undoTakeOver",
  "thumbnails loadThumbnail",
];

/** Or nobody would notice that something of Beat is seen or changed. */
function expectBeatHasAll(rows: Awaited<ReturnType<typeof readRows>>) {
  const tablesWith = ({ userId }: MemberCtx) => new Set(rows.filter(({ row }) => row.user_id === userId).map(({ table }) => table));
  const [ofAnna, ofBeat] = [tablesWith(own.anna), tablesWith(own.beat)];
  expect([...ofAnna].filter((table) => !ofBeat.has(table)), "Give Beat something in these tables as well, in home.ts").toEqual([]);
}

test("both households have something in every table, and it can be found in an answer", async () => {
  const rows = await readRows();
  const tablesOf = (home: Home) => new Set(rows.filter(({ owner }) => owner === home.householdId).map(({ table }) => table));
  const all = new Set((await householdTables()).map(({ name }) => name));
  expect([tablesOf(own), tablesOf(foreign)], "Give both households something in every table, in home.ts").toEqual([all, all]);
  expect(all.size).toBeGreaterThan(20);
  expectBeatHasAll(rows);
});

test("every function that can reach the data of a household is in one of these tables", async () => {
  const tested = [...ATTACKS, ...CHANGES, ...READINGS].map(({ fn }) => fn);
  expectCovered(await serverFunctions(), tested, Object.values(EXCEPTIONS).flat());
});

const has = (calls: { fn: AnyFunction }[], fn: unknown) => calls.some((one) => one.fn === fn);

test("somebody has decided for whom each of them is that pages, routes and actions use", async () => {
  const found = await serverFunctions();
  const inUse = (await usedOutside(found)).filter((name) => has([...ATTACKS, ...CHANGES, ...READINGS], found.get(name)));
  const others = inUse.filter((name) => !has([...FOR_ADMINISTRATORS, ...FOR_THEMSELVES], found.get(name)));
  expect(
    others.filter((name) => !FOR_MEMBERS.includes(name)),
    "May every member do this to the whole household? Then add it to FOR_MEMBERS. If only administrators may, add a case to " +
      "FOR_ADMINISTRATORS in which a member is refused. If it is only about the person themselves, add it to FOR_THEMSELVES",
  ).toEqual([]);
  expect(FOR_MEMBERS.filter((name) => !others.includes(name)), "Take these out of FOR_MEMBERS, as no page uses them or another table has them").toEqual([]);
});

test("whatever is only about one person is tried", () => {
  // It does not see parameters. One that is added later and says whose it is, such as a `userId`, needs `reach` as well.
  const isTried = ({ fn, change, reach }: Personal) => (has(READINGS, fn) ? change : reach || has(CHANGES, fn));
  expect(
    FOR_THEMSELVES.filter((one) => !isTried(one)).map(({ fn }) => fn.name),
    "For a reading, say in FOR_THEMSELVES what changes its answer. For a change, add a case to CHANGES, or `reach` if it takes an ID",
  ).toEqual([]);
});

test("nothing else reads the database", async () => {
  // The route asks only whether the database answers.
  expect(await readersOutside(), "Move what these read into a function in src/server, which these tests then find").toEqual(["src/app/api/health/route.ts"]);
});

test("which household it is about comes from the session, never from whoever asks", async () => {
  expect(await householdsFromOutside(), "Pass on the MemberCtx of requireMember as it is, and take the household from nowhere else").toEqual([]);
});

describe("what only administrators may do, a member can neither do nor learn anything by", () => {
  test.each(titled(FOR_ADMINISTRATORS))("$title", async ({ run, expected }) => {
    const before = await readRows();
    const outcome = await outcomeOf(run);
    expectOutcome(outcome, expected);
    expect(await readRows()).toEqual(before);
    // Whoever is refused does not even need their own.
    expect(numbersIn(outcome, [...own.goals.Anna, ...own.goals.Beat, ...own.goals.Mia])).toEqual([]);
  });
});

/** Anna and Beat, each as the one who would like to know something about the other. */
const PAIRS = [
  { who: "a member", me: () => own.beat, other: () => own.anna },
  { who: "an administrator", me: () => own.anna, other: () => own.beat },
];

describe.each(PAIRS)("what is only about one person is not for $who", ({ who, me, other }) => {
  const readings = FOR_THEMSELVES.flatMap(({ fn, change, isForAdministrators }) =>
    change && !(isForAdministrators && who === "an administrator") ? [{ change, title: fn.name, read: READINGS.find((one) => one.fn === fn)!.read }] : [],
  );
  test.each(readings)("to see: $title", async ({ read, change }) => {
    vi.setSystemTime(new Date());
    const [before, theirs] = [await readEverything(me(), own), textOf(await read(other(), own))];
    await change(other());
    expect(textOf(await read(other(), own)), "Nothing has changed for the person themselves").not.toBe(theirs);
    expectSame(await readEverything(me(), own), before);
    vi.useRealTimers();
  });

  const attempts = FOR_THEMSELVES.flatMap(({ fn, reach }) => (reach ? [{ reach, title: fn.name }] : []));
  test.each(attempts)("to reach by its ID: $title", async ({ reach }) => {
    const before = await readRows();
    const { run, expected } = reach(me(), other());
    expectOutcome(await outcomeOf(run), expected);
    expect(await readRows()).toEqual(before);
  });
});

/** Everything in the own household that belongs to somebody else than Anna. The links that Anna has made do not. */
async function rowsOfOthers() {
  const { userId, personId } = own.anna;
  return (await readRows()).filter(({ table, owner, row }) => {
    const whose = table === "user" || table === "person" ? row.id : (row.user_id ?? row.person_id);
    return owner === own.householdId && row.issued_by !== userId && typeof whose === "string" && whose !== userId && whose !== personId;
  });
}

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
  test.each(titled(CHANGES))("$title", async ({ fn, run, expected }) => {
    const isPersonal = has(FOR_THEMSELVES, fn) && !has(FOR_ADMINISTRATORS, fn);
    if (isPersonal) expectBeatHasAll(await readRows());
    const before = isPersonal && (await rowsOfOthers());
    await expectSeparate(run, expected);
    if (isPersonal) expect(await rowsOfOthers(), "It is about Anna, and has changed something of somebody else").toEqual(before);
  });
});

/** Other households keep every row, and the answer to Anna holds nothing of them, nor what Beat hides from her. */
async function expectSeparate(run: () => Promise<unknown>, expected: unknown): Promise<unknown> {
  const before = await rowsOutside(own.householdId);
  const outcome = await outcomeOf(run);
  expect(await rowsOutside(own.householdId)).toEqual(before);
  expectOutcome(outcome, expected);
  expect(homes.findForeign(outcome)).toEqual([]);
  expect(numbersIn(outcome, [...own.goals.Beat, ...own.weights.Beat])).toEqual([]);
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

/** One more food that both have. */
async function sharedFood(sourceId: number, name: string, tracking: "amount" | "simple"): Promise<string> {
  const values = { householdId: null, sourceId, name, section: "vorrat", tracking, kcal: 350, protein: 10, fat: 1, carbs: 72 } as const;
  return (await db.insert(food).values(values).returning())[0]!.id;
}
const gramsOf = async (foodId: string) => (await stock.getStock(own.anna, [foodId])).get(foodId)!.grams;
const eatTomorrow = async ({ anna }: Home, foodId: string) => {
  await plan.saveMeal(anna, { type: "food", date: tomorrow, slot: "snack", foodId, gramsByPerson: { [anna.personId]: 500 } });
  await newList(anna, tomorrow);
};

test("a corrected purchase leaves alone what others have said later about the same food", async () => {
  const flour = await sharedFood(2, "Mehl", "amount");
  const itemOf = async (home: Home) => {
    const list = await activeList(home.anna);
    return (await itemsOn(list!.id)).find(({ foodId }) => foodId === flour)!.id;
  };
  for (const home of [own, foreign]) await eatTomorrow(home, flour);
  await setItem(own.anna, await itemOf(own), "bought", { grams: 500 });
  await setItem(foreign.anna, await itemOf(foreign), "have", { grams: 500 });
  await expectSeparate(async () => setItem(own.anna, await itemOf(own), "bought", { grams: 2000, corrects: 500 }), "applied");
  expect(await gramsOf(flour)).toBe(2000);
});

test("a purchase that is corrected to more counts its packages, whatever others have looked at in between", async () => {
  const oats = await sharedFood(4, "Haferflocken", "amount");
  await eatTomorrow(own, oats);
  await scanPackage(own.anna, oats, 500);
  await stock.recordChange(foreign.anna, { reason: "check", foodId: oats, grams: 100 });
  await scanPackage(own.anna, oats, 500);
  const { id } = (await itemsOn((await activeList(own.anna))!.id)).find(({ foodId }) => foodId === oats)!;
  await expectSeparate(() => setItem(own.anna, id, "bought", { grams: 1000, corrects: 500 }), "applied");
  expect(await gramsOf(oats)).toBe(1000);
});

test("what they have taken back of the same food does not decide what can be undone", async () => {
  const foodId = await sharedFood(3, "Griess", "simple");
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
  const known = ["beside", "date", "dishId", "id", "obstacle", "slot", "title", "titleLang", "version", "wasSkipped"];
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
