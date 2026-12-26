import { expect, test } from "vitest";
import { addDays, daysOf, MEAL_ENDS, timeInZurich, todayInZurich } from "@/domain/dates";
import { needsOf, type RegularFood, wantedItems } from "@/domain/needs";
import { deductionsOf, isOver, type ListedFood, type PlannedLine } from "@/domain/planned";
import { type Item, mergeItems } from "@/domain/shopping-merge";
import { currentStock, type Stock, type StockChange } from "@/domain/stock";
import { seeded } from "./seeded";

const HOUR = 3_600_000;
const CHICKEN: ListedFood = { id: "chicken", name: "Poulet", section: "fleisch_fisch", tracking: "amount" };
const RICE: ListedFood = { id: "rice", name: "Reis", section: "vorrat", tracking: "amount" };
const YEAST: ListedFood = { id: "yeast", name: "Trockenhefe", section: "vorrat", tracking: "amount" };
const OATS: RegularFood = { id: "oats", name: "Haferflocken", section: "vorrat", tracking: "amount", usualGrams: 500 };
const FOODS = [CHICKEN, RICE, YEAST, OATS];
const SLOTS = Object.keys(MEAL_ENDS) as (keyof typeof MEAL_ENDS)[];
/** Two weeks in which the clocks go forward on the first Sunday. */
const DAYS = daysOf("2027-03-22", "2027-04-04");

/**
 * A household that only says true things. It plans at random, buys what is listed, looks into its cupboards
 * at any hour and eats before the usual end of a meal. `real` is what is there, whatever the app believes.
 */
class Household {
  readonly #random: () => number;
  readonly #ledger = new Map(FOODS.map(({ id }) => [id, [] as StockChange[]]));
  readonly #real = new Map(FOODS.map(({ id }) => [id, 0]));
  #planned: PlannedLine[];
  #items: Item[] = [];
  #endDate = DAYS[0];
  #now = new Date(0);
  /** Foods that were bought and not looked at since, and foods that left the list while nobody did anything. */
  readonly #bought = new Set<string>();
  readonly #gone = new Set<string>();
  #written = 0;

