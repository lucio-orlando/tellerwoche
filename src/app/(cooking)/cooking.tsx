"use client";

import { Check, ChevronRight } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import { isSignedIn } from "@/client/ask-server";
import { useComingBack } from "@/client/use-fresh-page";
import { useI18n } from "@/i18n/client";
import { fill } from "@/i18n/format";
import { dayProps } from "@/ui/day";
import { Sheet, SheetBody, SheetHeader } from "@/ui/sheet";
import { Stepper } from "@/ui/stepper";
import { lookAgainAction } from "./actions";
import { CookingHeader } from "./cooking-header";
import { DishUp } from "./dish-up";
import { IngredientList, type Pot, ServingsText } from "./ingredients";
import { LeavingProvider } from "./leave-link";
import type { Dish, MealToCook } from "./load-dish";
import { addressOf, MAX_SERVINGS, type Place, placeIn, turned } from "./place";
import { Step } from "./step";
import { StepList } from "./step-list";
import { type Next, TurnButtons } from "./turn-buttons";
import { useAddress } from "./use-address";
import { useMarking } from "./use-marking";
import { useScreenOn } from "./use-screen-on";
import { useTurning } from "./use-turning";

type CookingProps = {
  dish: Dish;
  /** What it is cooked for. Without a meal, the servings can be chosen. */
  meal?: MealToCook;
  startPlace: Place;
  startServings?: number;
  leaveTo: string;
};

/**
 * A recipe one step at a time, in letters that can be read from the other side of the kitchen. On its side, the
 * left and right edge of the screen turn the page, so that an elbow is enough.
 */
