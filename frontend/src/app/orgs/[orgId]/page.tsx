import { redirect } from "next/navigation";

export default async function OrgIndexPage({ params }: PageProps<"/orgs/[orgId]">) {
  const { orgId } = await params;
  redirect(`/orgs/${orgId}/dashboard`);
}
