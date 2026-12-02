// Platform-administrator area. Server Component: checks the session before anything renders.
import { redirect } from "next/navigation";
import { AppShell } from "@/components/layout/AppShell";
import { getAdminNav } from "@/lib/navigation";
import { requireSession } from "@/lib/session";

export default async function AdminLayout({ children }: LayoutProps<"/admin">) {
  const me = await requireSession();
  if (!me.isPlatformAdmin) redirect("/forbidden");

  return (
    <AppShell userName={me.name} contextLabel="Platform administrator" navItems={getAdminNav()}>
      {children}
    </AppShell>
  );
}
