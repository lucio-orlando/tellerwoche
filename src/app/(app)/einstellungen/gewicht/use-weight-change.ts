import { useRef } from "react";
import type { Weighing } from "@/domain/weight";
import { useTimedAction } from "@/forms/use-timed-action";
import type { ErrorCode } from "@/messages";
import { setWeightAction, type WeightState } from "./actions";

/** What a day shows now and what it showed before. Null stands for nothing. */
export type Change = { day: string; weight: number | null; before: number | null };
/**
 * `seen` is what the day has to hold, see `setWeight`. Left out, it is what the page shows. `isToday` if the day is
 * only that of the page, not a chosen one.
 */
export type SendChange = (wanted: Omit<Change, "before"> & { seen?: number | null; isToday?: boolean }) => Promise<Change | { error: ErrorCode } | "leaving">;

const fieldOf = (weight: number | null) => weight?.toString() ?? "none";

/** Stores or deletes the weight of a day, and tells what stood there, so that it can be taken back. */
export function useWeightChange(personId: string, weighings: Weighing[]): SendChange {
  const timed = useTimedAction();
  // Of changes without an answer: what stood there before. If they had arrived, the second attempt changes
  // nothing any more, and the server could not tell.
  const unsure = useRef(new Map<string, number | null>());
  return async ({ day, weight, seen, isToday }) => {
    const shown = weighings.find((one) => one.day === day)?.weight ?? null;
    const fields = {
      person: personId, day, weight: fieldOf(weight), seen: fieldOf(seen === undefined ? shown : seen), ...(isToday && { today: "yes" }),
    };
    const { error, before = null } = await leavingAsError(timed(setWeightAction, fields));
    if (error === "leaving") return error;
    if (error) {
      if (error === "unconfirmed" && !unsure.current.has(day)) unsure.current.set(day, shown);
      return { error };
    }
    const first = unsure.current.get(day);
    unsure.current.delete(day);
    return { day, weight, before: before === weight && first !== undefined ? first : before };
  };
}

async function leavingAsError(sent: Promise<WeightState | "leaving">): Promise<{ error?: ErrorCode | "leaving"; before?: number | null }> {
  const answer = await sent;
  return answer === "leaving" ? { error: answer } : answer;
}
