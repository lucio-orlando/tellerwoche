import { beforeAll, describe, expect, test, vi } from "vitest";
import * as choices from "@/app/(app)/plan/auswahl/route";
import * as earlierWeek from "@/app/(app)/plan/uebernehmen/route";
import * as suggested from "@/app/(app)/plan/vorschlaege/route";
import * as weekNow from "@/app/(app)/plan/woche/route";
import * as foodSearch from "@/app/(app)/rezepte/lebensmittel/route";
import * as pantryFood from "@/app/(app)/vorrat/[id]/route";
import * as pantrySearch from "@/app/(app)/vorrat/suche/route";
import * as oneScan from "@/app/api/scan/[id]/route";
import * as scansNow from "@/app/api/scan/now/route";
import * as scan from "@/app/api/scan/route";
import * as list from "@/app/api/shopping/route";
import * as thumbnail from "@/app/bilder/[id]/klein/route";
import * as picture from "@/app/bilder/[id]/route";
import * as shopping from "@/app/(app)/einkauf/actions";
import * as settings from "@/app/(app)/einstellungen/actions";
import * as devices from "@/app/(app)/einstellungen/geraete/actions";
import * as weight from "@/app/(app)/einstellungen/gewicht/actions";
import * as people from "@/app/(app)/einstellungen/personen/actions";
import * as ownFoods from "@/app/(app)/einstellungen/lebensmittel/actions";
import * as products from "@/app/(app)/einstellungen/produkte/actions";
import * as plan from "@/app/(app)/plan/actions";
import * as takingOver from "@/app/(app)/plan/take-over-actions";
import * as recipe from "@/app/(app)/rezepte/[id]/actions";
import * as review from "@/app/(app)/rezepte/[id]/pruefen/actions";
import * as newRecipe from "@/app/(app)/rezepte/neu/actions";
import * as pantry from "@/app/(app)/vorrat/actions";
import * as visitors from "@/app/(public)/actions";
import * as login from "@/app/(public)/login/actions";
import * as cooking from "@/app/(cooking)/actions";
import { addDays, mondayOf, todayInZurich } from "@/domain/dates";
import type { FormState } from "@/forms/form-state";
import { setLocaleAction } from "@/i18n/actions";
import { PERSON_HEADER } from "@/person-header";
import { currentMember, memberOfPage, requireMember } from "@/server/ctx";
import { NEW_PASSWORD, PASSWORD, redirectTo, SETUP_TOKEN } from "./auth-helpers";
import { Browser } from "./browser";
import { COMMON, type Home, type Homes, openHomes } from "./home";
import {
  actions, type AnyFunction, type Call, call, expectCovered, expectOutcome, outcomeOf, readRows, routes, rowsOutside, titled,
} from "./isolation-checks";
import { newCode } from "./scan-helpers";

vi.mock("next/headers", () => import("./next-headers"));
vi.mock("next/cache", () => ({ refresh: () => {} }));
vi.mock("@/server/open-food-facts", () => ({ lookupOpenFoodFacts: async () => ({ product: null, answered: true }) }));

// What can be called over the network: routes and server actions. As in isolation.test.ts, `own` is who asks,
// and `foreign` whose IDs they have found.
let homes: Homes;
let own: Home;
let foreign: Home;
let rice: string;

beforeAll(async () => {
  homes = await openHomes();
  ({ own, foreign, rice } = homes);
  return homes.close;
});

const tomorrow = addDays(todayInZurich(), 1);
/** After the week with most of the meals. */
const nextMonday = addDays(mondayOf(tomorrow), 7);

const get = (path = "/", headers = {}) => new Request(`http://localhost:3000${path}`, { headers });
const send = (body: unknown, headers = {}) => {
  const text = JSON.stringify(body);
  return new Request("http://localhost:3000/", { method: "POST", body: text, headers: { "content-length": String(text.length), ...headers } });
};
const at = (id: string) => ({ params: Promise.resolve({ id }) });
const answered = (status: number, body: unknown) => ({ status, body: JSON.stringify(body) });
const containing = (status: number, part: string) => ({ status, body: expect.stringContaining(part) });
const query = (name: string, value: string, headers = {}) => get(`/?${new URLSearchParams({ [name]: value })}`, headers);

