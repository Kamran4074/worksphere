import type { Request, Response } from "express";
import { adminService } from "./admin.service.js";

export const adminController = {
  async listOrganizations(_req: Request, res: Response) {
    res.json(await adminService.listOrganizations(res.locals.query));
  },
};
