import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "../src/lib/prisma.js";
import { type Tenants, setupTenants } from "./helpers.js";

let t: Tenants;

beforeEach(async () => {
  t = await setupTenants();
});
afterAll(() => prisma.$disconnect());

describe("projects", () => {
  it("a project manager creates a project; it is recorded in the activity history", async () => {
    const res = await t.agents.pm
      .post(`${t.base}/projects`)
      .send({ name: "Website relaunch", startDate: "2026-12-01", dueDate: "2027-01-31" });

    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({ name: "Website relaunch", status: "ACTIVE", organizationId: t.acme.id });

    const activity = await t.agents.owner.get(`${t.base}/activity?entityType=project`);
    expect(activity.body.data[0]).toMatchObject({ action: "project.created", entityId: res.body.data.id });
  });

  it("validates input (name too short, due before start)", async () => {
    const res = await t.agents.pm
      .post(`${t.base}/projects`)
      .send({ name: "X", startDate: "2026-12-10", dueDate: "2026-12-01" });

    expect(res.status).toBe(400);
    const fields = res.body.error.details.map((d: { field: string }) => d.field);
    expect(fields).toEqual(expect.arrayContaining(["name", "dueDate"]));
  });

  it("members and auditors cannot create projects", async () => {
    for (const agent of [t.agents.member, t.agents.auditor]) {
      const res = await agent.post(`${t.base}/projects`).send({ name: "Not allowed" });
      expect(res.status).toBe(403);
    }
  });

  it("lists with pagination, status filter and search", async () => {
    for (const name of ["Alpha", "Beta", "Gamma"]) {
      await t.agents.pm.post(`${t.base}/projects`).send({ name });
    }
    const created = await t.agents.pm.get(`${t.base}/projects?q=beta`);
    await t.agents.pm.patch(`${t.base}/projects/${created.body.data[0].id}`).send({ status: "ON_HOLD" });

    const page1 = await t.agents.member.get(`${t.base}/projects?page=1&pageSize=2`);
    expect(page1.body.data).toHaveLength(2);
    expect(page1.body.meta).toEqual({ page: 1, pageSize: 2, total: 3 });

    const onHold = await t.agents.member.get(`${t.base}/projects?status=ON_HOLD`);
    expect(onHold.body.data.map((p: { name: string }) => p.name)).toEqual(["Beta"]);
  });

  it("updates record the changed fields only", async () => {
    const { body } = await t.agents.pm.post(`${t.base}/projects`).send({ name: "Mobile app" });
    const res = await t.agents.pm.patch(`${t.base}/projects/${body.data.id}`).send({ name: "Mobile app v2", description: null });
    expect(res.status).toBe(200);

    const log = await prisma.activityLog.findFirst({ where: { entityId: body.data.id, action: "project.updated" } });
    expect(log!.changes).toEqual({ name: { from: "Mobile app", to: "Mobile app v2" } });
  });

  it("only the owner can delete a project", async () => {
    const { body } = await t.agents.pm.post(`${t.base}/projects`).send({ name: "Temp" });
    expect((await t.agents.pm.delete(`${t.base}/projects/${body.data.id}`)).status).toBe(403);
    expect((await t.agents.owner.delete(`${t.base}/projects/${body.data.id}`)).status).toBe(204);
    expect((await t.agents.owner.get(`${t.base}/projects/${body.data.id}`)).status).toBe(404);
  });

  it("another organization cannot see or change the project (tenant isolation)", async () => {
    const { body } = await t.agents.pm.post(`${t.base}/projects`).send({ name: "Secret" });
    const id = body.data.id;

    // Through its own org URL with Acme's project id
    expect((await t.agents.globexOwner.get(`${t.globexBase}/projects/${id}`)).status).toBe(404);
    expect((await t.agents.globexOwner.patch(`${t.globexBase}/projects/${id}`).send({ name: "Hacked" })).status).toBe(404);
    // Through Acme's URL
    expect((await t.agents.globexOwner.get(`${t.base}/projects/${id}`)).status).toBe(404);
    // Listing never leaks it
    const list = await t.agents.globexOwner.get(`${t.globexBase}/projects`);
    expect(list.body.data).toHaveLength(0);
  });
});

describe("milestones", () => {
  it("creates, lists, updates and deletes milestones of a project", async () => {
    const project = (await t.agents.pm.post(`${t.base}/projects`).send({ name: "Launch" })).body.data;

    const created = await t.agents.pm
      .post(`${t.base}/projects/${project.id}/milestones`)
      .send({ title: "Beta release", dueDate: "2027-01-15" });
    expect(created.status).toBe(201);

    const list = await t.agents.member.get(`${t.base}/projects/${project.id}/milestones`);
    expect(list.body.data).toHaveLength(1);
    expect(list.body.data[0]).toMatchObject({ title: "Beta release", taskCount: 0 });

    const updated = await t.agents.pm.patch(`${t.base}/milestones/${created.body.data.id}`).send({ status: "COMPLETED" });
    expect(updated.body.data.status).toBe("COMPLETED");

    expect((await t.agents.member.delete(`${t.base}/milestones/${created.body.data.id}`)).status).toBe(403);
    expect((await t.agents.pm.delete(`${t.base}/milestones/${created.body.data.id}`)).status).toBe(204);
  });

  it("rejects an invalid date format", async () => {
    const project = (await t.agents.pm.post(`${t.base}/projects`).send({ name: "Launch" })).body.data;
    const res = await t.agents.pm.post(`${t.base}/projects/${project.id}/milestones`).send({ title: "M1", dueDate: "15/01/2027" });
    expect(res.status).toBe(400);
    expect(res.body.error.details[0].field).toBe("dueDate");
  });
});
