// Comments, teams, members and invitations.
import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "../src/lib/prisma.js";
import { PASSWORD, type Tenants, app, getCookie, setupTenants } from "./helpers.js";

let t: Tenants;

beforeEach(async () => {
  t = await setupTenants();
});
afterAll(() => prisma.$disconnect());

describe("comments", () => {
  let taskId: string;
  beforeEach(async () => {
    const project = (await t.agents.pm.post(`${t.base}/projects`).send({ name: "Project P" })).body.data;
    taskId = (await t.agents.pm.post(`${t.base}/projects/${project.id}/tasks`).send({ title: "T1" })).body.data.id;
  });

  it("members comment; comments are listed oldest first with the author", async () => {
    await t.agents.member.post(`${t.base}/tasks/${taskId}/comments`).send({ body: "First!" });
    await t.agents.pm.post(`${t.base}/tasks/${taskId}/comments`).send({ body: "Second" });

    const res = await t.agents.auditor.get(`${t.base}/tasks/${taskId}/comments`);
    expect(res.body.data.map((c: { body: string }) => c.body)).toEqual(["First!", "Second"]);
    expect(res.body.data[0].author.name).toBe("member");
  });

  it("rejects empty comments and auditor comments", async () => {
    expect((await t.agents.member.post(`${t.base}/tasks/${taskId}/comments`).send({ body: "   " })).status).toBe(400);
    expect((await t.agents.auditor.post(`${t.base}/tasks/${taskId}/comments`).send({ body: "hi" })).status).toBe(403);
  });

  it("only the author edits; author or owner deletes", async () => {
    const comment = (await t.agents.member.post(`${t.base}/tasks/${taskId}/comments`).send({ body: "Draft" })).body.data;

    expect((await t.agents.pm.patch(`${t.base}/comments/${comment.id}`).send({ body: "Edited by PM" })).status).toBe(403);
    expect((await t.agents.member.patch(`${t.base}/comments/${comment.id}`).send({ body: "Final" })).body.data.body).toBe("Final");
    expect((await t.agents.pm.delete(`${t.base}/comments/${comment.id}`)).status).toBe(403);
    expect((await t.agents.owner.delete(`${t.base}/comments/${comment.id}`)).status).toBe(204);
  });
});

describe("teams", () => {
  it("owner creates a team and adds an org member; duplicates are rejected", async () => {
    const team = await t.agents.owner.post(`${t.base}/teams`).send({ name: "Backend" });
    expect(team.status).toBe(201);
    expect((await t.agents.owner.post(`${t.base}/teams`).send({ name: "Backend" })).status).toBe(409);

    const added = await t.agents.owner.post(`${t.base}/teams/${team.body.data.id}/members`).send({ userId: t.users.member.id });
    expect(added.status).toBe(201);
    expect(added.body.data.members).toHaveLength(1);
    expect((await t.agents.owner.post(`${t.base}/teams/${team.body.data.id}/members`).send({ userId: t.users.member.id })).status).toBe(409);
  });

  it("cannot add someone from another organization; non-owners cannot manage teams", async () => {
    const team = (await t.agents.owner.post(`${t.base}/teams`).send({ name: "Ops" })).body.data;
    const outsider = await t.agents.owner.post(`${t.base}/teams/${team.id}/members`).send({ userId: t.users.globexOwner.id });
    expect(outsider.status).toBe(400);
    expect((await t.agents.pm.post(`${t.base}/teams`).send({ name: "PM team" })).status).toBe(403);
    expect((await t.agents.member.get(`${t.base}/teams`)).status).toBe(200);
  });
});

describe("members", () => {
  it("owner changes a role; the last owner cannot be demoted or removed", async () => {
    const members = (await t.agents.owner.get(`${t.base}/members`)).body.data as { membershipId: string; email: string }[];
    const ownerMembership = members.find((m) => m.email === "owner@acme.test")!;
    const memberMembership = members.find((m) => m.email === "member@acme.test")!;

    const promoted = await t.agents.owner.patch(`${t.base}/members/${memberMembership.membershipId}`).send({ role: "PROJECT_MANAGER" });
    expect(promoted.body.data.role).toBe("PROJECT_MANAGER");

    const demoteSelf = await t.agents.owner.patch(`${t.base}/members/${ownerMembership.membershipId}`).send({ role: "MEMBER" });
    expect(demoteSelf.status).toBe(409);
    expect((await t.agents.owner.delete(`${t.base}/members/${ownerMembership.membershipId}`)).status).toBe(409);
  });

  it("removing a member unassigns their open tasks", async () => {
    const project = (await t.agents.pm.post(`${t.base}/projects`).send({ name: "Project P" })).body.data;
    const task = (
      await t.agents.pm.post(`${t.base}/projects/${project.id}/tasks`).send({ title: "Theirs", assigneeId: t.users.member.id })
    ).body.data;
    const members = (await t.agents.owner.get(`${t.base}/members`)).body.data as { membershipId: string; email: string }[];
    const m = members.find((x) => x.email === "member@acme.test")!;

    expect((await t.agents.owner.delete(`${t.base}/members/${m.membershipId}`)).status).toBe(204);
    expect((await prisma.task.findUnique({ where: { id: task.id } }))!.assigneeId).toBeNull();
    expect((await t.agents.member.get(`${t.base}/projects`)).status).toBe(404); // no longer a member
  });
});

