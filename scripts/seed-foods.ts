// Brings the Swiss foods in the database up to date. Runs at every start, after the migrations:
//   node seed-foods.mjs
import foods from "../data/foods.json";
import { type FoodData, seedFoods } from "@/db/seed-foods";
import { describeError } from "@/server/errors";

try {
  // TypeScript reads the texts in the file as any text. tests/unit/build-foods.test.ts checks them.
  await seedFoods(foods as FoodData);
  process.exit(0); // The database connection would keep the process alive.
} catch (error) {
  console.error(`The foods could not be loaded: ${describeError(error)}`);
  process.exit(1);
}
