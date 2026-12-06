// Database-level integrity: these rules hold even if application code has a bug,
// because PostgreSQL itself rejects the bad data. Writes go straight through Prisma, bypassing the API.
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "../src/lib/prisma.js";
import { createOrg, createUser, resetDb } from "./helpers.js";

let acmeId: string;
let globexId: string;
let userId: string;
let acmeProjectId: string;
let globexProjectId: string;

beforeEach(async () => {
  await resetDb();
  acmeId = (await createOrg("Acme")).id;
  globexId = (await createOrg("Globex")).id;
  userId = (await createUser("owner@acme.test", { orgId: acmeId, role: "OWNER" })).id;
  acmeProjectId = (await prisma.project.create({ data: { organizationId: acmeId, name: "Acme P", createdById: userId } })).id;
  globexProjectId = (await prisma.project.create({ data: { organizationId: globexId, name: "Globex P", createdById: userId } })).id;
});
afterAll(() => prisma.$disconnect());

const task = (data: Record<string, unknown> = {}) => ({
  organizationId: acmeId,
  projectId: acmeProjectId,
  createdById: userId,
  title: "A task",
  ...data,
});

describe("tenant consistency (composite foreign keys)", () => {
  it("rejects a task whose organization differs from its project's organization", async () => {
    await expect(prisma.task.create({ data: task({ projectId: globexProjectId }) })).rejects.toThrow(/foreign key/i);
  });

  it("rejects a subtask pointing to a parent in another organization", async () => {
    const globexTask = await prisma.task.create({
      data: task({ organizationId: globexId, projectId: globexProjectId }),
    });
    await expect(prisma.task.create({ data: task({ parentTaskId: globexTask.id }) })).rejects.toThrow(/foreign key/i);
  });

  it("rejects a comment whose organization differs from its task's organization", async () => {
    const t = await prisma.task.create({ data: task() });
    await expect(
      prisma.comment.create({ data: { organizationId: globexId, taskId: t.id, authorId: userId, body: "Hi" } }),
    ).rejects.toThrow(/foreign key/i);
  });

  it("rejects a milestone whose organization differs from its project's organization", async () => {
    await expect(
      prisma.milestone.create({ data: { organizationId: globexId, projectId: acmeProjectId, title: "M1" } }),
    ).rejects.toThrow(/foreign key/i);
  });
});

describe("unique constraints", () => {
  it("one membership per user per organization", async () => {
    await expect(prisma.membership.create({ data: { userId, organizationId: acmeId, role: "MEMBER" } })).rejects.toThrow(
      /unique/i,
    );
  });

  it("team names are unique within an organization, but may repeat across organizations", async () => {
    await prisma.team.create({ data: { organizationId: acmeId, name: "Core" } });
    await expect(prisma.team.create({ data: { organizationId: acmeId, name: "Core" } })).rejects.toThrow(/unique/i);
    await expect(prisma.team.create({ data: { organizationId: globexId, name: "Core" } })).resolves.toBeTruthy();
  });

  it("only one open invitation per email per organization (partial unique index)", async () => {
    const invite = (tokenHash: string) => ({
      organizationId: acmeId,
      email: "new@example.test",
      role: "MEMBER" as const,
      tokenHash,
      invitedById: userId,
      expiresAt: new Date(Date.now() + 60_000),
    });
    const first = await prisma.invitation.create({ data: invite("h1") });
    await expect(prisma.invitation.create({ data: invite("h2") })).rejects.toThrow(/unique/i);

    // Once the first is revoked, a new invitation is allowed.
    await prisma.invitation.update({ where: { id: first.id }, data: { revokedAt: new Date() } });
    await expect(prisma.invitation.create({ data: invite("h3") })).resolves.toBeTruthy();
  });
});

describe("check constraints", () => {
  it("emails must be lowercase", async () => {
    await expect(
      prisma.user.create({ data: { email: "Mixed@Case.test", name: "X", passwordHash: "x" } }),
    ).rejects.toThrow(/users_email_lowercase_chk/);
  });

  it("project due date cannot be before start date", async () => {
    await expect(
      prisma.project.create({
        data: { organizationId: acmeId, name: "Bad dates", createdById: userId, startDate: new Date("2027-02-01"), dueDate: new Date("2027-01-01") },
      }),
    ).rejects.toThrow(/projects_dates_chk/);
  });

  it("completed_at must be set exactly when status is DONE", async () => {
    await expect(prisma.task.create({ data: task({ status: "DONE" }) })).rejects.toThrow(/tasks_completed_at_matches_status_chk/);
    await expect(prisma.task.create({ data: task({ completedAt: new Date() }) })).rejects.toThrow(
      /tasks_completed_at_matches_status_chk/,
    );
    await expect(prisma.task.create({ data: task({ status: "DONE", completedAt: new Date() }) })).resolves.toBeTruthy();
  });

  it("version must stay positive and titles/comments cannot be blank", async () => {
    await expect(prisma.task.create({ data: task({ version: 0 }) })).rejects.toThrow(/tasks_version_positive_chk/);
    await expect(prisma.task.create({ data: task({ title: "   " }) })).rejects.toThrow(/tasks_title_not_blank_chk/);
    const t = await prisma.task.create({ data: task() });
    await expect(
      prisma.comment.create({ data: { organizationId: acmeId, taskId: t.id, authorId: userId, body: " " } }),
    ).rejects.toThrow(/comments_body_not_blank_chk/);
  });
});

describe("cascades", () => {
  it("deleting a project removes its milestones, tasks, subtasks and comments", async () => {
    const parent = await prisma.task.create({ data: task() });
    await prisma.task.create({ data: task({ parentTaskId: parent.id }) });
    await prisma.comment.create({ data: { organizationId: acmeId, taskId: parent.id, authorId: userId, body: "Hi" } });
    await prisma.milestone.create({ data: { organizationId: acmeId, projectId: acmeProjectId, title: "M" } });

    await prisma.project.delete({ where: { id: acmeProjectId } });

    expect(await prisma.task.count({ where: { projectId: acmeProjectId } })).toBe(0);
    expect(await prisma.comment.count({ where: { organizationId: acmeId } })).toBe(0);
    expect(await prisma.milestone.count({ where: { projectId: acmeProjectId } })).toBe(0);
  });

  it("deleting a milestone keeps its tasks but clears the link (SET NULL)", async () => {
    const milestone = await prisma.milestone.create({ data: { organizationId: acmeId, projectId: acmeProjectId, title: "M" } });
    const t = await prisma.task.create({ data: task({ milestoneId: milestone.id }) });

    await prisma.milestone.delete({ where: { id: milestone.id } });

    expect((await prisma.task.findUnique({ where: { id: t.id } }))!.milestoneId).toBeNull();
  });

  it("deleting an organization removes all of its data and nothing of other organizations", async () => {
    await prisma.task.create({ data: task() });
    await prisma.organization.delete({ where: { id: acmeId } });

    expect(await prisma.project.count({ where: { organizationId: acmeId } })).toBe(0);
    expect(await prisma.task.count({ where: { organizationId: acmeId } })).toBe(0);
    expect(await prisma.project.count({ where: { organizationId: globexId } })).toBe(1);
  });
});