  constructor(seed: number) {
    this.#random = seeded(seed);
    for (const { id } of FOODS) this.#real.set(id, this.#upTo(2) * 150);
    this.#planned = DAYS.flatMap((date) =>
      SLOTS.filter(() => this.#random() < 0.5).flatMap((slot) =>
        FOODS.filter(() => this.#random() < 0.5).map((food): PlannedLine => {
          const grams = food === YEAST ? 0.5 : this.#upTo(9000) / 30 + 1;
          return { mealId: `${date} ${slot}`, date, slot, food, text: food.name, grams };
        }),
      ),
    );
  }

  /** Everything that happens, in the order of time. */
  live(): void {
    const events: { at: Date; happens: () => void }[] = [];
    const plan = (at: Date, happens: () => void) => events.push({ at, happens });
    const during = (date: string) => new Date(timeInZurich(date, "07:00").getTime() + this.#random() * 16.9 * HOUR);

    plan(timeInZurich(DAYS[0], "00:01"), () => this.#shop(DAYS[0]));
    for (let day = 0; day < DAYS.length; ) {
      const isWeekly = this.#random() < 0.5;
      const next = Math.min(day + (isWeekly ? 7 : 1 + this.#upTo(5)), DAYS.length - 1);
      // A new list reaches to the day of the next shop, whose hour nobody knows yet.
      if (day > 0) plan(during(DAYS[day]), () => this.#shop(DAYS[next]));
      else plan(timeInZurich(DAYS[0], "00:02"), () => this.#shop(DAYS[next]));
      day = next === day ? DAYS.length : next;
    }
    for (const date of DAYS) {
      for (let i = this.#upTo(2); i > 0; i--) plan(during(date), () => this.#lookIntoCupboards());
      plan(timeInZurich(date, "00:00"), () => this.#passMidnight());
      for (const slot of SLOTS) {
        const end = timeInZurich(date, MEAL_ENDS[slot]);
        const early = this.#random() * 2.5 * HOUR;
        plan(new Date(end.getTime() - early), () => this.#eat(`${date} ${slot}`));
        plan(end, () => undefined);
      }
    }
    for (const { at, happens } of events.sort((a, b) => a.at.getTime() - b.at.getTime())) {
      this.#letTimePass(at);
      happens();
      this.#recalculate();
    }
  }

  #letTimePass(to: Date): void {
    const before = new Map(FOODS.map(({ id }) => [id, { stock: this.#stockOf(id), listed: this.#listed(id) }]));
    this.#now = to;
    this.#recalculate();
    for (const [id, was] of before) {
      const [stock, listed] = [this.#stockOf(id), this.#listed(id)];
      // A regular food comes on the list when the last of it is eaten.
      if (id === OATS.id && stock.grams < 1) continue;
      if (this.#bought.has(id) || this.#gone.has(id)) expect(listed, `${this.#context(id)} is back`).toBe(0);
      if (was.listed > 0 && listed === 0) this.#gone.add(id);
      // Meals that are over leave the needs and the stock together, so what is missing stays the same.
      if (was.stock.doubtful || stock.doubtful) continue;
      expect(Math.abs(listed - was.listed), `${this.#context(id)} changes`).toBeLessThanOrEqual(1.01);
    }
  }

  #passMidnight(): void {
    const before = this.#items;
    const over = this.#planned.filter((line) => isOver(line, this.#now));
    for (const { mealId, foodId, ...row } of deductionsOf(over, this.#now)) this.#write(foodId, row);
    this.#planned = this.#planned.filter((line) => !over.includes(line));
    this.#recalculate();
    expect(this.#items, "settling changes nothing").toEqual(before);
  }

  #eat(mealId: string): void {
    const lines = this.#planned.filter((line) => line.mealId === mealId);
    for (const { food, grams } of lines) {
      const [id, there] = [food?.id ?? "", this.#real.get(food?.id ?? "") ?? 0];
      expect(there - (grams ?? 0), `${this.#context(id)} for ${mealId}`).toBeGreaterThan(-1.01);
      this.#real.set(id, Math.max(0, there - (grams ?? 0)));
    }
    // Sometimes somebody marks the meal as cooked.
    if (this.#random() < 0.3) {
      for (const { food, grams } of lines) this.#record(food?.id ?? "", "delta", -(grams ?? 0), "cooked");
      this.#planned = this.#planned.filter((line) => line.mealId !== mealId);
    }
  }

  #shop(endDate: string): void {
    this.#endDate = endDate;
    this.#recalculate();
    for (const item of this.#items) {
      const [id, grams] = [item.foodId ?? "", item.grams ?? 0];
      this.#record(id, this.#stockOf(id).doubtful ? "set" : "delta", grams, "bought");
      this.#real.set(id, (this.#real.get(id) ?? 0) + grams);
      this.#bought.add(id);
    }
    this.#items = this.#items.map((item) => ({ ...item, state: "bought" }));
    this.#recalculate();
    expect(this.#items.filter(({ state }) => state === "needed"), "bought food comes back").toEqual([]);
  }

  #lookIntoCupboards(): void {
    for (const { id } of FOODS.filter(() => this.#random() < 0.5)) {
      const there = this.#real.get(id) ?? 0;
      const needed = this.#needs().foods.find(({ food }) => food.id === id)?.needed ?? 0;
      const isEnough = needed > 0 && there >= needed && this.#random() < 0.5;
      this.#record(id, "set", isEnough ? needed : there, "check");
      this.#bought.delete(id);
    }
  }

  #needs = () => needsOf(this.#planned, [OATS], { endDate: this.#endDate, now: this.#now });

  #stockOf(id: string): Stock {
    const food = FOODS.find((some) => some.id === id) ?? RICE;
    const pending = deductionsOf(this.#planned, this.#now).filter(({ foodId }) => foodId === id);
    return currentStock([...(this.#ledger.get(id) ?? []), ...pending], food, this.#now);
  }

  #recalculate(): void {
    const stocks = new Map(FOODS.map(({ id }) => [id, this.#stockOf(id)]));
    const { create, update, remove } = mergeItems(this.#items, wantedItems(this.#needs(), stocks), []);
    this.#items = this.#items
      .filter(({ id }) => !remove.includes(id))
      .map((item) => update.find(({ id }) => id === item.id) ?? item)
      .concat(create.map((item) => ({ ...item, id: `i${this.#written++}` })));
  }

  #listed = (foodId: string) =>
    this.#items.find((item) => item.foodId === foodId && item.state === "needed")?.grams ?? 0;

  #record(id: string, mode: StockChange["mode"], grams: number, reason: StockChange["reason"]): void {
    this.#gone.delete(id);
    this.#write(id, { at: this.#now, mode, grams, state: null, reason, voidedAt: null });
  }

  #write(id: string, row: Omit<StockChange, "id" | "seq">): void {
    const seq = this.#written++;
    this.#ledger.get(id)?.push({ ...row, id: `s${seq}`, seq });
  }

  #upTo = (n: number) => Math.floor(this.#random() * (n + 1));

  #context = (id: string) => `${id} at ${todayInZurich(this.#now)} ${this.#now.toISOString()}`;
}

test("an honest household never misses anything, and its list never changes by itself", () => {
  for (let seed = 1; seed <= 10; seed++) new Household(seed).live();
}, 15_000);
