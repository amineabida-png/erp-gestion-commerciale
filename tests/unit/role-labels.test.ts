import { describe, expect, it } from "vitest";
import { PERMISSIONS } from "@/platform/permissions/catalog";
import fr from "../../messages/fr.json";
import ar from "../../messages/ar.json";
import en from "../../messages/en.json";

// The custom-role editor shows one row per resource and one column per action: every one needs a label in
// the three languages, otherwise the screen shows raw keys such as "roles.resources.crm_customers".
describe("libellés de l'éditeur de rôles", () => {
  const resources = [...new Set(PERMISSIONS.map((p) => p.slice(0, p.lastIndexOf("."))))];
  const actions = [...new Set(PERMISSIONS.map((p) => p.slice(p.lastIndexOf(".") + 1)))];
  for (const [locale, m] of Object.entries({ fr, ar, en }) as [string, typeof fr][]) {
    it(`${locale} : chaque ressource et chaque action a un libellé`, () => {
      const res = m.roles.resources as Record<string, string>;
      const act = m.roles.actions as Record<string, string>;
      expect(resources.filter((r) => !res[r.replace(".", "_")])).toEqual([]);
      expect(actions.filter((a) => !act[a])).toEqual([]);
    });
  }
});
