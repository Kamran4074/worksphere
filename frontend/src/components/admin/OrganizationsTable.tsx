"use client";

import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/States";
import { apiFetch, errorMessage } from "@/lib/api";
import type { Paginated } from "@/lib/types";

interface OrgRow {
  id: string;
  name: string;
  slug: string;
  memberCount: number;
  createdAt: string;
}

const PAGE_SIZE = 10;

export function OrganizationsTable() {
  const [page, setPage] = useState(1);
  const query = useQuery({
    queryKey: ["admin", "organizations", page],
    queryFn: () => apiFetch<Paginated<OrgRow>>(`/admin/organizations?page=${page}&pageSize=${PAGE_SIZE}`),
  });

  if (query.isPending) return <LoadingState label="Loading organizations…" />;
  if (query.isError) return <ErrorState message={errorMessage(query.error)} onRetry={() => query.refetch()} />;

  const { data, meta } = query.data;
  if (data.length === 0) return <EmptyState title="No organizations yet" />;

  const lastPage = Math.max(1, Math.ceil(meta.total / meta.pageSize));

  return (
    <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
      <table className="min-w-full divide-y divide-slate-200 text-sm">
        <caption className="sr-only">Organizations</caption>
        <thead className="bg-slate-50 text-left text-slate-600">
          <tr>
            <th scope="col" className="px-4 py-3 font-medium">Name</th>
            <th scope="col" className="px-4 py-3 font-medium">Slug</th>
            <th scope="col" className="px-4 py-3 font-medium">Members</th>
            <th scope="col" className="px-4 py-3 font-medium">Created</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {data.map((org) => (
            <tr key={org.id}>
              <td className="px-4 py-3 font-medium">{org.name}</td>
              <td className="px-4 py-3 text-slate-600">{org.slug}</td>
              <td className="px-4 py-3">{org.memberCount}</td>
              <td className="px-4 py-3 text-slate-600">{new Date(org.createdAt).toLocaleDateString()}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="flex items-center justify-between border-t border-slate-200 px-4 py-3 text-sm">
        <span className="text-slate-600">
          Page {meta.page} of {lastPage} · {meta.total} total
        </span>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => setPage((p) => p - 1)}
            disabled={page <= 1}
            className="rounded-md border border-slate-300 px-3 py-1 disabled:opacity-50"
          >
            Previous
          </button>
          <button
            type="button"
            onClick={() => setPage((p) => p + 1)}
            disabled={page >= lastPage}
            className="rounded-md border border-slate-300 px-3 py-1 disabled:opacity-50"
          >
            Next
          </button>
        </div>
      </div>
    </div>
  );
}
