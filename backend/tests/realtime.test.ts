// Assessment 07: Socket.IO — authentication, origin check, tenant-checked rooms, live events.
import { type Server, createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { type Socket, io as connect } from "socket.io-client";
import request from "supertest";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { processActivity } from "../src/jobs/processors/notifications.js";
import { prisma } from "../src/lib/prisma.js";
import { attachRealtime, realtime } from "../src/realtime/socket.js";
import { type Tenants, accessTokenFor, app, setupTenants, waitFor } from "./helpers.js";

let server: Server;
let url: string;
let t: Tenants;
let projectId: string;
const sockets: Socket[] = [];

beforeAll(async () => {
  server = createServer(app);
  attachRealtime(server, ["http://localhost:3000"]);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  await realtime.close();
  server.close();
  await prisma.$disconnect();
});

beforeEach(async () => {
  t = await setupTenants();
  projectId = (await t.agents.pm.post(`${t.base}/projects`).send({ name: "Website" })).body.data.id;
});

afterEach(() => {
  for (const s of sockets.splice(0)) s.disconnect();
});

function open(options: { cookie?: string; origin?: string } = {}): Socket {
  const socket = connect(url, {
    path: "/api/socket.io",
    transports: ["websocket"],
    reconnection: false,
    extraHeaders: {
      ...(options.cookie && { cookie: options.cookie }),
      ...(options.origin && { origin: options.origin }),
    },
  });
  sockets.push(socket);
  return socket;
}

async function connectAs(email: string) {
  const socket = open({ cookie: `access_token=${await accessTokenFor(email)}`, origin: "http://localhost:3000" });
  await new Promise<void>((resolve, reject) => {
    socket.once("connect", resolve);
    socket.once("connect_error", reject);
  });
  return socket;
}

const join = (socket: Socket, orgId: string, project: string) =>
  socket.emitWithAck("project:join", { orgId, projectId: project }) as Promise<{ ok: boolean; error?: string }>;

const connectError = (socket: Socket) =>
  new Promise<string>((resolve) => {
    socket.once("connect_error", (err) => resolve(err.message));
    socket.once("connect", () => resolve("connected"));
  });

describe("connection", () => {
  it("rejects a socket without a valid access token", async () => {
    expect(await connectError(open())).toBe("UNAUTHENTICATED");
    expect(await connectError(open({ cookie: "access_token=forged.token.value" }))).toBe("UNAUTHENTICATED");
  });

  it("rejects a browser connection from a foreign origin (cross-site WebSocket hijacking)", async () => {
    const cookie = `access_token=${await accessTokenFor("member@acme.test")}`;
    expect(await connectError(open({ cookie, origin: "https://evil.example" }))).not.toBe("connected");
  });

  it("accepts the app's origin with the session cookie", async () => {
    const socket = await connectAs("member@acme.test");
    expect(socket.connected).toBe(true);
  });
});

describe("project rooms", () => {
  it("members can join their organization's project; outsiders get NOT_FOUND", async () => {
    expect(await join(await connectAs("member@acme.test"), t.acme.id, projectId)).toEqual({ ok: true });

    const outsider = await connectAs("owner@globex.test");
    expect(await join(outsider, t.acme.id, projectId)).toEqual({ ok: false, error: "NOT_FOUND" });
    // Claiming your own org id with another org's project does not work either.
    expect(await join(outsider, t.globex.id, projectId)).toEqual({ ok: false, error: "NOT_FOUND" });
    expect(await join(outsider, "not-a-uuid", "x")).toEqual({ ok: false, error: "NOT_FOUND" });
  });

  it("a task change is pushed to sockets in that project's room — and to nobody else", async () => {
    const watcher = await connectAs("member@acme.test");
    await join(watcher, t.acme.id, projectId);
    const outsider = await connectAs("owner@globex.test");
    const outsiderEvents: unknown[] = [];
    outsider.onAny((...args) => outsiderEvents.push(args));

    const received = new Promise<Record<string, unknown>>((resolve) => watcher.once("activity", resolve));
    const task = (await request(server).post(`${t.base}/projects/${projectId}/tasks`).set("Cookie", `access_token=${await accessTokenFor("pm@acme.test")}`).send({ title: "Live task" })).body.data;

    const event = await received;
    expect(event).toMatchObject({ action: "task.created", taskId: task.id, projectId, version: 1 });
    expect(Object.keys(event).sort()).toEqual(["action", "actorId", "at", "projectId", "taskId", "version"]); // ids only, no task content
    await new Promise((r) => setTimeout(r, 100));
    expect(outsiderEvents).toHaveLength(0);
  });

  it("the capstone: two users editing the same task — one wins, the other gets 409, watchers see one update", async () => {
    const task = (await t.agents.pm.post(`${t.base}/projects/${projectId}/tasks`).send({ title: "Shared", assigneeId: t.users.member.id })).body.data;
    const watcher = await connectAs("owner@acme.test");
    await join(watcher, t.acme.id, projectId);
    const updates: Record<string, unknown>[] = [];
    watcher.on("activity", (e) => updates.push(e));

    const [a, b] = await Promise.all([
      t.agents.pm.patch(`${t.base}/tasks/${task.id}`).send({ version: 1, title: "Edited by PM" }),
      t.agents.member.patch(`${t.base}/tasks/${task.id}`).send({ version: 1, title: "Edited by member" }),
    ]);

    expect([a.status, b.status].sort()).toEqual([200, 409]);
    await waitFor(async () => updates.length >= 1);
    await new Promise((r) => setTimeout(r, 150));
    expect(updates).toHaveLength(1);
    expect(updates[0]).toMatchObject({ action: "task.updated", version: 2 });
  });
});

describe("live notifications", () => {
  it("a new notification is pushed to the recipient's own socket only", async () => {
    const member = await connectAs("member@acme.test");
    const member2 = await connectAs("member2@acme.test");
    const others: unknown[] = [];
    member2.on("notification", (n) => others.push(n));
    const pushed = new Promise<Record<string, unknown>>((resolve) => member.once("notification", resolve));

    await t.agents.pm.post(`${t.base}/projects/${projectId}/tasks`).send({ title: "For you", assigneeId: t.users.member.id });
    const activity = await prisma.activityLog.findFirstOrThrow({ where: { action: "task.created" }, orderBy: { createdAt: "desc" } });
    await processActivity(activity.id);

    expect(await pushed).toMatchObject({ type: "TASK_ASSIGNED", organizationId: t.acme.id, title: 'pm assigned you "For you"' });
    expect(others).toHaveLength(0);
  });

  it("removing a member disconnects their live sockets", async () => {
    const socket = await connectAs("member2@acme.test");
    const members = (await t.agents.owner.get(`${t.base}/members`)).body.data as { membershipId: string; email: string }[];
    const disconnected = new Promise<string>((resolve) => socket.once("disconnect", resolve));

    await t.agents.owner.delete(`${t.base}/members/${members.find((m) => m.email === "member2@acme.test")!.membershipId}`);

    expect(await disconnected).toBe("io server disconnect");
  });
});
