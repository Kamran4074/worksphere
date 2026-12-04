import { Router } from "express";
import { paginationQuery } from "../../lib/pagination.js";
import { authenticate, requirePlatformAdmin } from "../../middleware/authenticate.js";
import { validate } from "../../middleware/validate.js";
import { adminController } from "./admin.controller.js";

export const adminRouter = Router();

// Every route in this router is platform-admin only — enforced here, not in the UI.
adminRouter.use(authenticate, requirePlatformAdmin);

adminRouter.get("/organizations", validate(paginationQuery, "query"), adminController.listOrganizations);
