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

  console.log(`Seeded ${orgs.length} organizations and ${users.length} users (password: ${SEED_PASSWORD}).`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