const noPicture = containing(404, "");
const change = () => ({ opId: crypto.randomUUID(), at: new Date().toISOString() });
const asPerson = (home: Home) => ({ [PERSON_HEADER]: home.anna.personId });
const isGone = containing(200, '"result":"rejected","reason":"gone"');

/** What is in a package, as the scan screen sends it. */
const contents = (foodId: string, barcode = newCode()) => ({ barcode, name: null, grams: 300, food: { id: foodId } });
/** Scans can wait until somebody else has signed in, and must not count as theirs. Everything else about them is right. */
const scansOf = (whose: string, headers: () => Record<string, string>): Call[] => {
  const refused = answered(409, null);
  return [
    call(scan.POST, `/api/scan, as ${whose}`, (f) => f(send({ opId: crypto.randomUUID(), barcode: COMMON.barcode }, headers())), refused),
    call(oneScan.PUT, `/api/scan/[id], as ${whose}`, (f) => f(send(contents(own.lentils), headers()), at(crypto.randomUUID())), refused),
    call(oneScan.DELETE, `/api/scan/[id], as ${whose}`, (f) => f(get("/", headers()), at(own.scan)), refused),
    call(scansNow.POST, `/api/scan/now, as ${whose}`, (f) => f(send({ opIds: [own.scan], foodIds: [own.lentils] }, headers())), refused),
  ];
};

const ROUTES: Call[] = [
  call(picture.GET, "/bilder/[id], their picture", (f) => f(get(), at(foreign.image)), noPicture),
  call(thumbnail.GET, "/bilder/[id]/klein, their picture", (f) => f(get(), at(foreign.image)), noPicture),
  call(pantryFood.GET, "/vorrat/[id], their food", (f) => f(get("/", asPerson(own)), at(foreign.lentils)), answered(404, { error: "notFound" })),
  call(pantryFood.GET, "/vorrat/[id], as their person", (f) => f(get("/", asPerson(foreign)), at(own.lentils)), answered(409, { error: "otherPerson" })),
  call(
    pantryFood.PUT, "/vorrat/[id], their food",
    (f) => f(send({ grams: 1, seen: 400, seenAt: null }, asPerson(own)), at(foreign.lentils)), answered(404, { error: "notFound" }),
  ),
  call(
    pantryFood.PUT, "/vorrat/[id], as their person",
    (f) => f(send({ grams: 1, seen: 400, seenAt: null }, asPerson(foreign)), at(foreign.lentils)), answered(409, { error: "otherPerson" }),
  ),
  call(pantrySearch.GET, "/vorrat/suche, the name of their food", (f) => f(query("suche", foreign.word, asPerson(own))), answered(200, [])),
  call(pantrySearch.GET, "/vorrat/suche, as their person", (f) => f(query("suche", "linsen", asPerson(foreign))), containing(409, "")),
  call(
    suggested.POST, "/plan/vorschlaege, their people and meal",
    (f) => f(send({
      date: tomorrow, slot: "mittagessen", insteadOf: foreign.dish,
      table: { eaters: [own.anna.personId, foreign.mia], guests: 0, servingsToCook: 2, shares: { [foreign.mia]: 5000 } },
    })),
    containing(200, "["),
  ),
  call(foodSearch.GET, "/rezepte/lebensmittel, the name of their food", (f) => f(query("q", foreign.word)), answered(200, [])),
  call(choices.GET, "/plan/auswahl, a title of theirs", (f) => f(get(`/?tag=${tomorrow}&suche=${foreign.word}`)), containing(200, '"recipes":[]')),
  call(earlierWeek.GET, "/plan/uebernehmen, a week in which they have meals too", (f) => f(query("woche", nextMonday)), containing(200, "Quitte")),
  call(weekNow.GET, "/plan/woche, a week in which they have meals too", (f) => f(query("woche", tomorrow, asPerson(own))), containing(200, "Quitte")),
  call(weekNow.GET, "/plan/woche, as their person", (f) => f(query("woche", tomorrow, asPerson(foreign))), answered(409, null)),
  call(list.GET, "/api/shopping, as their person", (f) => f(get("/", asPerson(foreign))), answered(409, null)),
  call(list.POST, "/api/shopping, as their person", (f) => f(send({}, asPerson(foreign))), answered(409, null)),
  call(
    list.POST, "/api/shopping, their item",
    (f) => f(send({ ...change(), kind: "set_state", itemIds: [foreign.item], state: "bought", grams: null }, asPerson(own))), isGone,
  ),
  call(
    list.POST, "/api/shopping, their list",
    (f) => f(send({ ...change(), kind: "add_manual", itemId: crypto.randomUUID(), listId: foreign.list, text: "X" }, asPerson(own))), isGone,
  ),
  // Before the next ones, which book an own package with the ID of theirs.
  call(
    scansNow.POST, "/api/scan/now, their scans and foods",
    (f) => f(send({ opIds: [foreign.scan, foreign.riceScan], foodIds: [foreign.lentils, foreign.salt] }, asPerson(own))),
    answered(200, { counting: [], openFoods: [], stocks: [] }),
  ),
  call(
    scan.POST, "/api/scan, their barcode and scan",
    (f) => f(send({ opId: foreign.scan, barcode: foreign.product.code }, asPerson(own))), containing(200, '"result":"unknown"'),
  ),
  call(
    oneScan.PUT, "/api/scan/[id], their food",
    (f) => f(send(contents(foreign.lentils), asPerson(own)), at(crypto.randomUUID())), answered(404, { error: "notFound" }),
  ),
  call(
    oneScan.PUT, "/api/scan/[id], their barcode and scan, own food",
    async (f) => {
      const response = await f(send(contents(own.lentils, foreign.product.code), asPerson(own)), at(foreign.scan));
      return { status: response.status, body: { ...(await response.json()), scanId: "as sent" } };
    },
    { status: 200, body: expect.objectContaining({ result: "booked", product: { id: expect.any(String), name: "Berglinsen Quitte" } }) },
  ),
  call(oneScan.DELETE, "/api/scan/[id], their scan", (f) => f(query("food", rice, asPerson(own)), at(foreign.riceScan)), answered(404, { error: "notFound" })),
  ...scansOf("their person", () => asPerson(foreign)),
  ...scansOf("Beat", () => ({ [PERSON_HEADER]: own.beat.personId })),
  ...scansOf("nobody", () => ({})),
  call(oneScan.DELETE, "/api/scan/[id], own scan, their food", (f) => f(query("food", foreign.lentils, asPerson(own)), at(own.scan)), answered(404, { error: "notFound" })),
];

