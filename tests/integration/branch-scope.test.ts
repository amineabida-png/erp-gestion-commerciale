import { beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { runAction } from "@/platform/actions/define-action";
import { archiveBranchSpec, createBranchSpec, updateBranchSpec } from "@/modules/settings/branches/specs";
import { archiveWarehouseSpec, createWarehouseSpec, listWarehousesSpec, updateWarehouseSpec } from "@/modules/settings/warehouses/specs";
import { resolveContext, type RequestContext } from "@/platform/auth/context";
import { platformDb } from "@/platform/admin/db";
import { adminContext } from "../helpers/context";

const code = (r: { ok: boolean } & Record<string, unknown>) => (r.ok ? "OK" : (r.error as { code: string }).code);

let tenantId: string;
let cas: string, rbt: string, whCas: string, whRbt: string, whCentral: string;
let scoped: RequestContext;

beforeAll(async () => {
  const A = await adminContext();
  tenantId = A.tenantId;
  const plan = await platformDb.plan.upsert({
    where: { code: "TEST_UNLIMITED" }, update: {},
    create: { code: "TEST_UNLIMITED", name: { fr: "U" }, limits: { maxUsers: null, maxBranches: null, maxWarehouses: null }, modules: [], priceMonthlyMad: "0" },
  });
  await platformDb.tenant.update({ where: { id: tenantId }, data: { planId: plan.id } });
  cas = (await platformDb.branch.create({ data: { tenantId, code: "CAS", name: "Casa" } })).id;
  rbt = (await platformDb.branch.create({ data: { tenantId, code: "RBT", name: "Rabat" } })).id;
  whCas = (await platformDb.warehouse.create({ data: { tenantId, code: "WCAS", name: "Dépôt Casa", branchId: cas } })).id;
  whRbt = (await platformDb.warehouse.create({ data: { tenantId, code: "WRBT", name: "Dépôt Rabat", branchId: rbt } })).id;
  whCentral = (await platformDb.warehouse.create({ data: { tenantId, code: "WCEN", name: "Central" } })).id;
  // "Gestionnaire" (branches.update + warehouses.update), limité à l'agence CAS ; rôle élargi pour tester toutes les écritures.
  const role = await platformDb.role.create({
    data: {
      tenantId, key: `scoped_${randomUUID().slice(0, 6)}`, name: { fr: "Limité" }, system: false,
      permissions: { create: ["settings.branches.view", "settings.branches.create", "settings.branches.update", "settings.branches.delete",
        "settings.warehouses.view", "settings.warehouses.create", "settings.warehouses.update", "settings.warehouses.delete"].map((permission) => ({ tenantId, permission })) },
    },
  });
  const user = await platformDb.user.create({ data: { name: "Limité", email: `scope-${randomUUID().slice(0, 8)}@test.ma` } });
  await platformDb.membership.create({ data: { tenantId, userId: user.id, roleId: role.id, branchScope: "LIST", branches: { create: [{ tenantId, branchId: cas }] } } });
  scoped = await resolveContext({ userId: user.id, activeTenantId: tenantId, ip: null, userAgent: null, locale: "fr" });
});

describe("portée par agence", () => {
  it("un membre limité à CAS ne peut ni modifier ni archiver l'agence RBT, ni créer d'agence", async () => {
    expect(code(await runAction(updateBranchSpec, scoped, { id: rbt, name: "Piratée" }))).toBe("FORBIDDEN");
    expect(code(await runAction(archiveBranchSpec, scoped, { id: rbt }))).toBe("FORBIDDEN");
    expect(code(await runAction(createBranchSpec, scoped, { code: "NEW", name: "Nouvelle" }))).toBe("FORBIDDEN");
    expect(code(await runAction(updateBranchSpec, scoped, { id: cas, name: "Casa Centre" }))).toBe("OK");
    expect((await platformDb.branch.findUniqueOrThrow({ where: { id: rbt } })).name).toBe("Rabat");
  });

  it("il ne voit que les entrepôts de ses agences", async () => {
    const r = await runAction(listWarehousesSpec, scoped, {});
    expect(r.ok && r.data.map((w) => w.id)).toEqual([whCas]);
  });

  it("il ne peut ni modifier, ni archiver, ni rattacher un entrepôt hors de sa portée", async () => {
    expect(code(await runAction(updateWarehouseSpec, scoped, { id: whRbt, name: "Pirate" }))).toBe("FORBIDDEN");
    expect(code(await runAction(archiveWarehouseSpec, scoped, { id: whCentral }))).toBe("FORBIDDEN");
    expect(code(await runAction(updateWarehouseSpec, scoped, { id: whCas, name: "Dépôt Casa", branchId: rbt }))).toBe("FORBIDDEN");
    expect(code(await runAction(createWarehouseSpec, scoped, { code: "W2", name: "Sans agence" }))).toBe("FORBIDDEN");
    expect(code(await runAction(createWarehouseSpec, scoped, { code: "W3", name: "Casa 2", branchId: cas }))).toBe("OK");
  });
});
