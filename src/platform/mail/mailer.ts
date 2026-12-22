import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import nodemailer from "nodemailer";

export type Mail = { to: string; subject: string; html: string; text?: string };

/**
 * Email is optional. In production it works only when SMTP_URL is set; in development and tests the mail
 * is written to .dev-mail/ instead. Screens that depend on email ask this first (no dead button).
 */
export function mailConfigured(): boolean {
  return !!process.env.SMTP_URL || process.env.NODE_ENV !== "production";
}

/** Returns true when the mail was sent (or written to .dev-mail/), false when email is not configured. */
export async function sendMail(mail: Mail): Promise<boolean> {
  const smtpUrl = process.env.SMTP_URL;
  if (smtpUrl) {
    const transport = nodemailer.createTransport(smtpUrl);
    await transport.sendMail({ from: process.env.MAIL_FROM, ...mail });
    return true;
  }
  if (process.env.NODE_ENV === "production") {
    console.info(`[mail] non envoyé (aucun SMTP configuré) : ${mail.subject}`);
    return false;
  }
  const dir = path.join(process.cwd(), ".dev-mail");
  mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${Date.now()}-${mail.to.replace(/[^a-z0-9@.]/gi, "_")}.json`);
  writeFileSync(file, JSON.stringify(mail, null, 2));
  console.info(`[mail:dev] à ${mail.to} — ${mail.subject}\n${mail.text ?? mail.html}`);
  return true;
}
