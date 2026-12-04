import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "../src/lib/prisma.js";
import { type Tenants, setupTenants } from "./helpers.js";

let t: Tenants;
let projectId: string;

beforeEach(async () => {
  t = await setupTenants();
  projectId = (await t.agents.pm.post(`${t.base}/projects`).send({ name: "Platform" })).body.data.id;
});
afterAll(() => prisma.$disconnect());

const createTask = (body: Record<string, unknown>, agent = t.agents.pm) =>
  agent.post(`${t.base}/projects/${projectId}/tasks`).send(body);

describe("task creation", () => {
  it("creates a task with an assignee; version starts at 1", async () => {
    const res = await createTask({ title: "Design login", assigneeId: t.users.member.id, priority: "HIGH" });

    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({
      title: "Design login",
      status: "TODO",
      priority: "HIGH",
      version: 1,
      assignee: { id: t.users.member.id },
    });
  });

  it("rejects assigning to an auditor or to someone from another organization", async () => {
    const auditor = await createTask({ title: "Task A", assigneeId: t.users.auditor.id });
    const outsider = await createTask({ title: "Task B", assigneeId: t.users.globexOwner.id });

    for (const res of [auditor, outsider]) {
      expect(res.status).toBe(400);
      expect(res.body.error.details[0].field).toBe("assigneeId");
    }
  });

  it("supports one level of subtasks", async () => {
    const parent = (await createTask({ title: "Parent" })).body.data;
    const child = await createTask({ title: "Child", parentTaskId: parent.id });
    expect(child.status).toBe(201);

    const grandchild = await createTask({ title: "Grandchild", parentTaskId: child.body.data.id });
    expect(grandchild.status).toBe(400);

    const detail = await t.agents.member.get(`${t.base}/tasks/${parent.id}`);
    expect(detail.body.data.subtasks).toHaveLength(1);

    // Top-level list does not include subtasks; parentTaskId filter lists them.
    const top = await t.agents.member.get(`${t.base}/projects/${projectId}/tasks`);
    expect(top.body.data.map((x: { title: string }) => x.title)).toEqual(["Parent"]);
    const subs = await t.agents.member.get(`${t.base}/projects/${projectId}/tasks?parentTaskId=${parent.id}`);
    expect(subs.body.data.map((x: { title: string }) => x.title)).toEqual(["Child"]);
  });

  it("rejects a milestone from another project", async () => {
    const other = (await t.agents.pm.post(`${t.base}/projects`).send({ name: "Other" })).body.data;
    const milestone = (await t.agents.pm.post(`${t.base}/projects/${other.id}/milestones`).send({ title: "Milestone M" })).body.data;

    const res = await createTask({ title: "Wrong milestone", milestoneId: milestone.id });
    expect(res.status).toBe(400);
  });

  it("auditors cannot create tasks", async () => {
    expect((await createTask({ title: "Nope" }, t.agents.auditor)).status).toBe(403);
  });
});

describe("task updates", () => {
  it("follows the allowed status transitions and sets completedAt", async () => {
    const task = (await createTask({ title: "Ship it", assigneeId: t.users.member.id })).body.data;

    const skip = await t.agents.member.patch(`${t.base}/tasks/${task.id}`).send({ version: 1, status: "DONE" });
    expect(skip.status).toBe(400); // TODO → DONE is not allowed

    const start = await t.agents.member.patch(`${t.base}/tasks/${task.id}`).send({ version: 1, status: "IN_PROGRESS" });
    expect(start.body.data).toMatchObject({ status: "IN_PROGRESS", version: 2, completedAt: null });

    const done = await t.agents.member.patch(`${t.base}/tasks/${task.id}`).send({ version: 2, status: "DONE" });
    expect(done.body.data.status).toBe("DONE");
    expect(done.body.data.completedAt).not.toBeNull();
  });

  it("requires a version", async () => {
    const task = (await createTask({ title: "No version" })).body.data;
    const res = await t.agents.pm.patch(`${t.base}/tasks/${task.id}`).send({ title: "Changed" });
    expect(res.status).toBe(400);
  });

  it("a member can only change tasks assigned to them or created by them", async () => {
    const theirs = (await createTask({ title: "Mine", assigneeId: t.users.member.id })).body.data;
    const others = (await createTask({ title: "Not mine", assigneeId: t.users.member2.id })).body.data;

    expect((await t.agents.member.patch(`${t.base}/tasks/${theirs.id}`).send({ version: 1, title: "Mine!" })).status).toBe(200);
    expect((await t.agents.member.patch(`${t.base}/tasks/${others.id}`).send({ version: 1, title: "Taken" })).status).toBe(403);
    expect((await t.agents.auditor.patch(`${t.base}/tasks/${theirs.id}`).send({ version: 2, title: "x" })).status).toBe(403);
  });

  it("only managers can delete tasks", async () => {
    const task = (await createTask({ title: "Delete me", assigneeId: t.users.member.id })).body.data;
    expect((await t.agents.member.delete(`${t.base}/tasks/${task.id}`)).status).toBe(403);
    expect((await t.agents.pm.delete(`${t.base}/tasks/${task.id}`)).status).toBe(204);
  });
});

