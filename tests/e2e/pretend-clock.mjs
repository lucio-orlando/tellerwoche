// Loaded into the built app by full-week.spec.ts, before anything else. A week passes there within minutes, so the
// clock of the app is ahead by what the test writes into this file, in milliseconds. It goes on at its usual pace.
import { readFileSync } from "node:fs";

const RealDate = Date;
// Read each time: whatever the app does after the test has moved the clock already happens at the new time.
const now = () => RealDate.now() + Number(readFileSync(process.env.PRETENDED_CLOCK, "utf8"));

globalThis.Date = new Proxy(RealDate, {
  construct: (_target, args, newTarget) => Reflect.construct(RealDate, args.length === 0 ? [now()] : args, newTarget),
  apply: () => new RealDate(now()).toString(),
  get: (target, name) => (name === "now" ? now : Reflect.get(target, name)),
});
