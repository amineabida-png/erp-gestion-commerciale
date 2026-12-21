import { expect, test } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { signupCompany } from "./helpers/signup";

const s = randomUUID().slice(0, 8);
// Dedicated test IP (RFC 5737 range): the signup rate limit is counted per IP.
test.use({ extraHTTPHeaders: { "x-forwarded-for": `203.0.113.${Math.floor(Math.random() * 200) + 1}` } });

test("un logo de 1,5 Mo affiche un message clair et ne bloque pas le bouton", async ({ page }) => {
  await signupCompany(page, { company: `Robuste ${s}`, email: `rob-${s}@test.ma`, password: "MotDePasse-Robuste-2026" });
  await page.goto("/settings/company");
  // Real PNG signature followed by padding: 1.5 MB.
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(1_500_000)]);
  await page.getByLabel("Logo").setInputFiles({ name: "logo.png", mimeType: "image/png", buffer: png });
  await page.getByRole("button", { name: "Envoyer le logo" }).click();
  await expect(page.getByText("Le fichier dépasse 1 Mo.")).toBeVisible({ timeout: 10_000 });
  await expect(page.getByRole("button", { name: "Envoyer le logo" })).toBeEnabled();
});
