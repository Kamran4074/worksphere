import { AuditTable } from "@/components/org/AuditTable";
import { PageHeader } from "@/components/ui/States";
import { requireOrgAccess } from "@/lib/session";

export const metadata = { title: "Audit log" };

// Owner and auditor only — checked here on the server AND by the API (permission "audit:read").
export default async function AuditPage({ params }: PageProps<"/orgs/[orgId]/audit">) {
  const { orgId } = await params;
  await requireOrgAccess(orgId, "audit");

  return (
    <>
      <PageHeader title="Audit log" description="Security-relevant events: sign-ins, role changes, invitations, denied access." />
      <AuditTable orgId={orgId} />
    </>
  );
}