type Fields = Record<string, string | number>;
/** What a browser sends. The first argument of an action is its last answer. */
const form = (fields: Fields): [never, FormData] => {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) data.set(name, String(value));
  return [{} as never, data];
};
/** An action that finds nothing for these fields, or answers with another error. Its page is that of whoever asks, unless the fields say otherwise. */
const action = (fn: (previous: never, form: FormData) => unknown, as: string, fields: () => Fields, error = "notFound"): Call =>
  call(fn, as, (f) => f(...form({ person: own.anna.personId, ...fields() })), expect.objectContaining({ error }));

const meal = (changes: object) => ({ meal: JSON.stringify({ ...own.dishFor(tomorrow), ...changes }) });
const newMeal = (changes: object) => meal({ newId: crypto.randomUUID(), ...changes });
const food = { name: "X", section: "vorrat", kcal: 100, protein: 5, fat: 5, carbs: 5 };
const line = (home: Home, whose: Home) => ({ recipeId: home.recipe, id: whose.ingredient.id, version: 1, originalLine: "X" });

/** On a page that is still that of somebody else, although Anna has signed in since. */
const weightsOf = (whose: string, page: () => string): Call[] => [
  action(weight.setWeightAction, `as ${whose}`, () => ({ person: page(), day: todayInZurich(), weight: 88_100, seen: "none" }), "otherPerson"),
  action(weight.setWeightAction, `none, as ${whose}`, () => ({ person: page(), day: todayInZurich(), weight: "none", seen: "none" }), "otherPerson"),
  action(weight.deleteAllWeightsAction, `as ${whose}`, () => ({ person: page() }), "otherPerson"),
];

