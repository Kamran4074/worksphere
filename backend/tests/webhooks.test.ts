// Assessment 08: signed inbound webhook — signature, replay window, raw body, duplicates, tenant checks.
import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "../src/lib/prisma.js";
import { sign, signatureHeader, verifySignature } from "../src/modules/webhooks/webhook-signature.js";
import { type Tenants, app, setupTenants } from "./helpers.js";

const SECRET = "test-webhook-secret-that-is-long-enough-123"; // vitest.config.ts
const URL = "/api/v1/webhooks/git";

let t: Tenants;
let task: { id: string; projectId: string };

afterAll(() => prisma.$disconnect());

beforeEach(async () => {
  t = await setupTenants();
  const project = (await t.agents.pm.post(`${t.base}/projects`).send({ name: "Website" })).body.data;
  task = (await t.agents.pm.post(`${t.base}/projects/${project.id}/tasks`).send({ title: "Header layout" })).body.data;
});

function event(overrides: { id?: string; type?: string; orgId?: string; taskId?: string } = {}) {
  return JSON.stringify({
    id: overrides.id ?? "evt_1",
    type: overrides.type ?? "commit.pushed",
    data: {
      organization_id: overrides.orgId ?? t.acme.id,
      task_id: overrides.taskId ?? task.id,
      commit: { sha: "3f2a9c1d", message: "Fix header layout", author: "Dev Bot", url: "https://git.example.test/c/3f2a9c1d" },
    },
  });
}

const deliver = (body: string, signature = signatureHeader(SECRET, body)) =>
  request(app).post(URL).set("Content-Type", "application/json").set("X-WorkSphere-Signature", signature).send(body);

const linkedCount = () => prisma.activityLog.count({ where: { action: "task.commit_linked" } });

describe("signature verification", () => {
  it("a correctly signed event is processed: the commit is linked to the task by the system", async () => {
    const res = await deliver(event());
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ status: "processed", eventId: "evt_1" });

    const activity = await prisma.activityLog.findFirstOrThrow({ where: { action: "task.commit_linked" } });
    expect(activity).toMatchObject({ organizationId: t.acme.id, entityId: task.id, actorId: null });
    expect(activity.changes).toMatchObject({ commit: { sha: "3f2a9c1d", message: "Fix header layout" }, webhookEventId: "evt_1" });
    expect(await prisma.webhookEvent.findFirstOrThrow()).toMatchObject({ provider: "git", eventId: "evt_1", status: "PROCESSED", organizationId: t.acme.id });
  });

  it("rejects a missing, malformed or wrong signature with 401 and stores nothing", async () => {
    const body = event();
    expect((await request(app).post(URL).set("Content-Type", "application/json").send(body)).status).toBe(401);
    expect((await deliver(body, "nonsense")).status).toBe(401);
    expect((await deliver(body, signatureHeader("some-other-secret-that-is-long-enough", body))).status).toBe(401);
    const res = await deliver(body, `t=${Math.floor(Date.now() / 1000)},v1=${"0".repeat(64)}`);
    expect(res.status).toBe(401);
    expect(res.body.error).toMatchObject({ code: "UNAUTHENTICATED", message: "Invalid webhook signature" });
    expect(await prisma.webhookEvent.count()).toBe(0);
  });

  it("a body changed after signing is rejected (the raw bytes are signed)", async () => {
    const signed = event();
    const tampered = signed.replace(t.acme.id, t.globex.id);
    expect((await deliver(tampered, signatureHeader(SECRET, signed))).status).toBe(401);
    // Even harmless whitespace changes break it: we verify exactly what was sent.
    expect((await deliver(`${signed} `, signatureHeader(SECRET, signed))).status).toBe(401);
  });

  it("replays outside the 5-minute window are rejected, even with a valid signature", async () => {
    const body = event();
    const old = Math.floor(Date.now() / 1000) - 301;
    expect((await deliver(body, signatureHeader(SECRET, body, old))).status).toBe(401);
    const future = Math.floor(Date.now() / 1000) + 301;
    expect((await deliver(body, signatureHeader(SECRET, body, future))).status).toBe(401);
  });

  it("secret rotation: a header with an old and a new signature is accepted if one matches", async () => {
    const body = event();
    const ts = Math.floor(Date.now() / 1000);
    const header = `t=${ts},v1=${sign("previous-secret-that-is-long-enough-xyz", ts, body)},v1=${sign(SECRET, ts, body)}`;
    expect((await deliver(body, header)).status).toBe(200);
  });

  it("verifySignature unit checks", () => {
    const raw = Buffer.from('{"a":1}');
    const now = 1_800_000_000;
    const header = signatureHeader(SECRET, raw, now);
    expect(verifySignature({ header, rawBody: raw, secret: SECRET, toleranceSeconds: 300, now })).toEqual({ ok: true, timestamp: now });
    expect(verifySignature({ header, rawBody: raw, secret: SECRET, toleranceSeconds: 300, now: now + 301 })).toMatchObject({ ok: false });
    expect(verifySignature({ header: "t=abc,v1=zz", rawBody: raw, secret: SECRET, toleranceSeconds: 300, now })).toMatchObject({ ok: false, reason: "Malformed signature header" });
    expect(verifySignature({ header: undefined, rawBody: raw, secret: SECRET, toleranceSeconds: 300, now })).toMatchObject({ ok: false });
  });
});

