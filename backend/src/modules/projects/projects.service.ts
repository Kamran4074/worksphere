import { diff, recordActivity } from "../../lib/activity.js";
import type { OrgContext } from "../../lib/context.js";
import { badRequest, notFound } from "../../lib/errors.js";
import { pageMeta, toSkipTake } from "../../lib/pagination.js";
import { prisma } from "../../lib/prisma.js";
import { projectsRepository } from "./projects.repository.js";
import type { CreateProjectInput, ListProjectsQuery, UpdateProjectInput } from "./projects.schema.js";

export const projectsService = {
  async list(ctx: OrgContext, query: ListProjectsQuery) {
    const { skip, take } = toSkipTake(query);
    const [rows, total] = await projectsRepository.list(ctx.organizationId, query, skip, take);
    return {
      data: rows.map(({ _count, ...p }) => ({ ...p, taskCount: _count.tasks, milestoneCount: _count.milestones })),
      meta: pageMeta(query, total),
    };
  },

  /** Loads a project inside the caller's organization or throws 404. Used by other modules too. */
  async getOrThrow(ctx: OrgContext, projectId: string) {
    const project = await projectsRepository.findById(ctx.organizationId, projectId);
    if (!project) throw notFound("Project not found");
    return project;
  },

  async get(ctx: OrgContext, projectId: string) {
    const project = await this.getOrThrow(ctx, projectId);
    const counts = await projectsRepository.taskStatusCounts(project.id);
    const taskCounts = { TODO: 0, IN_PROGRESS: 0, IN_REVIEW: 0, DONE: 0 };
    for (const c of counts) taskCounts[c.status] = c._count;
    return { ...project, taskCounts };
  },

  create(ctx: OrgContext, input: CreateProjectInput) {
    return prisma.$transaction(async (tx) => {
      const project = await projectsRepository.create(
        { ...input, organizationId: ctx.organizationId, createdById: ctx.userId },
        tx,
      );
      await recordActivity(tx, ctx, {
        entityType: "project",
        entityId: project.id,
        action: "project.created",
        changes: { name: project.name },
      });
      return project;
    });
  },

  async update(ctx: OrgContext, projectId: string, input: UpdateProjectInput) {
    return prisma.$transaction(async (tx) => {
      const project = await projectsRepository.findById(ctx.organizationId, projectId, tx);
      if (!project) throw notFound("Project not found");

      const startDate = input.startDate !== undefined ? input.startDate : project.startDate;
      const dueDate = input.dueDate !== undefined ? input.dueDate : project.dueDate;
      if (startDate && dueDate && dueDate < startDate) {
        throw badRequest("Invalid request", [{ field: "dueDate", message: "Due date cannot be before the start date" }]);
      }

      const changes = diff(project, input);
      if (Object.keys(changes).length === 0) return project;

      const updated = await projectsRepository.update(project.id, input, tx);
      await recordActivity(tx, ctx, { entityType: "project", entityId: project.id, action: "project.updated", changes });
      return updated;
    });
  },

  async remove(ctx: OrgContext, projectId: string) {
    await prisma.$transaction(async (tx) => {
      const project = await projectsRepository.findById(ctx.organizationId, projectId, tx);
      if (!project) throw notFound("Project not found");
      await projectsRepository.delete(project.id, tx);
      await recordActivity(tx, ctx, {
        entityType: "project",
        entityId: project.id,
        action: "project.deleted",
        changes: { name: project.name },
      });
    });
  },
};
