import { Router } from "express";
import { optionalAuthenticate } from "../../middleware/authenticate.js";
import { requirePermission } from "../../middleware/tenant.js";
import { validate } from "../../middleware/validate.js";
import { invitationsController } from "./invitations.controller.js";
import { acceptInvitationSchema, createInvitationSchema } from "./invitations.schema.js";

// /api/v1/orgs/:orgId/invitations — owner only.
export const invitationsRouter = Router({ mergeParams: true });

invitationsRouter.use(requirePermission("invitation:manage"));
invitationsRouter.get("/", invitationsController.list);
invitationsRouter.post("/", validate(createInvitationSchema), invitationsController.create);
invitationsRouter.delete("/:invitationId", invitationsController.revoke);

// /api/v1/invitations/accept — public (the invitee may not have an account yet).
export const publicInvitationsRouter = Router();

publicInvitationsRouter.post("/accept", optionalAuthenticate, validate(acceptInvitationSchema), invitationsController.accept);
