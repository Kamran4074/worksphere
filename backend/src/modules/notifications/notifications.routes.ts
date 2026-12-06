// /api/v1/orgs/:orgId/notifications — the signed-in user's own notifications in this organization.
// Every query filters by BOTH userId and organizationId: nobody can read or mark someone else's.
import { type Request, type Response, Router } from "express";
import { z } from "zod";
import { orgContext } from "../../lib/context.js";
import { notFound } from "../../lib/errors.js";
import { parseId } from "../../lib/ids.js";
import { pageMeta, paginationQuery, toSkipTake } from "../../lib/pagination.js";
import { prisma } from "../../lib/prisma.js";
import { validate } from "../../middleware/validate.js";

const listQuery = paginationQuery.extend({ unread: z.enum(["true", "false"]).optional() });

export const notificationsRouter = Router({ mergeParams: true });

notificationsRouter.get("/", validate(listQuery, "query"), async (req: Request, res: Response) => {
  const ctx = orgContext(req);
  const query = res.locals.query as z.infer<typeof listQuery>;
  const where = { userId: ctx.userId, organizationId: ctx.organizationId, ...(query.unread === "true" && { readAt: null }) };
  const { skip, take } = toSkipTake(query);
  const [data, total, unread] = await prisma.$transaction([
    prisma.notification.findMany({ where, orderBy: { createdAt: "desc" }, skip, take }),
    prisma.notification.count({ where }),
    prisma.notification.count({ where: { userId: ctx.userId, organizationId: ctx.organizationId, readAt: null } }),
  ]);
  res.json({ data, meta: { ...pageMeta(query, total), unread } });
});

notificationsRouter.post("/read-all", async (req: Request, res: Response) => {
  const ctx = orgContext(req);
  const { count } = await prisma.notification.updateMany({
    where: { userId: ctx.userId, organizationId: ctx.organizationId, readAt: null },
    data: { readAt: new Date() },
  });
  res.json({ data: { marked: count } });
});

notificationsRouter.post("/:notificationId/read", async (req: Request, res: Response) => {
  const ctx = orgContext(req);
  const id = parseId(req.params.notificationId, "Notification");
  // Conditional update: another user's notification simply matches 0 rows → 404.
  const { count } = await prisma.notification.updateMany({
    where: { id, userId: ctx.userId, organizationId: ctx.organizationId },
    data: { readAt: new Date() },
  });
  if (count === 0) throw notFound("Notification not found");
  res.json({ data: { id, read: true } });
});
