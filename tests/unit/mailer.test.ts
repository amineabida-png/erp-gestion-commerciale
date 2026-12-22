import { afterEach, describe, expect, it, vi } from "vitest";
import { mailConfigured, sendMail } from "@/platform/mail/mailer";

afterEach(() => vi.unstubAllEnvs());

describe("email facultatif", () => {
  it("en production sans SMTP : rien n'est envoyé, aucune erreur, et l'application le sait", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("SMTP_URL", "");
    expect(mailConfigured()).toBe(false);
    await expect(sendMail({ to: "a@test.ma", subject: "s", html: "<p>x</p>" })).resolves.toBe(false);
  });
  it("avec SMTP configuré, l'envoi est disponible", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("SMTP_URL", "smtp://u:p@smtp.example.ma:587");
    expect(mailConfigured()).toBe(true);
  });
});
