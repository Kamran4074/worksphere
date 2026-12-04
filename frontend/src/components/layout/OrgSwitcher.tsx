"use client";

import { useRouter } from "next/navigation";
import type { Membership } from "@/lib/types";

/** Lets a user who belongs to several organizations switch between them. */
export function OrgSwitcher({ memberships, currentOrgId }: { memberships: Membership[]; currentOrgId: string }) {
  const router = useRouter();
  if (memberships.length < 2) return null;

  return (
    <div>
      <label htmlFor="org-switcher" className="block text-xs font-medium uppercase tracking-wide text-slate-500">
        Organization
      </label>
      <select
        id="org-switcher"
        value={currentOrgId}
        onChange={(e) => router.push(`/orgs/${e.target.value}/dashboard`)}
        className="mt-1 block w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 text-sm"
      >
        {memberships.map((m) => (
          <option key={m.organizationId} value={m.organizationId}>
            {m.organizationName}
          </option>
        ))}
      </select>
    </div>
  );
}
