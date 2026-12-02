// Role-specific dashboard: each role sees what it is responsible for.
import Link from "next/link";
import { PageHeader } from "@/components/ui/States";
import { getOrgNav } from "@/lib/navigation";
import { requireOrgAccess } from "@/lib/session";
import { ROLE_LABELS, type Role } from "@/lib/types";

export const metadata = { title: "Dashboard" };

const ROLE_FOCUS: Record<Role, string[]> = {
  OWNER: ["Manage members, teams and invitations", "Oversee every project", "Review the audit log"],
  PROJECT_MANAGER: ["Plan projects and milestones", "Assign and track tasks", "Watch team workload"],
  MEMBER: ["Work on your assigned tasks", "Comment and collaborate", "Keep task status up to date"],
  AUDITOR: ["Read-only access to projects", "Review the audit log", "No changes can be made"],
};

export default async function DashboardPage({ params }: PageProps<"/orgs/[orgId]/dashboard">) {
  const { orgId } = await params;
  const { me, membership } = await requireOrgAccess(orgId, "dashboard");
  const links = getOrgNav(orgId, membership.role).filter((item) => !item.href.endsWith("/dashboard"));

  return (
    <>
      <PageHeader
        title={`Welcome, ${me.name}`}
        description={`You are signed in as ${ROLE_LABELS[membership.role]} of ${membership.organizationName}.`}
      />
      <div className="grid gap-4 md:grid-cols-2">
        <section className="rounded-lg border border-slate-200 bg-white p-5" aria-labelledby="focus-heading">
          <h2 id="focus-heading" className="font-semibold">Your focus</h2>
          <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-slate-700">
            {ROLE_FOCUS[membership.role].map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </section>
        <section className="rounded-lg border border-slate-200 bg-white p-5" aria-labelledby="links-heading">
          <h2 id="links-heading" className="font-semibold">Quick links</h2>
          <ul className="mt-3 space-y-2 text-sm">
            {links.map((item) => (
              <li key={item.href}>
                <Link href={item.href} className="font-medium text-indigo-700 hover:underline">
                  {item.label}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </>
  );
}
