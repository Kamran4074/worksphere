import { z } from "zod";
import { notFound } from "./errors.js";

const uuid = z.uuid();

/**
 * Validates an id from the URL. A malformed id can never match a row, so it is a 404
 * (same answer as "exists in another organization" — we never reveal which).
 */
export function parseId(value: unknown, label: string): string {
  const result = uuid.safeParse(value);
  if (!result.success) throw notFound(`${label} not found`);
  return result.data;
}
