import { beforeAll, describe, expect, it } from "vitest";
import { appDb } from "@/platform/db/client";
import { withTenant, withUser } from "@/platform/db/tenant";
import { platformDb } from "@/platform/admin/db";
import { createTenantFixture, createUserFixture } from "../helpers/fixtures";

let A: Awaited<ReturnType<typeof createTenantFixture>>;
let B: Awaited<ReturnType<typeof createTenantFixture>>;
const ctxA = () => ({ tenantId: A.tenant.id, userId: null });

beforeAll(async () => {
  A = await createTenantFixture("A");
  B = await createTenantFixture("B");
});

describe("isolation RLS", () => {
  it("sans app.tenant_id, aucune ligne de branch n'est visible", async () => {
    expect(await appDb.branch.findMany()).toEqual([]);
  });

  it("le tenant A ne voit pas les agences du tenant B", async () => {
    const rows = await withTenant(ctxA(), (tx) => tx.branch.findMany());
    expect(rows.map((r) => r.tenantId)).toEqual([A.tenant.id]);
  });

  it("insérer une ligne avec le tenant_id de B depuis le contexte de A échoue", async () => {
    await expect(
      withTenant(ctxA(), (tx) =>
        tx.branch.create({ data: { tenantId: B.tenant.id, code: "INTRUS", name: "x" } }),
      ),
    ).rejects.toThrow(/row-level security/i);
  });

  it("un update ciblant l'id d'une agence de B depuis A modifie 0 ligne", async () => {
    const res = await withTenant(ctxA(), (tx) =>
      tx.branch.updateMany({ where: { id: B.branch.id }, data: { name: "piraté" } }),
    );
    expect(res.count).toBe(0);
    const b = await platformDb.branch.findUniqueOrThrow({ where: { id: B.branch.id } });
    expect(b.name).not.toBe("piraté");
  });

  it("erp_app ne peut pas supprimer de audit_log", async () => {
    await withTenant(ctxA(), (tx) =>
      tx.auditLog.create({ data: { tenantId: A.tenant.id, action: "test", entity: "test" } }),
    );
    await expect(
      withTenant(ctxA(), (tx) => tx.auditLog.deleteMany({ where: { tenantId: A.tenant.id } })),
    ).rejects.toThrow(/permission denied/i);
  });

  it("withUser liste les memberships de l'utilisateur dans tous ses tenants", async () => {
    const user = await createUserFixture();
    for (const t of [A, B]) {
      const role = await platformDb.role.create({
        data: { tenantId: t.tenant.id, key: `r-${user.id.slice(0, 6)}`, name: { fr: "r" } },
      });
      await platformDb.membership.create({
        data: { tenantId: t.tenant.id, userId: user.id, roleId: role.id },
      });
    }
    const rows = await withUser(user.id, (tx) =>
      tx.membership.findMany({ where: { userId: user.id } }),
    );
    expect(rows.map((r) => r.tenantId).sort()).toEqual([A.tenant.id, B.tenant.id].sort());
    const tenants = await withUser(user.id, (tx) => tx.tenant.findMany());
    expect(tenants.map((t) => t.id).sort()).toEqual([A.tenant.id, B.tenant.id].sort());
  });
});