const ACTIONS: Call[] = [
  action(plan.saveMealAction, "their meal", () => meal({ id: foreign.dish, version: 1 }), "mealGone"),
  action(plan.saveMealAction, "own meal, their recipe", () => meal({ id: own.dish, version: 1, recipeId: foreign.recipe })),
  action(plan.saveMealAction, "a new meal of their recipe", () => newMeal({ recipeId: foreign.recipe })),
  action(plan.saveMealAction, "a new meal for their person", () => newMeal({ eaters: [foreign.mia] }), "eaterGone"),
  action(
    plan.saveMealAction, "a leftover of their dish",
    () => newMeal({ type: "leftover", sourceMealId: foreign.dish, shares: { [own.mia]: 100 } }), "dishGone",
  ),
  action(plan.saveMealAction, "a new meal with the ID of theirs", () => meal({ newId: foreign.dish })),
  // Whoever deletes what is gone already has what they want.
  call(plan.deleteMealAction, "their meal", (f) => f(...form({ id: foreign.dish, version: 1, withLeftovers: "yes" })), {}),
  ...(["dish", "note"] as const).map((one) => action(
    takingOver.takeOverAction, `their ${one}`,
    () => ({ request: JSON.stringify({ monday: nextMonday, weeksAgo: 1, meals: [{ from: foreign[one], version: 1, beside: 9, id: crypto.randomUUID() }] }) }),
    "takeOverChanged",
  )),
  call(
    takingOver.undoTakeOverAction, "their meals", (f) => f(...form({ mealIds: JSON.stringify([foreign.dish, foreign.note]) })),
    { undone: { removed: 0, kept: 0 } },
  ),
  action(plan.markMealAction, "their meal", () => ({ id: foreign.dish, version: 1, status: "cooked" }), "mealGone"),
  action(cooking.markCookedAction, "their meal", () => ({ id: foreign.dish, version: 1 }), "mealGone"),
  call(cooking.lookAgainAction, "their meal", (f) => f(foreign.dish), { isGone: true }),
  action(recipe.saveRecipeAction, "their recipe", () => ({ recipeId: foreign.recipe, version: 1, title: "X", servings: 1, steps: "" })),
  action(recipe.archiveAction, "their recipe", () => ({ recipeId: foreign.recipe })),
  action(recipe.restoreAction, "their recipe", () => ({ recipeId: foreign.recipe })),
  action(review.retrySplitAction, "their recipe", () => ({ recipeId: foreign.recipe })),
  action(review.saveServingsAction, "their recipe", () => ({ recipeId: foreign.recipe, version: 1, servings: 1 })),
  action(review.saveIngredientAction, "their line", () => ({ ...line(foreign, foreign), foodId: rice })),
  action(review.saveIngredientAction, "their line, own recipe", () => ({ ...line(own, foreign), foodId: rice })),
  action(review.saveIngredientAction, "own line, their food", () => ({ ...line(own, own), quantity: 1, unit: "g", foodId: foreign.lentils })),
  action(review.answerIngredientAction, "their line", () => ({ ...line(foreign, foreign), status: "ignored" })),
  action(review.answerIngredientAction, "own line, their food", () => ({ ...line(own, own), foodId: foreign.lentils, status: "ok" })),
  action(review.addIngredientAction, "their recipe", () => ({ recipeId: foreign.recipe, originalLine: "X", newId: crypto.randomUUID() })),
  action(review.addIngredientAction, "a new line with the ID of theirs", () => ({ recipeId: own.recipe, originalLine: "X", newId: foreign.ingredient.id })),
  action(review.createFoodAction, "a new food with the ID of theirs", () => ({ ...food, newId: foreign.lentils })),
  action(newRecipe.importLinkAction, "a new recipe with the ID of theirs", () => ({ link: "https://kueche.example/", newId: foreign.recipe })),
  action(newRecipe.importTextAction, "a new recipe with the ID of theirs", () => ({ text: "Tee\nZutaten\n1 Prise Salz", newId: foreign.recipe })),
  action(newRecipe.writeRecipeAction, "a new recipe with the ID of theirs", () => ({ title: "X", servings: 1, ingredientLines: "", steps: "", newId: foreign.recipe })),
  action(review.removeIngredientAction, "their line", () => line(foreign, foreign)),
  action(review.removeIngredientAction, "their line, own recipe", () => line(own, foreign)),
  action(pantry.undoAction, "their change", () => ({ food: rice, change: foreign.change })),
  action(pantry.setTrackingAction, "their food", () => ({ food: foreign.lentils, tracking: "simple" })),
  action(pantry.setRegularAction, "their food", () => ({ food: foreign.lentils, regular: "yes" })),
  action(pantry.setRegularAction, "as their person", () => ({ person: foreign.anna.personId, food: rice, regular: "yes" }), "otherPerson"),
  action(shopping.answerQuestionAction, "their food", () => ({ foodId: foreign.lentils, kind: "none" })),
  // The list that is active stays, as for anybody who sees an old one.
  call(shopping.createListAction, "in place of their list", (f) => f(...form({ endDate: tomorrow, replaces: foreign.list })), redirectTo("/einkauf")),
  action(products.changeProductAction, "their product", () => ({ id: foreign.product.id, version: 1, name: "X", grams: 1, food: rice })),
  action(products.changeProductAction, "own product, their food", () => ({ id: own.product.id, version: 1, name: "X", grams: 1, food: foreign.lentils })),
  action(ownFoods.changeOwnFoodAction, "their food", () => ({ id: foreign.lentils, version: 1, ...food })),
  action(ownFoods.removeOwnFoodAction, "their food", () => ({ id: foreign.lentils })),
  action(people.addPersonAction, "a new person with the ID of theirs", () => ({ name: "X", newId: foreign.mia })),
  action(settings.saveNameAction, "their person", () => ({ personId: foreign.mia, name: "X" })),
  action(settings.saveGoalsAction, "their person", () => ({ personId: foreign.mia, kcal: 1 })),
  action(settings.savePersonAction, "their person", () => ({ personId: foreign.mia, name: "X", kcal: 1 })),
  action(settings.setVisibilityAction, "their person", () => ({ personId: foreign.mia, visible: "yes" })),
  action(people.inviteAction, "their person", () => ({ personId: foreign.mia })),
  action(people.revokeInvitationAction, "their invitation", () => ({ id: foreign.invitationId })),
  action(people.resetLinkAction, "their login", () => ({ userId: foreign.beat.userId })),
  action(people.turnOffTwoFactorAction, "their login", () => ({ userId: foreign.beat.userId })),
  action(people.setRoleAction, "their login", () => ({ userId: foreign.beat.userId, role: "admin" })),
  action(people.removeLoginAction, "their login", () => ({ userId: foreign.beat.userId })),
  action(people.removePersonAction, "their person", () => ({ personId: foreign.beat.personId })),
  ...weightsOf("their person", () => foreign.anna.personId),
  ...weightsOf("Beat", () => own.beat.personId),
  // Without a word about whether there is such a device.
  call(devices.endDevicesAction, "their device", (f) => f(...form({ person: own.anna.personId, id: foreign.otherDevice })), { success: "deviceEnded" }),
];

