"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";
import { FormAlert } from "@/components/forms/FormAlert";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/States";
import { apiFetch, errorMessage } from "@/lib/api";
import type { Paginated, Project } from "@/lib/types";

export function ProjectsList({ orgId, canCreate }: { orgId: string; canCreate: boolean }) {
  const queryClient = useQueryClient();
  const [name, setName] = useState("");
  const query = useQuery({
    queryKey: ["orgs", orgId, "projects"],
    queryFn: () => apiFetch<Paginated<Project>>(`/orgs/${orgId}/projects?pageSize=100`),
  });
  const create = useMutation({
    mutationFn: (projectName: string) =>
      apiFetch(`/orgs/${orgId}/projects`, { method: "POST", body: JSON.stringify({ name: projectName }) }),
    onSuccess: () => {
      setName("");
      void queryClient.invalidateQueries({ queryKey: ["orgs", orgId, "projects"] });
    },
  });

  return (
    <div className="space-y-4">
      {canCreate && (
        <form
          className="flex flex-col gap-2 sm:flex-row"
          onSubmit={(e) => {
            e.preventDefault();
            if (name.trim()) create.mutate(name.trim());
          }}
        >
          <label htmlFor="project-name" className="sr-only">New project name</label>
          <input
            id="project-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="New project name"
            className="flex-1 rounded-md border border-slate-300 px-3 py-2 text-sm"
          />
          <button type="submit" disabled={create.isPending} className="rounded-md bg-indigo-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-60">
            {create.isPending ? "Creating…" : "Create project"}
          </button>
        </form>
      )}
      <FormAlert message={create.isError ? errorMessage(create.error) : null} />

      {query.isPending && <LoadingState label="Loading projects…" />}
      {query.isError && <ErrorState message={errorMessage(query.error)} onRetry={() => query.refetch()} />}
      {query.data && query.data.data.length === 0 && <EmptyState title="No projects yet" />}
      {query.data && query.data.data.length > 0 && (
        <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200 bg-white">
          {query.data.data.map((p) => (
            <li key={p.id}>
              <Link href={`/orgs/${orgId}/projects/${p.id}`} className="flex items-center justify-between px-4 py-3 hover:bg-slate-50">
                <span className="font-medium">{p.name}</span>
                <span className="text-sm text-slate-500">
                  {p.taskCount ?? 0} tasks · {p.status.toLowerCase().replace("_", " ")}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
