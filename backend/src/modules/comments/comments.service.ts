import { publishActivity } from "../../jobs/publish.js";
import { recordActivity } from "../../lib/activity.js";
import type { OrgContext } from "../../lib/context.js";
import { forbidden, notFound } from "../../lib/errors.js";
import { type Pagination, pageMeta, toSkipTake } from "../../lib/pagination.js";
import { prisma } from "../../lib/prisma.js";
import { tasksRepository } from "../tasks/tasks.repository.js";
import { commentsRepository } from "./comments.repository.js";

async function taskOrThrow(ctx: OrgContext, taskId: string) {
  const task = await tasksRepository.findById(ctx.organizationId, taskId);
  if (!task) throw notFound("Task not found");
  return task;
}

export const commentsService = {
  async list(ctx: OrgContext, taskId: string, pagination: Pagination) {
    const task = await taskOrThrow(ctx, taskId);
    const { skip, take } = toSkipTake(pagination);
    const [data, total] = await commentsRepository.listByTask(task.id, skip, take);
    return { data, meta: pageMeta(pagination, total) };
  },

  async create(ctx: OrgContext, taskId: string, body: string) {
    const task = await taskOrThrow(ctx, taskId);
    const { comment, activity } = await prisma.$transaction(async (tx) => {
      const comment = await commentsRepository.create(
        { organizationId: ctx.organizationId, taskId: task.id, authorId: ctx.userId, body },
        tx,
      );
      const activity = await recordActivity(tx, ctx, {
        entityType: "comment",
        entityId: comment.id,
        action: "comment.created",
        changes: { taskId: task.id },
      });
      return { comment, activity };
    });
    publishActivity(activity, { projectId: task.projectId, taskId: task.id });
    return comment;
  },

  /** Only the author can edit their comment. */
  update(ctx: OrgContext, commentId: string, body: string) {
    return prisma.$transaction(async (tx) => {
      const comment = await commentsRepository.findById(ctx.organizationId, commentId, tx);
      if (!comment) throw notFound("Comment not found");
      if (comment.authorId !== ctx.userId) throw forbidden("You can only edit your own comments");

      const updated = await commentsRepository.update(comment.id, body, tx);
      await recordActivity(tx, ctx, {
        entityType: "comment",
        entityId: comment.id,
        action: "comment.updated",
        changes: { taskId: comment.taskId, body: { from: comment.body, to: body } },
      });
      return updated;
    });
  },

  /** The author, or the organization owner (moderation), can delete a comment. */
  async remove(ctx: OrgContext, commentId: string) {
    await prisma.$transaction(async (tx) => {
      const comment = await commentsRepository.findById(ctx.organizationId, commentId, tx);
      if (!comment) throw notFound("Comment not found");
      if (comment.authorId !== ctx.userId && ctx.role !== "OWNER") throw forbidden("You can only delete your own comments");

      await commentsRepository.delete(comment.id, tx);
      await recordActivity(tx, ctx, {
        entityType: "comment",
        entityId: comment.id,
        action: "comment.deleted",
        changes: { taskId: comment.taskId },
      });
    });
  },
};
