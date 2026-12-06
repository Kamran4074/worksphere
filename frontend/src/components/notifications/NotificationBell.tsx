"use client";

// Unread count + latest notifications for this organization. New ones arrive live over Socket.IO.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { apiFetch } from "@/lib/api";
import { useNotificationsLive } from "@/lib/live";
import type { AppNotification, PageMeta } from "@/lib/types";

export function NotificationBell({ orgId }: { orgId: string }) {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  useNotificationsLive(orgId);

  const key = ["orgs", orgId, "notifications"];
  const query = useQuery({
    queryKey: key,
    queryFn: () => apiFetch<{ data: AppNotification[]; meta: PageMeta & { unread: number } }>(`/orgs/${orgId}/notifications?pageSize=10`),
  });
  const readAll = useMutation({
    mutationFn: () => apiFetch(`/orgs/${orgId}/notifications/read-all`, { method: "POST" }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: key }),
  });

  const unread = query.data?.meta.unread ?? 0;

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-controls="notifications-panel"
        className="flex w-full items-center justify-between rounded-md border border-slate-300 px-3 py-2 text-sm"
      >
        <span>Notifications</span>
        {unread > 0 && (
          <span className="rounded-full bg-indigo-600 px-2 text-xs font-semibold text-white" aria-label={`${unread} unread`}>
            {unread}
          </span>
        )}
      </button>
      {open && (
        <div id="notifications-panel" className="mt-2 rounded-md border border-slate-200 bg-white text-sm shadow-sm">
          {query.data?.data.length ? (
            <ul className="max-h-72 divide-y divide-slate-100 overflow-y-auto">
              {query.data.data.map((n) => (
                <li key={n.id} className={`px-3 py-2 ${n.readAt ? "text-slate-500" : "font-medium"}`}>
                  {n.title}
                  <span className="block text-xs font-normal text-slate-400">{new Date(n.createdAt).toLocaleString()}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="px-3 py-3 text-slate-500">No notifications yet.</p>
          )}
          {unread > 0 && (
            <button type="button" onClick={() => readAll.mutate()} className="w-full border-t border-slate-100 px-3 py-2 text-left text-indigo-700">
              Mark all as read
            </button>
          )}
        </div>
      )}
    </div>
  );
}