describe("duplicates and idempotency", () => {
  it("a redelivered event is acknowledged (200) but processed only once", async () => {
    expect((await deliver(event())).body.data.status).toBe("processed");
    const again = await deliver(event());
    expect(again.status).toBe(200);
    expect(again.body.data).toEqual({ status: "duplicate", eventId: "evt_1" });
    expect(await linkedCount()).toBe(1);
  });

  it("the same event delivered 5 times at once is processed exactly once", async () => {
    const body = event({ id: "evt_race" });
    const results = await Promise.all(Array.from({ length: 5 }, () => deliver(body)));
    expect(results.map((r) => r.status)).toEqual([200, 200, 200, 200, 200]);
    expect(results.filter((r) => r.body.data.status === "processed")).toHaveLength(1);
    expect(await linkedCount()).toBe(1);
    expect(await prisma.webhookEvent.count()).toBe(1);
  });

  it("different event ids are separate events", async () => {
    await deliver(event({ id: "evt_a" }));
    await deliver(event({ id: "evt_b" }));
    expect(await linkedCount()).toBe(2);
  });
});

describe("payload handling", () => {
  it("unknown event types are stored and acknowledged as ignored (the provider stops retrying)", async () => {
    const res = await deliver(event({ type: "repository.starred" }));
    expect(res.body.data.status).toBe("ignored");
    expect(await prisma.webhookEvent.findFirstOrThrow()).toMatchObject({ status: "IGNORED", type: "repository.starred" });
    expect(await linkedCount()).toBe(0);
  });

  it("a task of another organization is never linked (no cross-tenant writes)", async () => {
    const res = await deliver(event({ orgId: t.globex.id })); // Acme's task, Globex's id
    expect(res.body.data.status).toBe("ignored");
    expect(await linkedCount()).toBe(0);
  });

  it("an invalid payload is a 400 with field details and is not stored", async () => {
    const body = JSON.stringify({ id: "evt_bad", type: "commit.pushed", data: { organization_id: "nope", task_id: task.id, commit: {} } });
    const res = await deliver(body);
    expect(res.status).toBe(400);
    expect(res.body.error.details.map((d: { field: string }) => d.field)).toContain("organization_id");
    expect(await prisma.webhookEvent.count()).toBe(0);

    expect((await deliver("not json")).status).toBe(400);
  });

  it("works without cookies or an Origin header, and a browser Origin does not help a forged request", async () => {
    const body = event();
    const forged = await request(app).post(URL).set("Content-Type", "application/json").set("Origin", "http://localhost:3000").set("X-WorkSphere-Signature", "t=1,v1=00").send(body);
    expect(forged.status).toBe(401);
  });
});
