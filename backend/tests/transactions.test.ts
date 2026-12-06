// Transaction boundaries: a change and its activity row succeed or fail TOGETHER.
// We force the activity write to fail and check that the business change was rolled back.
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "../src/lib/prisma.js";
import { type Tenants, setupTenants } from "./helpers.js";

const failActivity = vi.hoisted(() => ({ on: false }));

vi.mock("../src/lib/activity.js", async (importOriginal) => {
  const original = await importOriginal<typeof import("../src/lib/activity.js")>();
  return {
    ...original,
    recordActivity: (...args: Parameters<typeof original.recordActivity>) => {
      if (failActivity.on) throw new Error("simulated activity-log failure");
      return original.recordActivity(...args);
    },
  };
});

let t: Tenants;

beforeEach(async () => {
  failActivity.on = false;
  t = await setupTenants();
});
afterAll(() => prisma.$disconnect());

describe("atomic change + history", () => {
  it("if writing history fails, the task update is rolled back (no change without history)", async () => {
    const project = (await t.agents.pm.post(`${t.base}/projects`).send({ name: "Atomic" })).body.data;
    const task = (await t.agents.pm.post(`${t.base}/projects/${project.id}/tasks`).send({ title: "Before" })).body.data;

    failActivity.on = true;
    const res = await t.agents.pm.patch(`${t.base}/tasks/${task.id}`).send({ version: 1, title: "After" });
    failActivity.on = false;

    expect(res.status).toBe(500);
    expect(res.body.error.message).not.toContain("simulated");
    const stored = await prisma.task.findUnique({ where: { id: task.id } });
    expect(stored).toMatchObject({ title: "Before", version: 1 });
  });

  it("if writing history fails, the project is not created", async () => {
    failActivity.on = true;
    const res = await t.agents.pm.post(`${t.base}/projects`).send({ name: "Ghost project" });
    failActivity.on = false;

    expect(res.status).toBe(500);
    expect(await prisma.project.count({ where: { name: "Ghost project" } })).toBe(0);
  });

  it("registration creates user, organization and owner membership together", async () => {
    const before = await prisma.organization.count();
    // Duplicate org slug can't happen (random suffix), so force failure via an existing email instead:
    const res = await t.agents.owner.post("/api/v1/auth/register").send({
      name: "Dup",
      email: "owner@acme.test",
      password: "Password123!",
      organizationName: "Should not exist",
    });
    expect(res.status).toBe(409);
    expect(await prisma.organization.count()).toBe(before);
  });
});
