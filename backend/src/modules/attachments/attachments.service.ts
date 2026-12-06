// Attachments: metadata in PostgreSQL, bytes in S3-compatible storage, transferred by the browser directly.
//
//  1. POST   /tasks/:taskId/attachments      → validate name/size/type, create a PENDING row, return a
//                                               presigned PUT URL (5 min) for a tenant-prefixed object key
//  2. browser PUTs the file to storage
//  3. POST   /attachments/:id/complete       → HeadObject: the object must exist with the declared size and
//                                               type; otherwise it is deleted. Then READY + activity.
//  4. GET    /attachments/:id/download       → presigned GET URL (5 min)
import { randomUUID } from "node:crypto";
import { publishActivity } from "../../jobs/publish.js";
import { recordActivity } from "../../lib/activity.js";
import type { OrgContext } from "../../lib/context.js";
import { badRequest, forbidden, notFound } from "../../lib/errors.js";
import { isManager } from "../../lib/permissions.js";
import { prisma } from "../../lib/prisma.js";
import { PRESIGN_SECONDS, storage } from "../../lib/storage.js";
import { tasksRepository } from "../tasks/tasks.repository.js";
import type { CreateAttachmentInput } from "./attachments.schema.js";

const publicFields = {
  id: true,
  taskId: true,
  fileName: true,
  size: true,
  mimeType: true,
  status: true,
  createdAt: true,
  uploadedAt: true,
  uploader: { select: { id: true, name: true } },
} as const;

/** The object key is built from ids only — never from the user's file name — and starts with the tenant. */
export const objectKeyFor = (organizationId: string, taskId: string, attachmentId: string) =>
  `orgs/${organizationId}/tasks/${taskId}/${attachmentId}`;

async function taskOrThrow(ctx: OrgContext, taskId: string) {
  const task = await tasksRepository.findById(ctx.organizationId, taskId);
  if (!task) throw notFound("Task not found");
  return task;
}

async function attachmentOrThrow(ctx: OrgContext, attachmentId: string) {
  const attachment = await prisma.attachment.findFirst({
    where: { id: attachmentId, organizationId: ctx.organizationId },
    include: { task: { select: { projectId: true } } },
  });
  if (!attachment) throw notFound("Attachment not found");
  return attachment;
}

export const attachmentsService = {
  async list(ctx: OrgContext, taskId: string) {
    const task = await taskOrThrow(ctx, taskId);
    return prisma.attachment.findMany({
      where: { organizationId: ctx.organizationId, taskId: task.id, status: "READY" },
      select: publicFields,
      orderBy: { createdAt: "asc" },
    });
  },

  async create(ctx: OrgContext, taskId: string, input: CreateAttachmentInput) {
    const task = await taskOrThrow(ctx, taskId);
    const id = randomUUID();
    const objectKey = objectKeyFor(ctx.organizationId, task.id, id);
    const attachment = await prisma.attachment.create({
      data: { id, organizationId: ctx.organizationId, taskId: task.id, uploaderId: ctx.userId, objectKey, ...input },
      select: publicFields,
    });
    const url = await storage.presignUpload(objectKey, input.mimeType, input.size);
    return { attachment, upload: { method: "PUT" as const, url, headers: { "Content-Type": input.mimeType }, expiresIn: PRESIGN_SECONDS } };
  },

  async complete(ctx: OrgContext, attachmentId: string) {
    const attachment = await attachmentOrThrow(ctx, attachmentId);
    if (attachment.uploaderId !== ctx.userId) throw forbidden("Only the uploader can complete this upload");
    if (attachment.status === "READY") {
      return prisma.attachment.findUniqueOrThrow({ where: { id: attachment.id }, select: publicFields }); // idempotent
    }

    const object = await storage.head(attachment.objectKey);
    if (!object) throw badRequest("The file has not been uploaded yet");
    if (object.size !== attachment.size || object.contentType !== attachment.mimeType) {
      // The signed URL already pins size and type; this is the second layer (e.g. a provider that ignores them).
      await storage.remove(attachment.objectKey);
      await prisma.attachment.delete({ where: { id: attachment.id } });
      throw badRequest("The uploaded file does not match the declared size or type", [
        { field: "file", message: `Expected ${attachment.size} bytes of ${attachment.mimeType}` },
      ]);
    }

    const { updated, activity } = await prisma.$transaction(async (tx) => {
      const updated = await tx.attachment.update({
        where: { id: attachment.id },
        data: { status: "READY", uploadedAt: new Date() },
        select: publicFields,
      });
      const activity = await recordActivity(tx, ctx, {
        entityType: "attachment",
        entityId: attachment.id,
        action: "attachment.added",
        changes: { taskId: attachment.taskId, fileName: attachment.fileName, size: attachment.size },
      });
      return { updated, activity };
    });
    publishActivity(activity, { projectId: attachment.task.projectId, taskId: attachment.taskId });
    return updated;
  },

  async downloadUrl(ctx: OrgContext, attachmentId: string) {
    const attachment = await attachmentOrThrow(ctx, attachmentId);
    if (attachment.status !== "READY") throw notFound("Attachment not found");
    return { url: await storage.presignDownload(attachment.objectKey, attachment.fileName), expiresIn: PRESIGN_SECONDS };
  },

  /** The uploader, or a manager, can delete an attachment. */
  async remove(ctx: OrgContext, attachmentId: string) {
    const attachment = await attachmentOrThrow(ctx, attachmentId);
    if (attachment.uploaderId !== ctx.userId && !isManager(ctx.role)) throw forbidden("You can only delete your own attachments");

    const activity = await prisma.$transaction(async (tx) => {
      await tx.attachment.delete({ where: { id: attachment.id } });
      return recordActivity(tx, ctx, {
        entityType: "attachment",
        entityId: attachment.id,
        action: "attachment.deleted",
        changes: { taskId: attachment.taskId, fileName: attachment.fileName },
      });
    });
    // After commit. If storage is down the row is already gone; the orphan object is harmless (no row points to it).
    await storage.remove(attachment.objectKey).catch(() => undefined);
    if (attachment.status === "READY") publishActivity(activity, { projectId: attachment.task.projectId, taskId: attachment.taskId });
  },
};
