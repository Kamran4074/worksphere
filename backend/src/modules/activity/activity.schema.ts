import { z } from "zod";
import { paginationQuery } from "../../lib/pagination.js";
import { uuidField } from "../../lib/schemas.js";

export const listActivityQuery = paginationQuery.extend({
  entityType: z
    .enum(["organization", "membership", "invitation", "team", "project", "milestone", "task", "comment", "attachment"])
    .optional(),
  entityId: uuidField.optional(),
  actorId: uuidField.optional(),
});

export type ListActivityQuery = z.infer<typeof listActivityQuery>;