describe("concurrent edits (capstone)", () => {
  it("a stale version gets 409 with the current task — no silent overwrite", async () => {
    const task = (await createTask({ title: "Original", assigneeId: t.users.member.id })).body.data;

    // Both users loaded version 1. The PM saves first.
    const first = await t.agents.pm.patch(`${t.base}/tasks/${task.id}`).send({ version: 1, title: "PM title" });
    expect(first.status).toBe(200);

    // The member saves with the old version.
    const second = await t.agents.member.patch(`${t.base}/tasks/${task.id}`).send({ version: 1, title: "Member title" });
    expect(second.status).toBe(409);
    expect(second.body.error.code).toBe("CONFLICT");
    expect(second.body.error.details.current).toMatchObject({ title: "PM title", version: 2 });

    const stored = await prisma.task.findUnique({ where: { id: task.id } });
    expect(stored!.title).toBe("PM title");
  });

  it("two truly simultaneous updates: exactly one wins, both are not applied", async () => {
    const task = (await createTask({ title: "Race", assigneeId: t.users.member.id })).body.data;

    const [a, b] = await Promise.all([
      t.agents.pm.patch(`${t.base}/tasks/${task.id}`).send({ version: 1, priority: "URGENT" }),
      t.agents.member.patch(`${t.base}/tasks/${task.id}`).send({ version: 1, priority: "LOW" }),
    ]);

    expect([a.status, b.status].sort()).toEqual([200, 409]);
    const stored = await prisma.task.findUnique({ where: { id: task.id } });
    expect(stored!.version).toBe(2);

    // Exactly one update in the history — the losing request left no trace.
    const updates = await prisma.activityLog.count({ where: { entityId: task.id, action: "task.updated" } });
    expect(updates).toBe(1);
  });

  it("every successful change is in the task history with from/to values", async () => {
    const task = (await createTask({ title: "History", assigneeId: t.users.member.id })).body.data;
    await t.agents.member.patch(`${t.base}/tasks/${task.id}`).send({ version: 1, status: "IN_PROGRESS" });
    await t.agents.pm.patch(`${t.base}/tasks/${task.id}`).send({ version: 2, priority: "HIGH" });

    const history = await t.agents.auditor.get(`${t.base}/tasks/${task.id}/activity`);
    expect(history.status).toBe(200);
    expect(history.body.data.map((a: { action: string }) => a.action)).toEqual([
      "task.updated",
      "task.status_changed",
      "task.created",
    ]);
    expect(history.body.data[1].changes.status).toEqual({ from: "TODO", to: "IN_PROGRESS" });
  });
});

describe("task listing and isolation", () => {
  it("filters by status and assignee, sorts by due date", async () => {
    await createTask({ title: "Later", dueDate: "2027-03-01", assigneeId: t.users.member.id });
    await createTask({ title: "Sooner", dueDate: "2027-01-01", assigneeId: t.users.member.id });
    await createTask({ title: "Someone else", assigneeId: t.users.member2.id });

    const mine = await t.agents.member.get(
      `${t.base}/projects/${projectId}/tasks?assigneeId=${t.users.member.id}&sort=dueDate&order=asc`,
    );
    expect(mine.body.data.map((x: { title: string }) => x.title)).toEqual(["Sooner", "Later"]);
    expect(mine.body.meta.total).toBe(2);
  });

  it("another organization cannot read, update or comment on the task", async () => {
    const task = (await createTask({ title: "Private" })).body.data;
    const g = t.agents.globexOwner;
    expect((await g.get(`${t.globexBase}/tasks/${task.id}`)).status).toBe(404);
    expect((await g.patch(`${t.globexBase}/tasks/${task.id}`).send({ version: 1, title: "Hacked" })).status).toBe(404);
    expect((await g.post(`${t.globexBase}/tasks/${task.id}/comments`).send({ body: "hi" })).status).toBe(404);
    expect((await g.get(`${t.globexBase}/projects/${projectId}/tasks`)).status).toBe(404);
  });
});
