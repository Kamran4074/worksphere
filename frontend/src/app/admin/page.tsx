import { OrganizationsTable } from "@/components/admin/OrganizationsTable";
import { PageHeader } from "@/components/ui/States";

export const metadata = { title: "Organizations" };

export default function AdminHomePage() {
  return (
    <>
      <PageHeader title="Organizations" description="Every organization on the platform." />
      <OrganizationsTable />
    </>
  );
}
