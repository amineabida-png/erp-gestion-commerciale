import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import nodemailer from "nodemailer";

export type Mail = { to: string; subject: string; html: string; text?: string };

/**
 * Sends through SMTP_URL when configured. Without it (development / tests only), the mail
 * is printed to the server console and written to .dev-mail/ so links can be followed.
 */
export async function sendMail(mail: Mail): Promise<void> {
  const smtpUrl = process.env.SMTP_URL;
  if (smtpUrl) {
    const transport = nodemailer.createTransport(smtpUrl);
    await transport.sendMail({ from: process.env.MAIL_FROM, ...mail });
    return;
  }
  if (process.env.NODE_ENV === "production") {
    throw new Error("SMTP_URL est obligatoire en production");
  }
  const dir = path.join(process.cwd(), ".dev-mail");
  mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${Date.now()}-${mail.to.replace(/[^a-z0-9@.]/gi, "_")}.json`);
  writeFileSync(file, JSON.stringify(mail, null, 2));
  console.info(`[mail:dev] à ${mail.to} — ${mail.subject}\n${mail.text ?? mail.html}`);
}
