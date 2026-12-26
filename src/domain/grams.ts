/**
 * The only place where grams are rounded, to thousandths: 0.1 g and 0.2 g are 0.3 g, and 500 g less three
 * thirds of it is 0. Every sum and difference of stock, needs and shopping items goes through here.
 */
export function sumGrams(grams: readonly number[]): number {
  // Sorted, because decimals added in another order can differ in their last digit.
  const total = [...grams].sort((a, b) => a - b).reduce((sum, some) => sum + some, 0);
  // Adding 0 turns -0 into 0.
  return Math.round(total * 1000) / 1000 + 0;
}

/**
 * Whether a difference is worth buying or changing anything for. Less than 1 g is not, unless it is half or
 * more of the whole: of 0.5 g dry yeast, all of it can be missing.
 */
export function isNoticeable(difference: number, whole: number): boolean {
  return Math.abs(sumGrams([difference])) >= Math.min(1, whole / 2);
}
