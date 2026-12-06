"use client";

// React hooks that turn server push events into TanStack Query refetches.
// Events only say WHAT changed (ids); the data itself is always re-read through the REST API,
// which applies all permission checks.
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { getSocket } from "./socket";

/** Joins the project's room while the page is open; refetches the project's data on every change. */
export function useProjectLive(orgId: string, projectId: string): { connected: boolean } {
  const queryClient = useQueryClient();
  const [connected, setConnected] = useState(false);

  useEffect(() => {
    const socket = getSocket();
    const join = () => {
      socket.emit("project:join", { orgId, projectId }, (res: { ok: boolean }) => setConnected(res.ok));
    };
    const onActivity = (event: { projectId: string }) => {
      if (event.projectId !== projectId) return;
      void queryClient.invalidateQueries({ queryKey: ["orgs", orgId, "projects", projectId] });
    };
    const onDisconnect = () => setConnected(false);

    socket.on("connect", join); // also re-joins after a reconnect
    socket.on("activity", onActivity);
    socket.on("disconnect", onDisconnect);
    if (socket.connected) join();

    return () => {
      socket.emit("project:leave", { projectId });
      socket.off("connect", join);
      socket.off("activity", onActivity);
      socket.off("disconnect", onDisconnect);
    };
  }, [orgId, projectId, queryClient]);

  return { connected };
}

/** Refetches the notification list when a new notification for this organization arrives. */
export function useNotificationsLive(orgId: string) {
  const queryClient = useQueryClient();
  useEffect(() => {
    const socket = getSocket();
    const onNotification = (n: { organizationId: string }) => {
      if (n.organizationId === orgId) void queryClient.invalidateQueries({ queryKey: ["orgs", orgId, "notifications"] });
    };
    socket.on("notification", onNotification);
    return () => {
      socket.off("notification", onNotification);
    };
  }, [orgId, queryClient]);
}
