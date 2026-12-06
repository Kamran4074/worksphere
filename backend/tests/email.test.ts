// Assessment 08: email through real SMTP (Mailpit from docker-compose). Checks content, idempotency on
// retries, SMTP failures, and that secrets never reach the dead-letter table.
import { type Job, UnrecoverableError, type Worker } from "bullmq";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { type EmailJob, REDACTED, processEmail } from "../src/jobs/processors/email.js";
import { processActivity } from "../src/jobs/processors/notifications.js";
import { QUEUES, closeQueues, getQueue } from "../src/jobs/queues.js";
import { startWorker } from "../src/jobs/worker.js";
import { closeMailer } from "../src/lib/mailer.js";
import { prisma } from "../src/lib/prisma.js";
import { closeRedis } from "../src/lib/redis.js";
import { type Tenants, setupTenants, waitFor } from "./helpers.js";

const MAILPIT = "http://localhost:8025/api/v1";

interface MailSummary {
  ID: string;
  MessageID: string;
  Subject: string;
  To: { Address: string }[];
}

async function inbox(to: string): Promise<MailSummary[]> {
  const res = await fetch(`${MAILPIT}/search?query=${encodeURIComponent(`to:"${to}"`)}`);
  return ((await res.json()) as { messages: MailSummary[] }).messages;
}
async function message(id: string): Promise<{ Text: string; HTML: string }> {
  return (await fetch(`${MAILPIT}/message/${id}`)).json() as Promise<{ Text: string; HTML: string }>;
}

const failingTransport = { sendMail: () => Promise.reject(new Error("SMTP connection refused")) };

let t: Tenants;
let workers: Worker[] = [];

beforeEach(async () => {
  await fetch(`${MAILPIT}/messages`, { method: "DELETE" }); // empty the sandbox inbox
  await getQueue(QUEUES.email).obliterate({ force: true });
  t = await setupTenants();
});

afterEach(async () => {
  await Promise.all(workers.map((w) => w.close()));
  workers = [];
});

afterAll(async () => {
  await closeQueues();
  await closeRedis();
  closeMailer();
  await prisma.$disconnect();
});

async function invite(email = "new.person@example.test") {
  const res = await t.agents.owner.post(`${t.base}/invitations`).send({ email, role: "MEMBER" });
  expect(res.status).toBe(201);
  const job = await waitFor(async () => (await getQueue(QUEUES.email).getJob(`invitation-${res.body.data.id}`)) ?? false);
  return { invitation: res.body.data as { id: string; inviteToken: string }, job: job as Job<EmailJob> };
}

