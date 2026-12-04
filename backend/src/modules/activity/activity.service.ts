import type { OrgContext } from "../../lib/context.js";
import { pageMeta, toSkipTake } from "../../lib/pagination.js";
import { activityRepository } from "./activity.repository.js";
import type { ListActivityQuery } from "./activity.schema.js";

export const activityService = {
  async list(ctx: OrgContext, query: ListActivityQuery) {
    const { skip, take } = toSkipTake(query);
    const [data, total] = await activityRepository.list(ctx.organizationId, query, skip, take);
    return { data, meta: pageMeta(query, total) };
  },
};
