import { ProjectsList } from "@/components/projects/ProjectsList";
import { PageHeader } from "@/components/ui/States";
import { requireOrgAccess } from "@/lib/session";
import { canManageProjects } from "@/lib/types";

export const metadata = { title: "Projects" };

export default async function ProjectsPage({ params }: PageProps<"/orgs/[orgId]/projects">) {
  const { orgId } = await params;
  const { membership } = await requireOrgAccess(orgId, "projects");

  return (
    <>
      <PageHeader title="Projects" description={`Projects in ${membership.organizationName}.`} />
      <ProjectsList orgId={orgId} canCreate={canManageProjects(membership.role)} />
    </>
  );
}
