// Entry point after login: send each user to the right home for their role.
import { redirect } from "next/navigation";
import { requireSession } from "@/lib/session";

export default async function HomePage() {
  const me = await requireSession();

  if (me.isPlatformAdmin) redirect("/admin");
  const first = me.memberships[0];
  if (first) redirect(`/orgs/${first.organizationId}/dashboard`);

  return (
    <main className="mx-auto max-w-lg p-8 text-center">
      <h1 className="text-xl font-semibold">No organization yet</h1>
      <p className="mt-2 text-slate-600">
        You are not a member of any organization. Ask an organization owner to invite you.
      </p>
    </main>
  );
}
