// Assessment 07: real BullMQ + Redis. Retries with backoff, dead-letter, controlled retry, duplicate
// job ids and graceful worker shutdown. (Redis db 1, prefix "test" — see vitest.config.ts.)
import type { Job, Worker } from "bullmq";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { QUEUES, closeQueues, enqueueActivity, getQueue } from "../src/jobs/queues.js";
import { processActivity } from "../src/jobs/processors/notifications.js";
import { startWorker } from "../src/jobs/worker.js";
import { prisma } from "../src/lib/prisma.js";
import { closeRedis } from "../src/lib/redis.js";
import { type Tenants, createUser, loginAs, setupTenants, waitFor } from "./helpers.js";

let t: Tenants;
let activityId: string;
let workers: Worker[] = [];

const queue = () => getQueue(QUEUES.notifications);
const notificationCount = () => prisma.notification.count({ where: { userId: t.users.member.id } });

beforeEach(async () => {
  await queue().obliterate({ force: true });
  t = await setupTenants();
  const project = (await t.agents.pm.post(`${t.base}/projects`).send({ name: "Website" })).body.data;
  await t.agents.pm.post(`${t.base}/projects/${project.id}/tasks`).send({ title: "Design", assigneeId: t.users.member.id });
  activityId = (await prisma.activityLog.findFirstOrThrow({ where: { action: "task.created" } })).id;
  // The API request above already enqueued a job; start each test from an empty queue.
  await waitFor(async () => (await queue().getJob(`activity-${activityId}`)) ?? false);
  await queue().obliterate({ force: true });
});

afterEach(async () => {
  await Promise.all(workers.map((w) => w.close()));
  workers = [];
});

afterAll(async () => {
  await closeQueues();
  await closeRedis();
  await prisma.$disconnect();
});

const add = (opts: { attempts?: number } = {}) =>
  queue().add("activity", { activityId }, { jobId: `activity-${activityId}`, attempts: opts.attempts ?? 3, backoff: { type: "fixed", delay: 20 } });

describe("enqueueing", () => {
  it("a change made through the API enqueues one notification job, keyed by the activity id", async () => {
    const project = (await t.agents.pm.post(`${t.base}/projects`).send({ name: "Second" })).body.data;
    await t.agents.pm.post(`${t.base}/projects/${project.id}/tasks`).send({ title: "Copy", assigneeId: t.users.member.id });
    const latest = await prisma.activityLog.findFirstOrThrow({ where: { action: "task.created" }, orderBy: { createdAt: "desc" } });

    const job = await waitFor(async () => (await queue().getJob(`activity-${latest.id}`)) ?? false);
    expect(job.data).toEqual({ activityId: latest.id });
  });

  it("enqueueing the same activity twice creates only one job", async () => {
    enqueueActivity(activityId);
    enqueueActivity(activityId);
    await waitFor(async () => (await queue().getJob(`activity-${activityId}`)) ?? false);
    await new Promise((r) => setTimeout(r, 100));
    expect(await queue().getJobCountByTypes("waiting", "delayed", "active", "completed")).toBe(1);
  });
});

describe("processing with retries", () => {
  it("the real worker processes the job and creates the notification", async () => {
    workers.push(startWorker(QUEUES.notifications));
    await add();
    await waitFor(async () => (await notificationCount()) === 1);
  });

  it("a job that fails twice and then succeeds creates exactly one notification", async () => {
    let calls = 0;
    workers.push(
      startWorker(QUEUES.notifications, async (job: Job<{ activityId: string }>) => {
        calls++;
        const result = await processActivity(job.data.activityId);
        if (calls < 3) throw new Error(`simulated crash after the work was done (attempt ${calls})`);
        return result;
      }),
    );
    await add({ attempts: 3 });

    const job = await waitFor(async () => {
      const j = await queue().getJob(`activity-${activityId}`);
      return j && (await j.getState()) === "completed" ? j : false;
    });
    expect(job.attemptsMade).toBe(3);
    expect(await notificationCount()).toBe(1); // the work ran 3 times, the notification exists once
    expect(await prisma.failedJob.count()).toBe(0);
  });
});

