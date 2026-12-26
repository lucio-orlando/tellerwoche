/**
 * With weak reception, an answer can take some seconds. After this, it is lost more often than not, and somebody in
 * front of a phone thinks that nothing happens any more.
 */
export const PATIENCE_MS = 10_000;

/** Gives up waiting, but not the request, see `askServer`: it can still arrive. */
export function patiently<T>(answer: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error("No answer in time")), PATIENCE_MS);
  });
  return Promise.race([answer, late]).finally(() => clearTimeout(timer));
}
