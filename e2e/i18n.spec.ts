import { expect, test } from "@playwright/test";

test("passer en arabe met la page en RTL, puis revenir en anglais et en français", async ({ page }) => {
  await page.goto("/login");
  await expect(page.locator("html")).toHaveAttribute("dir", "ltr");
  await expect(page.getByRole("heading", { name: "Connexion" })).toBeVisible();

  await page.getByLabel("Langue").selectOption("ar");
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await expect(page.locator("html")).toHaveAttribute("lang", "ar");
  await expect(page.getByRole("heading", { name: "تسجيل الدخول" })).toBeVisible();
  await expect(page.getByLabel("البريد الإلكتروني")).toBeVisible();

  // Le choix persiste après rechargement
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");

  await page.getByLabel("اللغة").selectOption("en");
  await expect(page.locator("html")).toHaveAttribute("dir", "ltr");
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();

  await page.getByLabel("Language").selectOption("fr");
  await expect(page.getByRole("heading", { name: "Connexion" })).toBeVisible();
});

test("en arabe, la boîte de connexion est alignée à droite (sens RTL)", async ({ page }) => {
  await page.context().addCookies([{ name: "NEXT_LOCALE", value: "ar", url: "http://localhost:3100" }]);
  await page.goto("/signup");
  const label = page.getByText("المدينة", { exact: true });
  await expect(label).toBeVisible();
  const box = await label.boundingBox();
  const input = await page.getByLabel("المدينة").boundingBox();
  // En RTL, le libellé commence au bord droit du champ
  expect(Math.abs(box!.x + box!.width - (input!.x + input!.width))).toBeLessThan(4);
});
