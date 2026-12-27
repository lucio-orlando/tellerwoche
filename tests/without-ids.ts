/** A text without its ids. By chance, the digits that a test looks for can stand in one of them. */
export const withoutIds = (text: string) => text.replace(/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/g, "");
