import type { Locale } from "@/i18n/locale";
import { deCH, type Messages } from "./de-CH";
import { en } from "./en";
import { es } from "./es";
import { fr } from "./fr";
import { it } from "./it";

export type { BrowserMessages, ErrorCode, Messages, SuccessCode } from "./de-CH";

export const messages: Record<Locale, Messages> = { "de-CH": deCH, en, es, fr, it };
