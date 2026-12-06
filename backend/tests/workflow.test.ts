// Assessment 07: workflow rules — API permissions/validation and execution inside the notification job.
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { processActivity } from "../src/jobs/processors/notifications.js";
import { prisma } from "../src/lib/prisma.js";
import { type Tenants, setupTenants } from "./helpers.js";

afterAll(() => prisma.$disconnect());

let t: Tenants;
let projectId: string;

beforeEach(async () => {
  t = await setupTenants();
  projectId = (await t.agents.pm.post(`${t.base}/projects`).send({ name: "Website" })).body.data.id;
});

const rule = (body: Record<string, unknown>) =>
  t.agents.pm.post(`${t.base}/workflow-rules`).send({ name: "Review by owner", toStatus: "IN_REVIEW", ...body });

/** Creates a task assigned to the member and moves it TODO → IN_PROGRESS → IN_REVIEW. Returns the last activity id. */
async function moveToReview(title = "Landing page", inProject = projectId) {
  const task = (await t.agents.pm.post(`${t.base}/projects/${inProject}/tasks`).send({ title, assigneeId: t.users.member.id })).body.data;
  const started = (await t.agents.member.patch(`${t.base}/tasks/${task.id}`).send({ version: task.version, status: "IN_PROGRESS" })).body.data;
  await t.agents.member.patch(`${t.base}/tasks/${task.id}`).send({ version: started.version, status: "IN_REVIEW" });
  const activity = await prisma.activityLog.findFirstOrThrow({
    where: { entityId: task.id, action: "task.status_changed" },
    orderBy: { createdAt: "desc" },
  });
  return { taskId: task.id as string, activityId: activity.id };
}

describe("workflow rules API", () => {
  it("managers create rules; members and auditors cannot", async () => {
    const created = await rule({ action: "ASSIGN_USER", targetUserId: t.users.owner.id });
    expect(created.status).toBe(201);
    expect(created.body.data).toMatchObject({ organizationId: t.acme.id, enabled: true, projectId: null });

    const body = { name: "Nope", toStatus: "DONE", action: "NOTIFY_USER", targetUserId: t.users.owner.id };
    expect((await t.agents.member.post(`${t.base}/workflow-rules`).send(body)).status).toBe(403);
    expect((await t.agents.auditor.post(`${t.base}/workflow-rules`).send(body)).status).toBe(403);
    expect((await t.agents.auditor.get(`${t.base}/workflow-rules`)).body.data).toHaveLength(1); // read is allowed
  });

  it("the target must be an assignable member of this organization; the project must be in this organization", async () => {
    const auditorTarget = await rule({ action: "ASSIGN_USER", targetUserId: t.users.auditor.id });
    expect(auditorTarget.status).toBe(400);
    expect(auditorTarget.body.error.details[0].field).toBe("targetUserId");

    expect((await rule({ action: "NOTIFY_USER", targetUserId: t.users.globexOwner.id })).status).toBe(400);

    const globexProject = (await t.agents.globexOwner.post(`${t.globexBase}/projects`).send({ name: "Launch" })).body.data;
    const foreignProject = await rule({ action: "NOTIFY_USER", targetUserId: t.users.owner.id, projectId: globexProject.id });
    expect(foreignProject.status).toBe(400);
  });

  it("rules of another organization cannot be changed or deleted", async () => {
    const created = (await rule({ action: "NOTIFY_USER", targetUserId: t.users.owner.id })).body.data;
    expect((await t.agents.globexOwner.patch(`${t.globexBase}/workflow-rules/${created.id}`).send({ enabled: false })).status).toBe(404);
    expect((await t.agents.globexOwner.delete(`${t.globexBase}/workflow-rules/${created.id}`)).status).toBe(404);
    expect((await t.agents.pm.patch(`${t.base}/workflow-rules/${created.id}`).send({ enabled: false })).body.data.enabled).toBe(false);
  });
});

describe("workflow rule execution", () => {
  it("ASSIGN_USER: moving to IN_REVIEW reassigns the task, bumps the version and records the rule in the history", async () => {
    const created = (await rule({ action: "ASSIGN_USER", targetUserId: t.users.owner.id })).body.data;
    const { taskId, activityId } = await moveToReview();

    await processActivity(activityId);

    const task = await prisma.task.findUniqueOrThrow({ where: { id: taskId } });
    expect(task.assigneeId).toBe(t.users.owner.id);
    expect(task.version).toBe(4); // created 1 → IN_PROGRESS 2 → IN_REVIEW 3 → rule 4
    const history = await prisma.activityLog.findFirstOrThrow({ where: { entityId: taskId, action: "task.updated" } });
    expect(history.actorId).toBeNull(); // done by the system, not a user
    expect(history.changes).toMatchObject({ workflowRule: { id: created.id }, assigneeId: { from: t.users.member.id, to: t.users.owner.id } });
  });

  it("ASSIGN_USER is idempotent: a retried job changes nothing the second time", async () => {
    await rule({ action: "ASSIGN_USER", targetUserId: t.users.owner.id });
    const { taskId, activityId } = await moveToReview();

    await processActivity(activityId);
    await processActivity(activityId);

    expect((await prisma.task.findUniqueOrThrow({ where: { id: taskId } })).version).toBe(4);
    expect(await prisma.activityLog.count({ where: { entityId: taskId, action: "task.updated" } })).toBe(1);
  });

  it("the automatic assignment itself notifies the new assignee (via its own activity)", async () => {
    await rule({ action: "ASSIGN_USER", targetUserId: t.users.owner.id });
    const { taskId, activityId } = await moveToReview();
    await processActivity(activityId);

    const ruleActivity = await prisma.activityLog.findFirstOrThrow({ where: { entityId: taskId, action: "task.updated" } });
    await processActivity(ruleActivity.id);

    const [n] = await prisma.notification.findMany({ where: { userId: t.users.owner.id, type: "TASK_ASSIGNED" } });
    expect(n?.title).toBe('Automation assigned you "Landing page"');
  });

  it("NOTIFY_USER sends one WORKFLOW notification, even if the job runs twice", async () => {
    await rule({ action: "NOTIFY_USER", targetUserId: t.users.owner.id });
    const { activityId } = await moveToReview();

    await processActivity(activityId);
    await processActivity(activityId);

    const notes = await prisma.notification.findMany({ where: { userId: t.users.owner.id, type: "WORKFLOW" } });
    expect(notes).toHaveLength(1);
    expect(notes[0]?.title).toBe('Rule "Review by owner": "Landing page" moved to IN REVIEW');
  });

  it("disabled rules and rules for another project are ignored", async () => {
    const otherProject = (await t.agents.pm.post(`${t.base}/projects`).send({ name: "Tooling" })).body.data;
    await rule({ action: "ASSIGN_USER", targetUserId: t.users.owner.id, projectId: otherProject.id });
    await rule({ action: "NOTIFY_USER", targetUserId: t.users.owner.id, enabled: false });
    const { taskId, activityId } = await moveToReview();

    await processActivity(activityId);

    expect((await prisma.task.findUniqueOrThrow({ where: { id: taskId } })).assigneeId).toBe(t.users.member.id);
    expect(await prisma.notification.count({ where: { userId: t.users.owner.id } })).toBe(0);
  });
});
