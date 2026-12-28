// Splits sample lines with the real AI, to see how good it is and what it costs. Sends one request.
//   npm run ai:try            with the key and the model in .env
//   npm run ai:try -- <model> with another model
// This cost is not counted by the app, only by the limit of the workspace in the Claude Console.
import { readFileSync } from "node:fs";
import { parseEnv } from "node:util";
import { AI_MODELS, MICRO_USD } from "@/domain/ai-cost";
import { createClaude } from "@/server/ai/claude";

const LINES = [
  "2–3 Zwiebeln, fein gehackt",
  "1½ dl Rahm",
  "1,5 EL Öl",
  "Salz und Pfeffer nach Belieben",
  "2 cloves garlic, minced",
  "400g Pouletbrüstli, in Streifen",
  "1 Dose (400 g) gehackte Tomaten",
  "½ Bund Petersilie",
  "Für die Sauce:",
  "1 Prise Muskatnuss",
  "3 Rüebli",
  "2 cups all-purpose flour",
  "1 cucharadita de comino",
  "250 g Mehl (Type 405)",
  "2 c. à s. d’huile d’olive",
  "3 poireaux, émincés",
  "1 cucchiaino di zucchero",
  "2 spicchi d’aglio, tritati",
  "etwas Butter für die Form",
  "Backpapier",
  "1 kg festkochende Kartoffeln, geschält",
  "Saft von 1 Zitrone",
  "100-150 g geriebener Gruyère",
  "4 Eier, Grösse M",
].map((text, index) => ({ index, text }));

// Only from the file: the environment may hold a key that belongs to something else.
const settings = parseEnv(readFileSync(".env", "utf8"));
const apiKey = settings.ANTHROPIC_API_KEY;
const name = process.argv[2] || settings.AI_MODEL || AI_MODELS[0];
const model = AI_MODELS.find((known) => known === name);
if (!apiKey || !model) {
  console.error(`This needs ANTHROPIC_API_KEY in .env, and one of these models: ${AI_MODELS.join(", ")}`);
  process.exit(1);
}

const dollars = (microUsd: number) => `USD ${(microUsd / MICRO_USD).toFixed(6)}`;
const ai = createClaude({
  apiKey,
  model,
  async reserve(highest) {
    console.log(`${model}, at most ${dollars(highest)}`);
    return async (actual) => console.log(`Cost: ${dollars(actual)}\n`);
  },
});

for (const { index, quantity, unit, foodName, note, kind } of await ai.splitLines(LINES)) {
  const amount = quantity && (quantity.min === quantity.max ? quantity.min : `${quantity.min} to ${quantity.max}`);
  console.log(LINES[index]!.text);
  console.log(`  ${[kind, amount, unit, foodName, note].map((part) => part ?? "-").join(" | ")}`);
}
