import { wordingOf } from "./food-words";

// What a line says beside its food and its amount, and what can make either mean something else.

const SMALL = /(?:^| )(?:klein(?:e[nmrs]?)?|kl|mini|döschen|small|little|pequen[ao]s?)(?: |$)/;
/** Whether something in the line is small. The word may stand far from what it is about. */
export const saysSmall = (line: string) => SMALL.test(wordingOf(line));

const DRAINED = /(?<!(?:^| )(?:nicht|ohne|not|un|no) )(?<!\p{L})(?:abgetropft|abtropfgew|atg(?: |$)|einwaage|drained|escurrid[oa])/u;
/** Whether the line says of something that it is without its liquid. */
export const saysDrained = (line: string) => DRAINED.test(wordingOf(line));
