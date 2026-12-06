"use client";

import { TaskAttachments } from "./TaskAttachments";
import { STATUS_LABELS, STATUS_TRANSITIONS, type Task, type TaskStatus } from "@/lib/types";

interface TaskRowProps {
  orgId: string;
  projectId: string;
  task: Task;
  editable: boolean;
  saving: boolean;
  onStatusChange: (task: Task, status: TaskStatus) => void;
}

export function TaskRow({ orgId, projectId, task, editable, saving, onStatusChange }: TaskRowProps) {
  const options: TaskStatus[] = [task.status, ...STATUS_TRANSITIONS[task.status]];
  return (
    <tr>
      <td className="px-4 py-3 font-medium">{task.title}</td>
      <td className="px-4 py-3">
        {editable ? (
          <select
            aria-label={`Status of ${task.title}`}
            value={task.status}
            disabled={saving}
            onChange={(e) => onStatusChange(task, e.target.value as TaskStatus)}
            className="rounded-md border border-slate-300 px-2 py-1 text-sm"
          >
            {options.map((s) => (
              <option key={s} value={s}>{STATUS_LABELS[s]}</option>
            ))}
          </select>
        ) : (
          STATUS_LABELS[task.status]
        )}
      </td>
      <td className="px-4 py-3 text-slate-600">{task.assignee?.name ?? "Unassigned"}</td>
      <td className="px-4 py-3 text-slate-600">{task.dueDate ? task.dueDate.slice(0, 10) : "—"}</td>
      <td className="px-4 py-3">
        <TaskAttachments orgId={orgId} projectId={projectId} taskId={task.id} taskTitle={task.title} canUpload={editable} />
      </td>
      <td className="px-4 py-3 text-xs text-slate-400">v{task.version}</td>
    </tr>
  );
}
