import { EmptyState, PageHeader } from "@/components/ui/States";
import { requireOrgAccess } from "@/lib/session";

export const metadata = { title: "Audit log" };

// Owner and auditor only. Placeholder until audit events are recorded (Assessment 04).
export default async function AuditPage({ params }: PageProps<"/orgs/[orgId]/audit">) {
  const { orgId } = await params;
  await requireOrgAccess(orgId, "audit");

  return (
    <>
      <PageHeader title="Audit log" description="Security-relevant actions in this organization." />
      <EmptyState title="No audit events yet" description="Audit events are recorded from a later milestone." />
    </>
  );
}
