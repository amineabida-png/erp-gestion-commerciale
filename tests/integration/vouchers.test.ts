import { beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { platformDb } from "@/platform/admin/db";
import { cancelVoucher, createVoucher, lifetimeSeats, markVoucherPaid, VOUCHER_REASON } from "@/platform/admin/vouchers";
import { listOwnVouchers } from "@/platform/admin/vouchers-tenant";
import { withTenant } from "@/platform/db/tenant";
import { adminContext } from "../helpers/context";
import { createUserFixture } from "../helpers/fixtures";

type R = { ok: boolean } & Record<string, unknown>;
const code = (r: R) => (r.ok ? "OK" : (r.error as { code: string }).code);
const msg = (r: R) => (r.ok ? "OK" : (r.error as { messageKey: string }).messageKey);
const dataOf = <T,>(r: { ok: true; data: T } | { ok: false }) => {
  if (!r.ok) throw new Error(`échec inattendu : ${JSON.stringify(r)}`);
  return r.data;
};

let adminId: string;
let monthly: string, yearly: string, lifetime: string;
const UNLIMITED = { maxUsers: null, maxBranches: null, maxWarehouses: null };
const ALL = ["crm", "catalog", "sales"];

beforeAll(async () => {
  adminId = (await createUserFixture()).id;
  await platformDb.platformAdmin.create({ data: { userId: adminId } });
  const s = randomUUID().slice(0, 6).toUpperCase();
  monthly = `M_${s}`; yearly = `Y_${s}`; lifetime = `L_${s}`;
  await platformDb.plan.create({ data: { code: monthly, name: { fr: "Mensuelle" }, limits: UNLIMITED, modules: ALL, priceMad: "99", period: "MONTH" } });
  await platformDb.plan.create({ data: { code: yearly, name: { fr: "Annuelle" }, limits: UNLIMITED, modules: ALL, priceMad: "990", period: "YEAR" } });
  await platformDb.plan.create({ data: { code: lifetime, name: { fr: "À vie" }, limits: UNLIMITED, modules: ALL, priceMad: "3990", period: "LIFETIME", maxSubscriptions: 2 } });
});

describe("bons pour", () => {
  it("le bon porte la raison, le nom du client et le montant de la formule ; un numéro BP-AAAA-NNNNN", async () => {
    const { tenantId } = await adminContext();
    const v = dataOf(await createVoucher(adminId, { tenantId, planCode: yearly }));
    const row = await platformDb.paymentVoucher.findUniqueOrThrow({ where: { id: v.id } });
    expect(row).toMatchObject({ reason: VOUCHER_REASON, status: "PENDING", planCode: yearly, period: "YEAR" });
    expect(VOUCHER_REASON).toBe("ERP GESTION COMMERCIALE MAROC");
    expect(row.amountMad.toFixed(2)).toBe("990.00");
    expect(row.clientName).toMatch(/^Atlas Distribution/);
    expect(row.number).toMatch(/^BP-\d{4}-\d{5}$/);
  });

  it("refuse un non-Super Admin et une formule inconnue", async () => {
    const { tenantId } = await adminContext();
    expect(code(await createVoucher((await createUserFixture()).id, { tenantId, planCode: monthly }))).toBe("FORBIDDEN");
    expect(code(await createVoucher(adminId, { tenantId, planCode: "INCONNUE" }))).toBe("NOT_FOUND");
  });

  it("valider un bon mensuel active le compte pour un mois ; un second mois s'ajoute à la fin du premier", async () => {
    const { tenantId } = await adminContext();
    const a = dataOf(await createVoucher(adminId, { tenantId, planCode: monthly }));
    dataOf(await markVoucherPaid(adminId, { voucherId: a.id, method: "WAFACASH", reference: "WC-123" }));
    const t1 = await platformDb.tenant.findUniqueOrThrow({ where: { id: tenantId }, include: { plan: true } });
    expect(t1.status).toBe("ACTIVE");
    expect(t1.plan.code).toBe(monthly);
    const first = t1.paidUntil!;
    expect(first.getTime() - Date.now()).toBeGreaterThan(27 * 86_400_000);
    expect(first.getTime() - Date.now()).toBeLessThan(32 * 86_400_000);
    const b = dataOf(await createVoucher(adminId, { tenantId, planCode: monthly }));
    dataOf(await markVoucherPaid(adminId, { voucherId: b.id, method: "VIREMENT" }));
    const second = (await platformDb.tenant.findUniqueOrThrow({ where: { id: tenantId } })).paidUntil!;
    expect(second.getTime() - first.getTime()).toBeGreaterThan(27 * 86_400_000);
    const paid = await platformDb.paymentVoucher.findUniqueOrThrow({ where: { id: a.id } });
    expect(paid).toMatchObject({ status: "PAID", method: "WAFACASH", reference: "WC-123", decidedById: adminId });
    // Un bon payé ne se valide ni ne s'annule une seconde fois.
    expect(msg(await markVoucherPaid(adminId, { voucherId: a.id, method: "VIREMENT" }))).toBe("errors.voucher_not_pending");
    expect(msg(await cancelVoucher(adminId, { voucherId: a.id }))).toBe("errors.voucher_not_pending");
  });

  it("valider un bon annuel donne un an ; un bon annulé ne s'encaisse plus", async () => {
    const { tenantId } = await adminContext();
    const v = dataOf(await createVoucher(adminId, { tenantId, planCode: yearly }));
    dataOf(await markVoucherPaid(adminId, { voucherId: v.id, method: "CASHPLUS" }));
    const until = (await platformDb.tenant.findUniqueOrThrow({ where: { id: tenantId } })).paidUntil!;
    expect(until.getTime() - Date.now()).toBeGreaterThan(364 * 86_400_000);
    const c = dataOf(await createVoucher(adminId, { tenantId, planCode: yearly }));
    dataOf(await cancelVoucher(adminId, { voucherId: c.id }));
    expect(msg(await markVoucherPaid(adminId, { voucherId: c.id, method: "VIREMENT" }))).toBe("errors.voucher_not_pending");
  });

  it("à vie : sans échéance, et plus aucune place au-delà du nombre prévu (comptées à la validation)", async () => {
    const tenants = await Promise.all([adminContext(), adminContext(), adminContext()]);
    const vouchers = [];
    for (const t of tenants) vouchers.push(dataOf(await createVoucher(adminId, { tenantId: t.tenantId, planCode: lifetime })));
    dataOf(await markVoucherPaid(adminId, { voucherId: vouchers[0].id, method: "VIREMENT" }));
    dataOf(await markVoucherPaid(adminId, { voucherId: vouchers[1].id, method: "AUTRE", reference: "Espèces au bureau" }));
    const t0 = await platformDb.tenant.findUniqueOrThrow({ where: { id: tenants[0].tenantId } });
    expect(t0).toMatchObject({ status: "ACTIVE", paidUntil: null });
    expect(msg(await markVoucherPaid(adminId, { voucherId: vouchers[2].id, method: "VIREMENT" }))).toBe("errors.lifetime_sold_out");
    expect(msg(await createVoucher(adminId, { tenantId: tenants[2].tenantId, planCode: lifetime }))).toBe("errors.lifetime_sold_out");
    expect(await lifetimeSeats(lifetime)).toEqual({ sold: 2, max: 2 });
    // Un compte à vie n'a plus besoin de bon.
    expect(msg(await createVoucher(adminId, { tenantId: tenants[0].tenantId, planCode: monthly }))).toBe("errors.already_lifetime");
  });

  it("deux validations simultanées de la dernière place à vie : une seule passe", async () => {
    const s = randomUUID().slice(0, 6).toUpperCase();
    const one = `L1_${s}`;
    await platformDb.plan.create({ data: { code: one, name: { fr: "À vie" }, limits: UNLIMITED, modules: ALL, priceMad: "3990", period: "LIFETIME", maxSubscriptions: 1 } });
    const [a, b] = await Promise.all([adminContext(), adminContext()]);
    const va = dataOf(await createVoucher(adminId, { tenantId: a.tenantId, planCode: one }));
    const vb = dataOf(await createVoucher(adminId, { tenantId: b.tenantId, planCode: one }));
    const res = await Promise.all([markVoucherPaid(adminId, { voucherId: va.id, method: "VIREMENT" }), markVoucherPaid(adminId, { voucherId: vb.id, method: "VIREMENT" })]);
    expect(res.filter((r) => r.ok)).toHaveLength(1);
  });

  it("l'entreprise voit ses bons, jamais ceux d'une autre (RLS)", async () => {
    const A = await adminContext();
    const B = await adminContext();
    dataOf(await createVoucher(adminId, { tenantId: A.tenantId, planCode: monthly }));
    dataOf(await createVoucher(adminId, { tenantId: B.tenantId, planCode: yearly }));
    const own = await withTenant({ tenantId: A.tenantId, userId: A.userId }, (tx) => listOwnVouchers(tx));
    expect(own).toHaveLength(1);
    expect(own[0].amountMad).toBe("99.00");
  });
});
