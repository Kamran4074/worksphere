"use client";

// Files on a task. The browser uploads straight to object storage with a short-lived presigned URL:
//   1. ask the API for an upload URL (it validates name, size and type)
//   2. PUT the file to that URL (size and type are part of the signature)
//   3. tell the API the upload is complete (it checks the stored object)
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { apiFetch, errorMessage } from "@/lib/api";
import type { Attachment } from "@/lib/types";

interface UploadTicket {
  attachment: { id: string };
  upload: { method: "PUT"; url: string; headers: Record<string, string> };
}

const formatSize = (bytes: number) => (bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`);

export function TaskAttachments({ orgId, projectId, taskId, taskTitle, canUpload }: { orgId: string; projectId: string; taskId: string; taskTitle: string; canUpload: boolean }) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const queryClient = useQueryClient();
  // Under the project's key, so a live "activity" event for this project refetches it too.
  const queryKey = ["orgs", orgId, "projects", projectId, "attachments", taskId];

  const list = useQuery({
    queryKey,
    queryFn: () => apiFetch<{ data: Attachment[] }>(`/orgs/${orgId}/tasks/${taskId}/attachments`),
    enabled: open,
  });

  const upload = useMutation({
    mutationFn: async (file: File) => {
      const { data } = await apiFetch<{ data: UploadTicket }>(`/orgs/${orgId}/tasks/${taskId}/attachments`, {
        method: "POST",
        body: JSON.stringify({ fileName: file.name, size: file.size, mimeType: file.type }),
      });
      const stored = await fetch(data.upload.url, { method: data.upload.method, headers: data.upload.headers, body: file });
      if (!stored.ok) throw new Error("STORAGE");
      await apiFetch(`/orgs/${orgId}/attachments/${data.attachment.id}/complete`, { method: "POST" });
    },
    onMutate: () => setError(null),
    onError: (err) => setError(err instanceof Error && err.message === "STORAGE" ? "The upload failed. Please try again." : errorMessage(err)),
    onSettled: () => {
      if (input.current) input.current.value = "";
      return queryClient.invalidateQueries({ queryKey });
    },
  });

  async function download(id: string) {
    try {
      const { data } = await apiFetch<{ data: { url: string } }>(`/orgs/${orgId}/attachments/${id}/download`);
      window.location.assign(data.url); // presigned, valid for 5 minutes, forces a download
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  return (
    <details onToggle={(e) => setOpen(e.currentTarget.open)} className="text-sm">
      <summary className="cursor-pointer text-indigo-700">Files</summary>
      <div className="mt-2 space-y-2">
        {list.isLoading && <p className="text-slate-500">Loading…</p>}
        {list.data?.data.length === 0 && <p className="text-slate-500">No files yet.</p>}
        <ul className="space-y-1">
          {list.data?.data.map((a) => (
            <li key={a.id}>
              <button type="button" onClick={() => download(a.id)} className="text-indigo-700 underline">
                {a.fileName}
              </button>{" "}
              <span className="text-xs text-slate-500">{formatSize(a.size)} · {a.uploader.name}</span>
            </li>
          ))}
        </ul>
        {canUpload && (
          <div>
            <label htmlFor={`file-${taskId}`} className="sr-only">Attach a file to {taskTitle}</label>
            <input
              ref={input}
              id={`file-${taskId}`}
              type="file"
              disabled={upload.isPending}
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) upload.mutate(file);
              }}
              className="text-xs"
            />
            {upload.isPending && <p className="text-xs text-slate-500">Uploading…</p>}
          </div>
        )}
        {error && <p role="alert" className="text-xs text-red-700">{error}</p>}
      </div>
    </details>
  );
}
