/** The AI gave no usable answer. The message holds nothing about the recipe or the key. */
export class AiUnavailableError extends Error {}

/** Nothing was asked, because the household or this person has used up what is allowed until then. */
export class AiLimitError extends Error {
  constructor(
    readonly limit: "month" | "day",
    readonly until: Date,
  ) {
    super(`The AI limit of this ${limit} is reached`);
  }
}
