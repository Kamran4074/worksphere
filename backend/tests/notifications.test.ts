// Assessment 07: notification job logic (called directly — no Redis needed) and the notifications API.
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { processActivity } from "../src/jobs/processors/notifications.js";
import { processDueReminders } from "../src/jobs/processors/reminders.js";
import { prisma } from "../src/lib/prisma.js";
import { type Tenants, setupTenants } from "./helpers.js";

afterAll(() => prisma.$disconnect());

let t: Tenants;
let projectId: string;

const lastActivity = (action: string) =>
  prisma.activityLog.findFirstOrThrow({ where: { action }, orderBy: { createdAt: "desc" } });
const notificationsOf = (userId: string) => prisma.notification.findMany({ where: { userId }, orderBy: { createdAt: "asc" } });

beforeEach(async () => {
  t = await setupTenants();
  projectId = (await t.agents.pm.post(`${t.base}/projects`).send({ name: "Website" })).body.data.id;
});

async function createTask(body: Record<string, unknown>) {
  return (await t.agents.pm.post(`${t.base}/projects/${projectId}/tasks`).send(body)).body.data;
}

describe("notification job", () => {
  it("assigning a task notifies the assignee, not the person who assigned it", async () => {
    await createTask({ title: "Design", assigneeId: t.users.member.id });
    const result = await processActivity((await lastActivity("task.created")).id);

    expect(result.created).toBe(1);
    const [n] = await notificationsOf(t.users.member.id);
    expect(n).toMatchObject({ type: "TASK_ASSIGNED", organizationId: t.acme.id, title: 'pm assigned you "Design"' });
    expect(await notificationsOf(t.users.pm.id)).toHaveLength(0);
  });

  it("running the same job twice (a retry) creates no duplicate", async () => {
    await createTask({ title: "Design", assigneeId: t.users.member.id });
    const { id } = await lastActivity("task.created");

    await processActivity(id);
    const second = await processActivity(id);

    expect(second.created).toBe(0);
    expect(await notificationsOf(t.users.member.id)).toHaveLength(1);
  });

  it("two workers processing the same job at the same moment still create one notification", async () => {
    await createTask({ title: "Design", assigneeId: t.users.member.id });
    const { id } = await lastActivity("task.created");

    const results = await Promise.all([processActivity(id), processActivity(id), processActivity(id)]);

    expect(results.reduce((sum, r) => sum + r.created, 0)).toBe(1);
    expect(await notificationsOf(t.users.member.id)).toHaveLength(1);
  });

  it("a status change notifies the assignee and the creator, but not the actor", async () => {
    const task = await createTask({ title: "Build", assigneeId: t.users.member.id });
    await t.agents.member.patch(`${t.base}/tasks/${task.id}`).send({ version: task.version, status: "IN_PROGRESS" });
    await processActivity((await lastActivity("task.status_changed")).id);

    expect(await notificationsOf(t.users.member.id)).toHaveLength(0); // the member made the change
    const [n] = await notificationsOf(t.users.pm.id); // pm created the task
    expect(n).toMatchObject({ type: "TASK_STATUS_CHANGED", title: 'member moved "Build" to IN PROGRESS' });
  });

  it("a comment notifies the assignee and the creator", async () => {
    const task = await createTask({ title: "Copy", assigneeId: t.users.member.id });
    await t.agents.owner.post(`${t.base}/tasks/${task.id}/comments`).send({ body: "Looks good" });
    await processActivity((await lastActivity("comment.created")).id);

    expect((await notificationsOf(t.users.member.id)).map((n) => n.type)).toEqual(["COMMENT_ADDED"]);
    expect((await notificationsOf(t.users.pm.id)).map((n) => n.type)).toEqual(["COMMENT_ADDED"]);
  });

  it("removed members and deleted tasks produce no notifications", async () => {
    await createTask({ title: "Design", assigneeId: t.users.member.id });
    const { id } = await lastActivity("task.created");
    await prisma.membership.deleteMany({ where: { userId: t.users.member.id } });

    expect((await processActivity(id)).created).toBe(0);

    const task = await createTask({ title: "Gone", assigneeId: t.users.member2.id });
    const created = await lastActivity("task.created");
    await t.agents.pm.delete(`${t.base}/tasks/${task.id}`);
    expect((await processActivity(created.id)).created).toBe(0);
  });

  it("an unknown activity id is a no-op (nothing to retry)", async () => {
    expect(await processActivity("00000000-0000-0000-0000-000000000000")).toEqual({ created: 0 });
  });
});

describe("due-date reminders", () => {
  const day = (offset: number) => new Date(Date.UTC(2026, 11, 6 + offset)).toISOString().slice(0, 10);
  const now = new Date("2026-12-06T10:00:00Z");

  it("one reminder per open assigned task due today or tomorrow, even when the job runs every hour", async () => {
    await createTask({ title: "Today", assigneeId: t.users.member.id, dueDate: day(0) });
    await createTask({ title: "Tomorrow", assigneeId: t.users.member.id, dueDate: day(1) });
    await createTask({ title: "Later", assigneeId: t.users.member.id, dueDate: day(3) });
    await createTask({ title: "Nobody", dueDate: day(0) });
    const done = await createTask({ title: "Done", assigneeId: t.users.member.id, dueDate: day(0) });
    const started = (await t.agents.pm.patch(`${t.base}/tasks/${done.id}`).send({ version: 1, status: "IN_PROGRESS" })).body.data;
    await t.agents.pm.patch(`${t.base}/tasks/${done.id}`).send({ version: started.version, status: "DONE" });

    const first = await processDueReminders(now);
    const second = await processDueReminders(new Date("2026-12-06T11:00:00Z"));

    expect(first.created).toBe(2);
    expect(second.created).toBe(0);
    const titles = (await prisma.notification.findMany({ where: { type: "TASK_DUE_SOON" } })).map((n) => n.title).sort();
    expect(titles).toEqual(['"Today" is due today', '"Tomorrow" is due tomorrow']);
  });
});

describe("notifications API", () => {
  async function seedNotifications() {
    await createTask({ title: "Task A", assigneeId: t.users.member.id });
    await processActivity((await lastActivity("task.created")).id);
    await createTask({ title: "Task B", assigneeId: t.users.member.id });
    await processActivity((await lastActivity("task.created")).id);
  }

  it("lists only my notifications, with the unread count", async () => {
    await seedNotifications();
    const mine = await t.agents.member.get(`${t.base}/notifications`);
    expect(mine.status).toBe(200);
    expect(mine.body.data).toHaveLength(2);
    expect(mine.body.meta.unread).toBe(2);
    expect((await t.agents.member2.get(`${t.base}/notifications`)).body.data).toHaveLength(0);
  });

  it("marks one or all as read; someone else's notification is 404", async () => {
    await seedNotifications();
    const [first] = (await t.agents.member.get(`${t.base}/notifications`)).body.data;

    expect((await t.agents.member2.post(`${t.base}/notifications/${first.id}/read`)).status).toBe(404);
    expect((await t.agents.member.post(`${t.base}/notifications/${first.id}/read`)).status).toBe(200);
    expect((await t.agents.member.get(`${t.base}/notifications?unread=true`)).body.data).toHaveLength(1);

    const all = await t.agents.member.post(`${t.base}/notifications/read-all`);
    expect(all.body.data.marked).toBe(1);
  });

  it("another organization's members cannot reach this organization's notifications", async () => {
    await seedNotifications();
    expect((await t.agents.globexOwner.get(`${t.base}/notifications`)).status).toBe(404);
  });
});
