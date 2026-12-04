import { MembersTable } from "@/components/org/MembersTable";
import { PageHeader } from "@/components/ui/States";
import { requireOrgAccess } from "@/lib/session";

export const metadata = { title: "Members" };

// Owner and project manager only — checked here on the server AND again by the API.
export default async function MembersPage({ params }: PageProps<"/orgs/[orgId]/members">) {
  const { orgId } = await params;
  const { membership } = await requireOrgAccess(orgId, "members");

  return (
    <>
      <PageHeader title="Members" description={`People in ${membership.organizationName}.`} />
      <MembersTable orgId={orgId} />
    </>
  );
}
