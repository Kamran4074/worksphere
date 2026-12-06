// Email content. Plain text + simple HTML. Every value that comes from users (names, titles) is
// HTML-escaped, so a task titled "<script>" cannot inject markup into someone's inbox.
import { env } from "../config/env.js";

const escapeHtml = (value: string) =>
  value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

function layout(heading: string, paragraph: string, link: { url: string; label: string }) {
  return `<!doctype html>
<html><body style="font-family:Arial,sans-serif;color:#1f2937;max-width:560px;margin:0 auto;padding:24px">
<h2 style="margin:0 0 12px">${escapeHtml(heading)}</h2>
<p style="line-height:1.5">${escapeHtml(paragraph)}</p>
<p><a href="${escapeHtml(link.url)}" style="display:inline-block;background:#4f46e5;color:#fff;padding:10px 16px;border-radius:6px;text-decoration:none">${escapeHtml(link.label)}</a></p>
<p style="font-size:12px;color:#6b7280">WorkSphere — synthetic demo data. If you did not expect this email, ignore it.</p>
</body></html>`;
}

const ROLE_LABELS: Record<string, string> = {
  OWNER: "owner",
  PROJECT_MANAGER: "project manager",
  MEMBER: "team member",
  AUDITOR: "auditor",
};

export function invitationEmail(input: { organizationName: string; inviterName: string; role: string; token: string; expiresAt: Date }) {
  const url = `${env.APP_URL}/invite/${input.token}`;
  const role = ROLE_LABELS[input.role] ?? input.role;
  const subject = `${input.inviterName} invited you to ${input.organizationName} on WorkSphere`;
  const paragraph = `${input.inviterName} invited you to join ${input.organizationName} as a ${role}. The link works once and expires on ${input.expiresAt.toUTCString()}.`;
  return {
    subject,
    text: `${paragraph}\n\nAccept the invitation: ${url}\n`,
    html: layout(subject, paragraph, { url, label: "Accept invitation" }),
  };
}

export function notificationEmail(input: { title: string; organizationId: string; projectId: string | null }) {
  const url = input.projectId ? `${env.APP_URL}/orgs/${input.organizationId}/projects/${input.projectId}` : `${env.APP_URL}/orgs/${input.organizationId}`;
  return {
    subject: input.title,
    text: `${input.title}\n\nOpen in WorkSphere: ${url}\n`,
    html: layout("New activity in WorkSphere", input.title, { url, label: "Open in WorkSphere" }),
  };
}
