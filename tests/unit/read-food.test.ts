import { expect, test } from "vitest";
import { isQuestion, sureOf } from "@/forms/food-values";
import { readFood } from "@/forms/read-food";

const RUM = { name: "Rum", section: "getraenke", kcal: "231", protein: "0", fat: "0,0", carbs: "0", fibre: "", saturatedFat: "", isProduce: "" };
const read = (typed: Partial<typeof RUM> & { sure?: string }) => {
  const form = new FormData();
  for (const [name, value] of Object.entries({ ...RUM, ...typed })) form.set(name, value);
  return readFood(form);
};

test("a food is read as it was typed, and an empty value is not 0", () => {
  const { values, food, question } = read({ kcal: "350", protein: "", fat: "1,5" });
  expect(food).toEqual({
    name: "Rum", section: "getraenke", per100g: { kcal: 350, protein: Number.NaN, fat: 1.5, carbs: 0 }, extras: { fibre: null, saturatedFat: null }, isProduce: null,
  });
  expect(values).toMatchObject({ protein: "", fat: "1,5" });
  // The server refuses it, so there is nothing to ask.
  expect(question).toBeNull();
  expect(read({ protein: "95", carbs: "10" }).question).toBeNull();
  expect(read({ kcal: "901" }).question).toBeNull();
  expect(read({ kcal: "0", carbs: "101" }).question).toBeNull();
});

test("fibre and saturated fat may stay empty, but what is typed has to be a number", () => {
  expect(read({ fibre: " 3,5 ", saturatedFat: "0" }).food.extras).toEqual({ fibre: 3.5, saturatedFat: 0 });
  expect(read({ fibre: "viel" }).food.extras).toEqual({ fibre: Number.NaN, saturatedFat: null });
});

test("whether it is a vegetable or fruit may stay open", () => {
  expect(read({ isProduce: "yes" }).food.isProduce).toBe(true);
  expect(read({ isProduce: "no" }).food.isProduce).toBe(false);
  expect(read({ isProduce: "maybe" }).food.isProduce).toBeNull();
});

test("values that are hardly true are asked about once, and again if they change", () => {
  const { question, values } = read({});
  expect(question).toBe("oddEnergy");
  expect(isQuestion(question!)).toBe(true);
  const sure = sureOf(values);
  expect(read({ sure }).question).toBeNull();
  expect(read({ sure, kcal: "870" }).question).toBe("oddEnergy");
  expect(read({ sure, kcal: "0" }).question).toBe("zeroNutrients");
});
