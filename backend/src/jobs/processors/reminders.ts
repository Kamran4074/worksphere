// Due-date reminders: runs every hour (job scheduler). Each open, assigned task due today or tomorrow
// gets ONE reminder per due date — the dedupe key "due:<taskId>:<date>" makes hourly runs harmless.
import { prisma } from "../../lib/prisma.js";
import { createNotifications } from "./notifications.js";

const BATCH = 1000;

const utcDay = (date: Date) => new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));

export async function processDueReminders(now = new Date()) {
  const today = utcDay(now);
  const tomorrow = new Date(today.getTime() + 24 * 3600 * 1000);

  const tasks = await prisma.task.findMany({
    where: { dueDate: { gte: today, lte: tomorrow }, status: { not: "DONE" }, assigneeId: { not: null } },
    select: { id: true, organizationId: true, assigneeId: true, title: true, dueDate: true },
    orderBy: { dueDate: "asc" },
    take: BATCH,
  });

  const created = await createNotifications(
    tasks.map((t) => {
      const date = t.dueDate!.toISOString().slice(0, 10);
      const when = t.dueDate!.getTime() === today.getTime() ? "today" : "tomorrow";
      return {
        organizationId: t.organizationId,
        userId: t.assigneeId!,
        type: "TASK_DUE_SOON" as const,
        dedupeKey: `due:${t.id}:${date}`,
        taskId: t.id,
        title: `"${t.title}" is due ${when}`,
      };
    }),
  );
  return { checked: tasks.length, created: created.length };
}
