import { beforeAll, describe, expect, it } from "vitest";
import { runAction } from "@/platform/actions/define-action";
import {
  archiveBranchSpec, createBranchSpec, listBranchesSpec, updateBranchSpec,
} from "@/modules/settings/branches/specs";
import { createWarehouseSpec } from "@/modules/settings/warehouses/specs";
import { closeFiscalYearSpec, createFiscalYearSpec } from "@/modules/settings/fiscal-years/specs";
import { updateSequenceFormatSpec } from "@/modules/settings/sequences/specs";
import { withTenant } from "@/platform/db/tenant";
import { nextNumber } from "@/platform/sequences/sequences";
import { platformDb } from "@/platform/admin/db";
import { adminContext, memberContext } from "../helpers/context";

const code = (r: { ok: boolean; error?: { code: string } } | { ok: true }) => ("error" in r && r.error ? r.error.code : "OK");

async function unlimited(tenantId: string) {
  const plan = await platformDb.plan.upsert({
    where: { code: "TEST_UNLIMITED" }, update: {},
    create: { code: "TEST_UNLIMITED", name: { fr: "U" }, limits: { maxUsers: null, maxBranches: null, maxWarehouses: null }, modules: [], priceMad: "0" },
  });
  await platformDb.tenant.update({ where: { id: tenantId }, data: { planId: plan.id } });
}

let A: Awaited<ReturnType<typeof adminContext>>;
let B: Awaited<ReturnType<typeof adminContext>>;

beforeAll(async () => {
  A = await adminContext();
  B = await adminContext();
  await unlimited(A.tenantId);
  await unlimited(B.tenantId);
});

describe("agences", () => {
  it("création, code normalisé en majuscules, audit", async () => {
    const res = await runAction(createBranchSpec, A.ctx, { code: "cas", name: "Casablanca", city: "Casablanca" });
    expect(res.ok).toBe(true);
    const b = await platformDb.branch.findFirstOrThrow({ where: { tenantId: A.tenantId, code: "CAS" } });
    expect(b.name).toBe("Casablanca");
    expect(await platformDb.auditLog.count({ where: { tenantId: A.tenantId, action: "branch.create" } })).toBe(1);
  });

  it("code d'agence en double → CONFLICT", async () => {
    expect(code(await runAction(createBranchSpec, A.ctx, { code: "CAS", name: "Doublon" }))).toBe("CONFLICT");
  });

  it("le même code est permis dans une autre entreprise", async () => {
    expect(code(await runAction(createBranchSpec, B.ctx, { code: "CAS", name: "Casa B" }))).toBe("OK");
  });

  it("modifier l'agence d'une autre entreprise → NOT_FOUND", async () => {
    const bBranch = await platformDb.branch.findFirstOrThrow({ where: { tenantId: B.tenantId, code: "CAS" } });
    expect(code(await runAction(updateBranchSpec, A.ctx, { id: bBranch.id, name: "Piraté" }))).toBe("NOT_FOUND");
  });

  it("archiver une agence la désactive sans la supprimer", async () => {
    const r = await runAction(createBranchSpec, A.ctx, { code: "RBA", name: "Rabat" });
    const id = r.ok ? r.data.id : "";
    expect(code(await runAction(archiveBranchSpec, A.ctx, { id }))).toBe("OK");
    expect((await platformDb.branch.findUniqueOrThrow({ where: { id } })).active).toBe(false);
  });

  it("plan Starter (maxBranches: 1) : la 2e agence → LIMIT_REACHED", async () => {
    const s = await adminContext();
    expect(code(await runAction(createBranchSpec, s.ctx, { code: "B1", name: "Une" }))).toBe("OK");
    expect(code(await runAction(createBranchSpec, s.ctx, { code: "B2", name: "Deux" }))).toBe("LIMIT_REACHED");
  });

  it("un membre limité à l'agence X ne voit que X", async () => {
    const x = await platformDb.branch.findFirstOrThrow({ where: { tenantId: A.tenantId, code: "CAS" } });
    const m = await memberContext(A.tenantId, "manager");
    const membership = await platformDb.membership.findFirstOrThrow({ where: { tenantId: A.tenantId, userId: m.userId } });
    await platformDb.membership.update({ where: { id: membership.id }, data: { branchScope: "LIST" } });
    await platformDb.membershipBranch.create({ data: { tenantId: A.tenantId, membershipId: membership.id, branchId: x.id } });
    const ctx = { ...m.ctx, branchScope: [x.id] };
    const res = await runAction(listBranchesSpec, ctx, {});
    expect(res.ok && res.data.map((b) => b.code)).toEqual(["CAS"]);
    const all = await runAction(listBranchesSpec, A.ctx, {});
    expect(all.ok && all.data.length).toBeGreaterThan(1);
  });
});

