import type { CanContent } from "@/domain/written-weight";
import noLiquid from "../../data/no-liquid.json" with { type: "json" };
import pieces from "../../data/portions.json" with { type: "json" };

const CONTENTS = new Map<number, CanContent>([
  ...pieces.flatMap(({ food, basis }) => (basis === "whole" || basis === "drained" ? [[food, basis] as const] : [])),
  ...noLiquid.map(({ food }) => [food, "noLiquid"] as const),
]);

/** What a can of a food of the Swiss database holds. The weight alone does not say it, also not that of a household. */
export const canContentOf = (sourceId: number | null): CanContent | null => CONTENTS.get(sourceId ?? NaN) ?? null;