export function Cooking({ dish, meal, startPlace, startServings, leaveTo }: CookingProps) {
  const { t } = useI18n();
  const steps = dish.steps.length;
  const [chosen, setChosen] = useState(startPlace);
  const place = placeIn(chosen, steps);
  const [ownServings, setOwnServings] = useState(startServings);
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set());
  const [weights, setWeights] = useState({ total: "", pot: "" });
  const [sheet, setSheet] = useState<"steps" | "ingredients" | null>(null);
  const servings = meal ? meal.servings : dish.servings && (ownServings ?? dish.servings);
  const [isGone, setIsGone] = useState(false);
  useScreenOn();
  const lookAgain = async () => {
    try {
      setIsGone((await lookAgainAction(meal?.id)).isGone);
    } catch {
      // Without a connection, what is here still helps.
    }
  };
  useComingBack(async () => {
    // Signed out, it would lead to the login, and what was typed would be gone.
    if (await isSignedIn()) await lookAgain();
  });
  useAddress(addressOf(place, meal ? undefined : ownServings), sheet !== null);
  const heading = useStartOfPage(place);
  const isAtEnd = place === "end";
  const step = isAtEnd || place === 0 ? undefined : place;
  const goTo = (next: Place) => {
    setChosen(next);
    marking.forget();
    // The portions have to be right now, and a screen that stays on never comes back.
    if (meal && next === "end" && !isAtEnd) void lookAgain();
  };
  const turn = (direction: 1 | -1) => goTo(turned(place, direction, steps));
  const swiping = useTurning(turn, sheet !== null);
  const marking = useMarking(meal, isGone);
  const { outcome, doubt, doubtId, mark, isBusy } = marking;
  const nextButton = (): Next => {
    if (!isAtEnd) {
      return { icon: ChevronRight, label: place === steps ? t.cooking.dishUp : t.cooking.next, onPress: () => turn(1), isTurning: true };
    }
    if (!meal || outcome !== "planned") return { label: t.cooking.done };
    const marksCooked = { icon: Check, onPress: () => void mark(), isBusy, seen: String(meal.version) };
    return doubt ? { ...marksCooked, label: t.cooking.markAnyway, describedBy: doubtId } : { ...marksCooked, label: t.week.cooked };
  };
  const pot: Pot = {
    servings,
    ticked,
    onTick: (id) => setTicked((before) => toggled(before, id)),
  };
  return (
    <LeavingProvider to={leaveTo}>
      <div {...(meal && dayProps(meal.date, meal.today))} className={meal ? "day-page" : NO_DAY}>
        <div
          {...swiping}
          className="flex min-h-dvh touch-pan-y touch-pinch-zoom flex-col bg-ground landscape:grid landscape:grid-cols-[auto_minmax(0,1fr)_auto] landscape:grid-rows-[auto_1fr]"
        >
          <CookingHeader
            title={dish.title}
            steps={steps}
            place={place}
            date={step ? meal?.date : undefined}
            onSteps={() => setSheet("steps")}
            onIngredients={step ? () => setSheet("ingredients") : undefined}
          />
          {/* What gets the focus stays clear of the buttons at the bottom. */}
          <main className="@container min-w-0 grow px-[min(1.25rem,6.25vw)] pt-1 pb-6 landscape:col-start-2 landscape:row-start-2 wide:px-8 portrait:[&_:is(input,a,button)]:scroll-mb-36">
            <div className={step ? "grid items-start gap-10 wide:screen-high:landscape:grid-cols-[minmax(0,1fr)_20rem]" : undefined}>
              {/* Read out when it changes, as the focus stays on the button. */}
              <div aria-live="polite" className="@container">
                <h2 ref={heading} tabIndex={-1} className={step ? "sr-only" : "mt-2 mb-3 text-[min(2.75rem,17.5cqi)] leading-[1.02] outline-none"}>
                  {step ? fill(t.cooking.step, { number: step, count: steps }) : isAtEnd ? t.cooking.dishUp : t.recipe.ingredients}
                </h2>
                {step && <Step key={step} step={dish.steps[step - 1]!} isScaled={servings !== dish.servings} recipeServings={dish.servings} />}
              </div>
              {step && (
                <aside aria-label={t.recipe.ingredients} className="hidden wide:screen-high:landscape:block">
                  <div className="text-muted">
                    <ServingsText dish={dish} servings={servings} />
                  </div>
                  <IngredientList dish={dish} pot={pot} />
                </aside>
              )}
            </div>
            {place === 0 && (
              <div className="grid max-w-5xl gap-3">
                <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
                  <div>
                    {meal && <When meal={meal} />}
                    <div className="text-muted">
                      <ServingsText dish={dish} servings={servings} />
                    </div>
                  </div>
                  {!meal && servings !== null && (
                    <Stepper
                      value={String(servings)}
                      less={t.plan.cookLess}
                      more={t.plan.cookMore}
                      onLess={servings > 1 ? () => setOwnServings(servings - 1) : undefined}
                      onMore={servings < MAX_SERVINGS ? () => setOwnServings(servings + 1) : undefined}
                    />
                  )}
                </div>
                <div className="@container">
                  <IngredientList dish={dish} pot={pot} isWide />
                </div>
              </div>
            )}
            {isAtEnd && (
              <div className="grid max-w-5xl gap-5">
                {meal && <When meal={meal} />}
                <DishUp meal={meal} servings={servings} recipeId={dish.recipeId} weights={weights} onWeights={setWeights} marking={meal && marking} />
              </div>
            )}
          </main>
          <TurnButtons
            onBack={place !== 0 ? () => turn(-1) : undefined}
            next={nextButton()}
            onIngredients={step ? () => setSheet("ingredients") : undefined}
          />
        </div>
      </div>
      <Sheet open={sheet !== null} onClose={() => setSheet(null)}>
        {sheet === "steps" && (
          <StepList
            dish={dish}
            place={place}
            meal={meal}
            onJump={(next) => {
              goTo(next);
              setSheet(null);
            }}
          />
        )}
        {sheet === "ingredients" && (
          <>
            <SheetHeader title={t.recipe.ingredients} above={meal && <span className="hyphens-auto">{meal.when}</span>} day={meal}>
              <div className={meal ? "-mt-3" : "-mt-3 text-muted"}>
                <ServingsText dish={dish} servings={servings} />
              </div>
            </SheetHeader>
            <SheetBody>
              <IngredientList dish={dish} pot={pot} />
            </SheetBody>
          </>
        )}
      </Sheet>
    </LeavingProvider>
  );
}

/** Without a day, what is made for one is in ink. */
const NO_DAY = "[--day:var(--ink)] [--on-day:var(--ground)]";

const When = ({ meal }: { meal: MealToCook }) => <p className="font-semibold first-letter:uppercase">{meal.when}</p>;

function toggled(ids: ReadonlySet<string>, id: string): ReadonlySet<string> {
  const next = new Set(ids);
  if (!next.delete(id)) next.add(id);
  return next;
}

/** Every step starts at its top. The focus stays on the button that was pressed, unless that one is gone now. */
function useStartOfPage(place: Place) {
  const heading = useRef<HTMLHeadingElement>(null);
  const shown = useRef(place);
  useLayoutEffect(() => {
    if (shown.current === place) return;
    shown.current = place;
    scrollTo(0, 0);
    if (document.activeElement === document.body) heading.current?.focus({ preventScroll: true });
  }, [place]);
  return heading;
}
