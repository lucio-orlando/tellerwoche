import { cookies } from "next/headers";
import { readTheme, type Theme } from "@/theme";
import { cookieName } from "./cookies";

/** The one that was chosen on this device, also for whoever is not signed in. */
export const getTheme = async (): Promise<Theme> => readTheme((await cookies()).get(cookieName("theme"))?.value);
