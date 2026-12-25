export class QueueFullError extends Error {
  constructor() {
    super("Too much is waiting already");
  }
}

/** Runs at most `atOnce` pieces of work at the same time. Up to `waiting` others wait in order. */
export function createQueue({ atOnce, waiting }: { atOnce: number; waiting: number }) {
  const queue: (() => void)[] = [];
  let running = 0;
  return async function inTurn<T>(work: () => Promise<T>): Promise<T> {
    if (running < atOnce) running++;
    else if (queue.length < waiting) await new Promise<void>((resolve) => queue.push(resolve));
    else throw new QueueFullError();
    try {
      return await work();
    } finally {
      // The next one takes over the place, so nobody can slip in between.
      const next = queue.shift();
      if (next) next();
      else running--;
    }
  };
}
