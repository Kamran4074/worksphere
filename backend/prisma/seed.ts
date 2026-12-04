// Synthetic demo data. Safe to run many times (upserts). Never put real people's data here.
import bcrypt from "bcryptjs";
import type { MembershipRole } from "../src/generated/prisma/enums.js";
import { prisma } from "../src/lib/prisma.js";

export const SEED_PASSWORD = "Password123!";

const orgs = [
  { slug: "acme", name: "Acme Corp" },
  { slug: "globex", name: "Globex Inc" },
];

const users: { email: string; name: string; isPlatformAdmin?: boolean; memberships: [string, MembershipRole][] }[] = [
  { email: "admin@worksphere.test", name: "Platform Admin", isPlatformAdmin: true, memberships: [] },
  { email: "owner@acme.test", name: "Olivia Owner", memberships: [["acme", "OWNER"]] },
  { email: "pm@acme.test", name: "Paul Manager", memberships: [["acme", "PROJECT_MANAGER"]] },
  { email: "member@acme.test", name: "Maya Member", memberships: [["acme", "MEMBER"]] },
  { email: "auditor@acme.test", name: "Arjun Auditor", memberships: [["acme", "AUDITOR"]] },
  { email: "owner@globex.test", name: "Gita Owner", memberships: [["globex", "OWNER"]] },
  // Belongs to two organizations with different roles — demonstrates the org switcher.
  { email: "multi@worksphere.test", name: "Sam Multi", memberships: [["acme", "MEMBER"], ["globex", "PROJECT_MANAGER"]] },
];

async function main() {
  const passwordHash = await bcrypt.hash(SEED_PASSWORD, 10);

  const orgIds = new Map<string, string>();
  for (const org of orgs) {
    const row = await prisma.organization.upsert({ where: { slug: org.slug }, update: {}, create: org });
    orgIds.set(org.slug, row.id);
  }

  for (const u of users) {
    const user = await prisma.user.upsert({
      where: { email: u.email },
      update: {},
      create: { email: u.email, name: u.name, passwordHash, isPlatformAdmin: u.isPlatformAdmin ?? false },
    });
    for (const [slug, role] of u.memberships) {
      const organizationId = orgIds.get(slug)!;
      await prisma.membership.upsert({
        where: { userId_organizationId: { userId: user.id, organizationId } },
        update: { role },
        create: { userId: user.id, organizationId, role },
      });
    }
  }

  await seedProjects(orgIds.get("acme")!);

  console.log(`Seeded ${orgs.length} organizations and ${users.length} users (password: ${SEED_PASSWORD}).`);
}

/** Demo projects/tasks for Acme. Skipped if they already exist, so re-running the seed is safe. */
async function seedProjects(acmeId: string) {
  const existing = await prisma.project.findFirst({ where: { organizationId: acmeId, name: "Website relaunch" } });
  if (existing) return;

  const byEmail = async (email: string) => (await prisma.user.findUniqueOrThrow({ where: { email } })).id;
  const pm = await byEmail("pm@acme.test");
  const member = await byEmail("member@acme.test");
  const multi = await byEmail("multi@worksphere.test");

  const project = await prisma.project.create({
    data: {
      organizationId: acmeId,
      name: "Website relaunch",
      description: "New marketing site and customer portal",
      createdById: pm,
      startDate: new Date("2026-12-01"),
      dueDate: new Date("2027-02-28"),
    },
  });
  const milestone = await prisma.milestone.create({
    data: { organizationId: acmeId, projectId: project.id, title: "Beta launch", dueDate: new Date("2027-01-31") },
  });

  const tasks: { title: string; status: "TODO" | "IN_PROGRESS" | "IN_REVIEW" | "DONE"; assigneeId: string | null; priority: "LOW" | "MEDIUM" | "HIGH" | "URGENT"; dueDate: string }[] = [
    { title: "Design new landing page", status: "DONE", assigneeId: member, priority: "HIGH", dueDate: "2026-12-10" },
    { title: "Build login flow", status: "IN_PROGRESS", assigneeId: member, priority: "HIGH", dueDate: "2026-12-20" },
    { title: "Write API documentation", status: "TODO", assigneeId: multi, priority: "MEDIUM", dueDate: "2027-01-10" },
    { title: "Set up analytics", status: "IN_REVIEW", assigneeId: pm, priority: "LOW", dueDate: "2027-01-05" },
    { title: "Accessibility audit", status: "TODO", assigneeId: null, priority: "URGENT", dueDate: "2027-01-20" },
  ];
  for (const t of tasks) {
    const task = await prisma.task.create({
      data: {
        organizationId: acmeId,
        projectId: project.id,
        milestoneId: milestone.id,
        createdById: pm,
        title: t.title,
        status: t.status,
        priority: t.priority,
        assigneeId: t.assigneeId,
        dueDate: new Date(t.dueDate),
        completedAt: t.status === "DONE" ? new Date("2026-12-09") : null,
      },
    });
    await prisma.activityLog.create({
      data: { organizationId: acmeId, actorId: pm, entityType: "task", entityId: task.id, action: "task.created", changes: { title: t.title } },
    });
  }

  await prisma.project.create({
    data: { organizationId: acmeId, name: "Internal tooling", status: "ON_HOLD", createdById: pm },
  });
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
