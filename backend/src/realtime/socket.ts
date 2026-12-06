// Real-time updates with Socket.IO.
//   - A socket is authenticated with the same access-token cookie as the REST API.
//   - Every socket joins its own room "user:<id>" (notifications).
//   - A client joins "project:<id>" only after the server checks membership and that the project is in
//     that organization — the same tenant rules as the REST API.
// Events carry ids and the action only; clients refetch through the REST API, which applies permissions.
import type { Server as HttpServer } from "node:http";
import { Server, type Socket } from "socket.io";
import { logger } from "../lib/logger.js";
import { prisma } from "../lib/prisma.js";
import { ACCESS_COOKIE, verifyAccessToken } from "../modules/auth/tokens.js";

let io: Server | undefined;

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function readCookie(header: string | undefined, name: string): string | undefined {
  for (const part of header?.split(";") ?? []) {
    const [key, ...rest] = part.trim().split("=");
    if (key === name) return decodeURIComponent(rest.join("="));
  }
  return undefined;
}

type Ack = (response: { ok: true } | { ok: false; error: string }) => void;

export function attachRealtime(server: HttpServer, allowedOrigins: string[]): Server {
  io = new Server(server, {
    path: "/api/socket.io", // under /api so the Next.js rewrite proxies it like the REST API
    addTrailingSlash: false, // "/api/socket.io?EIO=4…" — Next.js would 308-redirect "/api/socket.io/?…" and break polling
    serveClient: false,
    // Cross-site WebSocket hijacking protection: browsers always send Origin; only our app's origins pass.
    allowRequest: (req, callback) => {
      const origin = req.headers.origin;
      callback(null, !origin || allowedOrigins.includes(origin));
    },
  });

  io.use(async (socket, next) => {
    const token =
      (typeof socket.handshake.auth?.token === "string" ? socket.handshake.auth.token : undefined) ??
      readCookie(socket.handshake.headers.cookie, ACCESS_COOKIE);
    const userId = token ? verifyAccessToken(token) : null;
    if (!userId) return next(new Error("UNAUTHENTICATED"));
    const user = await prisma.user.findUnique({ where: { id: userId }, select: { id: true } });
    if (!user) return next(new Error("UNAUTHENTICATED"));
    socket.data.userId = user.id;
    next();
  });

  io.on("connection", (socket: Socket) => {
    const userId = socket.data.userId as string;
    void socket.join(`user:${userId}`);

    socket.on("project:join", async (input: { orgId?: unknown; projectId?: unknown }, ack?: Ack) => {
      const reply: Ack = typeof ack === "function" ? ack : () => undefined;
      const { orgId, projectId } = input ?? {};
      if (typeof orgId !== "string" || typeof projectId !== "string" || !uuid.test(orgId) || !uuid.test(projectId)) {
        return reply({ ok: false, error: "NOT_FOUND" });
      }
      const [membership, project] = await Promise.all([
        prisma.membership.findUnique({ where: { userId_organizationId: { userId, organizationId: orgId } } }),
        prisma.project.findFirst({ where: { id: projectId, organizationId: orgId }, select: { id: true } }),
      ]);
      // Same answer for "not a member" and "no such project": outsiders learn nothing.
      if (!membership || !project) return reply({ ok: false, error: "NOT_FOUND" });
      await socket.join(`project:${projectId}`);
      reply({ ok: true });
    });

    socket.on("project:leave", (input: { projectId?: unknown }) => {
      if (typeof input?.projectId === "string") void socket.leave(`project:${input.projectId}`);
    });
  });

  logger.info("Realtime (Socket.IO) attached at /api/socket.io");
  return io;
}

/** Emit helpers. They are no-ops when Socket.IO is not attached (tests, or a separate worker process). */
export const realtime = {
  toProject(projectId: string, event: string, payload: Record<string, unknown>) {
    io?.to(`project:${projectId}`).emit(event, payload);
  },
  toUser(userId: string, event: string, payload: Record<string, unknown>) {
    io?.to(`user:${userId}`).emit(event, payload);
  },
  /** After a member is removed: drop their live connections so they stop receiving that org's events. */
  disconnectUser(userId: string) {
    io?.in(`user:${userId}`).disconnectSockets(true);
  },
  async close() {
    await io?.close();
    io = undefined;
  },
};
