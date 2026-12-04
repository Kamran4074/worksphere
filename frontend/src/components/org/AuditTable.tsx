"use client";

import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/States";
import { apiFetch, errorMessage } from "@/lib/api";
import type { Paginated } from "@/lib/types";

interface AuditRow {
  id: string;
  action: string;
  targetType: string | null;
  targetId: string | null;
  ip: string | null;
  metadata: Record<string, unknown> | null;
  createdAt: string;
  actor: { id: string; name: string; email: string } | null;
}

const PAGE_SIZE = 20;

/** Security audit events of the organization (owners and auditors; enforced by the API). */
export function AuditTable({ orgId }: { orgId: string }) {
  const [page, setPage] = useState(1);
  const query = useQuery({
    queryKey: ["orgs", orgId, "audit-events", page],
    queryFn: () => apiFetch<Paginated<AuditRow>>(`/orgs/${orgId}/audit-events?page=${page}&pageSize=${PAGE_SIZE}`),
  });

  if (query.isPending) return <LoadingState label="Loading audit events…" />;
  if (query.isError) return <ErrorState message={errorMessage(query.error)} onRetry={() => query.refetch()} />;

  const { data, meta } = query.data;
  if (data.length === 0) return <EmptyState title="No audit events yet" />;
  const lastPage = Math.max(1, Math.ceil(meta.total / meta.pageSize));

  return (
    <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
      <table className="min-w-full divide-y divide-slate-200 text-sm">
        <caption className="sr-only">Audit events</caption>
        <thead className="bg-slate-50 text-left text-slate-600">
          <tr>
            <th scope="col" className="px-4 py-3 font-medium">When</th>
            <th scope="col" className="px-4 py-3 font-medium">Action</th>
            <th scope="col" className="px-4 py-3 font-medium">By</th>
            <th scope="col" className="px-4 py-3 font-medium">Details</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {data.map((e) => (
            <tr key={e.id}>
              <td className="whitespace-nowrap px-4 py-3 text-slate-600">{new Date(e.createdAt).toLocaleString()}</td>
              <td className="px-4 py-3 font-mono text-xs">{e.action}</td>
              <td className="px-4 py-3">{e.actor?.name ?? "—"}</td>
              <td className="max-w-md truncate px-4 py-3 font-mono text-xs text-slate-600" title={JSON.stringify(e.metadata)}>
                {e.metadata ? JSON.stringify(e.metadata) : "—"}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="flex items-center justify-between border-t border-slate-200 px-4 py-3 text-sm">
        <span className="text-slate-600">
          Page {meta.page} of {lastPage} · {meta.total} events
        </span>
        <div className="flex gap-2">
          <button type="button" onClick={() => setPage((p) => p - 1)} disabled={page <= 1} className="rounded-md border border-slate-300 px-3 py-1 disabled:opacity-50">
            Previous
          </button>
          <button type="button" onClick={() => setPage((p) => p + 1)} disabled={page >= lastPage} className="rounded-md border border-slate-300 px-3 py-1 disabled:opacity-50">
            Next
          </button>
        </div>
      </div>
    </div>
  );
}
