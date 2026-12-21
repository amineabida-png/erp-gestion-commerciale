import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

/** Latest dev mail sent to `to` (written by the mailer when SMTP_URL is empty). */
export function lastMailTo(to: string): { subject: string; text?: string; html: string } | null {
  const dir = path.join(process.cwd(), ".dev-mail");
  let files: string[] = [];
  try {
    files = readdirSync(dir).filter((f) => f.endsWith(".json")).sort();
  } catch {
    return null;
  }
  for (const f of files.reverse()) {
    const mail = JSON.parse(readFileSync(path.join(dir, f), "utf8"));
    if (mail.to === to) return mail;
  }
  return null;
}

export function firstLink(text: string): string {
  const m = text.match(/https?:\/\/\S+/);
  if (!m) throw new Error("aucun lien dans le mail");
  return m[0].replace(/[).,]+$/, "");
}
