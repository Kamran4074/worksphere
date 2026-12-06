// SMTP email. Locally this talks to Mailpit (docker-compose), in production to a sandbox SMTP provider.
// Only env vars change between the two; the code is the same real SMTP client (nodemailer).
import nodemailer, { type SendMailOptions, type Transporter } from "nodemailer";
import { env } from "../config/env.js";

export interface Mail {
  to: string;
  subject: string;
  text: string;
  html: string;
  /**
   * Stable id derived from what the email is about (e.g. "invitation-<id>"). If a retried job sends the
   * same email twice, both copies carry the same Message-ID, so mail clients can show it once.
   */
  messageId: string;
}

/** The part of nodemailer we use; tests pass a fake that fails. */
export interface MailTransport {
  sendMail(mail: SendMailOptions): Promise<unknown>;
}

let transporter: Transporter | undefined;

export function mailer(): MailTransport {
  transporter ??= nodemailer.createTransport({
    host: env.SMTP_HOST,
    port: env.SMTP_PORT,
    secure: env.SMTP_SECURE,
    auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASSWORD } : undefined,
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 20_000,
  });
  return transporter;
}

export async function sendMail(mail: Mail, transport: MailTransport = mailer()) {
  await transport.sendMail({
    from: env.MAIL_FROM,
    to: mail.to,
    subject: mail.subject,
    text: mail.text,
    html: mail.html,
    messageId: `<${mail.messageId}@worksphere.local>`,
  });
}

export function closeMailer() {
  transporter?.close();
  transporter = undefined;
}
