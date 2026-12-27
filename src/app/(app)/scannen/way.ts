/** The pages from which somebody comes to the scanner and wants to go on afterwards. */
export const PLACES = ["einkauf", "vorrat"] as const;
export type Place = (typeof PLACES)[number];

/** The way to the scanner from the page at `path`. The address keeps where it began, also for when it is loaded again. */
export function wayToScanner(path: string): string {
  const from = PLACES.find((place) => path === `/${place}`);
  return from ? `/scannen?von=${from}` : "/scannen";
}
