"use client";

import { useState } from "react";
import { addDays } from "@/domain/dates";
import { useI18n } from "@/i18n/client";
import { formatDate } from "@/i18n/format";
import { Sheet } from "@/ui/sheet";
import { ChooseStep } from "./choose-step";
import { leftoverChoiceOf, type Plan, planFood, planLeftover, planOf, type When } from "./draft";
import { EditStep } from "./edit-step";
import { FoodStep } from "./food-step";
import type { Target } from "./planner";
import { dateOf, type Meal, type MealOf, type WeekData } from "./week-data";

type MealSheetProps = {
  week: WeekData;
  /** Without one, the sheet is closed. */
  target: Target | null;
  onClose: () => void;
  /** Says what has changed, and on which day. */
  onDone: (message: string, date: string) => void;
};

export function MealSheet({ target, onClose, ...props }: MealSheetProps) {
  return (
    <Sheet open={target !== null} onClose={onClose}>
      {target && <Steps target={target} {...props} />}
    </Sheet>
  );
}

type Step = "choose" | "food" | "edit";

/** First what there will be, then who eats how much of it. A stored meal starts with the second step. */
function Steps({ week, target, onDone }: Omit<MealSheetProps, "target" | "onClose"> & { target: Target }) {
  const { locale } = useI18n();
  const [meal, setMeal] = useState<Meal | null>("meal" in target ? target.meal : null);
  const [when, setWhen] = useState<When>("meal" in target ? target.meal : target);
  const [plan, setPlan] = useState<Plan | null>("meal" in target ? planOf(target.meal) : null);
  const [step, setStep] = useState<Step>(plan ? "edit" : "choose");
  const members = week.people.filter(({ isRemoved }) => !isRemoved);
  const title = formatDate(dateOf(when.date), locale, { weekday: "long", day: "numeric", month: "long" });

  const choose = (next: Plan) => {
    // Another recipe for the same table: who eats, and how much, stays.
    setPlan(next.type === "recipe" && plan?.type === "recipe" ? { ...next, table: plan.table } : next);
    setStep("edit");
  };
  const planRest = (dish: MealOf<"recipe">) => {
    setMeal(null);
    setPlan(planLeftover(leftoverChoiceOf(dish), week.people));
    setWhen({ date: addDays(dish.date, 1), slot: dish.slot });
  };

  if (step === "edit" && plan) {
    return (
      <EditStep
        key={meal?.id ?? "new"}
        week={week}
        meal={meal}
        plan={plan}
        when={when}
        onPlan={setPlan}
        onWhen={setWhen}
        onChooseAgain={() => setStep("choose")}
        onPlanRest={planRest}
        onDone={onDone}
      />
    );
  }
  if (step === "food") {
    return <FoodStep title={title} onBack={() => setStep("choose")} onChoose={(food) => choose(planFood(food, week.viewerId))} />;
  }
  return (
    <ChooseStep
      title={title}
      when={when}
      people={members}
      offers={{ leftovers: !meal, others: !(meal?.type === "recipe" && meal.leftovers.length > 0) }}
      onWhen={setWhen}
      onChoose={choose}
      onFood={() => setStep("food")}
    />
  );
}
