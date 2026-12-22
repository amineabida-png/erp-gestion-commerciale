import { beforeAll, describe, expect, it } from "vitest";
import { runAction } from "@/platform/actions/define-action";
import { platformDb } from "@/platform/admin/db";
import { addMovementSpec, closeSessionSpec, createRegisterSpec, getSessionSpec, listRegistersSpec, openSessionSpec, updateRegisterSpec } from "@/modules/cash/specs";
import { memberContext } from "../helpers/context";
import { code, dataOf, msg, salesCompany } from "../helpers/sales";

let A: Awaited<ReturnType<typeof salesCompany>>;
beforeAll(async () => { A = await salesCompany(); });

describe("caisse", () => {
  it("caisses : code unique, renommage, archivage", async () => {
    const id = dataOf(await runAction(createRegisterSpec, A.ctx, { code: "CX", name: "Caisse X" })).id;
    expect(msg(await runAction(createRegisterSpec, A.ctx, { code: "cx", name: "Doublon" }))).toBe("errors.code_taken");
    dataOf(await runAction(updateRegisterSpec, A.ctx, { id, name: "Caisse comptoir", active: true }));
    const list = dataOf(await runAction(listRegistersSpec, A.ctx, {}));
    expect(list.find((r) => r.id === id)).toMatchObject({ code: "CX", name: "Caisse comptoir", openSession: null });
  });

  it("session : une seule ouverte par caisse ; mouvements ; clôture avec écart ; session clôturée figée", async () => {
    const reg = dataOf(await runAction(createRegisterSpec, A.ctx, { code: "S1", name: "Caisse S1" })).id;
    const s = dataOf(await runAction(openSessionSpec, A.ctx, { registerId: reg, openingAmount: "500" })).id;
    expect(msg(await runAction(openSessionSpec, A.ctx, { registerId: reg, openingAmount: "0" }))).toBe("errors.cash_session_already_open");
    dataOf(await runAction(addMovementSpec, A.ctx, { sessionId: s, kind: "CASH_IN", amount: "100", label: "Apport du gérant" }));
    dataOf(await runAction(addMovementSpec, A.ctx, { sessionId: s, kind: "EXPENSE", amount: "30.50", label: "Fournitures" }));
    expect(msg(await runAction(addMovementSpec, A.ctx, { sessionId: s, kind: "BANK_DEPOSIT", amount: "1000", label: "Versement" }))).toBe("errors.cash_insufficient");
    dataOf(await runAction(addMovementSpec, A.ctx, { sessionId: s, kind: "BANK_DEPOSIT", amount: "400", label: "Versement BMCE", reference: "BV-12" }));
    const detail = dataOf(await runAction(getSessionSpec, A.ctx, { id: s }));
    expect(detail.expectedAmount).toBe("169.50"); // 500 + 100 − 30,50 − 400
    expect(detail.movements).toHaveLength(3);
    const closed = dataOf(await runAction(closeSessionSpec, A.ctx, { sessionId: s, countedAmount: "160", notes: "Billet manquant" }));
    expect([closed.expectedAmount, closed.difference]).toEqual(["169.50", "-9.50"]);
    expect(msg(await runAction(addMovementSpec, A.ctx, { sessionId: s, kind: "CASH_IN", amount: "1", label: "Après clôture" }))).toBe("errors.cash_session_closed");
    expect(msg(await runAction(closeSessionSpec, A.ctx, { sessionId: s, countedAmount: "160" }))).toBe("errors.cash_session_closed");
    await expect(platformDb.cashSession.update({ where: { id: s }, data: { countedAmount: "169.50" } })).rejects.toThrow();
    // Une nouvelle session peut s'ouvrir après la clôture.
    expect(code(await runAction(openSessionSpec, A.ctx, { registerId: reg, openingAmount: "160" }))).toBe("OK");
  });

  it("droits et module : le commercial ne voit pas la caisse ; module désactivé → refus", async () => {
    const rep = await memberContext(A.tenantId, "sales_rep");
    expect(code(await runAction(listRegistersSpec, rep.ctx, {}))).toBe("FORBIDDEN");
    const B = await salesCompany();
    await platformDb.tenantModule.update({ where: { tenantId_moduleKey: { tenantId: B.tenantId, moduleKey: "cash" } }, data: { enabled: false } });
    expect(code(await runAction(createRegisterSpec, B.ctx, { code: "C1", name: "Caisse" }))).toBe("MODULE_DISABLED");
  });
});