describe("invitation email", () => {
  it("creating an invitation queues one email job; the worker sends the accept link over SMTP", async () => {
    const { invitation, job } = await invite();
    expect(job.data).toEqual({ kind: "invitation", invitationId: invitation.id, token: invitation.inviteToken });

    expect(await processEmail(job.data)).toEqual({ sent: true });

    const [mail] = await inbox("new.person@example.test");
    expect(mail).toMatchObject({ Subject: "owner invited you to Acme on WorkSphere", MessageID: `invitation-${invitation.id}@worksphere.local` });
    const body = await message(mail!.ID);
    expect(body.Text).toContain(`http://localhost:3000/invite/${invitation.inviteToken}`);
    expect(body.Text).toContain("as a team member");
    expect((await prisma.invitation.findUniqueOrThrow({ where: { id: invitation.id } })).emailSentAt).toBeInstanceOf(Date);
  });

  it("a retried job does not send the invitation twice", async () => {
    const { job } = await invite();
    await processEmail(job.data);
    expect(await processEmail(job.data)).toEqual({ sent: false, reason: "already sent" });
    expect(await inbox("new.person@example.test")).toHaveLength(1);
  });

  it("a revoked invitation is not emailed", async () => {
    const { invitation, job } = await invite();
    await t.agents.owner.delete(`${t.base}/invitations/${invitation.id}`);
    expect(await processEmail(job.data)).toEqual({ sent: false, reason: "invitation no longer pending" });
    expect(await inbox("new.person@example.test")).toHaveLength(0);
  });

  it("an SMTP failure throws (so BullMQ retries) and leaves the invitation unsent", async () => {
    const { invitation, job } = await invite();
    await expect(processEmail(job.data, failingTransport)).rejects.toThrow("SMTP connection refused");
    expect((await prisma.invitation.findUniqueOrThrow({ where: { id: invitation.id } })).emailSentAt).toBeNull();
    expect(await processEmail(job.data)).toEqual({ sent: true }); // the retry, once SMTP is back
  });

  it("after the last failed attempt the job is dead-lettered WITHOUT the one-time token", async () => {
    const { invitation, job } = await invite();
    await job.remove();
    workers.push(startWorker(QUEUES.email, (j: Job<EmailJob>) => processEmail(j.data, failingTransport)));
    await getQueue(QUEUES.email).add("invitation", job.data, { jobId: `invitation-${invitation.id}`, attempts: 2, backoff: { type: "fixed", delay: 20 } });

    const row = await waitFor(() => prisma.failedJob.findFirst({ where: { queue: "email" } }));
    expect(row).toMatchObject({ jobId: `invitation-${invitation.id}`, error: "SMTP connection refused", attempts: 2 });
    expect(row.data).toEqual({ kind: "invitation", invitationId: invitation.id, token: REDACTED });
    expect(JSON.stringify(row.data)).not.toContain(invitation.inviteToken);
  });

  it("a redacted job cannot be sent and is not retried pointlessly", async () => {
    const { invitation } = await invite();
    await expect(processEmail({ kind: "invitation", invitationId: invitation.id, token: REDACTED })).rejects.toBeInstanceOf(UnrecoverableError);
  });
});

describe("notification email", () => {
  async function assignTask(title: string) {
    const project = (await t.agents.pm.post(`${t.base}/projects`).send({ name: "Website" })).body.data;
    await t.agents.pm.post(`${t.base}/projects/${project.id}/tasks`).send({ title, assigneeId: t.users.member.id });
    const activity = await prisma.activityLog.findFirstOrThrow({ where: { action: "task.created" }, orderBy: { createdAt: "desc" } });
    await processActivity(activity.id);
    const notification = await prisma.notification.findFirstOrThrow({ where: { userId: t.users.member.id } });
    const job = await waitFor(async () => (await getQueue(QUEUES.email).getJob(`notification-${notification.id}`)) ?? false);
    return { project, notification, job: job as Job<EmailJob> };
  }

  it("each new notification is emailed once, with a link to the project", async () => {
    const { project, notification, job } = await assignTask("Design homepage");

    expect(await processEmail(job.data)).toEqual({ sent: true });
    expect(await processEmail(job.data)).toEqual({ sent: false, reason: "already sent" });

    const mails = await inbox("member@acme.test");
    expect(mails).toHaveLength(1);
    expect(mails[0]!.Subject).toBe('pm assigned you "Design homepage"');
    expect((await message(mails[0]!.ID)).Text).toContain(`/orgs/${t.acme.id}/projects/${project.id}`);
    expect((await prisma.notification.findUniqueOrThrow({ where: { id: notification.id } })).emailedAt).toBeInstanceOf(Date);
  });

  it("user-provided text is HTML-escaped in the email", async () => {
    const { job } = await assignTask('<img src=x onerror="alert(1)">');
    await processEmail(job.data);
    const html = (await message((await inbox("member@acme.test"))[0]!.ID)).HTML;
    expect(html).not.toContain("<img src=x");
    expect(html).toContain("&lt;img src=x onerror=&quot;alert(1)&quot;&gt;");
  });

  it("a notification already read in the app is not emailed", async () => {
    const { notification, job } = await assignTask("Copy");
    await t.agents.member.post(`${t.base}/notifications/${notification.id}/read`);
    expect(await processEmail(job.data)).toEqual({ sent: false, reason: "already read in the app" });
    expect(await inbox("member@acme.test")).toHaveLength(0);
  });
});
