/** A text as the app writes it: no line ends between a number and its gram. */
export const joined = (text: string) => text.replaceAll(/(\d) g\b/g, "$1\u00a0g");
