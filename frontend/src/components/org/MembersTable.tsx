"use client";

import { useQuery } from "@tanstack/react-query";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/States";
import { apiFetch, errorMessage } from "@/lib/api";
import { ROLE_LABELS, type Paginated, type Role } from "@/lib/types";

interface MemberRow {
  membershipId: string;
  userId: string;
  name: string;
  email: string;
  role: Role;
  joinedAt: string;
}

export function MembersTable({ orgId }: { orgId: string }) {
  const query = useQuery({
    queryKey: ["orgs", orgId, "members"],
    queryFn: () => apiFetch<Paginated<MemberRow>>(`/orgs/${orgId}/members?pageSize=100`),
  });

  if (query.isPending) return <LoadingState label="Loading members…" />;
  if (query.isError) return <ErrorState message={errorMessage(query.error)} onRetry={() => query.refetch()} />;
  if (query.data.data.length === 0) return <EmptyState title="No members yet" />;

  return (
    <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
      <table className="min-w-full divide-y divide-slate-200 text-sm">
        <caption className="sr-only">Organization members</caption>
        <thead className="bg-slate-50 text-left text-slate-600">
          <tr>
            <th scope="col" className="px-4 py-3 font-medium">Name</th>
            <th scope="col" className="px-4 py-3 font-medium">Email</th>
            <th scope="col" className="px-4 py-3 font-medium">Role</th>
            <th scope="col" className="px-4 py-3 font-medium">Joined</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {query.data.data.map((m) => (
            <tr key={m.membershipId}>
              <td className="px-4 py-3 font-medium">{m.name}</td>
              <td className="px-4 py-3 text-slate-600">{m.email}</td>
              <td className="px-4 py-3">{ROLE_LABELS[m.role]}</td>
              <td className="px-4 py-3 text-slate-600">{new Date(m.joinedAt).toLocaleDateString()}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
