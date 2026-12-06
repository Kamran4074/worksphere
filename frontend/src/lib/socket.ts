"use client";

// One Socket.IO connection per browser tab. It goes through the same /api path as REST calls
// (Next.js forwards it to Express), so the httpOnly session cookie authenticates it.
import { type Socket, io } from "socket.io-client";
import { refreshSession } from "./api";

let socket: Socket | undefined;

export function getSocket(): Socket {
  if (socket) return socket;
  // addTrailingSlash: false — Next.js redirects "/api/socket.io/" (trailing slash), which breaks the proxied handshake.
  socket = io({ path: "/api/socket.io", addTrailingSlash: false, withCredentials: true });

  // Access token expired (15 min): refresh it once, then reconnect.
  socket.on("connect_error", async (err) => {
    if (err.message === "UNAUTHENTICATED" && (await refreshSession())) socket?.connect();
  });
  // The server dropped us (e.g. we were removed from an organization): reconnect with a fresh check.
  socket.on("disconnect", (reason) => {
    if (reason === "io server disconnect") setTimeout(() => socket?.connect(), 1000);
  });
  return socket;
}