describe("invitations", () => {
  it("new user: owner invites, invitee accepts with name + password and is signed in", async () => {
    const invite = await t.agents.owner.post(`${t.base}/invitations`).send({ email: "New.Person@Example.test", role: "MEMBER" });
    expect(invite.status).toBe(201);
    expect(invite.body.data.inviteToken).toBeTruthy();
    // Only the hash is stored
    const stored = await prisma.invitation.findFirst({ where: { email: "new.person@example.test" } });
    expect(stored!.tokenHash).not.toBe(invite.body.data.inviteToken);

    const accept = await request(app)
      .post("/api/v1/invitations/accept")
      .send({ token: invite.body.data.inviteToken, name: "New Person", password: PASSWORD });
    expect(accept.status).toBe(200);
    expect(getCookie(accept, "access_token")).toBeTruthy();

    const membership = await prisma.membership.findFirst({ where: { user: { email: "new.person@example.test" } } });
    expect(membership!.role).toBe("MEMBER");

    // The token cannot be used twice
    const again = await request(app)
      .post("/api/v1/invitations/accept")
      .send({ token: invite.body.data.inviteToken, name: "New Person", password: PASSWORD });
    expect(again.status).toBe(400);
  });

  it("existing user must be signed in as the invited email", async () => {
    const invite = (await t.agents.owner.post(`${t.base}/invitations`).send({ email: "owner@globex.test", role: "AUDITOR" })).body.data;

    const anonymous = await request(app).post("/api/v1/invitations/accept").send({ token: invite.inviteToken });
    expect(anonymous.status).toBe(401);

    const wrongUser = await t.agents.member.post("/api/v1/invitations/accept").send({ token: invite.inviteToken });
    expect(wrongUser.status).toBe(401);

    const ok = await t.agents.globexOwner.post("/api/v1/invitations/accept").send({ token: invite.inviteToken });
    expect(ok.status).toBe(200);
    expect(ok.body.data.organizationId).toBe(t.acme.id);
  });

  it("rejects inviting an existing member, duplicate pending invites, and non-owners", async () => {
    expect((await t.agents.owner.post(`${t.base}/invitations`).send({ email: "member@acme.test", role: "MEMBER" })).status).toBe(409);
    await t.agents.owner.post(`${t.base}/invitations`).send({ email: "dup@example.test", role: "MEMBER" });
    expect((await t.agents.owner.post(`${t.base}/invitations`).send({ email: "dup@example.test", role: "MEMBER" })).status).toBe(409);
    expect((await t.agents.pm.post(`${t.base}/invitations`).send({ email: "x@example.test", role: "MEMBER" })).status).toBe(403);
  });

  it("revoked and unknown tokens cannot be accepted", async () => {
    const invite = (await t.agents.owner.post(`${t.base}/invitations`).send({ email: "gone@example.test", role: "MEMBER" })).body.data;
    expect((await t.agents.owner.delete(`${t.base}/invitations/${invite.id}`)).status).toBe(204);

    const revoked = await request(app)
      .post("/api/v1/invitations/accept")
      .send({ token: invite.inviteToken, name: "Gone", password: PASSWORD });
    expect(revoked.status).toBe(400);

    const unknown = await request(app)
      .post("/api/v1/invitations/accept")
      .send({ token: "x".repeat(43), name: "Nobody", password: PASSWORD });
    expect(unknown.status).toBe(400);
  });
});

describe("organization", () => {
  it("members read the organization; only the owner renames it", async () => {
    const res = await t.agents.member.get(t.base);
    expect(res.body.data).toMatchObject({ name: "Acme", myRole: "MEMBER", memberCount: 5 });

    expect((await t.agents.pm.patch(t.base).send({ name: "Acme 2" })).status).toBe(403);
    expect((await t.agents.owner.patch(t.base).send({ name: "Acme 2" })).body.data.name).toBe("Acme 2");
  });
});
