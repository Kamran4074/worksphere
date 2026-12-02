import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "../src/lib/prisma.js";
import { PASSWORD, app, createOrg, createUser, getCookie, loginAs, resetDb } from "./helpers.js";

beforeEach(resetDb);
afterAll(() => prisma.$disconnect());

describe("POST /api/v1/auth/register", () => {
  const valid = { name: "Nina New", email: "Nina@Example.test", password: "Password123!", organizationName: "Nina Labs" };

  it("creates user + organization + OWNER membership and sets auth cookies", async () => {
    const res = await request(app).post("/api/v1/auth/register").send(valid);

    expect(res.status).toBe(201);
    expect(getCookie(res, "access_token")).toBeTruthy();
    expect(getCookie(res, "refresh_token")).toBeTruthy();

    const user = await prisma.user.findUnique({ where: { email: "nina@example.test" }, include: { memberships: true } });
    expect(user).not.toBeNull(); // email stored lowercase
    expect(user!.passwordHash).not.toBe(valid.password); // never stored in plain text
    expect(user!.memberships).toHaveLength(1);
    expect(user!.memberships[0]!.role).toBe("OWNER");
  });

  it("rejects invalid input with field-level details", async () => {
    const res = await request(app)
      .post("/api/v1/auth/register")
      .send({ name: "N", email: "not-an-email", password: "short", organizationName: "" });

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION_ERROR");
    const fields = res.body.error.details.map((d: { field: string }) => d.field);
    expect(fields).toEqual(expect.arrayContaining(["name", "email", "password", "organizationName"]));
    expect(res.body.error.requestId).toBeTruthy();
  });

  it("returns 409 when the email is already registered", async () => {
    await request(app).post("/api/v1/auth/register").send(valid);
    const res = await request(app).post("/api/v1/auth/register").send({ ...valid, email: "nina@example.test" });

    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("CONFLICT");
  });
});

describe("POST /api/v1/auth/login", () => {
  beforeEach(async () => {
    await createUser("maya@acme.test");
  });

  it("logs in with correct credentials and sets httpOnly cookies", async () => {
    const res = await request(app).post("/api/v1/auth/login").send({ email: "maya@acme.test", password: PASSWORD });

    expect(res.status).toBe(200);
    const cookies = (res.headers["set-cookie"] as unknown as string[]).join(" ");
    expect(cookies).toContain("HttpOnly");
    expect(cookies).toContain("SameSite=Lax");
  });

  it("returns the same generic 401 for wrong password and unknown email", async () => {
    const wrongPassword = await request(app).post("/api/v1/auth/login").send({ email: "maya@acme.test", password: "nope-nope" });
    const unknownEmail = await request(app).post("/api/v1/auth/login").send({ email: "ghost@acme.test", password: PASSWORD });

    expect(wrongPassword.status).toBe(401);
    expect(unknownEmail.status).toBe(401);
    expect(wrongPassword.body.error.message).toBe("Invalid email or password");
    expect(unknownEmail.body.error.message).toBe(wrongPassword.body.error.message);
  });

  it("rejects malformed JSON safely", async () => {
    const res = await request(app).post("/api/v1/auth/login").set("Content-Type", "application/json").send("{bad json");

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION_ERROR");
    expect(JSON.stringify(res.body)).not.toContain("SyntaxError");
  });
});

describe("GET /api/v1/auth/me", () => {
  it("returns 401 without a token", async () => {
    const res = await request(app).get("/api/v1/auth/me");
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe("UNAUTHENTICATED");
  });

  it("returns 401 for a forged token", async () => {
    const res = await request(app).get("/api/v1/auth/me").set("Authorization", "Bearer not.a.real.token");
    expect(res.status).toBe(401);
  });

  it("returns the user and their organizations with roles", async () => {
    const acme = await createOrg("Acme");
    await createUser("pm@acme.test", { orgId: acme.id, role: "PROJECT_MANAGER" });
    const agent = await loginAs("pm@acme.test");

    const res = await agent.get("/api/v1/auth/me");

    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({
      email: "pm@acme.test",
      isPlatformAdmin: false,
      memberships: [{ organizationId: acme.id, organizationName: "Acme", role: "PROJECT_MANAGER" }],
    });
    expect(res.body.data.passwordHash).toBeUndefined();
  });
});

describe("refresh and logout", () => {
  beforeEach(async () => {
    await createUser("maya@acme.test");
  });

  it("rotates the refresh token: the old one cannot be used again", async () => {
    const login = await request(app).post("/api/v1/auth/login").send({ email: "maya@acme.test", password: PASSWORD });
    const oldRefresh = getCookie(login, "refresh_token")!;

    const first = await request(app).post("/api/v1/auth/refresh").set("Cookie", `refresh_token=${oldRefresh}`);
    expect(first.status).toBe(200);
    const newRefresh = getCookie(first, "refresh_token");
    expect(newRefresh).toBeTruthy();
    expect(newRefresh).not.toBe(oldRefresh);

    const replay = await request(app).post("/api/v1/auth/refresh").set("Cookie", `refresh_token=${oldRefresh}`);
    expect(replay.status).toBe(401);
  });

  it("logout revokes the refresh token", async () => {
    const login = await request(app).post("/api/v1/auth/login").send({ email: "maya@acme.test", password: PASSWORD });
    const refresh = getCookie(login, "refresh_token")!;

    const logout = await request(app).post("/api/v1/auth/logout").set("Cookie", `refresh_token=${refresh}`);
    expect(logout.status).toBe(204);

    const after = await request(app).post("/api/v1/auth/refresh").set("Cookie", `refresh_token=${refresh}`);
    expect(after.status).toBe(401);
  });

  it("refresh without a cookie returns 401", async () => {
    const res = await request(app).post("/api/v1/auth/refresh");
    expect(res.status).toBe(401);
  });
});
