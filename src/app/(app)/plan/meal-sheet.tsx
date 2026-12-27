"use client";

import { useState } from "react";
import { newId } from "@/client/new-id";
import { addDays, dateOf } from "@/domain/dates";
import { useI18n } from "@/i18n/client";
import { formatDate } from "@/i18n/format";
import { Sheet } from "@/ui/sheet";
import { ChooseStep } from "./choose-step";
import { leftoverChoiceOf, type Plan, planFood, planLeftover, planOf, planRecipe, type When } from "./draft";
import { EditStep } from "./edit-step";
import { FoodStep } from "./food-step";
import type { Done, Target } from "./planner";
import { type Meal, type MealOf, type WeekData } from "./week-data";

type MealSheetProps = {
  week: WeekData;
  /** Without one, the sheet is closed. */
  target: Target | null;
  onClose: () => void;
  onDone: (done: Done) => void;
};

export function MealSheet({ target, onClose, ...props }: MealSheetProps) {
  return (
    <Sheet open={target !== null} onClose={onClose}>
      {target && <Steps target={target} {...props} />}
    </Sheet>
  );
}

type Step = "choose" | "food" | "edit";
const freshMeal = () => ({ newId: newId(), isAgain: false });

/** First what there will be, then who eats how much of it. A stored meal and a recipe from its own page start with the second step. */
function Steps({ week, target, onDone }: Omit<MealSheetProps, "target" | "onClose"> & { target: Target }) {
  const { t, locale } = useI18n();
  const [meal, setMeal] = useState<Meal | null>("meal" in target ? target.meal : null);
  const [when, setWhen] = useState<When>("meal" in target ? target.meal : target);
  const [plan, setPlan] = useState<Plan | null>(() => {
    if ("meal" in target) return planOf(target.meal);
    return "recipe" in target ? planRecipe(target.recipe, week.people) : null;
  });
  const [step, setStep] = useState<Step>(plan ? "edit" : "choose");
  // Counts what the second step was started for, so that nothing of the last time stays in it.
  const [round, setRound] = useState(0);
  // The ID of a new meal stays the same until it is saved. Once it was sent, nobody knows whether it has arrived.
  const [fresh, setFresh] = useState(freshMeal);
  const members = week.people.filter(({ isRemoved }) => !isRemoved);
  const head = {
    title: when.date < week.today ? t.plan.whatPast : t.plan.what,
    above: formatDate(dateOf(when.date), locale, { weekday: "long", day: "numeric", month: "long" }),
    day: { date: when.date, today: week.today },
  };

  const choose = (next: Plan) => {
    // Another recipe for the same table: who eats, and how much, stays.
    setPlan(next.type === "recipe" && plan?.type === "recipe" ? { ...next, table: plan.table } : next);
    setStep("edit");
  };
  const startWith = (next: { meal: Meal | null; plan: Plan; when: When }) => {
    setMeal(next.meal);
    setPlan(next.plan);
    setWhen(next.when);
    setFresh(freshMeal());
    setRound(round + 1);
  };
  const planRest = (dish: MealOf<"recipe">) => {
    const nextDay = addDays(dish.date, 1);
    const date = nextDay < week.today ? week.today : nextDay;
    startWith({ meal: null, plan: planLeftover(leftoverChoiceOf(dish), week.people), when: { date, slot: dish.slot } });
  };

  if (step === "edit" && plan) {
    return (
      <EditStep
        key={round}
        week={week}
        meal={meal}
        fresh={fresh}
        plan={plan}
        when={when}
        isWhenGuessed={!meal && (plan.type === "leftover" || "recipe" in target)}
        onPlan={setPlan}
        onWhen={setWhen}
        onSent={() => setFresh({ ...fresh, isAgain: true })}
        onMarked={setMeal}
        onLoad={(stored) => startWith({ meal: stored, plan: planOf(stored), when: { date: stored.date, slot: stored.slot } })}
        onChooseAgain={() => setStep("choose")}
        onPlanRest={planRest}
        onDone={onDone}
      />
    );
  }
  if (step === "food") {
    return (
      <FoodStep
        head={head}
        onBack={() => setStep("choose")}
        onChoose={(food) => choose(planFood(food, week.viewerId))}
      />
    );
  }
  return (
    <ChooseStep
      head={head}
      when={when}
      people={members}
      viewerId={week.viewerId}
      mealId={meal?.id}
      table={plan?.type === "recipe" ? plan.table : undefined}
      offers={{ leftovers: !meal, others: !(meal?.type === "recipe" && meal.leftovers.length > 0) }}
      onWhen={setWhen}
      onChoose={choose}
      onFood={() => setStep("food")}
    />
  );
}
