import type { Request, Response } from "express";
import { z } from "zod";
import { failedJobs } from "../../jobs/failed-jobs.js";
import { parseId } from "../../lib/ids.js";
import { adminService } from "./admin.service.js";

export const failedJobsQuery = z.object({ includeRetried: z.enum(["true", "false"]).default("false") });

export const adminController = {
  async listOrganizations(_req: Request, res: Response) {
    res.json(await adminService.listOrganizations(res.locals.query));
  },

  async jobStats(_req: Request, res: Response) {
    res.json({ data: await failedJobs.stats() });
  },

  async listFailedJobs(_req: Request, res: Response) {
    const { includeRetried } = res.locals.query as z.infer<typeof failedJobsQuery>;
    res.json({ data: await failedJobs.list(includeRetried === "true") });
  },

  async retryFailedJob(req: Request, res: Response) {
    res.json({ data: await failedJobs.retry(parseId(req.params.failedJobId, "Failed job")) });
  },
};
