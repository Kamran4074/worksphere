import type { Request, Response } from "express";
import { orgContext } from "../../lib/context.js";
import { parseId } from "../../lib/ids.js";
import type { AnalyticsQuery } from "./analytics.schema.js";
import { analyticsService } from "./analytics.service.js";

export const analyticsController = {
  async project(req: Request, res: Response) {
    const { weeks } = res.locals.query as AnalyticsQuery;
    const projectId = parseId(req.params.projectId, "Project");
    res.json(await analyticsService.forProject(orgContext(req), projectId, weeks, req.requestId));
  },

  async organization(req: Request, res: Response) {
    const { weeks } = res.locals.query as AnalyticsQuery;
    res.json(await analyticsService.forOrganization(orgContext(req), weeks, req.requestId));
  },
};
