// /api/v1/orgs/:orgId/workflow-rules — "when a task moves to <status>, notify/assign <user>".
// Rules are evaluated by the notification job (src/jobs/processors/notifications.ts).
import { type Request, type Response, Router } from "express";
import { z } from "zod";
import { orgContext } from "../../lib/context.js";
import { badRequest, notFound } from "../../lib/errors.js";
import { parseId } from "../../lib/ids.js";
import { prisma } from "../../lib/prisma.js";
import { requirePermission } from "../../middleware/tenant.js";
import { validate } from "../../middleware/validate.js";
import { tasksRepository } from "../tasks/tasks.repository.js";

const status = z.enum(["TODO", "IN_PROGRESS", "IN_REVIEW", "DONE"]);
const createRule = z.object({
  name: z.string().trim().min(2).max(120),
  projectId: z.uuid().nullable().default(null),
  toStatus: status,
  action: z.enum(["NOTIFY_USER", "ASSIGN_USER"]),
  targetUserId: z.uuid(),
  enabled: z.boolean().default(true),
});
const updateRule = z.object({ name: z.string().trim().min(2).max(120).optional(), enabled: z.boolean().optional() }).refine(
  (v) => Object.keys(v).length > 0,
  "Provide at least one field to update",
);

const fieldError = (field: string, message: string) => badRequest("Invalid request", [{ field, message }]);

export const workflowRulesRouter = Router({ mergeParams: true });

workflowRulesRouter.get("/", requirePermission("workflow:read"), async (req: Request, res: Response) => {
  const ctx = orgContext(req);
  const data = await prisma.workflowRule.findMany({ where: { organizationId: ctx.organizationId }, orderBy: { createdAt: "asc" } });
  res.json({ data });
});

workflowRulesRouter.post("/", requirePermission("workflow:manage"), validate(createRule), async (req: Request, res: Response) => {
  const ctx = orgContext(req);
  const input = res.locals.body as z.infer<typeof createRule>;
  if (input.projectId) {
    const project = await prisma.project.findFirst({ where: { id: input.projectId, organizationId: ctx.organizationId } });
    if (!project) throw fieldError("projectId", "Project not found in this organization");
  }
  // The target must be someone who can be assigned work here (not an auditor, not an outsider).
  if (!(await tasksRepository.findAssignableMember(ctx.organizationId, input.targetUserId))) {
    throw fieldError("targetUserId", "Target must be an owner, project manager or member of this organization");
  }
  const rule = await prisma.workflowRule.create({ data: { ...input, organizationId: ctx.organizationId, createdById: ctx.userId } });
  res.status(201).json({ data: rule });
});

workflowRulesRouter.patch("/:ruleId", requirePermission("workflow:manage"), validate(updateRule), async (req: Request, res: Response) => {
  const ctx = orgContext(req);
  const id = parseId(req.params.ruleId, "Workflow rule");
  const { count } = await prisma.workflowRule.updateMany({ where: { id, organizationId: ctx.organizationId }, data: res.locals.body });
  if (count === 0) throw notFound("Workflow rule not found");
  res.json({ data: await prisma.workflowRule.findUnique({ where: { id } }) });
});

workflowRulesRouter.delete("/:ruleId", requirePermission("workflow:manage"), async (req: Request, res: Response) => {
  const ctx = orgContext(req);
  const id = parseId(req.params.ruleId, "Workflow rule");
  const { count } = await prisma.workflowRule.deleteMany({ where: { id, organizationId: ctx.organizationId } });
  if (count === 0) throw notFound("Workflow rule not found");
  res.status(204).end();
});
