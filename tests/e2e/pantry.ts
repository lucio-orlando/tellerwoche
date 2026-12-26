import type { StockState } from "@/domain/stock";
import type { MemberCtx } from "@/server/ctx";
import { updateFoodPrefs } from "@/server/foods";
import { recordChange } from "@/server/stock";
import { db } from "./db";
import { foodNamed } from "./swiss-week";

type Entry = {
  /** In grams, or what is said about a simply tracked food. */
  is: number | StockState;
  /** How long ago somebody looked. */
  daysAgo?: number;
  bought?: number;
};

/** What a household could have at home, by the names of the foods. Some of it nobody has looked at for long. */
const PANTRY: Record<string, Entry> = {
  Zwiebel: { is: 600 }, Karotte: { is: 400, daysAgo: 2, bought: 500 }, Kartoffel: { is: 1500, daysAgo: 12 }, Apfel: { is: "have" },
  Banane: { is: "low" }, Zitrone: { is: "have" }, Knoblauch: { is: 40 }, Lauch: { is: 0 },
  Milch: { is: "low" }, Greyerzer: { is: "have", daysAgo: 25 }, "Joghurt Bifidus, nature": { is: "out" }, Feta: { is: "have" }, Butter: { is: "have" },
  Pouletbrust: { is: 450 }, "Lachs, Zucht": { is: 0 }, Ruchbrot: { is: 300 },
  Reis: { is: 1000, bought: 500 }, Teigwaren: { is: 750 }, "Rote Linsen": { is: 320 }, Haferflocken: { is: 400 }, Pelati: { is: 800, bought: 400 },
  Mehl: { is: 1250 }, Zucker: { is: 900, daysAgo: 300 }, "Kichererbsen, gekocht": { is: 480 }, "Apfelmus, ungezuckert (Konserve)": { is: "have" },
  Salz: { is: "have" }, Pfeffer: { is: "have" }, Olivenöl: { is: "low" }, Rapsöl: { is: "have" }, Currypulver: { is: "out" },
  Orangensaft: { is: "have" }, Bier: { is: "out" },
};

/** Fills the stock of the household, from the food that somebody has looked at the longest ago to the latest. */
export async function fillPantry(ctx: MemberCtx, pantry = PANTRY) {
  for (const [name, { is, daysAgo = 1, bought }] of Object.entries(pantry)) {
    const foodId = await foodNamed(name);
    await recordChange(ctx, { reason: "check", foodId, ...(typeof is === "number" ? { grams: is } : { state: is }) });
    if (bought) await recordChange(ctx, { reason: "bought", foodId, grams: bought });
    await db`update stock_change set at = at - ${`${daysAgo} days`}::interval where food_id = ${foodId}`;
  }
}

/** Foods that the household always buys, of which `Kaffee löslich` was never entered. */
export async function markRegulars(ctx: MemberCtx) {
  for (const name of ["Milch", "Reis", "Kaffee löslich", "Olivenöl"]) await updateFoodPrefs(ctx, await foodNamed(name), { regular: true });
}
