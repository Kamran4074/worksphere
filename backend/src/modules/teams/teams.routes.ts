import { Router } from "express";
import { requireRole } from "../../middleware/tenant.js";
import { validate } from "../../middleware/validate.js";
import { teamsController } from "./teams.controller.js";
import { addTeamMemberSchema, createTeamSchema, updateTeamSchema } from "./teams.schema.js";

// /api/v1/orgs/:orgId/teams/... — everyone can read, only the owner manages teams.
export const teamsRouter = Router({ mergeParams: true });

teamsRouter.get("/", teamsController.list);
teamsRouter.post("/", requireRole("OWNER"), validate(createTeamSchema), teamsController.create);
teamsRouter.get("/:teamId", teamsController.get);
teamsRouter.patch("/:teamId", requireRole("OWNER"), validate(updateTeamSchema), teamsController.update);
teamsRouter.delete("/:teamId", requireRole("OWNER"), teamsController.remove);
teamsRouter.post("/:teamId/members", requireRole("OWNER"), validate(addTeamMemberSchema), teamsController.addMember);
teamsRouter.delete("/:teamId/members/:userId", requireRole("OWNER"), teamsController.removeMember);
