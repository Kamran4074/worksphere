// Email job: sends one invitation or notification email through SMTP.
//
// Retry-safe: the row gets a "sent" timestamp (invitations.email_sent_at / notifications.emailed_at) right
// after the SMTP server accepts the message, and a job for an already-sent row does nothing. Delivery is
// at-least-once: if the process dies between "SMTP accepted" and "timestamp saved", the retry sends a second
// copy — with the same Message-ID, so mail clients can collapse it. SMTP has no way to do better.
import { UnrecoverableError } from "bullmq";
import { invitationEmail, notificationEmail } from "../../emails/templates.js";
import { type MailTransport, mailer, sendMail } from "../../lib/mailer.js";
import { prisma } from "../../lib/prisma.js";

export type EmailJob =
  | { kind: "invitation"; invitationId: string; token: string }
  | { kind: "notification"; notificationId: string };

export type EmailResult = { sent: boolean; reason?: string };

export async function processEmail(job: EmailJob, transport: MailTransport = mailer()): Promise<EmailResult> {
  return job.kind === "invitation" ? sendInvitation(job, transport) : sendNotification(job, transport);
}

async function sendInvitation(job: Extract<EmailJob, { kind: "invitation" }>, transport: MailTransport): Promise<EmailResult> {
  const invitation = await prisma.invitation.findUnique({
    where: { id: job.invitationId },
    include: { organization: { select: { name: true } }, invitedBy: { select: { name: true } } },
  });
  if (!invitation) return { sent: false, reason: "invitation deleted" };
  if (invitation.emailSentAt) return { sent: false, reason: "already sent" };
  if (invitation.acceptedAt || invitation.revokedAt || invitation.expiresAt <= new Date()) {
    return { sent: false, reason: "invitation no longer pending" };
  }
  // The dead-letter copy in PostgreSQL has the token redacted (see failed-jobs.ts). Retrying cannot help.
  if (!job.token || job.token === REDACTED) {
    throw new UnrecoverableError("Invitation token not available; revoke the invitation and invite again");
  }

  const content = invitationEmail({
    organizationName: invitation.organization.name,
    inviterName: invitation.invitedBy.name,
    role: invitation.role,
    token: job.token,
    expiresAt: invitation.expiresAt,
  });
  await sendMail({ to: invitation.email, messageId: `invitation-${invitation.id}`, ...content }, transport);
  await prisma.invitation.updateMany({ where: { id: invitation.id, emailSentAt: null }, data: { emailSentAt: new Date() } });
  return { sent: true };
}

async function sendNotification(job: Extract<EmailJob, { kind: "notification" }>, transport: MailTransport): Promise<EmailResult> {
  const notification = await prisma.notification.findUnique({
    where: { id: job.notificationId },
    include: { user: { select: { email: true } } },
  });
  if (!notification) return { sent: false, reason: "notification deleted" };
  if (notification.emailedAt) return { sent: false, reason: "already sent" };
  if (notification.readAt) return { sent: false, reason: "already read in the app" };

  const task = notification.taskId
    ? await prisma.task.findFirst({ where: { id: notification.taskId, organizationId: notification.organizationId }, select: { projectId: true } })
    : null;
  const content = notificationEmail({ title: notification.title, organizationId: notification.organizationId, projectId: task?.projectId ?? null });
  await sendMail({ to: notification.user.email, messageId: `notification-${notification.id}`, ...content }, transport);
  await prisma.notification.updateMany({ where: { id: notification.id, emailedAt: null }, data: { emailedAt: new Date() } });
  return { sent: true };
}

export const REDACTED = "[redacted]";