/** Everybody may call these. None of them has anything for somebody without the right token, password or code. */
const FOR_VISITORS: Call[] = [
  action(
    visitors.setupAction, "a second time",
    () => ({ setupToken: SETUP_TOKEN, householdName: "X", name: "X", email: "x@example.ch", password: NEW_PASSWORD }), "setupClosed",
  ),
  action(
    visitors.acceptInvitationAction, "with a link for a password",
    () => ({ token: foreign.resetLink, name: "X", email: "x@example.ch", password: NEW_PASSWORD }), "invalidLink",
  ),
  action(visitors.resetPasswordAction, "with an invitation", () => ({ token: foreign.invitation, password: NEW_PASSWORD }), "invalidLink"),
  action(login.loginAction, "with an unknown email", () => ({ email: "x@example.ch", password: PASSWORD }), "loginFailed"),
  action(login.codeAction, "without a password before", () => ({ code: "123456" }), "challengeEnded"),
  call(setLocaleAction, "", (f) => f(form({ locale: "en" })[1]), expect.toSatisfy((answer) => answer === undefined)),
];

/** Exported functions that no table above calls with an ID, by the reason why that is enough. */
const WITHOUT_IDS = {
  "takes no ID, and passes on what isolation.test.ts tests": [
    "app/(app)/einkauf/actions changeRangeAction", "app/(app)/einstellungen/abteilungen/actions saveSectionsAction",
    "app/(app)/einstellungen/passwort/actions changePasswordAction", "app/(app)/einstellungen/passwort/actions dismissPasswordNoticeAction",
    "app/(app)/einstellungen/passwort/actions dismissResetNoticeAction",
    "app/(app)/einstellungen/ki/actions setLanguageAction", "app/(app)/einstellungen/ki/actions catchUpAction",
    "app/(app)/einstellungen/profil/actions saveProfileAction",
    "app/(app)/einstellungen/zwei-faktor/actions confirmTwoFactorAction", "app/(app)/einstellungen/zwei-faktor/actions disableTwoFactorAction",
    "app/(app)/einstellungen/zwei-faktor/actions dismissTwoFactorNoticeAction", "app/(app)/einstellungen/zwei-faktor/actions postponeTwoFactorAction",
    "app/(app)/einstellungen/zwei-faktor/actions renewCodesAction",
    "app/(app)/einstellungen/zwei-faktor/actions startTwoFactorAction", "app/(app)/willkommen/actions chooseVisibilityAction",
    "forms/confirmation-action confirmIdentityAction",
  ],
  "ends the session of whoever asks": ["app/(app)/actions signOutAction"],
  "changes only how the app looks on this device": ["app/(app)/einstellungen/theme-actions saveThemeAction"],
  "says only whether the database answers": ["app/api/health/route GET"],
  "says only whether whoever asks is signed in": ["app/api/session/route GET"],
};

