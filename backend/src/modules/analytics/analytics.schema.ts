import { z } from "zod";

export const analyticsQuery = z.object({
  weeks: z.coerce.number().int().min(1).max(52).default(8),
});
export type AnalyticsQuery = z.infer<typeof analyticsQuery>;
