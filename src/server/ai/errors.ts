/** The AI gave no usable answer. The message holds nothing about the recipe or the key. */
export class AiUnavailableError extends Error {}

/** Nothing was asked, because the household or this person has used up what is allowed. */
export class AiLimitError extends Error {
  constructor(
    readonly limit: "month" | "day",
    /**
     * When the next request is possible at the latest. For the month, it may be possible within a minute:
     * running requests count with their highest cost until they are settled.
     */
    readonly until: Date,
  ) {
    super(`The AI limit of this ${limit} is reached`);
  }
}
