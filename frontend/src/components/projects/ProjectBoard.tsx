"use client";

// One project's tasks, updated live. Changing a status sends the version the user saw; if someone else
// changed the task first, the API answers 409 and we show the latest version instead of overwriting it.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { FormAlert } from "@/components/forms/FormAlert";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/States";
import { ApiError, apiFetch, errorMessage } from "@/lib/api";
import { useProjectLive } from "@/lib/live";
import { type Paginated, type Project, type Role, type Task, type TaskStatus, canEditTasks, canReadAnalytics } from "@/lib/types";
import { AnalyticsPanel } from "./AnalyticsPanel";
import { TaskRow } from "./TaskRow";

export function ProjectBoard({ orgId, projectId, role }: { orgId: string; projectId: string; role: Role }) {
  const queryClient = useQueryClient();
  const { connected } = useProjectLive(orgId, projectId);
  const [notice, setNotice] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const tasksKey = ["orgs", orgId, "projects", projectId, "tasks"];

  const project = useQuery({
    queryKey: ["orgs", orgId, "projects", projectId],
    queryFn: () => apiFetch<{ data: Project }>(`/orgs/${orgId}/projects/${projectId}`),
  });
  const tasks = useQuery({
    queryKey: tasksKey,
    queryFn: () => apiFetch<Paginated<Task>>(`/orgs/${orgId}/projects/${projectId}/tasks?pageSize=100`),
  });

  const refresh = () => queryClient.invalidateQueries({ queryKey: ["orgs", orgId, "projects", projectId] });

  const changeStatus = useMutation({
    mutationFn: ({ task, status }: { task: Task; status: TaskStatus }) =>
      apiFetch(`/orgs/${orgId}/tasks/${task.id}`, { method: "PATCH", body: JSON.stringify({ version: task.version, status }) }),
    onMutate: () => setNotice(null),
    onError: (err) => {
      setNotice(
        err instanceof ApiError && err.status === 409
          ? "Someone else changed this task a moment ago. The latest version is shown — apply your change again if it is still needed."
          : errorMessage(err),
      );
      void refresh();
    },
    onSuccess: () => void refresh(),
  });

  const createTask = useMutation({
    mutationFn: (taskTitle: string) =>
      apiFetch(`/orgs/${orgId}/projects/${projectId}/tasks`, { method: "POST", body: JSON.stringify({ title: taskTitle }) }),
    onSuccess: () => {
      setTitle("");
      void refresh();
    },
  });

  if (project.isPending || tasks.isPending) return <LoadingState label="Loading project…" />;
  if (project.isError) return <ErrorState message={errorMessage(project.error)} />;
  if (tasks.isError) return <ErrorState message={errorMessage(tasks.error)} onRetry={() => tasks.refetch()} />;

  const editable = canEditTasks(role);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-semibold">{project.data.data.name}</h1>
        <span className={`text-xs font-medium ${connected ? "text-emerald-700" : "text-slate-400"}`} aria-live="polite">
          {connected ? "● Live" : "○ Offline: refresh to see changes"}
        </span>
      </div>

      {canReadAnalytics(role) && <AnalyticsPanel orgId={orgId} projectId={projectId} />}

      {notice && (
        <div role="alert" className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-800">
          {notice}
        </div>
      )}

      {editable && (
        <form
          className="flex flex-col gap-2 sm:flex-row"
          onSubmit={(e) => {
            e.preventDefault();
            if (title.trim()) createTask.mutate(title.trim());
          }}
        >
          <label htmlFor="task-title" className="sr-only">New task title</label>
          <input id="task-title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="New task title" className="flex-1 rounded-md border border-slate-300 px-3 py-2 text-sm" />
          <button type="submit" disabled={createTask.isPending} className="rounded-md bg-indigo-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-60">
            Add task
          </button>
        </form>
      )}
      <FormAlert message={createTask.isError ? errorMessage(createTask.error) : null} />

      {tasks.data.data.length === 0 ? (
        <EmptyState title="No tasks yet" />
      ) : (
        <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
          <table className="min-w-full divide-y divide-slate-200 text-sm">
            <caption className="sr-only">Tasks in this project</caption>
            <thead className="bg-slate-50 text-left text-slate-600">
              <tr>
                <th scope="col" className="px-4 py-3 font-medium">Task</th>
                <th scope="col" className="px-4 py-3 font-medium">Status</th>
                <th scope="col" className="px-4 py-3 font-medium">Assignee</th>
                <th scope="col" className="px-4 py-3 font-medium">Due</th>
                <th scope="col" className="px-4 py-3 font-medium">Files</th>
                <th scope="col" className="px-4 py-3 font-medium">Version</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {tasks.data.data.map((task) => (
                <TaskRow
                  key={task.id}
                  orgId={orgId}
                  projectId={projectId}
                  task={task}
                  editable={editable}
                  saving={changeStatus.isPending && changeStatus.variables?.task.id === task.id}
                  onStatusChange={(t, status) => changeStatus.mutate({ task: t, status })}
                />
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