describe("dead-letter and controlled retry", () => {
  async function deadLetter() {
    workers.push(startWorker(QUEUES.notifications, async () => Promise.reject(new Error("analytics/email provider down"))));
    await add({ attempts: 2 });
    const row = await waitFor(() => prisma.failedJob.findFirst({ where: { jobId: `activity-${activityId}` } }));
    await Promise.all(workers.map((w) => w.close()));
    workers = [];
    return row;
  }

  it("a job that fails every attempt is recorded in failed_jobs with the error", async () => {
    const row = await deadLetter();
    expect(row).toMatchObject({ queue: "notifications", name: "activity", attempts: 2, error: "analytics/email provider down", retriedAt: null });
    expect(row.data).toEqual({ activityId });
    expect(await notificationCount()).toBe(0);
  });

  it("a platform admin lists failed jobs and retries one; it then succeeds without duplicates", async () => {
    const row = await deadLetter();
    await createUser("admin@worksphere.test", { isPlatformAdmin: true });
    const admin = await loginAs("admin@worksphere.test");

    const list = await admin.get("/api/v1/admin/jobs/failed");
    expect(list.status).toBe(200);
    expect(list.body.data.map((j: { id: string }) => j.id)).toEqual([row.id]);

    workers.push(startWorker(QUEUES.notifications)); // the cause is "fixed": the real processor
    const retried = await admin.post(`/api/v1/admin/jobs/failed/${row.id}/retry`);
    expect(retried.status).toBe(200);
    expect(retried.body.data.retriedAt).toEqual(expect.any(String));

    await waitFor(async () => (await notificationCount()) === 1);
    // Retrying again is harmless: same job id, idempotent processor.
    await admin.post(`/api/v1/admin/jobs/failed/${row.id}/retry`);
    await new Promise((r) => setTimeout(r, 300));
    expect(await notificationCount()).toBe(1);
    expect((await admin.get("/api/v1/admin/jobs/failed")).body.data).toHaveLength(0); // retried ones are hidden by default
  });

  it("a job lost from Redis (e.g. after a Redis restart) is re-added from failed_jobs", async () => {
    const row = await deadLetter();
    await queue().obliterate({ force: true }); // Redis forgot everything
    await createUser("admin@worksphere.test", { isPlatformAdmin: true });
    const admin = await loginAs("admin@worksphere.test");

    workers.push(startWorker(QUEUES.notifications));
    expect((await admin.post(`/api/v1/admin/jobs/failed/${row.id}/retry`)).status).toBe(200);
    await waitFor(async () => (await notificationCount()) === 1);
  });

  it("only platform admins can see or retry failed jobs", async () => {
    const row = await deadLetter();
    expect((await t.agents.owner.get("/api/v1/admin/jobs/failed")).status).toBe(403);
    expect((await t.agents.owner.post(`/api/v1/admin/jobs/failed/${row.id}/retry`)).status).toBe(403);
  });
});

describe("worker restarts", () => {
  it("graceful shutdown waits for the job in progress to finish", async () => {
    let finished = false;
    const worker = startWorker(QUEUES.notifications, async (job: Job<{ activityId: string }>) => {
      await new Promise((r) => setTimeout(r, 400)); // a slow job
      await processActivity(job.data.activityId);
      finished = true;
    });
    await add();
    await waitFor(async () => (await queue().getActiveCount()) === 1);

    await worker.close(); // what SIGTERM does

    expect(finished).toBe(true);
    expect(await notificationCount()).toBe(1);
  });

  it("a job interrupted by a crash runs again on the next worker without duplicating", async () => {
    // First worker does the work but "crashes" before acknowledging (simulated by throwing once).
    let first = true;
    workers.push(
      startWorker(QUEUES.notifications, async (job: Job<{ activityId: string }>) => {
        await processActivity(job.data.activityId);
        if (first) {
          first = false;
          throw new Error("process killed before ack");
        }
      }),
    );
    await add({ attempts: 3 });
    await waitFor(async () => {
      const j = await queue().getJob(`activity-${activityId}`);
      return j && (await j.getState()) === "completed";
    });
    expect(await notificationCount()).toBe(1);
  });
});
