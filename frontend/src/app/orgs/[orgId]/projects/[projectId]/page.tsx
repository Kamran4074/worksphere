import { ProjectBoard } from "@/components/projects/ProjectBoard";
import { requireOrgAccess } from "@/lib/session";

export const metadata = { title: "Project" };

// The membership check runs on the server; the API checks again that the project is in this organization.
export default async function ProjectPage({ params }: PageProps<"/orgs/[orgId]/projects/[projectId]">) {
  const { orgId, projectId } = await params;
  const { membership } = await requireOrgAccess(orgId, "projects");
  return <ProjectBoard orgId={orgId} projectId={projectId} role={membership.role} />;
}