describe("entrepôts", () => {
  it("rattacher un entrepôt à l'agence d'une autre entreprise → NOT_FOUND", async () => {
    const bBranch = await platformDb.branch.findFirstOrThrow({ where: { tenantId: B.tenantId, code: "CAS" } });
    expect(code(await runAction(createWarehouseSpec, A.ctx, { code: "DEP1", name: "Dépôt", branchId: bBranch.id }))).toBe("NOT_FOUND");
    expect(await platformDb.warehouse.count({ where: { tenantId: A.tenantId, code: "DEP1" } })).toBe(0);
  });

  it("création d'un entrepôt rattaché à sa propre agence", async () => {
    const own = await platformDb.branch.findFirstOrThrow({ where: { tenantId: A.tenantId, code: "CAS" } });
    expect(code(await runAction(createWarehouseSpec, A.ctx, { code: "DEP1", name: "Dépôt central", branchId: own.id }))).toBe("OK");
  });
});

describe("exercices et séquences", () => {
  it("un exercice qui chevauche l'existant → CONFLICT", async () => {
    const y = new Date().getFullYear();
    expect(code(await runAction(createFiscalYearSpec, A.ctx, { code: "CHEV", startDate: `${y}-06-01`, endDate: `${y + 1}-05-31` }))).toBe("CONFLICT");
  });

  it("date de fin avant la date de début → VALIDATION", async () => {
    expect(code(await runAction(createFiscalYearSpec, A.ctx, { code: "BAD", startDate: "2030-12-31", endDate: "2030-01-01" }))).toBe("VALIDATION");
  });

  it("créer l'exercice suivant crée ses 16 séquences (ventes, caisse, achats, dépenses, transferts)", async () => {
    const y = new Date().getFullYear() + 1;
    const r = await runAction(createFiscalYearSpec, A.ctx, { code: String(y), startDate: `${y}-01-01`, endDate: `${y}-12-31` });
    expect(r.ok).toBe(true);
    expect(await platformDb.documentSequence.count({ where: { fiscalYearId: r.ok ? r.data.id : "" } })).toBe(16);
  });

  it("clôturer l'exercice suivant alors que l'actuel est ouvert → CONFLICT", async () => {
    const next = await platformDb.fiscalYear.findFirstOrThrow({ where: { tenantId: A.tenantId, code: String(new Date().getFullYear() + 1) } });
    expect(code(await runAction(closeFiscalYearSpec, A.ctx, { id: next.id }))).toBe("CONFLICT");
  });

  it("clôturer dans l'ordre fonctionne", async () => {
    const cur = await platformDb.fiscalYear.findFirstOrThrow({ where: { tenantId: A.tenantId, code: String(new Date().getFullYear()) } });
    expect(code(await runAction(closeFiscalYearSpec, A.ctx, { id: cur.id }))).toBe("OK");
  });

  it("un format sans {SEQ} est refusé", async () => {
    const seq = await platformDb.documentSequence.findFirstOrThrow({ where: { tenantId: A.tenantId, docType: "QUOTE" } });
    expect(code(await runAction(updateSequenceFormatSpec, A.ctx, { id: seq.id, format: "DV-{YYYY}" }))).toBe("VALIDATION");
  });

  it("un format modifié après usage → CONFLICT ; avant usage → OK", async () => {
    const seqs = await platformDb.documentSequence.findMany({ where: { tenantId: B.tenantId, docType: { in: ["QUOTE", "INVOICE"] } } });
    const quote = seqs.find((s) => s.docType === "QUOTE")!;
    const invoice = seqs.find((s) => s.docType === "INVOICE")!;
    expect(code(await runAction(updateSequenceFormatSpec, B.ctx, { id: quote.id, format: "DEV-{YY}-{SEQ:4}" }))).toBe("OK");
    await withTenant(B.ctx, (tx) => nextNumber(tx, { docType: "INVOICE", fiscalYearId: invoice.fiscalYearId, date: new Date() }));
    expect(code(await runAction(updateSequenceFormatSpec, B.ctx, { id: invoice.id, format: "F-{SEQ:6}" }))).toBe("CONFLICT");
  });
});
