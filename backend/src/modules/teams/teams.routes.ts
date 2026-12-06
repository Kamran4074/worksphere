import { Router } from "express";
import { requirePermission } from "../../middleware/tenant.js";
import { validate } from "../../middleware/validate.js";
import { teamsController } from "./teams.controller.js";
import { addTeamMemberSchema, createTeamSchema, updateTeamSchema } from "./teams.schema.js";

// /api/v1/orgs/:orgId/teams/... — everyone can read, only the owner manages teams.
export const teamsRouter = Router({ mergeParams: true });

teamsRouter.get("/", requirePermission("team:read"), teamsController.list);
teamsRouter.post("/", requirePermission("team:manage"), validate(createTeamSchema), teamsController.create);
teamsRouter.get("/:teamId", requirePermission("team:read"), teamsController.get);
teamsRouter.patch("/:teamId", requirePermission("team:manage"), validate(updateTeamSchema), teamsController.update);
teamsRouter.delete("/:teamId", requirePermission("team:manage"), teamsController.remove);
teamsRouter.post("/:teamId/members", requirePermission("team:manage"), validate(addTeamMemberSchema), teamsController.addMember);
teamsRouter.delete("/:teamId/members/:userId", requirePermission("team:manage"), teamsController.removeMember);
