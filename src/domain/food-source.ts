/** The credit that the source asks for when its data is used. It goes with the data and onto the settings screen. */
export const FOOD_SOURCE = {
  title: "Schweizer Nährwertdatenbank",
  version: "7.1",
  publisher: "Bundesamt für Lebensmittelsicherheit und Veterinärwesen BLV",
  url: "https://naehrwertdaten.ch",
} as const;

/** The same for the products of scanned packages. */
export const PRODUCT_SOURCE = {
  title: "Open Food Facts (openfoodfacts.org)",
  url: "https://openfoodfacts.org",
  licence: "ODbL",
  licenceUrl: "https://opendatacommons.org/licenses/odbl/1-0/",
} as const;
