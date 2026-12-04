import { EmptyState, PageHeader } from "@/components/ui/States";
import { requireOrgAccess } from "@/lib/session";

export const metadata = { title: "Projects" };

// Placeholder until the Projects API exists (Assessment 02). Listed in Known limitations.
export default async function ProjectsPage({ params }: PageProps<"/orgs/[orgId]/projects">) {
  const { orgId } = await params;
  await requireOrgAccess(orgId, "projects");

  return (
    <>
      <PageHeader title="Projects" />
      <EmptyState title="No projects yet" description="Project management is added in the next milestone." />
    </>
  );
}
