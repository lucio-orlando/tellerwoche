import { expect, test } from "vitest";
import { createQueue, QueueFullError } from "@/server/import/queue";

function job() {
  let finish = () => {};
  const done = new Promise<void>((resolve) => (finish = resolve));
  return { done, finish };
}

test("runs a limited number at once and the others in order", async () => {
  const inTurn = createQueue({ atOnce: 2, waiting: 10 });
  const started: number[] = [];
  const jobs = [job(), job(), job(), job()];
  const results = jobs.map(({ done }, index) =>
    inTurn(async () => {
      started.push(index);
      await done;
      return index;
    }),
  );
  await Promise.resolve();
  expect(started).toEqual([0, 1]);
  jobs[1]!.finish();
  await results[1];
  await Promise.resolve();
  expect(started).toEqual([0, 1, 2]);
  for (const { finish } of jobs) finish();
  expect(await Promise.all(results)).toEqual([0, 1, 2, 3]);
});

test("a failure makes room for the next", async () => {
  const inTurn = createQueue({ atOnce: 1, waiting: 1 });
  const failing = inTurn(() => Promise.reject(new Error("no")));
  const next = inTurn(async () => "yes");
  await expect(failing).rejects.toThrow("no");
  expect(await next).toBe("yes");
  expect(await inTurn(async () => "again")).toBe("again");
});

test("refuses work when too much is waiting", async () => {
  const inTurn = createQueue({ atOnce: 1, waiting: 1 });
  const first = job();
  const running = inTurn(() => first.done);
  const waiting = inTurn(async () => "waited");
  await expect(inTurn(async () => "too many")).rejects.toThrow(QueueFullError);
  first.finish();
  await running;
  expect(await waiting).toBe("waited");
});
