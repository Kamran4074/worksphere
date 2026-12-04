import { diff, recordActivity } from "../../lib/activity.js";
import type { OrgContext } from "../../lib/context.js";
import { notFound } from "../../lib/errors.js";
import { prisma } from "../../lib/prisma.js";
import { projectsService } from "../projects/projects.service.js";
import { milestonesRepository } from "./milestones.repository.js";
import type { CreateMilestoneInput, UpdateMilestoneInput } from "./milestones.schema.js";

export const milestonesService = {
  async listByProject(ctx: OrgContext, projectId: string) {
    const project = await projectsService.getOrThrow(ctx, projectId);
    const rows = await milestonesRepository.listByProject(project.id);
    return rows.map(({ _count, ...m }) => ({ ...m, taskCount: _count.tasks }));
  },

  async create(ctx: OrgContext, projectId: string, input: CreateMilestoneInput) {
    const project = await projectsService.getOrThrow(ctx, projectId);
    return prisma.$transaction(async (tx) => {
      const milestone = await milestonesRepository.create(
        { ...input, projectId: project.id, organizationId: ctx.organizationId },
        tx,
      );
      await recordActivity(tx, ctx, {
        entityType: "milestone",
        entityId: milestone.id,
        action: "milestone.created",
        changes: { title: milestone.title, projectId: project.id },
      });
      return milestone;
    });
  },

  update(ctx: OrgContext, milestoneId: string, input: UpdateMilestoneInput) {
    return prisma.$transaction(async (tx) => {
      const milestone = await milestonesRepository.findById(ctx.organizationId, milestoneId, tx);
      if (!milestone) throw notFound("Milestone not found");

      const changes = diff(milestone, input);
      if (Object.keys(changes).length === 0) return milestone;

      const updated = await milestonesRepository.update(milestone.id, input, tx);
      await recordActivity(tx, ctx, { entityType: "milestone", entityId: milestone.id, action: "milestone.updated", changes });
      return updated;
    });
  },

  /** Tasks of a deleted milestone stay in the project; their milestone is cleared (ON DELETE SET NULL). */
  async remove(ctx: OrgContext, milestoneId: string) {
    await prisma.$transaction(async (tx) => {
      const milestone = await milestonesRepository.findById(ctx.organizationId, milestoneId, tx);
      if (!milestone) throw notFound("Milestone not found");
      await milestonesRepository.delete(milestone.id, tx);
      await recordActivity(tx, ctx, {
        entityType: "milestone",
        entityId: milestone.id,
        action: "milestone.deleted",
        changes: { title: milestone.title },
      });
    });
  },
};