test("every route and every server action is in one of these tables", async () => {
  const tested = [...ROUTES, ...ACTIONS, ...FOR_VISITORS].map(({ fn }) => fn);
  expectCovered(new Map([...(await routes()), ...(await actions())]), tested, Object.values(WITHOUT_IDS).flat());
});

describe("with an ID of another household", () => {
  test.each(titled([...ROUTES, ...ACTIONS]))("$title", async ({ run, expected }) => {
    const before = await rowsOutside(own.householdId);
    const outcome = await own.browser.run(() => outcomeOf(run));
    expect(await rowsOutside(own.householdId)).toEqual(before);
    expectOutcome(outcome, expected);
    expect(homes.findForeign(outcome)).toEqual([]);
  });
});

/**
 * Actions that a page of somebody else can still start after another person has signed in, by the reason why that does
 * no harm. All others go through `answerForPage`, or ask `memberOfPage` themselves.
 */
const FROM_ANY_PAGE = {
  "changes what the whole household shares, and nothing notes who it was": [
    "app/(app)/einkauf/actions changeRangeAction", "app/(app)/einkauf/actions answerQuestionAction", "app/(app)/einkauf/actions createListAction",
    "app/(app)/einstellungen/abteilungen/actions saveSectionsAction", "app/(app)/einstellungen/lebensmittel/actions changeOwnFoodAction",
    "app/(app)/einstellungen/lebensmittel/actions removeOwnFoodAction", "app/(app)/einstellungen/personen/actions addPersonAction",
    "app/(app)/einstellungen/produkte/actions changeProductAction",
    "app/(app)/einstellungen/ki/actions setLanguageAction", "app/(app)/einstellungen/ki/actions catchUpAction",
    "app/(app)/plan/actions saveMealAction", "app/(app)/plan/actions deleteMealAction", "app/(app)/plan/actions markMealAction",
    "app/(app)/plan/take-over-actions takeOverAction", "app/(app)/plan/take-over-actions undoTakeOverAction",
    "app/(app)/rezepte/[id]/actions saveRecipeAction", "app/(app)/rezepte/[id]/actions archiveAction", "app/(app)/rezepte/[id]/actions restoreAction",
    "app/(app)/rezepte/[id]/pruefen/actions retrySplitAction", "app/(app)/rezepte/[id]/pruefen/actions saveServingsAction",
    "app/(app)/rezepte/[id]/pruefen/actions saveIngredientAction", "app/(app)/rezepte/[id]/pruefen/actions answerIngredientAction",
    "app/(app)/rezepte/[id]/pruefen/actions addIngredientAction", "app/(app)/rezepte/[id]/pruefen/actions removeIngredientAction",
    "app/(app)/rezepte/[id]/pruefen/actions createFoodAction",
    "app/(app)/rezepte/neu/actions importLinkAction", "app/(app)/rezepte/neu/actions importTextAction", "app/(app)/rezepte/neu/actions writeRecipeAction",
    "app/(cooking)/actions markCookedAction", "app/(cooking)/actions lookAgainAction",
  ],
  "says whose name or goals these are, so they never land with whoever is signed in": [
    "app/(app)/einstellungen/actions saveNameAction", "app/(app)/einstellungen/actions saveGoalsAction",
    "app/(app)/einstellungen/actions savePersonAction", "app/(app)/einstellungen/actions setVisibilityAction",
  ],
  "signs this browser out, whoever uses it": ["app/(app)/actions signOutAction"],
  "changes only how the app looks on this device, whoever uses it": ["app/(app)/einstellungen/theme-actions saveThemeAction"],
  "only compares the password with that of whoever is signed in": ["forms/confirmation-action confirmIdentityAction"],
  "belongs to a page for visitors, which is made for nobody": [
    "app/(public)/actions setupAction", "app/(public)/actions acceptInvitationAction", "app/(public)/actions resetPasswordAction",
    "app/(public)/login/actions loginAction", "app/(public)/login/actions codeAction", "i18n/actions setLocaleAction",
  ],
};

