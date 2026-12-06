// Organization area. The navigation depends on the user's role in THIS organization.
// Server Component: the membership check runs on the server before any HTML is sent.
import { AppShell } from "@/components/layout/AppShell";
import { OrgSwitcher } from "@/components/layout/OrgSwitcher";
import { NotificationBell } from "@/components/notifications/NotificationBell";
import { getOrgNav } from "@/lib/navigation";
import { requireOrgAccess } from "@/lib/session";
import { ROLE_LABELS } from "@/lib/types";

export default async function OrgLayout({ children, params }: LayoutProps<"/orgs/[orgId]">) {
  const { orgId } = await params;
  const { me, membership } = await requireOrgAccess(orgId);

  return (
    <AppShell
      userName={me.name}
      contextLabel={`${ROLE_LABELS[membership.role]} · ${membership.organizationName}`}
      navItems={getOrgNav(orgId, membership.role)}
      sidebarTop={
        <>
          <OrgSwitcher memberships={me.memberships} currentOrgId={orgId} />
          <NotificationBell orgId={orgId} />
        </>
      }
    >
      {children}
    </AppShell>
  );
}
