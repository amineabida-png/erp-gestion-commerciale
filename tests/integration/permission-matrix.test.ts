import { beforeAll, describe, expect, it } from "vitest";
import { runAction, type ActionSpec } from "@/platform/actions/define-action";
import { PERMISSIONS } from "@/platform/permissions/catalog";
import { DEFAULT_ROLES } from "@/platform/permissions/default-roles";
import type { RequestContext } from "@/platform/auth/context";
import { adminContext, memberContext } from "../helpers/context";

// Spec §9: "chaque action serveur refuse l'accès sans la permission correspondante, testé pour chaque rôle par défaut".
const modules = {
  ...import.meta.glob("/src/modules/**/specs.ts", { eager: true }),
  ...import.meta.glob("/src/platform/support/grants.ts", { eager: true }),
  ...import.meta.glob("/src/platform/fiscal/rates.ts", { eager: true }),
} as Record<string, Record<string, unknown>>;

const isSpec = (v: unknown): v is ActionSpec<unknown, unknown> =>
  typeof v === "object" && v !== null && "permission" in v && "handler" in v && "input" in v;

const specs = Object.entries(modules).flatMap(([file, mod]) =>
  Object.entries(mod).filter(([, v]) => isSpec(v)).map(([name, v]) => ({ name: `${file.replace("/src/", "")}#${name}`, spec: v as ActionSpec<unknown, unknown> })),
);

const contexts = new Map<string, RequestContext>();

beforeAll(async () => {
  const A = await adminContext();
  contexts.set("admin", A.ctx);
  for (const role of DEFAULT_ROLES.filter((r) => r.key !== "admin")) contexts.set(role.key, (await memberContext(A.tenantId, role.key)).ctx);
}, 60_000);

describe("matrice permissions × rôles", () => {
  it("toutes les actions serveur sont découvertes et déclarent une permission du catalogue", () => {
    expect(specs.length).toBeGreaterThanOrEqual(25);
    for (const { name, spec } of specs) expect(PERMISSIONS as readonly string[], name).toContain(spec.permission);
  });

  it("une action d'écriture n'est jamais protégée par une simple permission de lecture", () => {
    const wrong = specs.filter(({ name, spec }) => {
      const fn = name.split("#")[1];
      const isRead = /^(list|get)/.test(fn);
      const isExport = /^export/.test(fn);
      if (isRead) return !spec.permission.endsWith(".view");
      if (isExport) return !spec.permission.endsWith(".export");
      return spec.permission.endsWith(".view") || spec.permission.endsWith(".export");
    });
    expect(wrong.map((w) => `${w.name} → ${w.spec.permission}`)).toEqual([]);
  });

  for (const role of DEFAULT_ROLES) {
    it(`rôle ${role.key} : toute action dont il n'a pas la permission est refusée (FORBIDDEN)`, async () => {
      const ctx = contexts.get(role.key)!;
      const failures: string[] = [];
      for (const { name, spec } of specs) {
        if (ctx.permissions.has(spec.permission)) continue;
        const res = await runAction(spec, ctx, {});
        if (res.ok || res.error.code !== "FORBIDDEN") failures.push(`${name} → ${res.ok ? "OK" : res.error.code}`);
      }
      expect(failures).toEqual([]);
    });
  }
});
