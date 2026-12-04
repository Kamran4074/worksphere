// Small reusable Zod building blocks for request bodies and queries.
import { z } from "zod";

/** "YYYY-MM-DD" → Date (stored as a DATE column). */
export const dateOnly = z.iso.date("Use the format YYYY-MM-DD").transform((value) => new Date(`${value}T00:00:00.000Z`));

/** Optional nullable date: omit = unchanged, null = clear. */
export const optionalDate = dateOnly.nullable().optional();

export const optionalText = (max: number) => z.string().trim().max(max).nullable().optional();

export const uuidField = z.uuid("Must be a valid id");

/** Free-text search parameter. */
export const searchQuery = z.string().trim().min(1).max(100).optional();
