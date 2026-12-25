import { z } from "zod";

/**
 * Every ID from outside goes through this. PostgreSQL ignores the case of a UUID, but JavaScript
 * does not, so without it one's own ID in capital letters would pass for somebody else's.
 */
export const idInput = z.uuid().toLowerCase();