describe("on a page that is still that of somebody else", () => {
  test.each([["Beat", () => own.beat.personId], ["nobody", () => ""]])("no action does anything: the page of %s", async (_whose, person) => {
    const exceptions = Object.values(FROM_ANY_PAGE).flat();
    const all = await actions();
    expect(exceptions.filter((name) => !all.has(name)), "Take these out of the exceptions, as they are gone").toEqual([]);
    const before = await readRows();
    const open: string[] = [];
    for (const [name, fn] of all) {
      if (exceptions.includes(name)) continue;
      const [previous, fields] = form({
        person: person(), id: own.otherDevice, userId: own.beat.userId, personId: own.mia, food: rice, change: own.change, role: "admin",
        password: NEW_PASSWORD, code: "123456", visible: "yes", locale: "es", tracking: "simple", regular: "yes", day: todayInZurich(), weight: 88_100,
      });
      const outcome = await own.browser.run(() => outcomeOf(async () => fn(previous, fields as never)));
      if ((outcome as FormState | undefined)?.error !== "otherPerson") open.push(name);
    }
    expect(open, "Use answerForPage and put their pages into PageOf, or say in FROM_ANY_PAGE why they do no harm").toEqual([]);
    expect(await readRows()).toEqual(before);
  });
});

describe("signed out", () => {
  test.each(titled(FOR_VISITORS))("nothing is open to visitors: $title", async ({ run, expected }) => {
    const before = await readRows();
    const outcome = await new Browser().run(() => outcomeOf(run));
    // A failed attempt is written down.
    expect((await readRows()).filter(({ table }) => table !== "security_event")).toEqual(before.filter(({ table }) => table !== "security_event"));
    expectOutcome(outcome, expected);
    expect([...homes.findOwn(outcome), ...homes.findForeign(outcome)]).toEqual([]);
  });

  const isOpen = (fn: AnyFunction) => FOR_VISITORS.some((one) => one.fn === fn);
  /** Everything that somebody could try with it. */
  const ids = () => ({
    id: own.dish, recipeId: own.recipe, foodId: own.lentils, food: own.lentils, personId: own.mia, userId: own.beat.userId,
    change: own.change, version: 1, status: "ignored", ...meal({ id: own.dish, version: 1 }),
  });

  test("no route answers", async () => {
    const before = await readRows();
    for (const [name, route] of await routes()) {
      if (name === "app/api/health/route GET") continue;
      // They only say that there is none.
      const isPicture = name.startsWith("app/bilder/");
      const request = name.endsWith("GET") ? get(`/?suche=linsen&q=linsen&tag=${tomorrow}&woche=${nextMonday}`) : send({ grams: 1, seen: 1 }, asPerson(own));
      const ask = route as (request: Request, context: object) => Promise<Response>;
      const outcome = await new Browser().run(() => outcomeOf(() => ask(request, at(isPicture ? own.image : own.lentils))));
      expect(outcome, name).toEqual({ status: isPicture ? 404 : 401, body: expect.any(String) });
      expect(homes.findOwn(outcome), name).toEqual([]);
    }
    expect(await readRows()).toEqual(before);
  });

  test("no action does anything", async () => {
    const before = await readRows();
    for (const [name, fn] of await actions()) {
      if (isOpen(fn)) continue;
      const args = form(ids()).slice(-Math.max(1, fn.length)) as never[];
      const outcome = await new Browser().run(() => outcomeOf(async () => fn(...args)));
      expect(outcome, name).toEqual(expect.toBeOneOf([redirectTo("/login"), expect.objectContaining({ error: "signedOut" })]));
      expect(homes.findOwn(outcome), name).toEqual([]);
    }
    expect(await readRows()).toEqual(before);
  });

  test("nobody is found behind the request", async () => {
    const visitor = new Browser();
    expect(await visitor.run(currentMember)).toBeUndefined();
    expect(await visitor.run(() => memberOfPage(own.anna.personId))).toBe("signedOut");
    await expect(visitor.run(requireMember)).rejects.toEqual(redirectTo("/login"));
  });
});
